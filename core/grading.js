// 채점 계산 (순수 함수, tests/grading.test.mjs). 교사 브라우저에서 실행한다(서버 호출 없음).
//
// 문항 q = { id, type: 'choice'|'short'|'essay', prompt, choices, points, ... }
// 정답 key[q.id] = 객관식 { answer: [보기 번호(0부터)] } / 단답형 { answer: '정답', alternatives: ['허용 답'] } / 서술형 { note }
// 선 잇기 { pairs: ['왼쪽:오른쪽'] }(model.js toPairs), 큰 문항(group)은 점수 없음
// 답안 answers[q.id] = 객관식 [보기 번호] / 단답형·서술형 '글' 또는 펜 { pen, w, h } / 선 잇기 ['왼쪽:오른쪽']
import { numberLabels, pairText, toPairs, isEmptyAnswer } from '../features/worksheet/model.js';

/** 단답형 비교용: 앞뒤 공백·문장부호 제거, 모든 띄어쓰기 제거, 영문 소문자, 유니코드 정규화 */
export function normalize(text) {
  return String(text ?? '')
    .normalize('NFC')
    .trim()
    .replace(/^[\s.,!?~·'"“”‘’()[\]{}<>「」『』…-]+|[\s.,!?~·'"“”‘’()[\]{}<>「」『』…-]+$/g, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}

const asIndexSet = (v) => [...new Set((Array.isArray(v) ? v : [v]).filter((x) => Number.isInteger(x)))].sort((a, b) => a - b);

/** 객관식: 고른 보기 집합이 정답 집합과 정확히 같아야 정답(부분 점수 없음) */
export function gradeChoice(answer, key) {
  const a = asIndexSet(answer);
  const k = asIndexSet(key?.answer);
  return k.length > 0 && a.length === k.length && a.every((x, i) => x === k[i]);
}

/** 단답형: 정답 또는 허용 답 중 하나와 정규화 후 같으면 정답 */
export function gradeShort(answer, key) {
  const a = normalize(answer);
  if (!a) return false;
  return [key?.answer, ...(key?.alternatives || [])].some((k) => normalize(k) !== '' && normalize(k) === a);
}

/** 선 잇기: 맞은 짝 수만큼 부분 점수(배점 × 맞은 짝 ÷ 정답 짝, 0.5점 단위). 왼쪽 하나에 선 하나만 센다. */
export function gradeMatch(answer, key, max) {
  const want = new Map(toPairs(key?.pairs).map(([l, r]) => [l, r]));
  if (!want.size) return 0;
  const seen = new Set();
  let ok = 0;
  for (const p of toPairs(answer)) {
    if (seen.has(p[0])) continue;
    seen.add(p[0]);
    if (want.get(p[0]) === p[1]) ok += 1;
  }
  return Math.round((max * ok / want.size) * 2) / 2;
}

/** 학생 화면에 돌려줄 정답 표시 글 */
export function correctText(q, key) {
  if (!key) return '';
  if (q.type === 'choice') return asIndexSet(key.answer).map((i) => `${i + 1}번`).join(', ');
  if (q.type === 'short') return [key.answer, ...(key.alternatives || [])].filter(Boolean).join(' / ');
  if (q.type === 'match') return pairText(key.pairs);
  return '';
}

export const maxScore = (ws) => (ws.questions || []).reduce((s, q) => s + (q.type === 'group' ? 0 : Number(q.points) || 0), 0);

/**
 * 답안 하나 채점. prev = 이미 있는 결과(교사가 손으로 고친 점수 `manual`은 덮어쓰지 않음, 서술형 점수 유지).
 * 돌려줌: { perQuestion: {qid: {score|null, max, correct?, auto, manual?, feedback?}}, score, max, pending }
 * pending = 아직 점수가 없는 문항 수(주로 서술형)
 */
export function gradeSubmission(ws, key, sub, prev) {
  const perQuestion = {};
  let score = 0;
  let pending = 0;
  for (const q of ws.questions || []) {
    if (q.type === 'group') continue;
    const max = Number(q.points) || 0;
    const old = prev?.perQuestion?.[q.id];
    const ans = sub?.answers?.[q.id];
    let item;
    if (old?.manual) {
      item = { ...old, max };
    } else if (q.type === 'match') {
      item = { score: gradeMatch(ans, key?.[q.id], max), max, auto: true, correct: correctText(q, key?.[q.id]) };
      if (old?.feedback) item.feedback = old.feedback;
    } else if (q.type === 'short' && ans && typeof ans === 'object') {
      // 펜으로 쓴 단답형: 읽은 글(penText: AI가 읽고 교사가 확인)이 있으면 그것으로 채점, 없으면 채점 안 됨
      const text = old?.penText;
      item = text == null
        ? { score: old?.score ?? null, max, auto: false, correct: correctText(q, key?.[q.id]), ...(old?.feedback ? { feedback: old.feedback } : {}) }
        : penItem(q, key?.[q.id], text, { ai: old.penAi, ok: !!old.penOk, feedback: old.feedback });
    } else if (q.type === 'choice' || q.type === 'short') {
      const ok = q.type === 'choice' ? gradeChoice(ans, key?.[q.id]) : gradeShort(ans, key?.[q.id]);
      item = { score: ok ? max : 0, max, auto: true, correct: correctText(q, key?.[q.id]) };
      if (old?.feedback) item.feedback = old.feedback;
    } else {
      // 서술형: 교사가 넣은 점수가 있으면 유지, 없으면 아직 채점 안 됨
      item = { score: old?.score ?? null, max, auto: false };
      if (old?.feedback) item.feedback = old.feedback;
    }
    if (item.score == null) pending += 1; else score += item.score;
    perQuestion[q.id] = item;
  }
  return { perQuestion, score, max: maxScore(ws), pending };
}

/**
 * 펜 단답형 판독 결과로 채점한 항목. text = 읽은(또는 교사가 고친) 글, ai = AI가 읽은 원래 글, ok = 교사 확인.
 * 교사가 확인하기 전에는 penOk: false(돌려주기 전에 경고).
 */
export function penItem(q, key, text, { ai, ok = false, feedback } = {}) {
  const max = Number(q.points) || 0;
  const item = { score: gradeShort(text, key) ? max : 0, max, auto: true, penText: text, penOk: ok, correct: correctText(q, key) };
  if (ai != null) item.penAi = ai;
  if (feedback) item.feedback = feedback;
  return item;
}

/** 교사가 한 문항 점수를 손으로 넣을 때. 0~배점으로 자른다. 빈 값이면 null(채점 안 됨). */
export function clampScore(value, max) {
  if (value === '' || value == null) return null;
  const n = Number(value);
  if (!Number.isFinite(n)) return null;
  return Math.min(Math.max(Math.round(n * 10) / 10, 0), Number(max) || 0);
}

/** perQuestion에서 총점과 남은 문항 다시 계산 */
export function totals(perQuestion) {
  let score = 0;
  let pending = 0;
  for (const it of Object.values(perQuestion || {})) {
    if (it.score == null) pending += 1; else score += it.score;
  }
  return { score: Math.round(score * 10) / 10, pending };
}

/** 성적 CSV 행: 번호, 문항별 점수…, 총점, 상태 */
export function gradeRows(ws, roster, subs, results) {
  const labels = numberLabels(ws.questions);
  const qs = (ws.questions || []).filter((q) => q.type !== 'group');
  const head = ['번호', ...qs.map((q) => `${labels[q.id]}번`), '총점', '상태'];
  const rows = roster.map((s) => {
    const sub = subs[s.sid];
    const r = results[s.sid];
    const cells = qs.map((q) => r?.perQuestion?.[q.id]?.score ?? '');
    return [s.number, ...cells, r ? r.score : '', statusLabel(sub, r)];
  });
  return [head, ...rows];
}

/** 제출 상태 글. 아직 내지 않은 것(안 함·작성 중)은 모두 '미제출'로 시작한다 */
export function statusLabel(sub, result) {
  if (result?.released) return '돌려줌';
  if (!sub) return '미제출';
  return { draft: '미제출(작성 중)', submitted: '제출', locked: '잠김' }[sub.status] || sub.status;
}

/** 한 문항의 결과 구분: 답을 쓰지 않은 '미제출'과 쓴 답이 틀린 '오답'을 가른다 */
export const VERDICTS = {
  correct: { icon: '●', text: '정답' },
  partial: { icon: '◐', text: '일부 정답' },
  wrong: { icon: '✕', text: '오답' },
  blank: { icon: '○', text: '미제출' },
  pending: { icon: '…', text: '채점 전' },
};
/** answer = 학생이 쓴 답, item = results의 perQuestion[qid] (없거나 score가 null이면 아직 채점 안 됨) */
export function verdictOf(answer, item) {
  if (isEmptyAnswer(answer)) return 'blank';
  if (!item || item.score == null) return 'pending';
  const max = Number(item.max) || 0;
  if (item.score >= max) return 'correct';
  return item.score > 0 ? 'partial' : 'wrong';
}
