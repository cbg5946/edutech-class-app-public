// 단원평가(18단계, STAGE18.md) 순수 함수: 문항 검사, 채점, 성취수준, 이원목적분류표, 학급 분석.
// 화면·Firestore와 무관해서 tests/assessment.test.mjs에서 바로 시험한다.
import { joinLine, joinLines } from '../../core/runjoin.js';
import { homeActOf } from './homeact/index.js';

export const LIMITS = {
  title: 60, prompt: 500, choice: 120, choicesMin: 2, choicesMax: 6, fb: 200, note: 200,
  explain: 300, explainT: 500, unit: 40, itemUnit: 50, publisher: 10, book: 20, element: 60, subject: 10, items: 50, points: 20,
  passage: 3000, passageTitle: 60, pgroup: 40, lesson: 80, page: 12,
  misName: 80, misDesc: 300, misTypical: 200, misRemedy: 300, misCode: 10, misLesson: 160, critCode: 20, critText: 200,
};

// 선택지 판정(PRD 루브릭). mis = 오개념, slip = 실수·추측
export const VERDICTS = { correct: '정답', partial: '부분 이해', mis: '오개념', slip: '실수·추측' };
export const COG = { know: '지식·이해', apply: '적용', reason: '추론·문제해결' };
// 난이도 5수준(기초·하·중·상·최상). 정렬 순서도 이 순서
export const DIFF = { basic: '기초', low: '하', mid: '중', high: '상', top: '최상' };
export const READ = { low: '낮음', mid: '보통', high: '높음' };
export const USE = { main: '본평가', remedial: '보충', enrich: '심화' };
export const STATUS = { draft: '초안', approved: '검수 완료', archived: '보관' };
export const SOURCE = { teacher: '직접 작성', ai: 'AI 생성' };
export const CHOICE_MARKS = '①②③④⑤⑥';

// 기본 구성(PRD "단원평가 기본 구성"). 시험마다 교사가 바꿀 수 있다.
export const DEFAULTS = {
  count: 10, minutes: 30, reach: 80, support: 50, minPerCriterion: 2, recPerCriterion: 3,
  diff: { basic: 10, low: 20, mid: 40, high: 20, top: 10 },
  cog: { know: 40, apply: 40, reason: 20 },
};

// 성취수준 3단계. 교사 화면 이름과 학생 화면 이름을 따로 둔다(학생에게 낙인이 되는 말을 피함).
export const LEVELS = {
  reach: { t: '도달', s: '잘하고 있어요' },
  support: { t: '보완 필요', s: '조금 더 연습해요' },
  focus: { t: '집중 지원', s: '함께 다시 살펴봐요' },
};

/** 성취기준 코드 비교용: 대괄호·공백을 빼고 비교 ([4수01-10] = 4수01-10) */
export const normCode = (c) => String(c || '').replace(/[[\]\s]/g, '');
export const showCode = (c) => (normCode(c) ? `[${normCode(c)}]` : '');

/** 판정별 기본 점수: 정답 = 배점, 부분 이해 = 배점의 절반(내림, 최소 1), 나머지 0 */
export function defaultScore(verdict, points) {
  if (verdict === 'correct') return points;
  if (verdict === 'partial') return Math.max(1, Math.floor(points / 2));
  return 0;
}

export function newChoice(verdict = 'slip', points = 2) {
  return { text: '', verdict, score: defaultScore(verdict, points), mid: null, fb: '', note: '' };
}

export function newItem(base = {}) {
  return {
    subject: '수학', grade: 3, semester: null, unit: '', publisher: '', book: '', lesson: '', page: '', cid: '', cid2: [], element: '',
    cog: 'apply', diff: 'mid', read: 'low', points: 2, prompt: '', explain: '', explainT: '',
    choices: [newChoice('correct'), newChoice('mis'), newChoice('slip'), newChoice('slip')],
    source: 'teacher', status: 'draft', version: 1, use: 'main', curriculum: '2022', ...base,
  };
}

// ---------- 그림(SVG) ----------
// 그림은 SVG 글로 문서에 저장하고, 화면에는 <img src="data:…">로만 보여 준다(이미지로 그리면 스크립트·바깥 주소가 동작하지 않음).
// 그래도 저장 전에 위험한 내용은 거절한다(두 겹). 대체 글(alt)은 필수(화면 읽기 프로그램·그림이 안 뜰 때).
export const FIG = { svg: 20000, alt: 200, caption: 100, perItem: 60000, examChars: 800000 };
const SVG_BAD = [
  [/<script/i, '스크립트(<script>)'],
  [/<foreignObject/i, 'foreignObject'],
  [/<(image|iframe|embed|object|a|audio|video|animate|set|animateTransform|animateMotion|feImage)[\s>/]/i, '외부 내용·움직임 태그(image·a·animate 등)'],
  [/\son[a-z]+\s*=/i, '이벤트 속성(onclick 등)'],
  [/javascript:|data:/i, 'javascript:·data: 주소'],
  [/<!(DOCTYPE|ENTITY)/i, 'DOCTYPE·ENTITY'],
  [/href\s*=\s*(?!["']?\s*#)/i, '바깥 링크(href는 #id만)'],
  [/url\(\s*(?!['"]?\s*#)/i, '바깥 주소(url()은 #id만)'],
  [/@import/i, '@import'],
];
/** 그림 정리: 앞의 <?xml?>·주석을 빼고, img로 그릴 수 있게 xmlns를 넣는다 */
export function cleanSvg(svg) {
  let s = String(svg || '').trim().replace(/^<\?xml[^>]*\?>\s*/i, '').replace(/<!--[\s\S]*?-->/g, '').trim();
  if (/^<svg\b/i.test(s) && !/^<svg\b[^>]*\sxmlns\s*=/i.test(s)) s = s.replace(/^<svg\b/i, '<svg xmlns="http://www.w3.org/2000/svg"');
  return s;
}
/** 그림 하나 검사. f = { svg, alt, caption? }. 반환: 오류 글 목록 */
export function checkFigure(f, { caption = true } = {}) {
  const errors = [];
  if (!f || typeof f !== 'object') return ['그림은 { "svg": "…", "alt": "…" } 형식이어야 합니다.'];
  const svg = String(f.svg || '');
  if (!/^<svg\b[\s\S]*<\/svg>$/i.test(svg)) errors.push('svg는 <svg …>로 시작해 </svg>로 끝나야 합니다.');
  if (svg.length > FIG.svg) errors.push(`svg는 ${FIG.svg}자까지입니다(지금 ${svg.length}자).`);
  for (const [re, name] of SVG_BAD) if (re.test(svg)) errors.push(`svg에 쓸 수 없는 내용이 있습니다: ${name}`);
  const alt = String(f.alt || '').trim();
  if (!alt) errors.push('그림의 대체 글(alt)이 비었습니다(그림을 말로 설명).');
  if (alt.length > FIG.alt) errors.push(`alt는 ${FIG.alt}자까지입니다.`);
  if (caption && String(f.caption || '').length > FIG.caption) errors.push(`caption은 ${FIG.caption}자까지입니다.`);
  return errors;
}
export const svgDataUrl = (svg) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
/** 문항 하나에 든 그림 글자 수(문서 크기 상한 확인용) */
export const figChars = (it) => [it.figure, it.passageFigure, ...(it.choices || []).map((c) => c.fig)].reduce((n, f) => n + (f?.svg?.length || 0), 0);
/** 선택지를 글로 나타낼 때(분석 표 등): 글이 없으면 그림 설명 */
export const choiceLabel = (c) => String(c?.text || '').trim() || (c?.fig?.alt ? `[그림] ${c.fig.alt}` : '');

/**
 * 승인 전 검사. { errors: 승인을 막는 문제, warnings: 알리기만 하는 것 }
 * 정답 1개, 오개념 판정에는 오개념 연결, 점수는 판정에 맞게(정답=배점, 부분 0~배점 사이, 오개념·실수 0).
 */
export function checkItem(it) {
  const errors = [];
  const warnings = [];
  if (!it.cid) errors.push('주 성취기준을 고르세요.');
  if (!String(it.prompt || '').trim()) errors.push('문제를 적으세요.');
  if (String(it.passage || '').length > LIMITS.passage) errors.push(`지문·자료는 ${LIMITS.passage}자까지입니다.`);
  if (it.figure) for (const e of checkFigure(it.figure)) errors.push(`문제 그림: ${e}`);
  if (it.passageFigure) for (const e of checkFigure(it.passageFigure)) errors.push(`지문 그림: ${e}`);
  if (figChars(it) > FIG.perItem) errors.push(`한 문항의 그림은 모두 합쳐 ${FIG.perItem}자까지입니다(지금 ${figChars(it)}자).`);
  const P = Number(it.points);
  if (!Number.isInteger(P) || P < 1 || P > LIMITS.points) errors.push(`배점은 1~${LIMITS.points} 사이 정수입니다.`);
  const ch = it.choices || [];
  if (ch.length < LIMITS.choicesMin || ch.length > LIMITS.choicesMax) errors.push(`선택지는 ${LIMITS.choicesMin}~${LIMITS.choicesMax}개입니다.`);
  const correct = ch.filter((c) => c.verdict === 'correct').length;
  if (correct !== 1) errors.push('정답 선택지는 정확히 1개여야 합니다.');
  const seen = new Set();
  ch.forEach((c, i) => {
    const n = CHOICE_MARKS[i] || i + 1;
    const t = String(c.text || '').trim();
    if (c.fig) for (const e of checkFigure(c.fig, { caption: false })) errors.push(`${n} 선택지 그림: ${e}`);
    if (!t && !c.fig) errors.push(`${n} 선택지 글이 비었습니다.`);
    else if (t && seen.has(t)) errors.push(`${n} 선택지가 다른 선택지와 같습니다.`);
    if (t) seen.add(t);
    if (!VERDICTS[c.verdict]) errors.push(`${n} 판정을 고르세요.`);
    if (c.verdict === 'mis' && !c.mid) errors.push(`${n} 오개념 판정에는 오개념 사전 항목을 연결하세요.`);
    const s = Number(c.score);
    if (!Number.isInteger(s) || s < 0) errors.push(`${n} 점수가 잘못되었습니다.`);
    else if (c.verdict === 'correct' && s !== P) errors.push(`${n} 정답 점수는 배점(${P})과 같아야 합니다.`);
    else if (c.verdict === 'partial' && !(s > 0 && s < P)) errors.push(`${n} 부분 이해 점수는 0보다 크고 배점보다 작아야 합니다.`);
    else if ((c.verdict === 'mis' || c.verdict === 'slip') && s !== 0) errors.push(`${n} 오개념·실수 점수는 0입니다.`);
    if (c.verdict !== 'correct' && !String(c.fb || '').trim()) warnings.push(`${n} 학생용 피드백이 비었습니다(이 선택지를 고른 학생에게 보일 말).`);
  });
  if (ch.length && !ch.some((c) => c.verdict === 'mis')) warnings.push('오개념 선택지가 없습니다. 진단할 수 있는 오답이 있으면 좋습니다.');
  if (!String(it.explain || '').trim()) warnings.push('학생용 해설이 비었습니다.');
  return { errors, warnings };
}

// ---------- 중복 감지 ----------
const norm = (s) => String(s || '').replace(/\s+/g, '').toLowerCase();
function grams(s) {
  const t = norm(s);
  const out = new Set();
  for (let i = 0; i < t.length - 1; i += 1) out.add(t.slice(i, i + 2));
  if (t.length === 1) out.add(t);
  return out;
}
/** 두 글의 비슷한 정도 0~1 (두 글자 묶음 겹침 비율) */
export function similarity(a, b) {
  const A = grams(a);
  const B = grams(b);
  if (!A.size || !B.size) return 0;
  let inter = 0;
  for (const g of A) if (B.has(g)) inter += 1;
  return inter / (A.size + B.size - inter);
}
const itemText = (it) => `${it.prompt || ''} ${(it.choices || []).map((c) => c.text).join(' ')}`;   // 지문은 빼고 비교(같은 지문의 다른 문항이 비슷하다고 나오지 않게)
/** 문항 은행에서 비슷한 문항(기본 0.8 이상) */
export function similarItems(item, bank, threshold = 0.8) {
  const me = itemText(item);
  return bank.filter((b) => b.id !== item.id && b.status !== 'archived')
    .map((b) => ({ item: b, sim: similarity(me, itemText(b)) }))
    .filter((x) => x.sim >= threshold)
    .sort((a, b) => b.sim - a.sim);
}

// ---------- 성취수준 ----------
/** 득점률(0~100) → 'reach' | 'support' | 'focus' */
export function levelOf(rate, levels = {}) {
  const reach = levels.reach ?? DEFAULTS.reach;
  const support = levels.support ?? DEFAULTS.support;
  if (rate >= reach) return 'reach';
  if (rate >= support) return 'support';
  return 'focus';
}

/**
 * 학생 한 명 채점.
 * exam: { items: [{id}], levels }, key: { items: {iid: 문항 전체(루브릭 포함)} }, answers: {iid: 선택지 번호}
 * 반환: { score, max, perItem{iid:{choice,verdict,score,max,mid}}, perCriterion{cid:{got,max,rate,n,level,ref,check}}, patterns{mid:문항 수}, check }
 * - 문항이 minPerCriterion(2)개 미만인 성취기준은 ref: true, level: null("참고용", 단정하지 않음)
 * - 읽기 부담이 높은 문항의 오개념 선택은 오개념 패턴에 세지 않는다(독해 때문일 수 있음). 점수는 루브릭대로.
 * - 같은 오개념을 2문항 이상에서 고르면 patterns[mid] ≥ 2 → 그 문항들의 성취기준에 check(확인 필요)
 */
export function gradeAttempt(exam, key, answers = {}) {
  const perItem = {};
  const perCriterion = {};
  const patterns = {};
  const misItems = {};   // mid → [cid]
  let score = 0;
  let max = 0;
  for (const { id } of exam.items || []) {
    const it = key.items?.[id];
    if (!it) continue;
    const P = Number(it.points) || 0;
    const a = answers[id];
    const c = Number.isInteger(a) ? it.choices?.[a] : null;
    const r = c
      ? { choice: a, verdict: c.verdict, score: Number(c.score) || 0, max: P, mid: c.mid || null }
      : { choice: null, verdict: 'blank', score: 0, max: P, mid: null };
    perItem[id] = r;
    score += r.score;
    max += P;
    const pc = (perCriterion[it.cid] ||= { got: 0, max: 0, n: 0 });
    pc.got += r.score;
    pc.max += P;
    pc.n += 1;
    if (r.verdict !== 'blank') pc.answered = (pc.answered || 0) + 1;
    if (r.verdict === 'mis' && r.mid && it.read !== 'high') {
      patterns[r.mid] = (patterns[r.mid] || 0) + 1;
      (misItems[r.mid] ||= []).push(it.cid);
    }
  }
  const min = exam.minPerCriterion ?? DEFAULTS.minPerCriterion;
  for (const pc of Object.values(perCriterion)) {
    pc.rate = pc.max ? Math.round((pc.got / pc.max) * 1000) / 10 : 0;
    pc.answered ||= 0;
    pc.blank = pc.n - pc.answered;   // 안 푼 문항 수
    pc.ref = pc.answered < min;   // 푼 문항이 적으면 수준을 정하지 않는다(총점은 안 푼 문항을 0점으로 센다)
    pc.level = pc.ref ? null : levelOf(pc.rate, exam.levels);
    pc.check = [];
  }
  for (const [mid, n] of Object.entries(patterns)) {
    if (n < 2) continue;
    for (const cid of new Set(misItems[mid])) perCriterion[cid]?.check.push(mid);
  }
  const check = Object.values(perCriterion).some((p) => p.check.length > 0);
  return { score, max, perItem, perCriterion, patterns, check };
}

// ---------- 다시 풀기(제출한 학생에게 고른 문항만, 학생마다 다른 문항 가능) ----------
/**
 * 응시 기록의 다시 풀기 정보: { ids, status: 'open'|'submitted', answers, log, hist } 또는 null(없음).
 * ids·answers·log는 가장 최근에 보낸 묶음, hist는 그 전에 이미 제출한 묶음들([{ids, answers}], 오래된 것부터)
 */
export function redoOf(attempt) {
  const r = attempt?.redo;
  if (!r || !Array.isArray(r.ids) || !r.ids.length) return null;
  return { ids: r.ids, status: r.status === 'submitted' ? 'submitted' : 'open', answers: r.answers || {}, log: r.log || {}, hist: Array.isArray(r.hist) ? r.hist : [] };
}
/** 제출을 마친 묶음 전부: 이전 묶음 + (제출했다면) 최근 묶음 */
const doneRounds = (r) => [...r.hist, ...(r.status === 'submitted' ? [{ ids: r.ids, answers: r.answers }] : [])];
const ptsOf = (key, id, a) => { const c = Number.isInteger(a) ? key.items?.[id]?.choices?.[a] : null; return c ? Number(c.score) || 0 : 0; };
/** 문항 id의 다시 푼 답 중 점수가 가장 높은 것(없으면 null). 같으면 먼저 푼 것 */
function bestRedo(key, rounds, id) {
  let best = null;
  for (const rd of rounds) {
    if (!rd.ids?.includes(id)) continue;
    const a = rd.answers?.[id];
    if (!Number.isInteger(a)) continue;
    if (best == null || ptsOf(key, id, a) > ptsOf(key, id, best)) best = a;
  }
  return best;
}
/**
 * 채점에 쓰는 답: 처음 답에, 다시 풀기를 제출한 문항은 처음과 다시 푼 점수 중 높은 쪽의 답을 쓴다(같으면 처음 답, 빈칸으로 제출해도 처음 답).
 * 여러 번 다시 푼 문항은 그중 가장 높은 점수. 그래서 점수·성취수준·오개념 분석이 모두 채택된 답 기준이 되고, 다시 풀어서 점수가 내려가는 일이 없다.
 * 처음 답은 기록에 그대로 남는다. key가 없으면(점수를 알 수 없으면) 처음 답을 쓴다.
 */
export function effectiveAnswers(attempt, key) {
  const r = redoOf(attempt);
  const base = { ...(attempt?.answers || {}) };
  if (!r || !key?.items) return base;
  const rounds = doneRounds(r);
  for (const id of new Set(rounds.flatMap((x) => x.ids || []))) {
    const re = bestRedo(key, rounds, id);
    if (re != null && ptsOf(key, id, re) > ptsOf(key, id, base[id])) base[id] = re;
  }
  return base;
}
/**
 * 다시 풀기를 보낼 때 응시 기록에 넣을 값. ids는 시험 문항 순서대로, 시험에 없는 문항은 뺀다.
 * 이미 제출한 이전 묶음은 hist로 넘겨 결과를 남긴다. 아직 풀고 있는 묶음이 있으면 null(다시 보내지 못한다)
 */
export function newRedo(exam, ids, attempt = null) {
  const want = new Set(ids);
  const prev = redoOf(attempt);
  if (prev?.status === 'open') return null;
  const list = (exam.items || []).map((x) => x.id).filter((id) => want.has(id));
  return { ids: list, status: 'open', answers: {}, log: {}, hist: prev ? doneRounds(prev) : [] };
}
/** 풀고 있는 다시 풀기를 취소한 기록: 이전에 제출한 묶음이 있으면 그 마지막을 되살리고, 없으면 null */
export function cancelledRedo(attempt) {
  const r = redoOf(attempt);
  if (!r || r.status !== 'open') return attempt?.redo ?? null;
  if (!r.hist.length) return null;
  const last = r.hist[r.hist.length - 1];
  return { ids: last.ids, status: 'submitted', answers: last.answers || {}, log: {}, hist: r.hist.slice(0, -1) };
}
/** 풀고 있는 다시 풀기에 들어 있는 문항 id 집합(교사가 같은 칸을 또 보내지 않게 표시) */
export function pendingRedoIds(attempt) {
  const r = redoOf(attempt);
  return new Set(r?.status === 'open' ? r.ids : []);
}
/**
 * 교사용 다시 풀기 비교: 원래 답과 다시 푼 답을 나란히(원래 답·점수는 기록으로 남는다).
 * 반환 { rows: [{id, before, after|null, max, adopted}], status, before, after, final, max }
 * before=처음 점수 합, after=다시 푼 문항의 다시 푼 점수 합(없으면 null), final=문항마다 높은 쪽을 쓴 합(다시 푼 것이 없으면 null)
 */
export function redoSummary(exam, key, attempt) {
  const r = redoOf(attempt);
  if (!r) return null;
  const one = (id, a) => {
    const it = key.items?.[id];
    const c = Number.isInteger(a) ? it?.choices?.[a] : null;
    return c ? { choice: a, score: Number(c.score) || 0, verdict: c.verdict } : { choice: null, score: 0, verdict: 'blank' };
  };
  const rounds = doneRounds(r);
  const ids = [...new Set([...r.hist.flatMap((x) => x.ids || []), ...r.ids])];
  const rows = ids.filter((id) => key.items?.[id] && (exam.items || []).some((x) => x.id === id)).map((id) => {
    const before = one(id, attempt.answers?.[id]);
    const got = rounds.some((rd) => rd.ids?.includes(id));
    const after = got ? one(id, bestRedo(key, rounds, id)) : null;
    return { id, before, after, max: Number(key.items[id].points) || 0, adopted: after && after.score > before.score ? 'after' : 'before' };
  });
  const sum = (f) => rows.reduce((t, x) => t + (f(x) || 0), 0);
  const any = rows.some((x) => x.after);
  return { rows, status: r.status, before: sum((x) => x.before.score), after: any ? sum((x) => x.after?.score) : null, final: any ? sum((x) => (x.adopted === 'after' ? x.after.score : x.before.score)) : null, max: sum((x) => x.max) };
}

// ---------- 이원목적분류표·구성 검사 ----------
/** 요청문에서 정한 비율(diff[5], cog[3], 합 100)을 {diff:{basic…}, cog:{know…}}로. 합이 100이 아니거나 형식이 틀리면 null(기본값 사용) */
export function targetDist(t) {
  const ok = (a, n) => Array.isArray(a) && a.length === n && a.every((v) => Number.isFinite(Number(v)) && Number(v) >= 0) && a.reduce((x, v) => x + Number(v), 0) === 100;
  if (!t || !ok(t.diff, 5) || !ok(t.cog, 3)) return null;
  return { diff: Object.fromEntries(['basic', 'low', 'mid', 'high', 'top'].map((k, i) => [k, Number(t.diff[i])])), cog: Object.fromEntries(['know', 'apply', 'reason'].map((k, i) => [k, Number(t.cog[i])])) };
}
/**
 * items: 시험에 넣은 문항 전체(cid, cog, diff, choices…), misList: 오개념 사전([{id, code, ccode, name}]), criteria: {cid:{code}}
 * 반환: { rows: [{cid, know, apply, reason, total}], diff{basic,low,mid,high,top}, cog{...}, total, warnings: [] }
 */
export function blueprint(items, { misList = [], criteria = {}, minPer = DEFAULTS.minPerCriterion, recPer = DEFAULTS.recPerCriterion, target = null } = {}) {
  const rows = new Map();
  const diff = Object.fromEntries(Object.keys(DIFF).map((k) => [k, 0]));
  const cog = { know: 0, apply: 0, reason: 0 };
  for (const it of items) {
    const r = rows.get(it.cid) || { cid: it.cid, know: 0, apply: 0, reason: 0, total: 0 };
    if (r[it.cog] != null) r[it.cog] += 1;
    r.total += 1;
    rows.set(it.cid, r);
    if (diff[it.diff] != null) diff[it.diff] += 1;
    if (cog[it.cog] != null) cog[it.cog] += 1;
  }
  const total = items.length;
  const warnings = [];
  const label = (cid) => showCode(criteria[cid]?.code) || '(성취기준 없음)';
  for (const r of rows.values()) {
    if (r.total < minPer) warnings.push(`${label(r.cid)} 문항이 ${r.total}개라 성취수준을 판정하지 않고 "참고용"으로 표시됩니다(최소 ${minPer}개, 권장 ${recPer}개).`);
  }
  // 오개념 범위: 시험의 성취기준에 속한 오개념이 오답 선택지에 한 번도 안 나오면 경고
  const codes = new Set([...rows.keys()].map((cid) => normCode(criteria[cid]?.code)).filter(Boolean));
  const used = new Set(items.flatMap((it) => (it.choices || []).map((c) => c.mid).filter(Boolean)));
  const missing = misList.filter((m) => codes.has(normCode(m.ccode)) && !used.has(m.id));
  if (missing.length) warnings.push(`이 시험으로 진단할 수 없는 오개념 ${missing.length}개: ${missing.map((m) => `${m.code} ${m.name}`).join(', ')}`);
  const pct = (n) => (total ? Math.round((n / total) * 100) : 0);
  // 비교 기준 분포와 15%p 넘게 차이 나면 알림(5문항 이상일 때만). target: 교사가 요청문에서 정한 비율({diff, cog}, 합 100), 없으면 기본값
  const off = (name, names, got, want, who) => {
    if (!Object.entries(want).some(([k, v]) => Math.abs(pct(got[k]) - v) > 15)) return;
    warnings.push(`${name} 분포가 ${who}과 많이 다릅니다(${who} ${Object.entries(want).map(([k, v]) => `${names[k]} ${v}%`).join(' · ')}).`);
  };
  if (total >= 5) {
    const t = targetDist(target);
    off('난이도', DIFF, diff, t?.diff || DEFAULTS.diff, t ? '정한 비율' : '기본값');
    off('인지 수준', COG, cog, t?.cog || DEFAULTS.cog, t ? '정한 비율' : '기본값');
  }
  return { rows: [...rows.values()], diff, cog, total, pct, warnings };
}

// ---------- 학급 분석 ----------
const median = (xs) => {
  const s = [...xs].sort((a, b) => a - b);
  if (!s.length) return 0;
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

/**
 * 학급 분석(교사 화면). 순위·학생 비교는 만들지 않는다.
 * graded: [{sid, res: gradeAttempt 결과, log: {iid:{ms,ch}}}] (제출한 학생만)
 * 반환: { items: [{id, n, p, dist[], disc, avgMs, avgCh, warnings[]}], criteria: {cid:{reach,support,focus,ref,n}}, misTop: [{mid, students[], items[]}], warnings: 문항 경고 수 }
 * 변별도(disc)는 상위 27%와 하위 27%의 정답률 차이로, 참고값이다(소규모 학급에서는 불안정).
 */
export function analyze(exam, key, graded) {
  const ids = (exam.items || []).map((x) => x.id).filter((id) => key.items?.[id]);
  const n = graded.length;
  const sorted = [...graded].sort((a, b) => b.res.score - a.res.score);
  const k = Math.max(1, Math.round(n * 0.27));
  const upper = sorted.slice(0, k);
  const lower = sorted.slice(-k);
  const pOf = (group, id) => (group.length ? group.filter((g) => g.res.perItem[id]?.verdict === 'correct').length / group.length : 0);
  const items = ids.map((id) => {
    const it = key.items[id];
    const dist = (it.choices || []).map(() => 0);
    let blank = 0;
    let ms = 0; let msN = 0; let ch = 0;
    for (const g of graded) {
      const r = g.res.perItem[id];
      if (r?.choice == null) blank += 1; else dist[r.choice] += 1;
      const l = g.log?.[id];
      if (l?.ms) { ms += l.ms; msN += 1; }
      ch += l?.ch || 0;
    }
    const p = n ? pOf(graded, id) : 0;
    return { id, n, p, dist, blank, disc: n >= 4 ? pOf(upper, id) - pOf(lower, id) : null, avgMs: msN ? ms / msN : 0, avgCh: n ? ch / n : 0, warnings: [] };
  });
  // 문항 품질 경고 5종(PRD) + 답을 자주 바꾼 문항
  const medMs = median(items.map((x) => x.avgMs).filter(Boolean));
  for (const x of items) {
    const it = key.items[x.id];
    if (n >= 5 && (x.p >= 0.95 || x.p <= 0.2)) x.warnings.push(x.p >= 0.95 ? '정답률이 매우 높음' : '정답률이 매우 낮음');
    if (n >= 5) {
      const none = (it.choices || []).map((c, i) => (c.verdict !== 'correct' && x.dist[i] === 0 ? CHOICE_MARKS[i] : null)).filter(Boolean);
      if (none.length) x.warnings.push(`아무도 고르지 않은 오답 ${none.join('')}`);
    }
    if (x.disc != null && x.disc < 0) x.warnings.push('상위 학생이 오답을 더 많이 고름');
    if (it.read === 'high' && n >= 5 && x.p < 0.5) x.warnings.push('읽기 부담이 높고 정답률이 낮음(독해 때문일 수 있음)');
    if (medMs && x.avgMs > medMs * 2 && x.avgMs > 60000) x.warnings.push('풀이 시간이 김');
    if (x.avgCh >= 2) x.warnings.push('답을 자주 바꿈');
  }
  // 성취기준별 수준 분포
  const criteria = {};
  for (const g of graded) {
    for (const [cid, pc] of Object.entries(g.res.perCriterion)) {
      const c = (criteria[cid] ||= { reach: 0, support: 0, focus: 0, ref: 0, n: 0, check: 0 });
      c.n += 1;
      if (pc.ref) c.ref += 1; else c[pc.level] += 1;
      if (pc.check.length) c.check += 1;
    }
  }
  // 반복 오개념: 고른 학생 수 많은 순. 같은 오개념 학생 묶음 = 소집단 제안
  const mis = {};
  for (const g of graded) {
    for (const [id, r] of Object.entries(g.res.perItem)) {
      if (r.verdict !== 'mis' || !r.mid || key.items[id]?.read === 'high') continue;
      const m = (mis[r.mid] ||= { mid: r.mid, students: new Map(), items: new Set() });
      m.students.set(g.sid, (m.students.get(g.sid) || 0) + 1);
      m.items.add(id);
    }
  }
  const misTop = Object.values(mis)
    .map((m) => ({ mid: m.mid, students: [...m.students.keys()], repeat: [...m.students].filter(([, c]) => c >= 2).map(([s]) => s), items: [...m.items] }))
    .sort((a, b) => b.students.length - a.students.length || b.repeat.length - a.repeat.length);
  return { items, criteria, misTop, n };
}

// ---------- 결과 표(CSV) ----------
/** CSV 행: 번호, 상태, 총점, 성취기준별 득점률·수준, 문항별 고른 선택지·판정. 순위 열은 없다. */
export function resultRows(exam, key, roster, attempts, graded, criteria = {}) {
  const ids = (exam.items || []).map((x) => x.id).filter((id) => key.items?.[id]);
  const cids = [...new Set(ids.map((id) => key.items[id].cid))];
  const labels = ids.map((_, i) => `${i + 1}번`);
  const head = ['번호', '상태', '총점', '만점',
    ...cids.flatMap((c) => [`${showCode(criteria[c]?.code) || c} 득점률`, `${showCode(criteria[c]?.code) || c} 수준`]),
    ...labels.flatMap((l) => [`${l} 선택`, `${l} 판정`])];
  const rows = roster.map((s) => {
    const a = attempts[s.sid];
    const g = graded[s.sid];
    const st = !a ? '안 함' : a.status === 'draft' ? '푸는 중' : '제출';
    if (!g) return [s.number, st, '', '', ...cids.flatMap(() => ['', '']), ...ids.flatMap(() => ['', ''])];
    return [s.number, st, g.score, g.max,
      ...cids.flatMap((c) => {
        const pc = g.perCriterion[c];
        if (!pc) return ['', ''];
        return [pc.rate, pc.ref ? '참고용' : `${LEVELS[pc.level].t}${pc.check.length ? '(확인 필요)' : ''}`];
      }),
      ...ids.flatMap((id) => {
        const r = g.perItem[id];
        return r?.choice == null ? ['', '무응답'] : [CHOICE_MARKS[r.choice] || r.choice + 1, VERDICTS[r.verdict]];
      })];
  });
  return [head, ...rows];
}

// ---------- 시험 상태 ----------
const ms = (t) => (t?.toMillis ? t.toMillis() : t instanceof Date ? t.getTime() : t == null ? null : Number(t));
/** 'draft' 준비 중 | 'wait' 시작 전 | 'open' 응시 중 | 'closed' 마감 | 'released' 결과 공개 */
export function examState(ex, now = Date.now()) {
  if (ex.released) return 'released';
  if (!ex.published) return 'draft';
  if (ex.closed) return 'closed';
  if (ms(ex.endAt) != null && now >= ms(ex.endAt)) return 'closed';
  if (ms(ex.startAt) != null && now < ms(ex.startAt)) return 'wait';
  return 'open';
}
export const EXAM_STATE = { draft: '준비 중', wait: '시작 전', open: '응시 중', closed: '마감', released: '결과 공개' };

/** 응시 대상 학생만(활성). roster: 명단 */
export const audStudents = (ex, roster) => roster.filter((s) => s.active && (!ex.aud || ex.aud.includes('all') || ex.aud.includes(s.sid)));
/** 시험 목록의 단추 하나: 상태에 맞는 다음 할 일. graded: 저장된 채점 결과가 있는지 */
export function examAction(state, graded = false) {
  if (state === 'draft') return { label: '이어 만들기', to: 'edit' };
  if (state === 'wait') return { label: '구성 보기', to: 'edit' };
  if (state === 'open') return { label: '응시 현황', to: 'results' };
  if (state === 'closed') return { label: graded ? '확인하고 공개' : '채점하기', to: 'results' };
  return { label: '결과 보기', to: 'results' };
}
/**
 * 시험이 끝난 뒤 할 일 4단계와 지금 할 일 하나.
 * closed: 응시가 끝났는지, graded: 채점할 답안 수, stale: 저장된 결과가 없거나 지금 채점과 다름, drafts: 안내문이 있는 학생 수, shown: 보호자에게 공개한 학생 수
 * 돌려줌 { steps: [{ key, label, state: 'done'|'now'|'todo' }], now: 'close'|'grade'|'release'|'draft'|'parent'|'' }
 */
export function examSteps({ closed, graded, stale, released, drafts, shown }) {
  const done = { close: closed, grade: closed && graded > 0 && !stale, release: released, parent: graded > 0 && shown >= graded };   // 보호자 공개는 실제로 공개한 학생 수로만 센다
  const labels = { close: '마감', grade: '채점', release: '학생 공개', parent: '보호자 공개' };
  let key = Object.keys(labels).find((k) => !done[k]) || '';
  if (key === 'grade' && !graded) key = '';   // 제출한 답안이 없으면 더 할 일이 없다
  return {
    steps: Object.entries(labels).map(([k, label]) => ({ key: k, label, state: done[k] ? 'done' : k === key ? 'now' : 'todo' })),
    now: key === 'parent' && drafts < graded ? 'draft' : key,
  };
}
/** 접어 둔 시험 설정 한 줄: "30분 · 반 전체 · 공개하면 바로 시작 · 마감 단추로 끝" */
export function settingsLine({ limitMin, startAt, endAt, reach, support, minPer, aud }) {
  const t = (v) => String(v).replace(/^\d{4}-0?(\d+)-0?(\d+)T/, '$1/$2 ');
  const base = Number(reach) === DEFAULTS.reach && Number(support) === DEFAULTS.support && Number(minPer) === DEFAULTS.minPerCriterion;
  return [`${limitMin}분`, aud ? `고른 학생 ${aud}명` : '반 전체', startAt ? `${t(startAt)} 시작` : '공개하면 바로 시작', endAt ? `${t(endAt)} 끝` : '마감 단추로 끝', base ? '' : `도달 ${reach}%·보완 ${support}%`].filter(Boolean).join(' · ');
}

/** 남은 시간(ms). 제한 시간은 표시만 하고 강제로 닫지 않는다. */
export function remainingMs(startedAt, limitMin, now = Date.now()) {
  const s = ms(startedAt);
  if (s == null || !limitMin) return null;
  return s + limitMin * 60000 - now;
}
export function clock(msLeft) {
  const neg = msLeft < 0;
  const t = Math.floor(Math.abs(msLeft) / 1000);
  return `${neg ? '-' : ''}${Math.floor(t / 60)}:${String(t % 60).padStart(2, '0')}`;
}

/** 시험 문서에 넣을 학생용 문항(정답·판정·오개념 없이 문제와 선택지 글만) */
export const publicItem = (id, it) => ({
  id, prompt: it.prompt, choices: (it.choices || []).map((c) => c.text), points: it.points,
  ...(it.passage || it.passageFigure ? { passage: it.passage || '', passageTitle: it.passageTitle || '', pgroup: it.pgroup || '' } : {}),   // 지문·자료(국어·영어 지문, 표·그림 설명)
  ...(it.passageFigure ? { passageFigure: it.passageFigure } : {}),
  ...(it.figure ? { figure: it.figure } : {}),
  ...((it.choices || []).some((c) => c.fig) ? { choiceFigs: it.choices.map((c) => c.fig || null) } : {}),
});
/** 시험 문서(학생용 사본)·정답지 사본 크기 확인: Firestore 문서 1MB 상한 안쪽(그림이 많을 때) */
export const examTooBig = (...docs) => docs.some((d) => JSON.stringify(d).length > FIG.examChars);

/** 정답지에 넣을 문항 사본(나중에 은행 문항을 고쳐도 지난 시험 채점이 바뀌지 않게) */
export function keyItem(it) {
  const { createdAt, updatedAt, id, ...rest } = it;   // eslint-disable-line no-unused-vars
  return rest;
}

/** 학생 결과 화면용 정리: 틀린 문항의 확인할 점(fb)과 해설, 내가 고른 번호(pick)·정답 번호(ans). 문제와 선택지 글은 시험 문서에서 읽는다 */
export function studentView(exam, key, res) {
  return (exam.items || []).map((x, i) => {
    const it = key.items?.[x.id];
    const r = res.perItem?.[x.id];
    if (!it || !r) return null;
    const c = r.choice != null ? it.choices[r.choice] : null;
    const ans = (it.choices || []).findIndex((x2) => x2.verdict === 'correct');
    return { n: i + 1, id: x.id, verdict: r.verdict, score: r.score, max: r.max, fb: c?.fb || '', explain: it.explain || '', pick: r.choice ?? null, ans: ans < 0 ? null : ans, ...(it.lesson ? { lesson: it.lesson, page: it.page || '', lk: lessonKey(it) } : {}) };
  }).filter(Boolean);
}

// ---------- 복습할 곳(차시·교과서 쪽) ----------
/**
 * 맞히지 못한(틀림·비움) 문항의 차시 → 교과서에서 다시 볼 곳. 같은 차시는 한 번만, 많이 놓친 차시 먼저(같으면 문항 순서).
 * rows: studentView 결과({verdict, lesson, page}). 차시를 모르는 문항은 건너뛴다.
 */
export function reviewPlaces(rows, max = 4) {
  const by = new Map();
  (rows || []).forEach((r, i) => {
    if (r.verdict === 'correct' || !r.lesson) return;
    const k = r.lk || `${r.lesson}|${r.page || ''}`;
    const e = by.get(k) || { lesson: r.lesson, page: r.page || '', n: 0, first: i };
    e.n += 1;
    by.set(k, e);
  });
  return [...by.values()].sort((a, b) => b.n - a.n || a.first - b.first).slice(0, max).map(({ lesson, page }) => ({ lesson, page }));
}

/**
 * 학급의 차시별 이해도: 같은 차시(lessonKey: 출판사·교과서·학기·단원·차시명·쪽수)의 문항 득점률. 약한 차시(득점률 낮은 순)가 앞.
 * 반환 [{ lesson, page, unit, items, rate, level }], 차시를 단 문항이 없으면 [].
 */
export function lessonStats(exam, key, graded) {
  const by = new Map();
  for (const x of exam.items || []) {
    const it = key.items?.[x.id];
    if (!it?.lesson) continue;
    const k = lessonKey(it);
    const e = by.get(k) || { lesson: it.lesson, page: it.page || '', unit: it.unit || '', items: 0, got: 0, max: 0 };
    e.items += 1;
    for (const g of graded) { const r = g.res.perItem?.[x.id]; if (r) { e.got += r.score; e.max += r.max; } }
    by.set(k, e);
  }
  return [...by.values()].filter((e) => e.max).map((e) => {
    const rate = Math.round((e.got / e.max) * 100);
    return { lesson: e.lesson, page: e.page, unit: e.unit, items: e.items, rate, level: levelOf(rate, exam.levels) };
  }).sort((a, b) => a.rate - b.rate || a.lesson.localeCompare(b.lesson, 'ko'));
}
/** 교과서 쪽수 표시: '12' → '12쪽', '12~15' → '12~15쪽', 빈 값 → '' */
export const pageText = (p) => (p ? `${p}쪽` : '');

// ---------- 성취기준 가져오기 ----------
/**
 * 붙여넣은 글에서 성취기준 읽기. 한 줄에 하나, "[4수01-09] 문구" 형식(고시 원문을 복사해 붙여넣는 경우).
 * 코드가 없는 줄은 앞 줄 문구에 이어 붙인다(원문이 두 줄로 나뉜 경우).
 */
export function parseCriteriaText(text) {
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.trim();
    if (!line) continue;
    const m = line.match(/^\[([^\]]{2,20})\]\s*(.*)$/);
    if (m) out.push({ code: normCode(m[1]), text: m[2].trim() });
    else if (out.length) out[out.length - 1].text = `${out[out.length - 1].text} ${line}`.trim();
  }
  return out.filter((c) => c.text);
}

/** CSV 행(첫 줄 머리글 '코드','교과','성취기준'·'문구' 중 하나 이상)에서 읽기. 머리글이 없으면 코드, 교과, 문구 순서 */
export function criteriaFromCsv(rows) {
  if (!rows.length) return [];
  const head = rows[0].map((x) => String(x).trim());
  const has = !head.some((x) => /\d{2}-\d{2}/.test(x)) && head.some((x) => /^(성취기준\s*)?(코드|교과|과목|성취기준|문구|내용)$/.test(x));   // 코드 모양(01-09)이 있으면 자료 줄
  const col = (re, d) => { const i = head.findIndex((x) => re.test(x)); return has ? i : d; };
  const ci = col(/코드/, 0);
  const si = col(/교과|과목/, 1);
  const ti = col(/문구|내용|성취기준$/, 2);
  return (has ? rows.slice(1) : rows)
    .map((r) => ({ code: normCode(r[ci]), subject: String(r[si] ?? '').trim().slice(0, LIMITS.subject), text: String(r[ti] ?? '').trim() }))
    .filter((c) => c.text);
}

/** 가져오기 계획: 같은 코드가 이미 있으면 문구를 바꾸고(덮어쓰기), 없으면 새로 만든다. 너무 긴 문구는 잘림 표시 */
export function planCriteria(incoming, existing) {
  const byCode = new Map(existing.filter((c) => c.code).map((c) => [normCode(c.code), c]));
  return incoming.map((c) => {
    const old = byCode.get(c.code);
    const long = c.text.length > LIMITS.critText;
    return { ...c, text: c.text.slice(0, LIMITS.critText), id: old?.id || null, action: old ? (old.text === c.text ? 'same' : 'update') : 'new', long, badCode: c.code.length > LIMITS.critCode };
  });
}

// ----- 교육과정 파일(PDF 등)에서 성취기준 찾기 -----
// [6국03-02] · [12수학Ⅰ01-01] 처럼 대괄호 안에 '학년+과목+번호' 모양인 것만 찾는다.
const CRIT_CODE_RE = /\[\s*(\d{1,2}(?:~\d{1,2})?[가-힣A-Za-zⅠⅡⅢⅣ0-9·]{1,12}?-\d{1,2}(?:-\d{1,2})?)\s*\]/g;
const SUBJECT_ABBR = { 국: '국어', 수: '수학', 사: '사회', 도: '도덕', 과: '과학', 실: '실과', 체: '체육', 음: '음악', 미: '미술', 영: '영어', 정: '정보', 바: '바른 생활', 슬: '슬기로운 생활', 즐: '즐거운 생활', 기: '기술·가정', 한: '한문', 통: '통합사회' };
// 성취기준 뒤에 오는 해설·용어·고려 사항 같은 제목 줄(여기서 글을 끊는다)
const CRIT_STOP = /^\s*(\([가-하]\)|[가-하][.)]\s|\d+[.)]\s|[■□●○◆◇▶▷※▪·ㆍ•-]\s|[ⅠⅡⅢⅣⅤ]\.|성취기준\s*(해설|적용)|용어와\s*기호|학습\s*요소|평가\s*(방법|유의|상의|$)|교수[·ㆍ]?\s*학습|\[\s*\d)/;

/** 코드 '6국03-02' → { grade:'6', subject:'국어' } (모르는 약자는 글자 그대로) */
export function codeInfo(code) {
  const m = /^(\d{1,2}(?:~\d{1,2})?)([가-힣A-Za-zⅠⅡⅢⅣ]+)/.exec(normCode(code));
  if (!m) return { grade: '', subject: '' };
  return { grade: m[1], subject: (SUBJECT_ABBR[m[2]] || m[2]).slice(0, LIMITS.subject) };
}

const ALIGN = 4;        // 같은 세로 줄(열)로 보는 가로 위치 차이
const TABLE_PAD = 40;   // 성취수준 칸 글이 A~E 글자보다 위아래로 나와 있는 정도
const hasCode = (t) => { CRIT_CODE_RE.lastIndex = 0; return CRIT_CODE_RE.test(t); };
/**
 * 성취수준표(A~E 칸)가 옆에 붙은 쪽에서 그 칸의 글을 뺀다. 같은 높이의 글을 한 줄로 이으면 성취기준 문장 사이에 끼어들기 때문이다.
 * A~E 글자가 두 가지 이상 세로로 줄 맞춰 있고 왼쪽 글보다 충분히 오른쪽일 때만, 표가 있는 높이에서만 뺀다.
 * 한 쪽에 표가 여러 개면 칸의 가로 위치가 표마다 조금씩 다르므로 표마다 따로 본다.
 */
function dropLevelColumn(runs) {
  const left = Math.min(...runs.map((r) => r.x));
  const cols = [];
  for (const r of runs.filter((q) => /^[A-E](\s|$)/.test(q.text.trim()) && q.x >= left + 60).sort((x, y) => x.x - y.x)) {
    const col = cols.at(-1);
    if (col && r.x - col[0].x <= ALIGN) col.push(r); else cols.push([r]);
  }
  const boxes = cols.filter((c) => new Set(c.map((r) => r.text.trim()[0])).size >= 2).map((c) => {
    const ys = c.map((r) => r.y);
    return { x: c[0].x - ALIGN, top: Math.min(...ys) - TABLE_PAD, bottom: Math.max(...ys) + TABLE_PAD };
  });
  return runs.filter((r) => hasCode(r.text) || !boxes.some((b) => r.x >= b.x && r.y >= b.top && r.y <= b.bottom));
}
const near = (a, b) => Math.abs(a - b) <= 3;   // 같은 줄로 보는 높이 차이
/** 성취수준표의 머리 줄('성취기준 | 성취기준별 성취수준')을 뺀다. 표가 다음 쪽으로 이어질 때 문장 가운데에 끼어들기 때문이다 */
function dropTableHead(runs) {
  const heads = runs.filter((r) => /^성취기준별\s*성취수준$/.test(r.text.trim()));
  return runs.filter((r) => !(/^성취기준(별\s*성취수준)?$/.test(r.text.trim()) && heads.some((h) => near(h.y, r.y))));
}
/** 쪽마다 되풀이되는 머리글·바닥글·쪽 번호를 뺀다: 쪽의 맨 위·맨 아래 두 줄 가운데 같은 높이에 같은 글(숫자는 무시)이 3쪽 이상·전체의 5% 이상 나온 것 */
function dropRunningHeads(pages) {
  const key = (r) => r.text.trim().replace(/\d+/g, '#');
  const edges = pages.map((runs) => {
    const ys = [];
    for (const y of runs.filter((r) => r.text.trim()).map((r) => r.y).sort((a, b) => a - b)) if (!ys.length || !near(ys.at(-1), y)) ys.push(y);
    const out = [...ys.slice(0, 2), ...ys.slice(-2)];
    return new Set(runs.filter((r) => out.some((y) => near(y, r.y))));
  });
  const seen = new Map();   // 글 → [{ y, pages }]
  edges.forEach((set, i) => { for (const r of set) { const k = key(r); if (!seen.has(k)) seen.set(k, []); seen.get(k).push({ y: r.y, i }); } });
  const min = Math.max(3, pages.length * 0.05);
  const repeated = (r) => new Set(seen.get(key(r)).filter((q) => near(q.y, r.y)).map((q) => q.i)).size >= min;
  return pages.map((runs, i) => runs.filter((r) => !(edges[i].has(r) && !hasCode(r.text) && repeated(r))));
}
/** 두 단으로 나뉜 쪽(성취기준 코드가 두 세로 줄로 3개 이상씩 늘어선 쪽)은 왼쪽 단 → 오른쪽 단 순서로 나눈다 */
function splitColumns(runs) {
  const xs = runs.filter((r) => hasCode(r.text)).map((r) => r.x);
  const cols = [...new Set(xs)].filter((x) => xs.filter((v) => Math.abs(v - x) <= ALIGN).length >= 3).sort((a, b) => a - b);
  const right = cols.find((x) => x - cols[0] > 120);
  return right == null ? [runs] : [runs.filter((r) => r.x < right - ALIGN), runs.filter((r) => r.x >= right - ALIGN)];
}
/** 쪽별 글 조각 [[{text,x,y}]…] → 줄 글(y가 비슷하면 같은 줄, 왼쪽부터). 쪽 사이는 줄바꿈 */
export function pagesToText(pages) {
  const clean = dropRunningHeads(pages.map((p) => (p.runs || p).filter((r) => r.text)));
  return clean.flatMap((runs) => splitColumns(dropLevelColumn(dropTableHead(runs)))).map((runs) => {
    const rows = [];
    for (const r of runs) {
      const row = rows.find((x) => near(x.y, r.y));
      if (row) row.parts.push(r); else rows.push({ y: r.y, parts: [r] });
    }
    rows.sort((a, b) => a.y - b.y);
    // 한글 파일: 같은 문단 안에서 줄이 낱말 중간에서 바뀐 곳(앞 줄이 공백 없이 끝남)은 공백 없이 잇는다
    return joinLines(rows.map((r) => joinLine(r.parts.sort((a, b) => a.x - b.x))).filter((l) => l.text));
  }).join('\n');
}

/** 한글 글자 하나의 받침이 ㄹ인가("알 수 있다"의 "알") */
const endsWithRieul = (ch) => { const c = ch.charCodeAt(0) - 0xac00; return c >= 0 && c < 11172 && c % 28 === 8; };
/** 다른 칸의 글이 섞였거나 중간에 끊긴 것처럼 보이는 성취기준 문장인가(저장 전에 교사가 확인하도록 알린다) */
export function oddCriterion(text) {
  const t = String(text || '').trim();
  if (!/다\.?$/.test(t) || /(^|\s)[A-E]\s+[가-힣]/.test(t) || (t.match(/수\s*있다/g) || []).length > 1 || /[ⅠⅡⅢⅣⅤ]\s*\.|교과별\s*성취수준|성취기준/.test(t)) return true;
  // "같은 수 있다"처럼 "-ㄹ 수 있다/없다" 앞 글자가 받침 ㄹ이 아니면 앞부분이 잘린 문장이다
  for (const m of t.matchAll(/([가-힣])\s*수\s*(?:있|없)다/g)) if (!endsWithRieul(m[1])) return true;
  if (/[의을를]\s+있다/.test(t)) return true;   // "인물과 이야기의 있다" 같은 잘린 문장
  const w = t.split(/[\s,，、]+/).filter(Boolean);
  const same = (a, b) => a.length > 1 && b.length > 1 && (a.startsWith(b) || b.startsWith(a));   // 뒤에 조사가 붙은 것도 같은 낱말로 본다
  for (let i = 0; i + 3 < w.length; i += 1) if (same(w[i], w[i + 2]) && same(w[i + 1], w[i + 3])) return true;   // 같은 두 낱말이 이어서 두 번
  return false;
}
/** 너무 짧은 문장(16자 미만). 정상 문장도 걸리므로 저장은 막지 않고 확인만 부탁한다 */
export const shortCriterion = (text) => String(text || '').trim().length < 16;

/** 한글 파일에서 읽은 코드 표기 바로잡기: 전각 괄호·여러 가지 줄표·글자 사이 공백('[ 2 국 01 – 01 ]') → '[2국01-01]' */
export function fixCodeMarks(text) {
  return String(text).replace(/[[［]([^[\]［］\n]{3,30})[\]］]/g, (m, inner) => {
    const c = inner.replace(/[\s\u200b\u00a0]+/g, '').replace(/[‐‑‒–—―−﹣－ー]/g, '-');
    return /^\d{1,2}(?:~\d{1,2})?[가-힣A-Za-zⅠⅡⅢⅣ0-9·]{1,12}?-\d{1,2}(?:-\d{1,2})?$/.test(c) ? `[${c}]` : m;
  });
}
/**
 * 글 → 성취기준(코드가 있는 것만). 돌려줌 { items:[{code, subject, grade, text}], found(코드 수) }
 * 코드 뒤 글을 문장 끝('…다.')이나 제목 줄 앞까지 이어 붙인다. 같은 코드가 여러 번(목차·해설·성취수준표) 나오면 이상해 보이지 않는(oddCriterion) 첫 번째를 쓰고, 없으면 '…다.'로 끝나는 첫 번째를 쓴다.
 */
export function extractCriteria(raw) {
  const text = fixCodeMarks(String(raw || '').replace(/\r\n?/g, '\n'));
  const marks = [...text.matchAll(CRIT_CODE_RE)];
  const byCode = new Map();
  marks.forEach((m, i) => {
    const code = normCode(m[1]);
    const seg = text.slice(m.index + m[0].length, i + 1 < marks.length ? marks[i + 1].index : text.length);
    const lines = [];
    for (const ln of seg.split('\n')) {
      if (lines.length && CRIT_STOP.test(ln)) break;
      const t = ln.trim();
      if (!t) { if (lines.length) break; continue; }
      lines.push(t);
      if (/[.。]$/.test(t) && !/\d\.$/.test(t)) break;
    }
    const body = lines.join(' ').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').replace(/\s+/g, ' ').trim().replace(/^[:：\-–.)]+\s*/, '');
    if (!body) return;
    const complete = /다\.?$/.test(body);
    const prev = byCode.get(code);
    if (!prev?.good && !oddCriterion(body)) byCode.set(code, { code, ...codeInfo(code), text: body, complete, good: true });   // 이상하지 않은 문장이 있으면 그것을 먼저 쓴다
    if (prev && (prev.good || prev.complete || !complete)) return;
    if (!byCode.get(code)?.good) byCode.set(code, { code, ...codeInfo(code), text: body, complete });
  });
  return { items: [...byCode.values()].map(({ complete, good, ...x }) => x), found: marks.length };
}

// ---------- 문항 은행 찾기·정리 ----------
export const SUBJECTS = ['국어', '영어', '수학', '사회', '과학'];
// 여러 값을 함께 고를 수 있는 분류 기준. 같은 기준 안에서는 "또는", 기준끼리는 "그리고"
export const BANK_FACETS = {
  cid: '성취기준', unit: '단원', grade: '학년', diff: '난이도', cog: '인지 수준', read: '읽기 부담', use: '용도', status: '상태', source: '출처', fig: '그림·지문',
};
const DEF = { status: 'draft', use: 'main', source: 'teacher', cog: 'apply', diff: 'mid', read: 'low' };
/** 문항의 분류 값(fig는 여러 개일 수 있어 배열) */
export function facetOf(it, key) {
  if (key === 'fig') {
    const out = [];
    if (it.figure || it.passageFigure || (it.choices || []).some((c) => c.fig)) out.push('그림');
    if (it.passage) out.push('지문');
    return out.length ? out : ['없음'];
  }
  if (key === 'grade') return [it.grade ? String(it.grade) : ''];
  return [String(it[key] ?? DEF[key] ?? '')];
}
const subjOf = (it) => String(it.subject || '').trim() || '(과목 없음)';
/** 과목 탭: 정해진 5과목 순서, 그 밖의 과목은 뒤에. [{ key, n }] */
export function subjectTabs(items) {
  const n = new Map();
  for (const it of items) n.set(subjOf(it), (n.get(subjOf(it)) || 0) + 1);
  const rest = [...n.keys()].filter((k) => !SUBJECTS.includes(k)).sort();
  return [...SUBJECTS.filter((k) => n.has(k)), ...rest].map((key) => ({ key, n: n.get(key) }));
}
/** 한 기준의 값과 개수 [{ v, n }] (많은 순, 같으면 이름순) */
export function facetValues(items, key) {
  const n = new Map();
  for (const it of items) for (const v of facetOf(it, key)) n.set(v, (n.get(v) || 0) + 1);
  return [...n.entries()].map(([v, c]) => ({ v, n: c })).sort((a, b) => b.n - a.n || a.v.localeCompare(b.v));
}
/** 한꺼번에 검수 완료할 초안 나누기: 고칠 것이 없는 문항 ok:[id], 있는 문항 blocked:[{id, error}] */
export function approvePlan(drafts) {
  const ok = []; const blocked = [];
  for (const it of drafts) { const { errors } = checkItem(it); if (errors.length) blocked.push({ id: it.id, error: errors[0] }); else ok.push(it.id); }
  return { ok, blocked };
}
/** f = { subject: '' 또는 과목, q: 찾을 글, sel: { 기준: Set 또는 배열 } } */
export function filterBank(items, { subject = '', q = '', sel = {} } = {}) {
  const want = Object.entries(sel).map(([k, v]) => [k, new Set(v)]).filter(([, s]) => s.size);
  return items.filter((it) => (!subject || subjOf(it) === subject)
    && (!q || `${it.passageTitle || ''} ${it.passage || ''} ${it.prompt || ''} ${(it.choices || []).map((c) => c.text).join(' ')}`.includes(q))
    && want.every(([k, s]) => facetOf(it, k).some((v) => s.has(v))));
}
// ---------- 오개념 사전: 과목 탭·여러 값 필터 ----------
/** 사전 탭(항상 이 5과목, 이 순서). 그 밖의 과목 값이 있으면 뒤에 붙는다 */
export const MIS_SUBJECTS = ['국어', '수학', '사회', '과학', '영어'];
export const MIS_FACETS = { grade: '학년', area: '영역', unit: '단원', cc: '성취기준', status: '상태', basis: '근거', used: '문항 연결' };
const misSubj = (m) => String(m.subject || '').trim() || '(과목 없음)';
/** 단원 칸은 "3학년 수와 연산"처럼 쓴다: 앞의 "N학년"이 학년, 나머지가 영역 */
const unitParts = (m) => { const u = String(m.unit || '').trim(); const g = /^(\d)학년\s*/.exec(u); return { grade: g ? g[1] : '', area: (g ? u.slice(g[0].length) : u).trim() }; };
/** 단원·차시 칸은 "3-1 4.곱셈 · 차시명"처럼 쓴다(여러 개는 " / "로 잇는다). 단원 필터 값은 첫 항목의 " · " 앞부분 */
export const lessonUnit = (m) => String(m.lesson || '').split(' / ')[0].split(' · ')[0].trim();
/** 오개념 한 개의 분류 값. used: Map(오개념 id → 쓰인 선택지 수) */
export function misFacetOf(m, key, used = new Map()) {
  if (key === 'grade') return unitParts(m).grade;
  if (key === 'area') return unitParts(m).area;
  if (key === 'unit') return lessonUnit(m);
  if (key === 'cc') return normCode(m.ccode) ? 'yes' : 'no';
  if (key === 'status') return m.verified ? 'verified' : 'unverified';
  if (key === 'basis') return m.basis === 'teacher' ? 'teacher' : 'ai';
  if (key === 'used') return used.has(m.id) ? 'yes' : 'no';
  return '';
}
/** 탭: [{ key, n }] */
export function misTabs(list) {
  const n = new Map();
  for (const m of list) n.set(misSubj(m), (n.get(misSubj(m)) || 0) + 1);
  const rest = [...n.keys()].filter((k) => !MIS_SUBJECTS.includes(k)).sort();
  return [...MIS_SUBJECTS, ...rest].map((key) => ({ key, n: n.get(key) || 0 }));
}
/** 한 기준의 값과 개수 [{ v, n }] (학년은 숫자순, 나머지는 많은 순) */
export function misFacetValues(list, key, used = new Map()) {
  const n = new Map();
  for (const m of list) { const v = misFacetOf(m, key, used); n.set(v, (n.get(v) || 0) + 1); }
  const out = [...n.entries()].map(([v, c]) => ({ v, n: c }));
  return key === 'grade' ? out.sort((a, b) => (a.v || '9').localeCompare(b.v || '9')) : out.sort((a, b) => b.n - a.n || a.v.localeCompare(b.v));
}
/** f = { subject, q, sel: { 기준: Set 또는 배열 } } — 기준끼리는 "그리고", 한 기준 안에서는 "또는" */
export function filterMis(list, { subject = '', q = '', sel = {} } = {}, used = new Map()) {
  const want = Object.entries(sel).map(([k, v]) => [k, new Set(v)]).filter(([, s]) => s.size);
  return list.filter((m) => (!subject || misSubj(m) === subject)
    && (!q || [m.code, m.ccode, m.name, m.lesson, m.desc, m.typical, m.remedy].join(' ').includes(q))
    && want.every(([k, s]) => s.has(misFacetOf(m, k, used))));
}
// ---------- 성취기준: 과목 탭·여러 값 필터 ----------
export const CRIT_FACETS = { band: '학년군', domain: '영역', used: '문항 연결' };
const CODE_RE = /^(\d)([가-힣]{1,2})(\d{2})-(\d{2})/;
const CODE_SUBJ = { 수: '수학', 국: '국어', 사: '사회', 과: '과학', 영: '영어' };
/** 성취기준의 교과: 적힌 교과가 있으면 그것, 없으면 코드 글자(수·국·사·과·영)로 */
export function critSubject(c) {
  const s = String(c.subject || '').trim();
  if (s) return s;
  const m = CODE_RE.exec(normCode(c.code));
  return (m && CODE_SUBJ[m[2]]) || '(과목 없음)';
}
/** 코드 [4수01-10]의 첫 숫자는 학년군 끝 학년(2=1~2학년, 4=3~4학년, 6=5~6학년) */
const BAND = { 2: '1~2학년', 4: '3~4학년', 6: '5~6학년' };
export function critFacetOf(c, key, used = new Map()) {
  const m = CODE_RE.exec(normCode(c.code));
  if (key === 'band') return m ? BAND[m[1]] || `${m[1]}학년군` : '';
  if (key === 'domain') return m ? `${m[2]}${m[3]}` : '';
  if (key === 'used') return used.has(c.id) ? 'yes' : 'no';
  return '';
}
export function critTabs(list) {
  const n = new Map();
  for (const c of list) n.set(critSubject(c), (n.get(critSubject(c)) || 0) + 1);
  const rest = [...n.keys()].filter((k) => !MIS_SUBJECTS.includes(k)).sort();
  return [...MIS_SUBJECTS, ...rest].map((key) => ({ key, n: n.get(key) || 0 }));
}
export function critFacetValues(list, key, used = new Map()) {
  const n = new Map();
  for (const c of list) { const v = critFacetOf(c, key, used); n.set(v, (n.get(v) || 0) + 1); }
  return [...n.entries()].map(([v, c]) => ({ v, n: c })).sort((a, b) => (!a.v - !b.v) || a.v.localeCompare(b.v, 'ko', { numeric: true }));   // 값 없음은 맨 뒤
}
/** used: Map(성취기준 id → 문항 수). 기준끼리 "그리고", 한 기준 안에서 "또는" */
export function filterCriteria(list, { subject = '', q = '', sel = {} } = {}, used = new Map()) {
  const want = Object.entries(sel).map(([k, v]) => [k, new Set(v)]).filter(([, s]) => s.size);
  return list.filter((c) => (!subject || critSubject(c) === subject)
    && (!q || `${c.code} ${c.text}`.includes(q))
    && want.every(([k, s]) => s.has(critFacetOf(c, k, used))));
}
/**
 * 한 번에 지우기 전 확인. 공개한 시험은 문항 사본(정답지)을 따로 가져 은행에서 지워도 채점·결과가 그대로라 지울 수 있다.
 * 공개 전 시험에 들어 있는 문항은 그 시험이 깨지므로 지우지 않는다. 반환: { ok: [id], blocked: [{ id, exams: [제목] }] }
 */
export function deletePlan(ids, exams) {
  const use = new Map();
  for (const ex of exams) {
    if (ex.published) continue;
    for (const x of ex.items || []) use.set(x.id, [...(use.get(x.id) || []), ex.title || '(제목 없음)']);
  }
  const ok = [];
  const blocked = [];
  for (const id of ids) (use.has(id) ? blocked.push({ id, exams: use.get(id) }) : ok.push(id));
  return { ok, blocked };
}

// ---------- 응시 대상 ----------
/** 시험 aud 값: 고른 학생이 없으면 반 전체(['all']). 학생 번호(sid) 목록은 정렬해 저장 */
export const audOf = (sids) => {
  const list = [...(sids || [])].filter((x) => x && x !== 'all').sort();
  return list.length ? list.slice(0, 60) : ['all'];
};

// ---------- 성취수준별 다음 시험(상·중·하) ----------
export const TIERS = ['focus', 'support', 'reach'];
// 학생에게 보이는 제목에는 수준 이름을 넣지 않는다(낙인 방지). 교사는 시험 구성 화면에서 수준을 본다(examKeys.tier)
export const TIER_MARK = { focus: '가', support: '나', reach: '다' };
// 수준별 권장 구성(PRD: 보충 최대 5문항, 심화 2~3문항). 지침에 넣어 문항 생성 스킬이 따르게 한다
export const TIER_PLAN = {
  focus: { purpose: '보충: 약한 성취기준의 기초 개념을 다시 확인', items: 5, use: 'remedial', diff: { basic: 30, low: 30, mid: 40, high: 0, top: 0 }, cog: { know: 50, apply: 50, reason: 0 }, read: 'low' },
  support: { purpose: '연습: 약한 성취기준을 비슷한 난이도로 다시 확인', items: 6, use: 'main', diff: { basic: 15, low: 15, mid: 50, high: 10, top: 10 }, cog: { know: 30, apply: 50, reason: 20 }, read: 'low' },
  reach: { purpose: '심화: 도달한 개념을 새 상황에 적용·추론', items: 3, use: 'enrich', diff: { basic: 0, low: 0, mid: 30, high: 35, top: 35 }, cog: { know: 0, apply: 30, reason: 70 }, read: 'mid' },
};
const overallRate = (res) => (res.max ? Math.round((res.score / res.max) * 100) : 0);
/** 채점 결과 → 수준별 학생 번호. graded: [{ sid, res }] */
export function tierGroups(graded, levels = {}) {
  const out = { focus: [], support: [], reach: [] };
  for (const g of graded) {
    // 푼 문항이 절반보다 적으면 수준에 넣지 않고 "응답 부족"으로 따로 둔다(안 푼 문항이 낮은 수준으로 보이지 않게)
    const its = Object.values(g.res.perItem || {});
    if (its.length && its.filter((r) => r.verdict !== 'blank').length * 2 < its.length) { (out.few ||= []).push(g.sid); continue; }
    out[levelOf(overallRate(g.res), levels)].push(g.sid);
  }
  if (out.few) out.few.sort();
  for (const k of TIERS) out[k].sort();
  return out;
}
export const tierTitle = (title, tier) => `${title} 다음 도전 (${TIER_MARK[tier]})`.slice(0, LIMITS.title);

/**
 * 문항 생성 지침(edutech-item-guide). 시험 결과를 수준별로 요약해 Claude 스킬에 넘긴다.
 * 개인정보 없음: 학생 번호·이름을 넣지 않고 인원수만. 형식: docs/item-guide-format.md
 */
export function itemGuide(exam, key, graded, { examTitles = {}, scope = null, only = null } = {}) {
  const levels = exam.levels || {};
  const groups = tierGroups(graded, levels);
  const ids = (exam.items || []).map((x) => x.id).filter((id) => key.items?.[id]);
  const its = ids.map((id) => key.items[id]);
  const most = (k) => {
    const n = new Map();
    for (const it of its) if (it[k] != null && it[k] !== '') n.set(it[k], (n.get(it[k]) || 0) + 1);
    return [...n.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;
  };
  const cids = [...new Set(its.map((it) => it.cid).filter(Boolean))];
  const crit = (cid) => key.criteria?.[cid] || {};
  const rateOf = (list, cid) => {
    let got = 0; let max = 0;
    for (const g of list) { const pc = g.res.perCriterion?.[cid]; if (pc) { got += pc.got; max += pc.max; } }
    return max ? Math.round((got / max) * 100) : null;
  };
  const reach = levels.reach ?? DEFAULTS.reach;
  const tiers = TIERS.filter((t) => groups[t].length && (!only || only === t)).map((t) => {   // 학생이 없는 수준은 지침을 만들지 않는다. only가 있으면 그 수준만
    const list = graded.filter((g) => groups[t].includes(g.sid));
    const misN = new Map();
    for (const g of list) {
      const seen = new Set();
      for (const [iid, r] of Object.entries(g.res.perItem || {})) if (r.verdict === 'mis' && r.mid && key.items[iid]?.read !== 'high') seen.add(r.mid);
      for (const m of seen) misN.set(m, (misN.get(m) || 0) + 1);
    }
    const p = TIER_PLAN[t];
    return {
      tier: t, label: LEVELS[t].t, students: list.length, examTitle: examTitles[t] || tierTitle(exam.title, t),
      purpose: p.purpose,
      recommend: { items: p.items, use: p.use, diff: p.diff, cog: p.cog, read: p.read },
      criteria: cids.map((cid) => ({ code: crit(cid).code || '', text: crit(cid).text || '', rate: rateOf(list, cid) }))
        .filter((c) => c.rate != null).sort((a, b) => a.rate - b.rate).map((c) => ({ ...c, weak: c.rate < reach })),
      misconceptions: [...misN.entries()].sort((a, b) => b[1] - a[1]).map(([mid, n]) => {
        const m = key.mis?.[mid] || {};
        return { code: m.code || mid, name: m.name || '', criterion: m.ccode || '', remedy: m.remedy || '', students: n };
      }),
    };
  });
  return {
    format: 'edutech-item-guide', version: 1,
    source: {
      exam: exam.title, subject: most('subject') || '', grade: most('grade'), semester: most('semester'), unit: most('unit') || '',
      students: graded.length, levels: { reach, support: levels.support ?? DEFAULTS.support },
      criteria: cids.map((cid) => ({ code: crit(cid).code || '', text: crit(cid).text || '', rate: rateOf(graded, cid) })),
      usedPrompts: its.map((it) => String(it.prompt || '').slice(0, 80)),
      ...(scope?.units?.length ? { scope: { pages: scope.pages, units: scope.units } } : {}),
    },
    tiers,
    rules: [
      '수준마다 문항 세트(edutech-item-set) 하나씩 만든다. exam.title은 tiers[].examTitle을 그대로 쓴다.',
      'weak가 true인 성취기준을 먼저, misconceptions에 나온 오개념을 오답 선택지로 진단한다.',
      'usedPrompts와 같거나 거의 같은 문제는 만들지 않는다.',
      '학생용 제목·문구에 수준 이름(도달·보완 필요·집중 지원)을 쓰지 않는다.',
      ...(scope?.units?.length ? SCOPE_RULES.map((r) => r.replace('범위(units[].lessons[])', 'source.scope')) : []),
    ],
  };
}

// ---------- 교과 진도표(차시 범위) ----------
// 진도표는 출판사별 파일(data/pacing/*.json)과 목록(index.json)이다.
// 파일: { publisher, data: { '수학(장혜원)': { '3-1': [ { no, name, lessons: [[차시명, 쪽수, 비고?]] } ] } } }. 영어는 학기 구분이 없어 '3-연'.
// 목록: { books: [{ publisher, subject, key('수학(장혜원)'), file, grades[] }] }
const pacingKey = (grade, semester) => `${grade}-${semester ? semester : '연'}`;
/** 교과·학년·학기의 단원 목록. 학기를 모르면(null) 1·2학기를 이어서, 영어는 '연간'을 돌려준다. */
export function pacingUnits(pacing, bookKey, grade, semester) {
  const bySubject = pacing?.data?.[bookKey];
  if (!bySubject) return [];
  const keys = /^영어/.test(bookKey) ? [pacingKey(grade, null)] : semester ? [pacingKey(grade, semester)] : [pacingKey(grade, 1), pacingKey(grade, 2)];
  const out = [];
  keys.forEach((k) => (bySubject[k] || []).forEach((u, ui) => out.push({ ...u, key: `${k}:${ui}`, semester: k.endsWith('연') ? null : Number(k.split('-')[1]) })));
  return out;
}
/** 교과·학년에서 고를 수 있는 교과서 목록(출판사·저자). 학년을 모르면(null) 그 교과 전체 */
export function booksFor(index, subject, grade) {
  return (index?.books || []).filter((b) => b.subject === subject && (!grade || b.grades.includes(Number(grade))));
}
/** 교과서 이름: '미래엔 (장혜원)', 저자 표기가 없으면 '아이스크림', 국어는 '공통(국정)' */
export function bookLabel(b) {
  if (!b) return '';
  if (b.publisher === '공통') return '공통(국정)';
  const a = String(b.key || '').match(/\((.+)\)/);
  return a ? `${b.publisher} (${a[1]})` : b.publisher;
}
/**
 * 고른 교과서(saved: { publisher, key })를 그 학년에 맞는 목록에서 찾는다. 같은 저자가 없으면(예: 동아 영어는 학년마다 저자가 다름) 같은 출판사의 첫 교과서.
 * 못 찾으면 null(교과서를 아직 안 고른 상태).
 */
export function pickBook(index, subject, grade, saved) {
  if (!saved?.publisher) return null;
  const list = booksFor(index, subject, grade);
  return list.find((b) => b.publisher === saved.publisher && b.key === saved.key) || list.find((b) => b.publisher === saved.publisher) || null;
}
/**
 * 차시별 이해도·복습 안내의 연결 키. 이름이 같은 차시가 많아서(진도표 안에 수백 개) 이름만으로는 구분하지 않는다.
 * 출판사 + 교과서(저자) + 학년-학기 + 단원 + 차시명 + 쪽수. 문항에 없는 값은 빈 칸.
 */
export const lessonKey = (it) => [it.publisher, it.book, it.grade, it.semester, it.unit, it.lesson, it.page].map((v) => String(v ?? '').trim()).join('|');
/** 쪽수 글("8~15", "12")의 가장 앞·뒤 쪽 */
const pageSpan = (p) => { const m = String(p || '').match(/\d+/g); return m ? [Number(m[0]), Number(m[m.length - 1])] : null; };
/**
 * 교사가 고른 차시 → 출제 범위(edutech-scope의 units). picked: 고른 `${단원key}/${차시번호}` 모음(영어처럼 차시가 없는 단원은 `${단원key}/-`).
 * 반환: { units: [{ no, name, lessons: [{ name, page }] }], pages: '12~32' | '' }
 */
export function buildScope(units, picked) {
  const out = [];
  let lo = null; let hi = null;
  for (const u of units) {
    const ls = [];
    if (u.lessons?.length) u.lessons.forEach((l, i) => { if (picked.has(`${u.key}/${i}`)) ls.push({ name: l[0], page: l[1] || '' }); });
    else if (picked.has(`${u.key}/-`)) ls.push({ name: u.name, page: u.page || '' });
    if (!ls.length) continue;
    out.push({ no: u.no, name: u.name, semester: u.semester, lessons: ls });
    for (const l of ls) { const sp = pageSpan(l.page); if (sp) { lo = lo == null ? sp[0] : Math.min(lo, sp[0]); hi = hi == null ? sp[1] : Math.max(hi, sp[1]); } }
  }
  return { units: out, pages: lo == null ? '' : lo === hi ? String(lo) : `${lo}~${hi}` };
}
/** 저장된 범위(cleanScope 결과) → 진도표 단원에서 체크된 항목 id 모음. 진도표에서 사라진 차시는 무시 */
export function pickedFromScope(units, scope) {
  const out = new Set();
  for (const u of units) {
    const su = (scope?.units || []).find((x) => x.no === u.no && x.name === u.name && (x.semester ?? null) === (u.semester ?? null));
    if (!su) continue;
    if (u.lessons?.length) u.lessons.forEach((l, i) => { if (su.lessons.some((x) => x.name === l[0])) out.add(`${u.key}/${i}`); });
    else if (su.lessons.length) out.add(`${u.key}/-`);
  }
  return out;
}
const sclip = (v, n) => String(v ?? '').trim().slice(0, n);
/** 시험에 저장하기 전 정리(examKeys.scope): 글자 수·개수 제한. 고른 차시가 없으면 null */
export function cleanScope(pick, scope) {
  const units = (scope?.units || []).slice(0, 30).map((u) => ({
    no: sclip(u.no, 20), name: sclip(u.name, 80), semester: u.semester ?? null,
    lessons: (u.lessons || []).slice(0, 80).map((l) => ({ name: sclip(l.name, LIMITS.lesson), page: sclip(l.page, LIMITS.page) })).filter((l) => l.name),
  })).filter((u) => u.lessons.length);
  if (!units.length) return null;
  return { subject: sclip(pick.subject, LIMITS.subject), grade: Number(pick.grade) || null, semester: pick.semester ?? null, publisher: sclip(pick.publisher, LIMITS.publisher), book: sclip(pick.book, LIMITS.book), pages: sclip(scope.pages, 20), units };
}
/** 문항의 차시가 범위 안인가. 범위가 없거나 문항에 차시가 없으면 true(판단하지 않음) */
export function inScope(scope, lesson, unit = '') {
  if (!scope?.units?.length || !lesson) return true;
  // 같은 이름의 차시("[1차시] 준비하기")가 단원마다 있으므로, 문항에 단원이 적혀 있으면 단원도 맞는지 본다(단원명은 앞뒤 번호 표기가 달라도 되게 포함 관계로)
  const u0 = String(unit || '').trim();
  return scope.units.some((u) => u.lessons.some((l) => l.name === lesson) && (!u0 || !u.name || u0.includes(u.name) || u.name.includes(u0)));
}
export const SCOPE_RULES = [
  '범위(units[].lessons[])에 있는 차시에서 배운 개념·기능만 문항에 쓴다. 범위 밖 차시의 개념, 아직 배우지 않은 용어·계산은 문제와 선택지에 쓰지 않는다.',
  '문항마다 가장 가까운 차시를 골라 lesson(차시명)과 page(쪽수)에 범위의 값을 그대로 쓴다. 만든 뒤 각 문항이 범위 안인지 한 번 더 점검한다.',
  '문항마다 publisher(출판사)와 book(교과서)에 범위의 값을 그대로 쓰고, unit(단원)에는 범위의 단원명을 쓴다(50자 이하).',
  '범위가 부족하면 문항 수를 줄이고 이유를 알린다. 범위 밖에서 채우지 않는다.',
];
/** 출제 범위 지침(edutech-scope). 스킬에 붙여넣어 시험을 처음 만들 때 쓴다. */
export function scopeGuide({ subject, grade, semester, publisher = '', book = '' }, scope) {
  return { format: 'edutech-scope', version: 1, subject, grade, semester: semester ?? null, publisher, book, pages: scope.pages, units: scope.units, rules: SCOPE_RULES };
}

// ---------- 문항 만들기 요청문 (STAGE18.md "요청문") ----------
// 교사가 드롭다운으로 조건을 고르면, 스킬(/단원-평가-문항-개발)에 붙여넣을 글 하나를 만든다. 스킬이 되묻지 않게 출제 범위(edutech-scope)와 조건을 모두 담는다.
export const REQ_DIFF = [['basic', '기초'], ['low', '하'], ['mid', '중'], ['high', '상'], ['top', '최상']];
export const REQ_COG = [['know', '지식·이해'], ['apply', '적용'], ['reason', '추론']];
export const REQ_DIFF_PRESETS = { base: ['기본(중심)', [10, 20, 40, 20, 10]], easy: ['기초 다지기', [25, 35, 30, 10, 0]], hard: ['도전', [0, 10, 30, 35, 25]] };
export const REQ_COG_PRESETS = { base: ['기본', [30, 40, 30]], basic: ['기본 개념 중심', [50, 40, 10]], reason: ['추론 중심', [20, 30, 50]] };
export const REQ_LIMIT = { items: [1, 100], minutes: [1, 120], figures: [0, 100], wrong: 600 };
/** 오개념 사전에서 고른 교과·학년에 맞는 것만. unit(학년·영역)에 "3학년"이 있으면 그 학년, 학년이 안 적힌 것은 모든 학년에 보인다 */
export function misForRequest(list, subject, grade) {
  return (list || []).filter((x) => x.subject === subject && (!/\d학년/.test(x.unit || '') || String(x.unit).includes(`${grade}학년`)));
}
/** 총 n개를 비율(%)대로 나눈다. 반올림하고 남거나 모자란 수는 가운데(중·적용)에서 맞춘다(스킬 2절 6단계와 같은 규칙) */
export function splitCount(n, pcts) {
  const out = pcts.map((p) => Math.round((n * p) / 100));
  const mid = Math.floor(pcts.length / 2);
  out[mid] += n - out.reduce((a, b) => a + b, 0);
  if (out[mid] < 0) { const k = out.indexOf(Math.max(...out)); out[k] += out[mid]; out[mid] = 0; }
  return out;
}
/** 입력 점검. 문제가 있으면 쉬운 말 글을 돌려주고, 없으면 ''. */
export function requestProblem(o) {
  const int = (v) => Number.isInteger(Number(v)) && String(v).trim() !== '';
  if (!int(o.items) || o.items < REQ_LIMIT.items[0] || o.items > REQ_LIMIT.items[1]) return `문항 수는 ${REQ_LIMIT.items[0]}~${REQ_LIMIT.items[1]} 사이로 하세요.`;
  if (o.diff.length !== 5 || o.diff.some((v) => !int(v) || v < 0) || o.diff.reduce((a, b) => a + Number(b), 0) !== 100) return '난이도 비율의 합이 100이 되게 하세요.';
  if (o.cog.length !== 3 || o.cog.some((v) => !int(v) || v < 0) || o.cog.reduce((a, b) => a + Number(b), 0) !== 100) return '인지 수준 비율의 합이 100이 되게 하세요.';
  if (!int(o.figures) || o.figures < 0 || o.figures > o.items) return '그림 문항 수는 0 이상, 문항 수 이하로 하세요.';
  if (o.exam && (!int(o.minutes) || o.minutes < REQ_LIMIT.minutes[0] || o.minutes > REQ_LIMIT.minutes[1])) return `제한 시간은 ${REQ_LIMIT.minutes[0]}~${REQ_LIMIT.minutes[1]}분 사이로 하세요.`;
  if (String(o.wrong || '').length > REQ_LIMIT.wrong) return `자주 보이는 오류는 ${REQ_LIMIT.wrong}자 안으로 쓰세요.`;
  return '';
}
/**
 * 요청문. o: { items, diff[5], cog[3], figures, exam, minutes, wrong }, guide: scopeGuide() 결과.
 * 첫 줄은 스킬 호출, 끝은 "요약 확인 없이 바로 만들어 줘"(스킬이 확인 단계를 건너뜀).
 */
export function itemRequest(o, guide) {
  const d = splitCount(Number(o.items), o.diff.map(Number)), c = splitCount(Number(o.items), o.cog.map(Number));
  const part = (names, cnt, pc) => names.map(([, t], i) => `${t} ${cnt[i]}문항(${pc[i]}%)`).join(', ');
  const wrong = String(o.wrong || '').trim();
  const lines = [
    '/단원-평가-문항-개발',
    '아래 출제 범위와 조건으로 문항 세트(edutech-item-set)를 만들어 줘. 범위의 출판사·교과서·단원·차시·쪽수는 그대로 쓰고, 2절의 단계별 질문은 하지 마.',
    '',
    '[출제 범위]',
    '```json', JSON.stringify(guide, null, 2), '```',
    '',
    '[조건]',
    `- 문항 수: ${o.items}개`,
    `- 난이도(5수준 diff): ${part(REQ_DIFF, d, o.diff)}`,
    `- 인지 수준(cog): ${part(REQ_COG, c, o.cog)}`,
    `- 그림(figure) 문항: ${o.figures}개 이상. 그림마다 alt를 쓰고 정답을 알려 주지 않기`,
    o.exam ? `- 시험(exam)도 함께 만들기: 제한 시간 ${o.minutes}분` : '- 시험(exam)은 만들지 않기',
    wrong ? `- 학생들에게 자주 보이는 오류: ${wrong}\n  → 이 오류를 오답 선택지(verdict mis)의 오개념 코드와 remedy에 반영하고, 앞의 코드(F09 같은)는 앱 오개념 사전의 코드이니 그대로 써 줘` : '- 자주 보이는 오류: 없음(단원의 대표 오개념으로 설계)',
    '- 범위가 좁아 문항 수를 못 채우면 문항 수를 줄이고 이유를 알려 줘',
    o.pdf === false ? '- 결과는 json 코드 블록 하나만 줘(PDF는 만들지 않기)' : '- 결과는 json 코드 블록 하나와 PDF 3개(시험지·정답지·평가 안내)로 줘',
    '',
    '요약 확인 없이 바로 만들어 줘.',
  ];
  return lines.join('\n');
}


// ---------- 문항 수정 요청문 ----------
// 문항 은행에서 고른 문항을 edutech-item-set 모양으로 되돌려 보내고, 고칠 내용을 적어 스킬에 붙여넣을 글을 만든다.
export const REVISE_EDITS = [
  ['shorten', '문장 줄이기', '문제와 선택지의 글을 읽기 쉽게 줄인다(뜻·정답은 그대로)'],
  ['reason', '이유 고르기로 바꾸기', '답과 그 이유를 함께 고르는 형태로 바꾼다(선택지 4~5개 유지)'],
  ['harder', '난이도 올리기', '한 수준 어렵게 한다(기초→하→중→상→최상, 출제 범위 안에서만)'],
  ['easier', '난이도 내리기', '한 수준 쉽게 한다(최상→상→중→하→기초)'],
  ['figure', '그림 추가', '진단에 도움이 되는 SVG 그림(figure)을 넣는다(alt 필수, 정답을 알려 주지 않기)'],
];
export const REVISE_NOTE_MAX = 300;
/** 앱에 저장된 문항들 → edutech-item-set(version 1). 가져오기의 반대 방향. criteria·mis는 앱 목록(id로 코드를 찾는다) */
export function itemsToSet(items, { criteria = [], mis = [], title = '' } = {}) {
  const crit = new Map(criteria.map((c) => [c.id, c])), misMap = new Map(mis.map((x) => [x.id, x]));
  const first = items[0] || {};
  const usedC = new Map(), usedM = new Map(), passages = new Map();
  const fg = (f) => (f ? { svg: f.svg, alt: f.alt, ...(f.caption ? { caption: f.caption } : {}) } : undefined);
  const out = items.map((it) => {
    const c = crit.get(it.cid);
    if (c) usedC.set(normCode(c.code), { code: normCode(c.code), text: c.text });
    const r = { criterion: c ? normCode(c.code) : '', prompt: it.prompt };
    if (it.passage || it.passageFigure) {
      const id = it.pgroup || `P${passages.size + 1}`;
      if (!passages.has(id)) passages.set(id, { id: id.slice(0, 20), ...(it.passageTitle ? { title: it.passageTitle } : {}), ...(it.passage ? { text: it.passage } : {}), ...(it.passageFigure ? { figure: fg(it.passageFigure) } : {}) });
      r.passage = id.slice(0, 20);
    }
    if (it.figure) r.figure = fg(it.figure);
    r.choices = (it.choices || []).map((ch) => {
      const x = { text: ch.text || '', verdict: ch.verdict, score: ch.score };
      const mi = ch.mid ? misMap.get(ch.mid) : null;
      if (mi) { x.misconception = mi.code; usedM.set(mi.code, { code: mi.code, name: mi.name, ...(mi.ccode ? { criterion: normCode(mi.ccode) } : {}), ...(mi.remedy ? { remedy: mi.remedy } : {}) }); }
      if (ch.fb) x.feedback = ch.fb;
      if (ch.note) x.note = ch.note;
      if (ch.fig) x.figure = fg(ch.fig);
      return x;
    });
    for (const [k, v] of [['element', it.element], ['cog', it.cog], ['diff', it.diff], ['read', it.read], ['points', it.points], ['use', it.use], ['explain', it.explain], ['explainTeacher', it.explainT], ['publisher', it.publisher], ['book', it.book], ['lesson', it.lesson], ['page', it.page]]) if (v !== undefined && v !== '' && v !== null) r[k] = v;
    return r;
  });
  return {
    format: 'edutech-item-set', version: 1, title: title || '수정할 문항', subject: first.subject || '수학', grade: first.grade ?? 3, semester: first.semester ?? null, unit: first.unit || '',
    criteria: [...usedC.values()], misconceptions: [...usedM.values()], ...(passages.size ? { passages: [...passages.values()] } : {}), items: out,
  };
}
/** 수정 요청문. o: { edits: REVISE_EDITS 키[], note, pdf }, set: itemsToSet 결과(고른 문항만 들어 있음) */
export function reviseRequest(o, set) {
  const picks = REVISE_EDITS.filter(([k]) => (o.edits || []).includes(k));
  const note = String(o.note || '').trim();
  const lines = [
    '/단원-평가-문항-개발',
    `아래 문항 세트(edutech-item-set)의 문항 ${set.items.length}개를 수정해 줘. 새 대화에서 붙여넣은 것이니 아래 내용만으로 진행하고 2절의 단계별 질문은 하지 마.`,
    '',
    '[수정 내용]',
    ...picks.map(([, t, d]) => `- ${t}: ${d}`),
    ...(note ? [`- 추가 요청: ${note}`] : []),
    '',
    '[지킬 것]',
    '- items의 문항 수와 순서를 그대로 둔다. 문항을 빼거나 더하지 않는다. 번호는 JSON의 items 순서(1번부터)이다.',
    '- 요청과 상관없는 부분(성취기준 criterion, lesson·page, publisher·book, 정답 위치, 배점)은 바꾸지 않는다. 정답 위치는 처음과 같은 번째 선택지로 유지한다.',
    '- 고친 문항은 정답·선택지별 feedback·explain·explainTeacher·오개념(misconception)을 함께 다시 쓰고, 정답이 정확히 1개인지 직접 풀어 확인한다.',
    '- 난이도 올리기·내리기를 하면 diff 값을 바꾸고, 세트의 난이도 분포가 요청 전과 달라지면 마지막에 알려 준다. 출제 범위(lesson·page) 밖의 개념은 쓰지 않는다.',
    '- 글자 수 제한과 SVG 규칙은 스킬 6절을 따른다.',
    o.pdf === false ? '- 결과는 수정한 전체 세트를 json 코드 블록 하나로 준다(PDF는 만들지 않기).' : '- 결과는 수정한 전체 세트를 json 코드 블록 하나로 주고, 시험지·정답지·평가 안내 PDF 3개도 같은 내용으로 만들어 줘.',
    '',
    '[현재 문항 세트]',
    '```json', JSON.stringify(set, null, 2), '```',
    '',
    '요약 확인 없이 바로 만들어 줘.',
  ];
  return lines.join('\n');
}
/** 수정본 plan이 보낸 문항과 짝이 맞는가(개수가 같고 오류가 없다). 문항 순서대로 짝을 짓는다 */
export function matchRevision(plan, ids) {
  if (!plan || plan.errors.length || plan.dictOnly) return false;
  return Array.isArray(ids) && ids.length > 0 && plan.items.length === ids.length;
}
/** 수정본을 옛 문항 자리에 넣을 값. 성취기준·정답 위치처럼 바뀌면 안 되는 것은 옛 것을 지키고, 바뀐 것을 알려 준다 */
export function reviseDiff(old, next) {
  const notes = [];
  const key = (it) => (it.choices || []).findIndex((c) => c.verdict === 'correct');
  if (old.cid !== next.cid) notes.push('성취기준이 바뀌었습니다.');
  if (key(old) !== key(next)) notes.push(`정답 위치가 ${key(old) + 1}번에서 ${key(next) + 1}번으로 바뀌었습니다.`);
  if ((old.diff || 'mid') !== (next.diff || 'mid')) notes.push(`난이도 ${DIFF[old.diff || 'mid']} → ${DIFF[next.diff || 'mid']}`);
  if ((old.choices || []).length !== (next.choices || []).length) notes.push(`선택지 ${old.choices.length}개 → ${next.choices.length}개`);
  if (old.lesson !== next.lesson || old.page !== next.page) notes.push('차시·쪽수가 바뀌었습니다.');
  return notes;
}
/** 고른 문항 묶음의 난이도·인지 수준 분포(%) */
export function distOf(items) {
  const n = items.length || 1;
  const pc = (keys, f) => keys.map((k) => Math.round((items.filter((it) => (f(it) || '') === k).length / n) * 100));
  const diff = pc(Object.keys(DIFF), (it) => it.diff || 'mid'), cog = pc(Object.keys(COG), (it) => it.cog || 'apply');
  const fix = (a) => { a[Math.floor(a.length / 2)] += 100 - a.reduce((x, y) => x + y, 0); return a; };
  return { diff: fix(diff), cog: fix(cog) };
}
// ---------- 재시험 요청문 ----------
/** "분수 단원평가 2회차" → { base: '분수 단원평가', round: 2 } (회차가 없으면 1회차) */
export function roundOf(title) {
  const m = String(title || '').trim().match(/^(.*?)\s*(\d+)회차$/);
  return m ? { base: m[1].trim(), round: Number(m[2]) } : { base: String(title || '').trim(), round: 1 };
}
/** 같은 이름 시험들 가운데 다음 회차 제목 (60자 안) */
export function nextRoundTitle(title, titles = []) {
  const { base, round } = roundOf(title);
  const top = Math.max(round, ...titles.map((t) => { const r = roundOf(t); return r.base === base ? r.round : 0; }));
  const suffix = ` ${top + 1}회차`;
  return base.slice(0, 60 - suffix.length) + suffix;
}
/**
 * 재시험 요청문. src: { title, exam(다음 회차 제목), items(1회차 문항), guide(edutech-scope|null), minutes, pdf, focus: [{code,name}], extra(이전 회차들의 문제) }
 * 1회차의 범위·문항 수·난이도·인지 수준을 그대로 쓰고, 이전 문제는 usedPrompts(앞 80자)로 보내 같거나 비슷한 문제를 막는다.
 */
export function retestRequest(src) {
  const items = src.items || [];
  const { diff, cog } = distOf(items);
  const d = splitCount(items.length, diff), c = splitCount(items.length, cog);
  const part = (names, cnt, pc) => names.map(([, t], i) => `${t} ${cnt[i]}문항(${pc[i]}%)`).join(', ');
  const used = [...new Set([...(src.extra || []), ...items.map((it) => it.prompt)].map((p) => String(p || '').slice(0, 80)).filter(Boolean))];
  const figs = items.filter((it) => it.figure || (it.choices || []).some((x) => x.fig)).length;
  const focus = src.focus || [];
  const lines = [
    '/단원-평가-문항-개발',
    `아래는 "${src.title}"의 재시험이다. 같은 범위와 분포로 새 문항 세트(edutech-item-set)를 만들어 줘. 2절의 단계별 질문은 하지 마.`,
    '',
    '[출제 범위]',
    ...(src.guide ? ['```json', JSON.stringify(src.guide, null, 2), '```'] : ['(저장된 출제 범위가 없음: 문항의 lesson·page를 보고 같은 단원 안에서 출제)']),
    '',
    '[조건 — 1회차와 같게]',
    `- 시험 제목(exam.title과 title): ${src.exam}`,
    `- 문항 수: ${items.length}개`,
    `- 난이도(5수준 diff): ${part(REQ_DIFF, d, diff)}`,
    `- 인지 수준(cog): ${part(REQ_COG, c, cog)}`,
    `- 그림(figure) 문항: ${figs}개 이상. 그림마다 alt를 쓰고 정답을 알려 주지 않기`,
    `- 제한 시간(exam.limitMin): ${src.minutes}분`,
    '',
    '[중복 방지]',
    '- 아래 usedPrompts와 같거나 비슷한 문제(숫자만 바꾼 것 포함)는 만들지 않는다.',
    '```json', JSON.stringify({ usedPrompts: used }, null, 2), '```',
    '',
    ...(focus.length ? ['[강화할 오개념]', `- ${focus.map((x) => `${x.code} ${x.name}`).join(', ')}: 이 오개념을 오답 선택지(verdict mis)로 쓰는 문항 비중을 늘리고, 앞의 코드는 앱 오개념 사전의 코드이니 그대로 써 줘`, ''] : []),
    '- 범위가 좁아 문항 수를 못 채우면 문항 수를 줄이고 이유를 알려 줘',
    src.pdf === false ? '- 결과는 json 코드 블록 하나만 줘(PDF는 만들지 않기)' : '- 결과는 json 코드 블록 하나와 PDF 3개(시험지·정답지·평가 안내)로 줘',
    '',
    '요약 확인 없이 바로 만들어 줘.',
  ];
  return lines.join('\n');
}

// ---------- 보호자 안내문 (STAGE18.md "보호자 안내") ----------
// 점수·퍼센트·반 평균·순위·수준 이름("집중 지원")은 보호자에게 보이지 않는다. 쉬운 말 3단계와 교사가 고친 글만.
export const PARENT_LEVELS = {
  reach: { icon: '●', t: '잘 알고 있어요', n: 3 },
  support: { icon: '◐', t: '조금 더 연습하면 좋아요', n: 2 },
  focus: { icon: '○', t: '함께 더 살펴봐요', n: 1 },
};
/** 푼 문항이 적어 수준을 정하지 않은 성취기준(level 'ref')은 단계 막대에 넣지 않고 이 제목 아래 따로 알린다(빠진 것처럼 보이지 않게) */
export const REF_NOTE = '푼 문항이 적어 수준을 정하지 않은 내용';
export const PR_LIMIT = { crit: 12, label: 100, text: 400, review: 4, lesson: 80, page: 12, conf: 160 };

const clip = (s, n) => String(s || '').trim().slice(0, n);
/** 글자 수를 넘으면 낱말 사이에서 끊고 "…"을 붙인다 */
const clipWord = (s, n) => {
  const t = String(s || '').trim();
  if (t.length <= n) return t;
  const cut = t.slice(0, n - 1);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), Math.floor(n / 2))).replace(/[\s,·]+$/, '')}…`;
};
// 받침: 0xac00부터 28개씩(ㄴ = 4, ㄹ = 8)
const tailOf = (ch) => (ch >= '가' && ch <= '힣' ? (ch.charCodeAt(0) - 0xac00) % 28 : -1);
const dropTail = (w) => w.slice(0, -1) + String.fromCharCode(w.charCodeAt(w.length - 1) - tailOf(w.at(-1)));
const STEMS = [[/들을$/, '듣기'], [/물을$/, '묻기'], [/지을$/, '짓기'], [/도울$/, '돕기'], [/(만들|풀|열|놀|덜|늘|(?:^|\s)알)$/, '$1기']];
const PLAIN = [[/만든$/, '만들기'], [/푼$/, '풀기'], [/(^|\s)안$/, '$1알기'], [/는$/, '기']];
/** 성취기준 문장 끝을 보호자가 읽기 쉬운 이름꼴로: "…계산할 수 있다." → "…계산하기". 모르는 모양은 그대로 둔다 */
export function easyLabel(text) {
  const t = String(text || '').replace(/^\[[^\]]*\]\s*/, '').trim().replace(/[.。]$/, '');
  const can = /^(.*\S)\s*수\s*있다$/.exec(t);
  if (can) {
    const w = can[1];
    for (const [re, to] of STEMS) if (re.test(w)) return w.replace(re, to);
    if (/[^\s]을$/.test(w)) return w.replace(/을$/, '기');
    return tailOf(w.at(-1)) === 8 ? `${dropTail(w)}기` : t;
  }
  const plain = /^(.*\S)다$/.exec(t);
  if (plain && tailOf(plain[1].at(-1)) === 4) {
    const w = plain[1];
    for (const [re, to] of PLAIN) if (re.test(w)) return w.replace(re, to);
    return `${dropTail(w)}기`;
  }
  return t;
}
/** 성취기준 문구 → 보호자용 제목 초안(교사가 더 쉬운 말로 고칠 수 있다) */
const critLabel = (c) => clipWord(easyLabel(c.text || c.code), PR_LIMIT.label);

/** 제목 목록 → "‘가’ 등 3가지 내용". 제목 전체는 표에 있으므로 하나만 보기로 든다 */
const labelPhrase = (labels) => (labels.length > 1 ? `‘${labels[0]}’ 등 ${labels.length}가지 내용` : `‘${labels[0]}’ 내용`);
const goodSentence = (labels) => (labels.length ? `${labelPhrase(labels)}을 잘 알고 있어요.` : '');
const moreSentence = (labels) => (labels.length ? `${labelPhrase(labels)}은 조금 더 함께 연습하면 좋아요.` : '');
const labelsBy = (crit, lvs) => lvs.flatMap((lv) => crit.filter((c) => !c.hide && c.level === lv).sort((a, b) => (b.pin ? 1 : 0) - (a.pin ? 1 : 0)).map((c) => c.label));
/** 잘한 점·도울 점 글 초안(안내문·학기 안내서 공통): 표에 있는 내용 수와 맞춘다("‘가’ 등 3가지 내용") */
export const autoText = (crit) => ({ good: goodSentence(labelsBy(crit, ['reach'])), more: moreSentence(labelsBy(crit, ['focus', 'support'])) });
/** 교사가 손대지 않은 자동 글인가: 자동 글의 모양이면서 따옴표 안의 제목이 모두 그 초안의 내용일 때(예전 자동 글 "‘가’, ‘나’ 내용을 …"도 포함) */
export function isAutoText(text, sub, which) {
  if (!text) return !(sub.crit || []).some((c) => (which === 'good' ? c.level === 'reach' : c.level === 'support' || c.level === 'focus'));
  const tail = which === 'good' ? ' 내용을 잘 알고 있어요.' : ' 내용은 조금 더 함께 연습하면 좋아요.';
  if (!text.endsWith(tail)) return false;
  const rest = (sub.crit || []).map((c) => `‘${c.label}’`).sort((a, b) => b.length - a.length)
    .reduce((t, q) => t.split(q).join(''), text.slice(0, -tail.length));
  return /^[,\s]*(등 \d+가지)?$/.test(rest);
}
/** 단계·제목·보이기를 고칠 때(change) 손대지 않은 자동 글도 함께 맞춘다. sub를 그 자리에서 바꾼다 */
export function editSub(sub, change) {
  const auto = { good: isAutoText(sub.good || '', sub, 'good'), more: isAutoText(sub.more || '', sub, 'more') };
  change();
  const now = autoText(sub.crit);
  for (const k of ['good', 'more']) if (auto[k]) sub[k] = now[k];
}

/** 집에서 해 볼 일 초안: 교과서에서 다시 볼 곳이 있으면 그곳, 없으면 연습할 내용. 교사용 지도 방향(오개념 remedy)은 쓰지 않는다 */
function homeTip(review, more) {
  const ask = '아이가 자기 말로 설명해 보게 해 주세요. 막히는 부분은 함께 읽어 보면 좋아요.';
  if (review.length) {
    const r = review[0];
    return `교과서${r.page ? ` ${pageText(r.page)}` : ''} ‘${r.lesson}’ 부분을 함께 펴고, ${ask}`;
  }
  return more.length ? `‘${more[0]}’ 내용이 나오는 교과서 부분을 함께 펴고, ${ask}` : '';
}

/**
 * 성취기준별 "헷갈린 점": 그 성취기준 문항에서 학생이 고른 오답 선택지의 학생용 피드백(fb) 하나.
 * 같은 오개념을 2문항 이상에서 고른 것 → 오개념 → 부분 이해 → 실수·추측 순으로 먼저, 같으면 시험 문항 순서. 수식 표기는 그대로 둔다(보호자 화면이 그린다)
 */
export function confusionOf(exam, key, res) {
  return Object.fromEntries(Object.entries(confusionPick(exam, key, res)).map(([cid, v]) => [cid, v.fb]));
}
/** confusionOf와 같은 고르기. 고른 오답의 오개념 번호(mid)도 함께 돌려준다: { cid: { fb, mid } } */
function confusionPick(exam, key, res) {
  const rank = { mis: 1, partial: 2, slip: 3 };
  const out = {};
  const best = {};
  for (const x of exam.items || []) {
    const it = key.items?.[x.id];
    const r = res.perItem?.[x.id];
    if (!it?.cid || !r || r.choice == null || !rank[r.verdict]) continue;
    const fb = clip(it.choices?.[r.choice]?.fb, PR_LIMIT.conf);
    if (!fb) continue;
    const w = (r.verdict === 'mis' && r.mid && (res.patterns?.[r.mid] || 0) >= 2 ? 0 : rank[r.verdict]);
    if (best[it.cid] == null || w < best[it.cid]) { best[it.cid] = w; out[it.cid] = { fb, mid: r.verdict === 'mis' ? r.mid || null : null }; }
  }
  return out;
}

/**
 * 집에서 할 활동 초안: "헷갈린 점"으로 보이는 성취기준(더 살펴볼 것부터) 중, 고른 오답의 오개념에 맞는 글이 있는 첫 번째.
 * 글은 homeact/(AI 초안). 오개념 사전 코드(key.mis[mid].code)로 찾는다. 없으면 ''. 교사가 확인·수정·삭제한다(tip 칸)
 */
export function homeActDraft(exam, key, res, crit) {
  const pick = confusionPick(exam, key, res);
  const byCode = new Map(Object.entries(key.criteria || {}).map(([cid, c]) => [normCode(c.code), cid]));
  for (const lv of ['focus', 'support']) {
    for (const c of crit) {
      if (c.level !== lv || !c.conf) continue;
      const mid = pick[byCode.get(c.code)]?.mid;
      const a = mid ? homeActOf(key.mis?.[mid]?.code) : null;
      if (a) return `${a.act}\n이렇게 말하면 된 거예요: ${a.say}`;
    }
  }
  return '';
}

/**
 * 학생 한 명의 안내문 초안. res = gradeAttempt 결과, key = 정답지 사본({criteria, mis}).
 * 반환: { title, crit:[{code,label,level,subj,unit}], good, more, tip, note } — 교사가 확인·수정한 뒤 공개한다.
 * 푼 문항이 적어 수준을 정하지 않은 줄(level 'ref')은 판정한 줄 뒤에 둔다. tip은 보호자가 할 수 있는 활동(homeTip).
 */
export function parentReportDraft(exam, key, res) {
  const conf = confusionOf(exam, key, res);
  const crit = Object.entries(res.perCriterion || {}).map(([cid, pc]) => {
    const c = key.criteria?.[cid] || {};
    const units = Object.values(key.items || {}).filter((it) => it.cid === cid && it.unit).map((it) => String(it.unit));
    const unit = [...new Set(units)].sort((a, b) => units.filter((u) => u === b).length - units.filter((u) => u === a).length)[0] || '';
    return { code: normCode(c.code), label: critLabel(c), level: pc.ref ? 'ref' : pc.level, subj: critSubject(c), unit: clip(unit, 40), got: pc.got, max: pc.max, ...(conf[cid] ? { conf: conf[cid] } : {}) };
  }).filter((c) => c.label).sort((a, b) => (a.level === 'ref') - (b.level === 'ref') || a.code.localeCompare(b.code, 'ko')).slice(0, PR_LIMIT.crit);
  const more = labelsBy(crit, ['focus', 'support']);
  const review = reviewPlaces(studentView(exam, key, res), PR_LIMIT.review);
  return {
    title: exam.title,
    score: { got: res.score, max: res.max, reach: exam.levels?.reach ?? DEFAULTS.reach },
    crit,
    ...autoText(crit),
    tip: clip(homeActDraft(exam, key, res, crit) || homeTip(review, more), PR_LIMIT.text),
    review,
    note: '',
  };
}

/** 얻은 점수·배점(0 이상 숫자, 얻은 점수는 배점 이하). 아니면 {} */
const cnum = (g, m) => { const a = Number(g), b = Number(m); return Number.isFinite(a) && Number.isFinite(b) && b > 0 && a >= 0 && a <= b ? { got: Math.round(a * 100) / 100, max: Math.round(b * 100) / 100 } : {}; };

/** 저장 전 정리: 글자 수 제한, 허용된 단계만, 빈 제목 줄 제거. 규칙(firestore.rules validParentReport)과 같은 상한 */
export function cleanParentReport(r) {
  return {
    title: clip(r.title, 60),
    crit: (r.crit || []).filter((c) => (PARENT_LEVELS[c.level] || c.level === 'ref') && clip(c.label, 1)).slice(0, PR_LIMIT.crit)
      .map((c) => ({ code: clip(c.code, 20), label: clip(c.label, PR_LIMIT.label), level: c.level, subj: clip(c.subj, 10), unit: clip(c.unit, 40), ...cnum(c.got, c.max), ...(clip(c.conf, 1) ? { conf: clip(c.conf, PR_LIMIT.conf) } : {}) })),
    ...(r.score && cnum(r.score.got, r.score.max).max ? { score: { ...cnum(r.score.got, r.score.max), ...(Number(r.score.reach) > 0 && Number(r.score.reach) <= 100 ? { reach: Math.round(Number(r.score.reach)) } : {}) } } : {}),
    good: clip(r.good, PR_LIMIT.text), more: clip(r.more, PR_LIMIT.text), tip: clip(r.tip, PR_LIMIT.text), note: clip(r.note, PR_LIMIT.text),
    review: (r.review || []).filter((x) => clip(x.lesson, 1)).slice(0, PR_LIMIT.review).map((x) => ({ lesson: clip(x.lesson, PR_LIMIT.lesson), page: clip(x.page, PR_LIMIT.page) })),
  };
}

/** 도달 기준 점수(배점 × 기준%, 점 단위로 올림. 배점이 정수라 11.2점이면 12점). 기준이 없으면 0 */
export const reachPoints = (sc) => (sc?.max > 0 && sc.reach > 0 ? Math.ceil(Math.round(sc.max * sc.reach * 100) / 10000) : 0);

/**
 * 보호자 안내문 맨 위 한 줄 요약(저장하지 않고 안내문에서 만든다). 비교는 도달 기준과 내용 수뿐, 다른 학생과 견주지 않는다.
 * 말투는 부드럽게: 기준에 못 미쳐도 "남았어요", 약한 내용은 "함께 살펴보면 좋아요"
 */
export function parentSummary(r) {
  const crit = (r.crit || []).filter((c) => PARENT_LEVELS[c.level]);
  const need = reachPoints(r.score);
  const parts = [];
  if (need) parts.push(r.score.got * 100 >= r.score.max * r.score.reach ? `도달 기준(${need}점)을 넘었어요.` : `도달 기준(${need}점)까지 ${Math.round((need - r.score.got) * 100) / 100}점 남았어요.`);
  const reach = crit.filter((c) => c.level === 'reach');
  if (crit.length) {
    parts.push(reach.length === crit.length ? `살펴본 ${crit.length}가지 내용을 모두 잘 알고 있어요.` : `살펴본 ${crit.length}가지 내용 중 ${reach.length}가지를 잘 알고 있어요.`);
    const weak = crit.find((c) => c.level === 'focus') || crit.find((c) => c.level === 'support');
    if (weak) parts.push(`‘${weak.label}’ 내용은 함께 더 살펴보면 좋아요.`);
  }
  return parts.join(' ');
}

/** 교사가 안내문을 열어 봐야 하는 이유(없으면 빈 배열). 학생당 30초 확인을 위해 이유가 있는 학생만 펼친다 */
export function needsLook(r) {
  const out = [];
  const all = r.crit || [];
  if (!all.length) out.push('내용이 없어요');
  else if (all.filter((c) => c.level === 'ref').length * 2 >= all.length) out.push('푼 문항이 적은 내용이 많아요');
  if (all.some((c) => String(c.label || '').length > 70)) out.push('내용 이름이 길어요');
  if (all.some((c) => c.level !== 'reach' && c.level !== 'ref' && !c.conf) && all.some((c) => c.conf)) out.push('헷갈린 점이 빈 내용이 있어요');
  return out;
}

/** 이전 안내문과 비교한 변화: 같은 성취기준 코드의 단계가 올랐으면 'up', 같으면 'same', 내려갔으면 'down', 비교할 것이 없으면 ''. 보호자에게는 up·same만 보인다 */
export function levelChange(prev, cur) {
  const a = PARENT_LEVELS[prev]?.n;
  const b = PARENT_LEVELS[cur]?.n;
  if (!a || !b) return '';   // 참고용(0)·없음은 비교하지 않는다
  return b > a ? 'up' : b === a ? 'same' : 'down';
}
/** 공개된 안내문 목록(최근 먼저)에서 각 안내문의 성취기준별 변화를 붙인다. 같은 코드가 더 오래된 안내문에 있으면 그 중 가장 가까운 것과 비교 */
export function withChanges(reports) {
  return reports.map((r, i) => ({
    ...r,
    crit: (r.crit || []).map((c) => {
      const old = c.code ? reports.slice(i + 1).map((o) => (o.crit || []).find((x) => x.code === c.code && PARENT_LEVELS[x.level])).find(Boolean) : null;
      return { ...c, change: old ? levelChange(old.level, c.level) : '' };
    }),
  }));
}

/** 진도표 교사용 코드 만들기: 헷갈리는 글자(0 O 1 l I)를 뺀 12자. rand는 시험용으로 바꿀 수 있다 */
export const PACING_CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
export function makePacingCode(rand = (n) => crypto.getRandomValues(new Uint32Array(n))) {
  return Array.from(rand(12), (x) => PACING_CODE_CHARS[x % PACING_CODE_CHARS.length]).join('');
}
