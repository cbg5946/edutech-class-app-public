// 학습지 데이터 다루기 (순수 함수, tests/grading.test.mjs). 화면 코드는 이 파일과 core/grading.js만 쓴다.

export const LIMITS = { title: 60, intro: 1000, questions: 50, files: 5, choicesMin: 2, choicesMax: 8, choicesDefault: 5, essayMax: 2000, fileMB: 30, rubric: 1000 };
export const TYPES = { choice: '객관식', short: '단답형', essay: '서술형', match: '선 잇기', group: '큰 문항' };
export const MATCH = { min: 2, max: 8 };
/** 점수가 있는 문항인가 (큰 문항은 지문·공통 문제만) */
export const scored = (q) => q.type !== 'group';
/** 펜으로 쓸 수 있는 문항: 서술형은 기본 켬, 단답형은 교사가 켤 때만 */
export const penAllowed = (q) => (q.type === 'essay' ? q.pen !== false : q.type === 'short' ? q.pen === true : false);

/**
 * 문항 번호: { [qid]: '1' | '2-(1)' }. 큰 문항(group)이 번호를 하나 갖고,
 * 바로 뒤에 이어지는 sub: true 문항이 (1), (2)… 가 된다. 큰 문항이 없으면 1, 2, 3…
 */
export function numberLabels(questions) {
  const out = {};
  let n = 0;
  let cur = null;
  let k = 0;
  for (const q of questions || []) {
    if (q.type === 'group') { n += 1; cur = n; k = 0; out[q.id] = String(n); } else if (q.sub && cur != null) { k += 1; out[q.id] = `${cur}-(${k})`; } else { n += 1; cur = null; out[q.id] = String(n); }
  }
  return out;
}

/** 소문항이 속한 큰 문항(없으면 null) */
export function groupOf(questions, qid) {
  let g = null;
  for (const q of questions || []) {
    if (q.type === 'group') g = q;
    else if (!q.sub) g = null;
    if (q.id === qid) return q.type === 'group' ? null : g;
  }
  return null;
}

/**
 * 선 잇기 짝. Firestore는 배열 안의 배열을 저장하지 못하므로 '왼쪽:오른쪽' 글자 배열(['0:2','1:0'])로 저장한다.
 * 화면·계산 안에서는 [[0,2],[1,0]]로 다룬다. toPairs는 두 형식을 모두 받는다.
 */
export function toPairs(v) {
  return (Array.isArray(v) ? v : []).map((p) => (Array.isArray(p) ? p.map(Number) : typeof p === 'string' ? p.split(':').map(Number) : null))
    .filter((p) => p && p.length === 2 && p.every((x) => Number.isInteger(x) && x >= 0));
}
export const fromPairs = (pairs) => toPairs(pairs).map(([l, r]) => `${l}:${r}`);

/** 선 잇기 정답 짝 → '가-③, 나-①' */
export const LEFT_MARKS = '가나다라마바사아';
export const RIGHT_MARKS = '①②③④⑤⑥⑦⑧';
export const pairText = (pairs) => toPairs(pairs).sort((a, b) => a[0] - b[0]).map(([l, r]) => `${LEFT_MARKS[l] ?? l + 1}-${RIGHT_MARKS[r] ?? r + 1}`).join(', ');

/** 문항 ID: 짧은 무작위 문자열(문서 안에서만 고유하면 됨) */
export function newId(existing = []) {
  const used = new Set(existing);
  for (;;) {
    const id = 'q' + Math.random().toString(36).slice(2, 7);
    if (!used.has(id)) return id;
  }
}

/** 배점 total을 n개로 0.5점 단위로 나눈다(마지막 칸이 나머지). 6점 ÷ 2 = [3, 3], 5점 ÷ 2 = [2.5, 2.5], 1점 ÷ 3 = [0.5, 0.5, 0] */
export function splitPoints(total, n) {
  const t = Number(total) || 0;
  const per = Math.floor((t / n) * 2) / 2;
  return Array.from({ length: n }, (_, i) => (i < n - 1 ? per : Math.round((t - per * (n - 1)) * 2) / 2));
}

/**
 * 문항 하나를 '큰 문항 + 소문항 n개'로 바꾼 목록 [{ q, key }]. 소문항은 원래 종류·정답 칸을 따르고 배점은 나눈다.
 * kinds를 주면 소문항마다 종류를 따로 정한다(정답지 분석: ['short','short']).
 */
export function splitIntoSubs(q, n, existingIds = [], kinds = null) {
  const ids = [...existingIds, q.id];
  const group = { q: { id: newId(ids), type: 'group', prompt: '' }, key: {} };
  ids.push(group.q.id);
  const pts = splitPoints(q.points, n);
  const subs = [];
  for (let i = 0; i < n; i++) {
    const made = newQuestion(kinds?.[i] || q.type, ids);
    ids.push(made.q.id);
    const sq = { ...made.q, sub: true, points: pts[i] };
    if (!kinds && q.type === 'choice') sq.choices = [...(q.choices || made.q.choices)].map(() => '');
    if (q.cid) sq.cid = q.cid;
    subs.push({ q: sq, key: made.key });
  }
  return [group, ...subs];
}

/** 새 문항과 그 정답 칸 */
export function newQuestion(type, existingIds = []) {
  const id = newId(existingIds);
  if (type === 'group') return { q: { id, type, prompt: '' }, key: {} };
  const q = { id, type, prompt: '', points: 1 };
  if (type === 'choice') Object.assign(q, { choices: Array.from({ length: LIMITS.choicesDefault }, () => ''), shuffle: false });
  if (type === 'essay') q.maxLength = 500;
  if (type === 'match') Object.assign(q, { left: ['', '', ''], right: ['', '', ''], shuffle: true });
  const key = type === 'choice' ? { answer: [] } : type === 'short' ? { answer: '', alternatives: [] } : type === 'match' ? { pairs: [] } : { note: '' };
  return { q, key };
}

/** 저장 전 검사. 문제 목록(빈 배열이면 저장 가능). 공개하려면 정답까지 갖춰야 한다. */
export function validate(ws, key, { forPublish = false } = {}) {
  const errs = [];
  const title = String(ws.title || '').trim();
  if (!title) errs.push('제목을 적어 주세요.');
  if (title.length > LIMITS.title) errs.push(`제목은 ${LIMITS.title}자까지입니다.`);
  if (String(ws.intro || '').length > LIMITS.intro) errs.push(`안내문은 ${LIMITS.intro}자까지입니다.`);
  const qs = ws.questions || [];
  if (qs.length > LIMITS.questions) errs.push(`문항은 ${LIMITS.questions}개까지입니다.`);
  if ((ws.files || []).length > LIMITS.files) errs.push(`자료 파일은 ${LIMITS.files}개까지입니다.`);
  if (forPublish && !qs.length) errs.push('문항을 하나 이상 넣어 주세요.');
  // 문제는 자료 파일에 있다(문제 글 칸은 없다). 예전에 문제 글을 적어 둔 학습지만 파일 없이 공개할 수 있다.
  if (forPublish && qs.length && !(ws.files || []).length && !qs.some((q) => scored(q) && String(q.prompt || '').trim())) errs.push('문제가 담긴 자료 파일을 올려 주세요.');
  const labels = numberLabels(qs);
  qs.forEach((q) => {
    const n = `${labels[q.id]}번`;
    if (q.type === 'group') {
      return;
    }
    const p = Number(q.points);
    if (!(p >= 0 && p <= 100)) errs.push(`${n}: 배점은 0~100점입니다.`);
    if (!forPublish) return;
    const k = key?.[q.id] || {};
    if (q.type === 'choice') {
      // 보기 글은 없어도 된다(①~⑤ 번호만). 개수만 본다.
      if ((q.choices || []).length < LIMITS.choicesMin) errs.push(`${n}: 보기를 ${LIMITS.choicesMin}개 이상 두어 주세요.`);
      if (!(k.answer || []).length) errs.push(`${n}: 정답 보기를 골라 주세요.`);
    }
    if (q.type === 'short' && !String(k.answer || '').trim()) errs.push(`${n}: 정답을 적어 주세요.`);
    if (q.type === 'match') {
      const L = (q.left || []).filter((c) => String(c).trim()).length;
      const R = (q.right || []).filter((c) => String(c).trim()).length;
      if (L < MATCH.min || R < MATCH.min) errs.push(`${n}: 왼쪽·오른쪽 항목을 ${MATCH.min}개 이상 적어 주세요.`);
      if (!(k.pairs || []).length) errs.push(`${n}: 정답 짝을 골라 주세요.`);
    }
  });
  return errs;
}

/** 보기 정리 (저장 직전). 보기 글을 하나도 안 쓰면 그대로 둔다(시험지의 ①~⑤ 번호만 쓰는 보기). 정답은 있는 보기 번호만.
 *  글을 쓴 보기가 있으면 맨 끝의 빈 보기는 뺀다(기본 5개 가운데 4개만 썼을 때 학생에게 빈 ⑤가 보이지 않게). 정답으로 고른 보기와 최소 개수는 지킨다.
 *  글 없는 보기가 하나라도 있으면 섞지 않는다(시험지의 ①~⑤와 순서가 달라지므로). */
export function compactChoices(q, k) {
  if (q.type !== 'choice') return { q, k };
  const choices = (q.choices || []).map((c) => String(c ?? '').trim());
  const answer = [...new Set((k?.answer || []).filter((a) => Number.isInteger(a) && a >= 0 && a < choices.length))].sort((a, b) => a - b);
  if (choices.some(Boolean)) while (choices.length > LIMITS.choicesMin && !choices.at(-1) && !answer.includes(choices.length - 1)) choices.pop();
  return {
    q: { ...q, choices, multi: answer.length > 1, shuffle: !!q.shuffle && choices.every(Boolean) },
    k: { ...k, answer },
  };
}

/** 학생 화면 보기 번호 ①②… */
export const CHOICE_MARKS = '①②③④⑤⑥⑦⑧';

/** 선 잇기: 빈 항목을 빼고 정답 짝 번호를 맞춰 정리 (저장 직전) */
export function compactMatch(q, k) {
  if (q.type !== 'match') return { q, k };
  const keep = (list) => { const idx = []; (list || []).forEach((c, i) => { if (String(c).trim()) idx.push(i); }); return idx; };
  const li = keep(q.left);
  const ri = keep(q.right);
  const lm = new Map(li.map((o, n) => [o, n]));
  const rm = new Map(ri.map((o, n) => [o, n]));
  const pairs = fromPairs(toPairs(k?.pairs).filter(([l, r]) => lm.has(l) && rm.has(r)).map(([l, r]) => [lm.get(l), rm.get(r)]).sort((a, b) => a[0] - b[0]));
  return {
    q: { ...q, left: li.map((i) => String(q.left[i]).trim()), right: ri.map((i) => String(q.right[i]).trim()) },
    k: { pairs },
  };
}

/** 같은 학생에게는 늘 같은 순서로 섞는다(seed = sid + 문항 ID). 돌려줌: 원래 보기 번호 배열 */
export function shuffledOrder(n, seed) {
  let h = 2166136261;
  for (const ch of String(seed)) { h ^= ch.codePointAt(0); h = Math.imul(h, 16777619) >>> 0; }
  const rand = () => { h ^= h << 13; h >>>= 0; h ^= h >>> 17; h ^= h << 5; h >>>= 0; return h / 4294967296; };
  const order = Array.from({ length: n }, (_, i) => i);
  for (let i = n - 1; i > 0; i--) {
    const j = Math.floor(rand() * (i + 1));
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
}

const toDate = (t) => (t == null ? null : typeof t.toDate === 'function' ? t.toDate() : t instanceof Date ? t : new Date(t));

/** 학생이 답을 쓸 수 있는가 (규칙의 worksheetOpen과 같은 조건) */
export function isOpen(ws, now = new Date()) {
  const due = toDate(ws.dueAt);
  return ws.published === true && ws.closed !== true && (!due || now < due);
}

/** 교사 목록 상태 */
export function wsState(ws, now = new Date()) {
  if (!ws.published) return '작성 중';
  return isOpen(ws, now) ? '공개' : '마감';
}

/** '12/24(목) 15:00까지' */
export function dueLabel(dueAt) {
  const d = toDate(dueAt);
  if (!d) return '';
  const w = '일월화수목금토'[d.getDay()];
  return `${d.getMonth() + 1}/${d.getDate()}(${w}) ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}까지`;
}

/** <input type="datetime-local"> 값 ↔ Date */
export function toLocalInput(dueAt) {
  const d = toDate(dueAt);
  if (!d) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
export const fromLocalInput = (v) => (v ? new Date(v) : null);

/** 학생 목록 상태: 안 함 · 작성 중 · 제출함 · 돌려받음 · 마감 */
export function studentState(ws, sub, result, now = new Date()) {
  if (result?.released) return '돌려받음';
  if (sub?.status === 'submitted' || sub?.status === 'locked') return '제출함';
  if (!isOpen(ws, now)) return '마감';
  return sub ? '작성 중' : '안 함';
}

/** 답이 비었는가: 배열(객관식·선 잇기)은 길이 0, 펜 답안은 획이 없을 때, 글은 공백뿐일 때 */
export function isEmptyAnswer(a) {
  if (Array.isArray(a)) return a.length === 0;
  if (a && typeof a === 'object') return !a.pen;
  return !String(a ?? '').trim();
}

/** 비어 있는 문항 번호('1', '2-(1)' …) */
export function emptyNumbers(questions, answers) {
  const labels = numberLabels(questions);
  return (questions || []).filter((q) => scored(q) && isEmptyAnswer(answers?.[q.id])).map((q) => labels[q.id]);
}

/** 올릴 수 있는 파일 종류. 'pdf' | 'hwp' | 'hwpx' | null */
export function fileKind(name) {
  const m = /\.([a-z0-9]+)$/i.exec(String(name || ''));
  const ext = m ? m[1].toLowerCase() : '';
  return ['pdf', 'hwp', 'hwpx'].includes(ext) ? ext : null;
}

/** '문서.hwp' → '문서.pdf' */
export const pdfName = (name) => String(name || '자료').replace(/\.(hwpx?|pdf)$/i, '') + '.pdf';

/** Drive 미리보기 주소 (학생은 Google 계정 없이 봄) */
export const previewUrl = (driveId) => `https://drive.google.com/file/d/${encodeURIComponent(driveId)}/preview`;
