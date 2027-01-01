// 정답지 파일 분석 → 정답 자동 작성 (STAGE4.md C-4). 교사 학습지 편집 화면에서 쓴다.
// 파일을 교사 브라우저에서 쪽 그림(JPEG)으로 바꾸고 쪽마다 /api/ai-grade(task 'key')를 1번 부른다.
// 결과는 미리보기 표로 보여 주고 교사가 고른 줄만 적용한다(저장은 교사가 "저장"을 눌러야).
// 순수 함수(번호 맞추기·정답 해석·적용 계획)는 tests/ai.test.mjs에서 시험한다.
import { callAiGrade } from './aigrade.js';
import { TYPES, numberLabels, LEFT_MARKS, fromPairs, newQuestion, LIMITS, splitPoints, splitIntoSubs } from '../features/worksheet/model.js';

export const PDFJS_VERSION = '6.5.438';
const PDFJS = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build`;
export const MAX_PAGES = 10;
export const PAGE_WIDTH = 1600;

// ----- 순수 함수 -----

/** '3번', '3.', '3-(1)', '3(1)', '3-1', '(3)' → '3' / '3-(1)' */
export function normNo(v) {
  const m = /(\d+)\s*(?:[-.)\s]*\(?\s*(\d+)\s*\)?)?/.exec(String(v ?? ''));
  if (!m) return '';
  return m[2] ? `${Number(m[1])}-(${Number(m[2])})` : String(Number(m[1]));
}

const CIRCLED = '①②③④⑤⑥⑦⑧⑨';
/** 객관식 정답 글 → 보기 번호 배열(0부터). '②, 4번' → [1, 3]. 보기 수(n)를 넘는 번호는 버림 */
export function parseChoice(text, n = 8) {
  const out = new Set();
  for (const ch of String(text ?? '')) { const i = CIRCLED.indexOf(ch); if (i >= 0) out.add(i); }
  for (const m of String(text ?? '').matchAll(/\d+/g)) out.add(Number(m[0]) - 1);
  return [...out].filter((i) => i >= 0 && i < n).sort((a, b) => a - b);
}

/** 선 잇기 정답 글 '가-2, 나-①' → ['0:1', '1:0'] */
export function parseMatch(text, nLeft = 8, nRight = 8) {
  const pairs = [];
  for (const m of String(text ?? '').matchAll(/([가-힣A-Za-z0-9])\)?\s*[-–→=:]\s*([①-⑨]|\d+)/g)) {
    let l = LEFT_MARKS.indexOf(m[1]);
    if (l < 0 && /\d/.test(m[1])) l = Number(m[1]) - 1;
    if (l < 0 && /[A-Za-z]/.test(m[1])) l = m[1].toUpperCase().charCodeAt(0) - 65;
    const r = CIRCLED.includes(m[2]) ? CIRCLED.indexOf(m[2]) : Number(m[2]) - 1;
    if (l >= 0 && l < nLeft && r >= 0 && r < nRight) pairs.push([l, r]);
  }
  return fromPairs(pairs);
}

/** 쪽마다 받은 항목을 번호로 합친다(뒤 쪽에서 빈 칸만 채움) */
export function mergeItems(lists) {
  const map = new Map();
  for (const it of lists.flat()) {
    const no = normNo(it.no);
    if (!no) continue;
    const old = map.get(no);
    if (!old) { map.set(no, { ...it, no }); continue; }
    for (const [k, v] of Object.entries(it)) if ((old[k] == null || old[k] === '' || (Array.isArray(old[k]) && !old[k].length)) && v) old[k] = v;
  }
  return [...map.values()].sort((a, b) => a.no.localeCompare(b.no, 'ko', { numeric: true }));
}

/**
 * '4번 (1) 하여가 (2) 단심가'처럼 한 문항에 작은 문제의 답이 (1)(2)로 이어 적힌 항목을 '4-(1)', '4-(2)' 소문항 항목으로 나눈다.
 * (1)로 시작해 1, 2, 3… 순서로 이어지는 표시가 둘 이상일 때만 나눈다. 이미 소문항으로 읽힌 번호가 있으면 그대로 둔다.
 */
export function expandSubs(items) {
  const have = new Set(items.map((it) => it.no));
  const out = [];
  for (const it of items) {
    if (it.type === 'choice' || it.type === 'match' || /-/.test(it.no) || [...have].some((n) => n.startsWith(`${it.no}-(`))) { out.push(it); continue; }
    const text = String(it.answer ?? '');
    const marks = [...text.matchAll(/\(\s*(\d{1,2})\s*\)/g)];
    const seq = marks.length >= 2 && marks.every((m, i) => Number(m[1]) === i + 1) && text.slice(0, marks[0].index).trim() === '';
    if (!seq) { out.push(it); continue; }
    const parts = marks.map((m, i) => text.slice(m.index + m[0].length, marks[i + 1]?.index ?? text.length).replace(/^[\s:.\-]+|[\s,;/]+$/g, '').trim());
    const pts = it.points ? splitPoints(it.points, parts.length) : parts.map(() => 0);
    parts.forEach((a, i) => out.push({ ...it, no: `${it.no}-(${i + 1})`, answer: a, type: it.type === 'essay' && a.length <= MODEL_MAX ? 'short' : it.type, points: pts[i], ...(it.rubric ? { rubric: it.rubric } : {}) }));
  }
  return out;
}

/** 정답 칸에 지금 무언가 적혀 있는가 */
export function hasKey(q, k) {
  if (!k) return false;
  if (q.type === 'choice') return !!(k.answer || []).length;
  if (q.type === 'short') return !!String(k.answer || '').trim();
  if (q.type === 'match') return !!(k.pairs || []).length;
  if (q.type === 'essay') return !!String(k.note || '').trim() || !!String(k.model || '').trim();
  return false;
}

/** 읽은 항목 하나 → 그 문항에 넣을 정답(key)·문항 고칠 것(q) */
export function keyFor(q, it) {
  if (q.type === 'choice') return { key: { answer: parseChoice(it.answer, (q.choices || []).length || 8) } };
  if (q.type === 'short') {
    const [answer, ...rest] = String(it.answer).split(/\s*(?:\/|,|또는)\s*/).filter(Boolean);
    return { key: { answer: answer || '', alternatives: [...new Set([...rest, ...(it.alternatives || [])])] } };
  }
  if (q.type === 'match') return { key: { pairs: parseMatch(it.answer, (q.left || []).length, (q.right || []).length) } };
  if (q.type === 'essay') return { key: { note: shortOr(it.rubric, RUBRIC_MAX), model: shortOr(it.answer, MODEL_MAX) } };
  return { key: {} };
}

/** 서술형 모범 답안·채점 기준이 길면(또는 '아래 참조'처럼 다른 곳을 가리키면) '답지 참고'로 줄인다 */
export const MODEL_MAX = 60;
export const RUBRIC_MAX = 80;
export const SEE_KEY = '답지 참고';
export function shortOr(text, max) {
  const t = String(text ?? '').trim();
  if (!t) return '';
  if (t.length > max || /^(아래|위|별지|뒤)\s*(참조|참고)/.test(t)) return SEE_KEY;
  return t;
}

/** 응답이 끊겨 뒤쪽 번호를 못 받았으면 이어 읽을 번호(읽은 가장 큰 번호 + 1). total(쪽의 마지막 번호)을 모르거나 다 읽었으면 0 */
export function nextNo(items, total) {
  const nums = items.map((it) => Number(normNo(it.no).split('-')[0])).filter(Boolean);
  if (!total || !nums.length) return 0;
  const max = Math.max(...nums);
  return max < total ? max + 1 : 0;
}

const show = (q, k) => {
  if (!k) return '';
  if (q.type === 'choice') return (k.answer || []).map((i) => `${i + 1}번`).join(', ');
  if (q.type === 'short') return [k.answer, ...(k.alternatives || [])].filter(Boolean).join(' / ');
  if (q.type === 'match') return (k.pairs || []).join(', ');
  if (q.type === 'essay') return [k.note && `기준: ${k.note}`, k.model && `모범: ${k.model}`].filter(Boolean).join(' · ');
  return '';
};

/**
 * 적용 계획. 학습지에 문항이 있으면 번호가 같은 문항의 정답만, 없으면 읽은 내용으로 문항까지 만든다.
 * 돌려줌: [{ no, qid|null, type, before, after, checked(기본 체크), make?(새 문항 {q,key}), key }]
 */
export function planApply(rawItems, questions, keys) {
  const qs = questions || [];
  const labels = numberLabels(qs);
  const byNo = new Map(qs.map((q) => [labels[q.id], q]));
  const rows = [];
  const ids = qs.map((q) => q.id);
  const items = expandSubs(rawItems);
  const major = (no) => Number(String(no).split('-')[0]);
  const parentOf = (no) => /^(\d+)-\(/.exec(no)?.[1] || null;
  const subParents = new Set(items.map((it) => parentOf(it.no)).filter(Boolean));
  /** 새 문항을 끼울 자리: 번호가 더 큰 첫 문항 앞(없으면 맨 끝) */
  const beforeFor = (no) => qs.find((q) => q.type !== 'group' && !q.sub ? major(labels[q.id]) > major(no) : q.type === 'group' && major(labels[q.id]) > major(no))?.id || null;
  /** 큰 문항 g 아래 마지막 소문항 id (없으면 g 자신) */
  const lastSub = (g) => { let at = qs.findIndex((x) => x.id === g.id); while (qs[at + 1]?.sub) at += 1; return qs[at].id; };
  const tail = {};   // 부모 번호 → 이어 붙일 자리(앞 소문항 id)
  const doneParent = new Set();
  for (const it of items) {
    // 소문항이 따로 읽힌 번호의 통짜 항목은 건너뛴다(큰 문항이 된다)
    if (subParents.has(it.no)) continue;
    const parent = parentOf(it.no);
    const q = byNo.get(it.no);
    if (q && q.type !== 'group') {
      if (q.type !== it.type && !(q.type === 'essay' && it.type === 'short')) {
        // 종류가 다르면 새 종류로 바꿀 수 있다(기본은 체크 안 함: 정답지와 학습지 번호가 어긋난 것일 수도 있다)
        const made = newQuestion(it.type, ids);
        ids.push(made.q.id);
        const nq = { ...made.q, prompt: q.prompt || '', points: q.points ?? made.q.points, ...(q.sub ? { sub: true } : {}), ...(q.cid ? { cid: q.cid } : {}) };
        if (it.type === 'choice') {
          const need = Math.max(LIMITS.choicesDefault, ...parseChoice(it.answer, LIMITS.choicesMax).map((n) => n + 1));
          nq.choices = Array.from({ length: Math.min(need, LIMITS.choicesMax) }, () => '');
        }
        const { key } = keyFor(nq, it);
        rows.push({ no: it.no, qid: q.id, type: it.type, before: `${TYPES[q.type]}: ${show(q, keys?.[q.id])}`, after: `종류 바꾸기 → ${TYPES[it.type] || it.type}: ${show(nq, key)}`, checked: false, retype: { qid: q.id, make: { q: nq, key } } });
        continue;
      }
      const { key } = keyFor(q, it);
      rows.push({ no: it.no, qid: q.id, type: q.type, before: show(q, keys?.[q.id]), after: show(q, key), checked: !hasKey(q, keys?.[q.id]), key });
    } else if (parent) {
      const pq = byNo.get(parent);
      if (pq && pq.type !== 'group') {
        // 학습지에는 4번 한 문항인데 정답지는 4-(1), 4-(2): 큰 문항 + 소문항으로 바꾼다(한 번만)
        if (doneParent.has(parent)) continue;
        doneParent.add(parent);
        const mine = items.filter((x) => parentOf(x.no) === parent);
        const made = splitIntoSubs(pq, mine.length, ids, mine.map((x) => (['essay', 'match', 'choice'].includes(x.type) ? x.type : 'short')));
        made.slice(1).forEach(({ q: sq, key: k0 }, i) => {
          const x = mine[i];
          if (sq.type === 'choice') sq.choices = Array.from({ length: Math.min(Math.max(LIMITS.choicesDefault, ...parseChoice(x.answer, LIMITS.choicesMax).map((n) => n + 1)), LIMITS.choicesMax) }, () => '');
          Object.assign(k0, keyFor(sq, x).key);
          ids.push(sq.id);
        });
        if (mine.every((x) => Number(x.points) > 0)) made.slice(1).forEach(({ q: sq }, i) => { sq.points = Number(mine[i].points); });
        ids.push(made[0].q.id);
        rows.push({ no: parent, qid: pq.id, type: 'group', before: show(pq, keys?.[pq.id]) || '(한 문항)', after: `큰 문항 + 소문항 ${mine.map((x) => `(${x.no.replace(/^\d+-/, '').replace(/[()]/g, '')}) ${x.answer}`).join(' · ')}`, checked: true, convert: { qid: pq.id, make: made } });
      } else {
        // 큰 문항이 있으면 그 아래에, 없으면 큰 문항부터 새로 만들어 번호 순서 자리에 끼운다
        const row = makeRow(it, ids, { sub: true });
        if (pq) {
          tail[parent] ||= lastSub(pq);
          row.afterId = tail[parent];
        } else {
          if (!doneParent.has(parent)) {
            doneParent.add(parent);
            const g = newQuestion('group', ids);
            ids.push(g.q.id);
            tail[parent] = g.q.id;
            rows.push({ no: parent, qid: null, type: 'group', before: '(새 문항)', after: '(큰 문항)', checked: true, make: g, beforeId: beforeFor(parent) });
          }
          row.afterId = tail[parent];
        }
        tail[parent] = row.make.q.id;
        rows.push(row);
      }
    } else {
      // 학습지에 없는 번호: 새 문항으로 더할 수 있다(비어 있지 않은 학습지에서는 기본 체크 안 함)
      const row = makeRow(it, ids, {});
      row.beforeId = beforeFor(it.no);
      row.checked = !qs.length;
      rows.push(row);
    }
  }
  return rows;
}

function makeRow(it, ids, { sub }) {
  const made = newQuestion(it.type, ids);
  ids.push(made.q.id);
  // 문제 글·보기 글은 넣지 않는다(문제는 자료 파일에 있다). 객관식은 글 없는 보기 5개(정답 번호가 더 크면 그만큼)
  const nq = { ...made.q, prompt: '', points: it.points || 1, ...(sub ? { sub: true } : {}) };
  if (it.type === 'choice') {
    const need = Math.max(LIMITS.choicesDefault, ...parseChoice(it.answer, LIMITS.choicesMax).map((i) => i + 1));
    nq.choices = Array.from({ length: Math.min(need, LIMITS.choicesMax) }, () => '');
  }
  if (it.type === 'match') {
    // 글 없는 항목은 저장 때 지워지므로 시험지처럼 (1)(2)… / ①②… 표시를 넣는다
    const m = [...String(it.answer ?? '').matchAll(/(\d+)\)?\s*[-–→=:]\s*([①-⑨]|\d+)/g)];
    const n = Math.min(Math.max(3, ...m.map((x) => Number(x[1])), ...m.map((x) => (CIRCLED.includes(x[2]) ? CIRCLED.indexOf(x[2]) + 1 : Number(x[2])))), 8);
    nq.left = Array.from({ length: n }, (_, i) => `(${i + 1})`);
    nq.right = Array.from({ length: n }, (_, i) => CIRCLED[i]);
  }
  const { key } = keyFor(nq, it);
  return { no: it.no, qid: null, type: it.type, before: '(새 문항)', after: show(nq, key), checked: true, make: { q: nq, key } };
}

// ----- 파일 → 쪽 그림 -----

const dataToB64 = (url) => url.split(',')[1];

async function pdfPages(file, onProgress) {
  const pdfjs = await import(/* @vite-ignore */ `${PDFJS}/pdf.min.mjs`);
  pdfjs.GlobalWorkerOptions.workerSrc = `${PDFJS}/pdf.worker.min.mjs`;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
  const n = Math.min(doc.numPages, MAX_PAGES);
  const out = [];
  for (let i = 1; i <= n; i++) {
    onProgress?.(i, n);
    const page = await doc.getPage(i);
    const v1 = page.getViewport({ scale: 1 });
    const viewport = page.getViewport({ scale: PAGE_WIDTH / v1.width });
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(viewport.width); canvas.height = Math.round(viewport.height);
    await page.render({ canvas, viewport }).promise;
    out.push(canvas.toDataURL('image/jpeg', 0.85));
  }
  return { pages: out, total: doc.numPages };
}

async function imagePage(file) {
  const bmp = await createImageBitmap(file);
  const k = Math.min(1, PAGE_WIDTH / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return { pages: [c.toDataURL('image/jpeg', 0.85)], total: 1 };
}

export const keyFileKind = (name) => {
  const ext = (/\.([a-z0-9]+)$/i.exec(String(name || ''))?.[1] || '').toLowerCase();
  return ext === 'pdf' ? 'pdf' : ['hwp', 'hwpx'].includes(ext) ? 'hwp' : ['jpg', 'jpeg', 'png'].includes(ext) ? 'image' : null;
};

export async function filePages(file, onProgress) {
  const kind = keyFileKind(file.name);
  if (kind === 'pdf') return pdfPages(file, onProgress);
  if (kind === 'image') return imagePage(file);
  if (kind === 'hwp') { const { pageImages } = await import('./hwp2pdf.js'); return pageImages(file, { maxPages: MAX_PAGES, width: PAGE_WIDTH, onProgress }); }
  throw Object.assign(new Error('PDF·HWP·HWPX·JPG·PNG만 읽을 수 있습니다.'), { code: 'key/kind' });
}

/** 지금 문항 요약(번호·종류·문제 앞 80자·보기 수). 학생 정보는 없다 */
export function questionSummary(questions) {
  const labels = numberLabels(questions);
  return (questions || []).filter((q) => q.type !== 'group').map((q) => ({
    no: labels[q.id], type: q.type, prompt: String(q.prompt || '').slice(0, 80), ...(q.type === 'choice' ? { choices: (q.choices || []).length } : {}),
  }));
}

/** 한 쪽에서 이어 읽기 최대 횟수(응답이 길어 중간에 끊기면 못 읽은 번호부터 다시 부른다) */
export const MAX_CALLS_PER_PAGE = 3;

/** 쪽마다 차례로 읽어 합친다. onPage(i, n, from) */
export async function readKey(ctx, pages, questions, { onPage, stop = () => false } = {}) {
  const lists = [];
  let usage = null;
  for (let i = 0; i < pages.length; i++) {
    let from = 0;
    let pageItems = [];
    for (let c = 0; c < MAX_CALLS_PER_PAGE; c++) {
      if (stop()) break;
      onPage?.(i + 1, pages.length, from);
      const out = await callAiGrade(ctx, { task: 'key', page: dataToB64(pages[i]), mime: 'image/jpeg', questions: questionSummary(questions), ...(from ? { from } : {}) });
      usage = out.usage;
      const before = pageItems.length;
      pageItems = mergeItems([pageItems, out.items || []]);
      const next = nextNo(pageItems, out.total);
      if (!next || next === from || pageItems.length === before) break;
      from = next;
    }
    lists.push(pageItems);
    if (stop()) break;
  }
  return { items: expandSubs(mergeItems(lists)), usage };
}
