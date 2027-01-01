// 서술형 AI 채점 제안 (교사 화면 쪽). 서버 함수 /api/ai-grade를 부르고, 받은 제안을 aiSuggestions/{wid}_{qid}에 저장한다.
// 보내기 전에 학생 번호(sNN)를 ○○로 가리고, 답안에는 임시 번호(1~4)만 붙인다. sid는 서버로 보내지 않는다.
// 순수 함수는 tests/ai.test.mjs에서 시험한다.
import { addSecrets, track } from './errors.js';
import { isPen, penPng } from './pen.js';

export const READ_BATCH = 10;
const answerHash = (v) => textHash(isPen(v) ? `pen:${v.pen}` : v);
const filled = (v) => (isPen(v) ? !!v.pen : !!String(v ?? '').trim());
/** 답 한 개 → 보낼 모양: 펜이면 그림, 글이면 이름 가린 글 */
const toSend = (v, n) => (isPen(v) ? { n, image: penPng(v) } : { n, text: maskAnswer(v).slice(0, 2000) });

export const BATCH = 4;
export const MASK = '○○';

const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * 답안 글에서 학생 번호 형식(s01)을 가린다. 실명은 앱이 모르므로 "이름 쓰지 않기" 안내로 막는다.
 */
export function maskAnswer(text) {
  const out = String(text ?? '');
  return out.replace(/\bs[0-9]{2}\b/gi, MASK);
}

/** 답이 바뀌었는지 알아보는 짧은 해시(FNV-1a) */
export function textHash(text) {
  let h = 2166136261;
  for (const ch of String(text ?? '')) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  return h.toString(36);
}

/**
 * 제안을 받아야 할 답안: 빈 답이 아니고, 교사 점수가 아직 없고, 제안이 없거나 그 뒤 답이 바뀐 것.
 * entries: [{ sid, text }], results: {sid: result}, sugs: {sid: suggestion}
 */
export function pending(entries, qid, results, sugs) {
  return entries.filter(({ sid, text }) => filled(text)
    && results?.[sid]?.perQuestion?.[qid]?.score == null
    && (!sugs?.[sid] || sugs[sid].h !== answerHash(text)));
}

/** 펜 단답형 중 아직 읽지 않았거나 그 뒤 답이 바뀐 것 */
export function unread(entries, reads) {
  return entries.filter(({ sid, text }) => isPen(text) && text.pen && (!reads?.[sid] || reads[sid].h !== answerHash(text)));
}
export const sameAnswer = (sug, value) => !!sug && sug.h === answerHash(value);

/** n개씩 묶기 */
export const batches = (list, n = BATCH) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** 서버로 보낼 본문: 임시 번호만, 이름 가림 */
export function requestBody(q, key, group) {
  return {
    question: { prompt: String(q.prompt || '').slice(0, 1000), points: Number(q.points) || 0, rubric: String(key?.note || '').slice(0, 1000), model: String(key?.model || '').slice(0, 1000) },
    answers: group.map((e, i) => toSend(e.text, i + 1)),
  };
}

/** 제안 점수를 적용할 수 있는 답안: 제안이 있고 지금 답과 같으며 교사 점수가 비어 있는 것 */
export function applicable(entries, qid, results, sugs) {
  return entries.filter(({ sid, text }) => sugs?.[sid] && sugs[sid].h === answerHash(text)
    && results?.[sid]?.perQuestion?.[qid]?.score == null);
}

/** 'YYYY-MM' (한국 시간). 서버 함수의 aiUsage 문서 이름과 같다. */
export const monthKey = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Asia/Seoul' }).slice(0, 7);

// ----- 서버·저장 -----

export async function callAiGrade(ctx, body) {
  const res = await fetch('/api/ai-grade', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` },
    body: JSON.stringify(body),
  });
  let out = {};
  try { out = await res.json(); } catch { /* 빈 응답 */ }
  if (!res.ok) throw Object.assign(new Error(out.error || `AI 채점 실패 (HTTP ${res.status})`), { code: `ai/${out.code || res.status}`, quiet: true });
  return out;
}

const sugDoc = (ctx, wid, qid) => ctx.F.doc(ctx.db, 'aiSuggestions', `${wid}_${qid}`);

export async function loadSuggestions(ctx, wid, qid) {
  const s = await ctx.F.getDoc(sugDoc(ctx, wid, qid));
  return s.exists() ? s.data().items || {} : {};
}
export async function loadReads(ctx, wid, qid) {
  const s = await ctx.F.getDoc(sugDoc(ctx, wid, qid));
  return s.exists() ? s.data().reads || {} : {};
}

export const saveSuggestions = (ctx, wid, qid, items, model) =>
  ctx.F.setDoc(sugDoc(ctx, wid, qid), { items, model: model || '', updatedAt: ctx.F.serverTimestamp() }, { merge: true });

/** 학습지를 지울 때: 문항마다 제안 문서 지우기 */
export async function deleteSuggestions(ctx, wid, qids) {
  const b = ctx.F.writeBatch(ctx.db);
  for (const qid of qids) b.delete(sugDoc(ctx, wid, qid));
  await b.commit();
}

export async function loadUsage(ctx) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'aiUsage', monthKey()));
  return Number(s.data()?.calls) || 0;
}

/**
 * 답안을 4개씩 차례로 보내 제안을 받는다(동시 호출 없음). 시간 초과면 그 묶음을 둘로 나눠 한 번 더.
 * onBatch(map{sid: suggestion}, usage) 로 받는 대로 알린다. stop()이 true면 다음 묶음 전에 멈춘다.
 * 한도·제한·설정 없음 오류는 그대로 던진다(이미 받은 제안은 onBatch로 저장됨).
 */
export async function suggestAll(ctx, { wid, q, key, entries, onBatch, stop = () => false }) {
  let done = 0;
  const queue = batches(entries).map((g) => ({ g, split: false }));
  while (queue.length) {
    if (stop()) break;
    const { g, split } = queue.shift();
    let out;
    try {
      out = await callAiGrade(ctx, requestBody(q, key, g));
    } catch (e) {
      if (e.code === 'ai/timeout' && !split && g.length > 1) {
        const mid = Math.ceil(g.length / 2);
        queue.unshift({ g: g.slice(0, mid), split: true }, { g: g.slice(mid), split: true });
        continue;
      }
      throw e;
    }
    const map = {};
    for (const it of out.items || []) {
      const e = g[it.n - 1];
      if (e) map[e.sid] = { score: it.score, reason: it.reason, feedback: it.feedback, h: answerHash(e.text), at: Date.now() };
    }
    await saveSuggestions(ctx, wid, q.id, map, out.model);
    done += Object.keys(map).length;
    await onBatch(map, out.usage);
  }
  track(`AI 제안 ${done}개`);
  return done;
}

/**
 * 펜 단답형 글씨 읽기: 10개씩 1번. 읽은 글은 aiSuggestions/{wid}_{qid}.reads에 저장(답이 바뀌면 다시).
 * prompt만 함께 보내고 정답은 보내지 않는다. onBatch(map{sid:{text,sure,h}}, usage)
 */
export async function readAll(ctx, { wid, q, prompt, entries, onBatch, stop = () => false }) {
  let done = 0;
  for (const g of batches(entries, READ_BATCH)) {
    if (stop()) break;
    const out = await callAiGrade(ctx, { task: 'read', question: { prompt: String(prompt || '').slice(0, 1000) }, answers: g.map((e, i) => ({ n: i + 1, image: penPng(e.text) })) });
    const map = {};
    for (const it of out.items || []) {
      const e = g[it.n - 1];
      if (e) map[e.sid] = { text: it.text, sure: it.sure, h: answerHash(e.text), at: Date.now() };
    }
    await ctx.F.setDoc(sugDoc(ctx, wid, q.id), { reads: map, model: out.model || '', updatedAt: ctx.F.serverTimestamp() }, { merge: true });
    done += Object.keys(map).length;
    await onBatch(map, out.usage);
  }
  track(`펜 읽기 ${done}개`);
  return done;
}

/** 펜 판독 일치율: 교사가 확인한 것 중 AI가 읽은 글을 고치지 않은 비율 */
export function agreement(items) {
  const ok = items.filter((it) => it?.penOk && it.penAi != null);
  if (!ok.length) return null;
  return { n: ok.length, rate: Math.round((ok.filter((it) => it.penAi === it.penText).length / ok.length) * 100) };
}
