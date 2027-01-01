// 문항 세트 가져오기(순수 함수). 외부 도구(예: Claude 스킬)가 만든 JSON을 읽어 검사하고, 앱 데이터(성취기준·오개념·문항)에 넣을 계획을 만든다.
// 형식 설명: docs/item-set-format.md, 예시: features/assessment/item-set-example.json. 테스트: tests/assessment.test.mjs
import { LIMITS, VERDICTS, COG, DIFF, READ, USE, CHOICE_MARKS, DEFAULTS, normCode, showCode, defaultScore, checkItem, similarItems, cleanSvg } from './model.js';

export const FORMAT = 'edutech-item-set';
export const VERSION = 1;
export const MAX_ITEMS = 100;
export const MAX_MIS = 400;   // 사전만 가져올 때 한 번에(Firestore 쓰기 묶음 한도 500 안)

// 영어 값과 한국어 값을 모두 받는다(사람이 고쳐 쓰기 쉽게)
const ALIAS = {
  verdict: { ...Object.fromEntries(Object.keys(VERDICTS).map((k) => [k, k])), 정답: 'correct', '부분 이해': 'partial', 부분이해: 'partial', 부분: 'partial', 오개념: 'mis', '실수·추측': 'slip', 실수: 'slip', 추측: 'slip', '실수/추측': 'slip' },
  cog: { ...Object.fromEntries(Object.keys(COG).map((k) => [k, k])), '지식·이해': 'know', 지식: 'know', 이해: 'know', 적용: 'apply', '추론·문제해결': 'reason', 추론: 'reason', 문제해결: 'reason' },
  diff: { ...Object.fromEntries(Object.keys(DIFF).map((k) => [k, k])), 기초: 'basic', 하: 'low', 중: 'mid', 상: 'high', 최상: 'top' },
  read: { ...Object.fromEntries(Object.keys(READ).map((k) => [k, k])), 낮음: 'low', 보통: 'mid', 높음: 'high' },
  use: { ...Object.fromEntries(Object.keys(USE).map((k) => [k, k])), 본평가: 'main', 보충: 'remedial', 심화: 'enrich' },
};
const pick = (kind, v, d) => (v == null || v === '' ? d : ALIAS[kind][String(v).trim()]);
const str = (v) => (v == null ? '' : String(v).trim());
// 그림 { svg, alt, caption } → 앱 형식(검사는 model.js checkFigure가 checkItem 안에서)
const fig = (f, caption = true) => {
  if (f == null || f === '') return null;
  if (typeof f !== 'object') return { svg: String(f), alt: '' };
  const out = { svg: cleanSvg(f.svg), alt: str(f.alt) };
  if (caption && str(f.caption)) out.caption = str(f.caption);
  return out;
};

/** 붙여넣은 글 → JSON. 코드 블록(```json … ```)으로 감싸져 있어도 읽는다. 실패하면 { error } */
export function parseSetText(text) {
  let t = String(text || '').trim().replace(/^﻿/, '');
  const fence = t.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fence) t = fence[1].trim();
  if (!t) return { error: '내용이 비었습니다.' };
  try { return { data: JSON.parse(t) }; } catch (e) {
    const pos = Number((/position (\d+)/.exec(e.message) || [])[1]);
    const line = Number.isFinite(pos) ? t.slice(0, pos).split('\n').length : null;
    return { error: `문항 파일 형식이 아닙니다${line ? ` (${line}번째 줄 근처)` : ''}. 괄호·쉼표·따옴표를 확인하세요.` };
  }
}

/**
 * 검사 + 계획.
 * app: { criteria: [{id, code, text}], mis: [{id, code, name}], bank: [문항] }
 * 반환: { errors: [글], warnings: [글], set: {title, subject, grade, semester, unit, exam}, newCriteria: [{code, subject, text}], newMis: [...],
 *         items: [{ item(앱 형식, cid·mid는 앱 id 또는 'new:코드'), errors, warnings, similar }] }
 * errors가 하나라도 있으면 가져오지 않는다.
 */
export function planImport(data, app) {
  const errors = [];
  const warnings = [];
  const out = { errors, warnings, set: null, newCriteria: [], newMis: [], items: [] };
  if (!data || typeof data !== 'object' || Array.isArray(data)) { errors.push('맨 바깥은 { … } 객체여야 합니다.'); return out; }
  if (data.format !== FORMAT) errors.push(`"format"은 "${FORMAT}"이어야 합니다.`);
  if (data.version !== VERSION) errors.push(`"version"은 ${VERSION}이어야 합니다.`);
  const subject = str(data.subject) || '수학';
  const grade = data.grade == null ? null : Number(data.grade);
  if (grade != null && !(Number.isInteger(grade) && grade >= 3 && grade <= 6)) errors.push('"grade"는 3~6 사이 정수입니다.');
  const semester = data.semester == null ? null : Number(data.semester);
  if (semester != null && ![1, 2].includes(semester)) errors.push('"semester"는 1 또는 2입니다.');
  if (subject.length > LIMITS.subject) errors.push(`"subject"는 ${LIMITS.subject}자까지입니다.`);
  const unit = str(data.unit);
  if (unit.length > LIMITS.itemUnit) errors.push(`"unit"은 ${LIMITS.itemUnit}자까지입니다.`);
  const title = str(data.title);
  if (title.length > LIMITS.title) errors.push(`"title"은 ${LIMITS.title}자까지입니다.`);
  const ex = data.exam && typeof data.exam === 'object' ? data.exam : {};
  const exam = {
    title: str(ex.title) || title,
    limitMin: ex.limitMin == null ? DEFAULTS.minutes : Number(ex.limitMin),
    reach: ex.levels?.reach ?? DEFAULTS.reach, support: ex.levels?.support ?? DEFAULTS.support,
  };
  if (!(Number.isInteger(exam.limitMin) && exam.limitMin >= 1 && exam.limitMin <= 120)) errors.push('"exam.limitMin"은 1~120 사이 정수(분)입니다.');
  if (!(exam.reach > exam.support && exam.support > 0 && exam.reach <= 100)) errors.push('"exam.levels"는 0 < support < reach ≤ 100 이어야 합니다.');
  out.set = { title, subject, grade, semester, unit, exam };

  // 성취기준: 앱에 있는 코드면 앱 것을 쓴다(파일 문구로 덮지 않음). 없으면 파일의 문구로 새로 등록
  const appCrit = new Map(app.criteria.filter((c) => c.code).map((c) => [normCode(c.code), c]));
  const fileCrit = new Map();
  (Array.isArray(data.criteria) ? data.criteria : []).forEach((c, i) => {
    const code = normCode(c?.code);
    const text = str(c?.text);
    const at = `criteria ${i + 1}`;
    if (!code) return errors.push(`${at}: "code"가 비었습니다.`);
    if (code.length > LIMITS.critCode) errors.push(`${at}: 코드가 너무 깁니다.`);
    if (text.length > LIMITS.critText) errors.push(`${showCode(code)}: 문구는 ${LIMITS.critText}자까지입니다.`);
    fileCrit.set(code, { code, text, subject: str(c?.subject) || subject });
  });
  if (data.criteria != null && !Array.isArray(data.criteria)) errors.push('"criteria"는 배열이어야 합니다.');
  const usedCodes = new Set();
  const cidOf = (code) => {
    const n = normCode(code);
    if (appCrit.has(n)) return appCrit.get(n).id;
    if (fileCrit.get(n)?.text) return `new:${n}`;
    return null;
  };

  // 오개념: 앱에 같은 코드가 있으면 앱 것, 없으면 파일의 misconceptions에서 새로 등록(AI 제안·검증 전)
  const appMis = new Map(app.mis.map((m) => [str(m.code), m]));
  const fileMis = new Map();
  if (data.misconceptions != null && !Array.isArray(data.misconceptions)) errors.push('"misconceptions"는 배열이어야 합니다.');
  (Array.isArray(data.misconceptions) ? data.misconceptions : []).forEach((m, i) => {
    const code = str(m?.code);
    const at = `misconceptions ${i + 1}${code ? ` (${code})` : ''}`;
    if (!code) return errors.push(`${at}: "code"가 비었습니다.`);
    if (code.length > LIMITS.misCode) errors.push(`${at}: 코드는 ${LIMITS.misCode}자까지입니다.`);
    const name = str(m?.name);
    if (!name) errors.push(`${at}: "name"이 비었습니다.`);
    const munit = str(m?.unit) || unit;   // 항목마다 "3학년 수와 연산"처럼 따로 적을 수 있다(없으면 세트 unit)
    if (munit.length > LIMITS.unit) errors.push(`${at}: unit은 ${LIMITS.unit}자까지입니다.`);
    const f = { code, ccode: normCode(m?.criterion), subject, unit: munit, lesson: str(m?.lesson), name, desc: str(m?.desc), typical: str(m?.typical), remedy: str(m?.remedy), basis: 'ai', verified: false };
    if (name.length > LIMITS.misName) errors.push(`${at}: 이름은 ${LIMITS.misName}자까지입니다.`);
    if (f.lesson.length > LIMITS.misLesson) errors.push(`${at}: lesson은 ${LIMITS.misLesson}자까지입니다.`);
    if (f.desc.length > LIMITS.misDesc) errors.push(`${at}: desc는 ${LIMITS.misDesc}자까지입니다.`);
    if (f.typical.length > LIMITS.misTypical) errors.push(`${at}: typical은 ${LIMITS.misTypical}자까지입니다.`);
    if (f.remedy.length > LIMITS.misRemedy) errors.push(`${at}: remedy는 ${LIMITS.misRemedy}자까지입니다.`);
    if (fileMis.has(code)) errors.push(`${at}: 같은 코드가 파일에 두 번 있습니다.`);
    fileMis.set(code, f);
  });
  // 지문·자료: 여러 문항이 하나를 함께 쓸 수 있다(국어·영어 지문, 사회·과학 표·그래프·그림 설명)
  const passages = new Map();
  if (data.passages != null && !Array.isArray(data.passages)) errors.push('"passages"는 배열이어야 합니다.');
  (Array.isArray(data.passages) ? data.passages : []).forEach((ps, i) => {
    const id = str(ps?.id);
    const at = `passages ${i + 1}${id ? ` (${id})` : ''}`;
    if (!id) return errors.push(`${at}: "id"가 비었습니다.`);
    if (id.length > 20) errors.push(`${at}: id는 20자까지입니다.`);
    if (passages.has(id)) errors.push(`${at}: 같은 id가 파일에 두 번 있습니다.`);
    const text = str(ps?.text);
    const ptitle = str(ps?.title);
    const pfig = fig(ps?.figure);
    if (!text && !pfig) errors.push(`${at}: "text"와 "figure"가 모두 비었습니다.`);
    if (text.length > LIMITS.passage) errors.push(`${at}: text는 ${LIMITS.passage}자까지입니다(지금 ${text.length}자).`);
    if (ptitle.length > LIMITS.passageTitle) errors.push(`${at}: title은 ${LIMITS.passageTitle}자까지입니다.`);
    passages.set(id, { id, title: ptitle, text, figure: pfig, used: 0 });
  });

  const usedMis = new Set();
  const midOf = (code) => {
    const c = str(code);
    if (appMis.has(c)) return appMis.get(c).id;
    if (fileMis.has(c)) return `new:${c}`;
    return null;
  };

  // 문항
  // 오개념 사전만 넣는 파일: "items": [] 이고 misconceptions가 있으면 사전만 가져온다
  out.dictOnly = Array.isArray(data.items) && data.items.length === 0 && fileMis.size > 0;
  if (out.dictOnly && fileMis.size > MAX_MIS) errors.push(`오개념 사전만 넣을 때는 한 번에 ${MAX_MIS}개까지입니다(지금 ${fileMis.size}). 나누어 가져오세요.`);
  if (!out.dictOnly && (!Array.isArray(data.items) || !data.items.length)) errors.push('"items"에 문항이 하나 이상 있어야 합니다(오개념 사전만 넣으려면 "items": [] 로 두고 "misconceptions"를 채우세요).');
  const items = Array.isArray(data.items) ? data.items : [];
  if (items.length > MAX_ITEMS) errors.push(`한 번에 ${MAX_ITEMS}문항까지 가져올 수 있습니다(지금 ${items.length}).`);
  items.slice(0, MAX_ITEMS).forEach((raw, i) => {
    const at = `문항 ${i + 1}`;
    const e = [];
    const w = [];
    const r = raw && typeof raw === 'object' ? raw : {};
    const code = normCode(r.criterion);
    const cid = code ? cidOf(code) : null;
    if (!code) e.push('"criterion"(성취기준 코드)이 비었습니다.');
    else if (!cid) e.push(`성취기준 ${showCode(code)}이 앱에 없고 파일 "criteria"에도 문구가 없습니다. 성취기준 탭에서 먼저 등록하거나 파일에 문구를 넣으세요.`);
    else usedCodes.add(code);
    const points = r.points == null ? 2 : Number(r.points);
    const enumOf = (kind, key, d) => {
      const v = pick(kind, r[key], d);
      if (!v) e.push(`"${key}" 값 "${r[key]}"을 알 수 없습니다(${Object.keys(ALIAS[kind]).filter((k) => /^[a-z]+$/.test(k)).join('·')} 중 하나).`);
      return v || d;
    };
    const it = {
      subject, grade: grade ?? 3, semester, unit, publisher: str(r.publisher), book: str(r.book), lesson: str(r.lesson), page: str(r.page), cid: cid || '', cid2: [], element: str(r.element),
      cog: enumOf('cog', 'cog', 'apply'), diff: enumOf('diff', 'diff', 'mid'), read: enumOf('read', 'read', 'low'), use: enumOf('use', 'use', 'main'),
      points, prompt: str(r.prompt), explain: str(r.explain), explainT: str(r.explainTeacher),
      source: 'ai', status: 'draft', version: 1, curriculum: '2022',
      choices: [],
    };
    if (r.passage != null && r.passage !== '') {
      const ps = passages.get(str(r.passage));
      if (!ps) e.push(`지문 "${r.passage}"이 파일 "passages"에 없습니다.`);
      else {
        ps.used += 1;
        Object.assign(it, { passage: ps.text, passageTitle: ps.title, pgroup: ps.id });
        if (ps.figure) it.passageFigure = ps.figure;
      }
    }
    if (r.figure != null && r.figure !== '') it.figure = fig(r.figure);
    const len = (v, max, name) => { if (v.length > max) e.push(`${name}은(는) ${max}자까지입니다(지금 ${v.length}자).`); };
    len(it.prompt, LIMITS.prompt, '"prompt"'); len(it.explain, LIMITS.explain, '"explain"'); len(it.explainT, LIMITS.explainT, '"explainTeacher"'); len(it.element, LIMITS.element, '"element"');
    len(it.publisher, LIMITS.publisher, '"publisher"'); len(it.book, LIMITS.book, '"book"'); len(it.lesson, LIMITS.lesson, '"lesson"'); len(it.page, LIMITS.page, '"page"');
    if (it.page && !/^\d+(~\d+)?$/.test(it.page)) e.push(`"page"는 12 또는 12~15 꼴이어야 합니다(지금 "${it.page}").`);
    if (!Array.isArray(r.choices)) e.push('"choices"가 배열이 아닙니다.');
    (Array.isArray(r.choices) ? r.choices : []).forEach((c0, j) => {
      const c = c0 && typeof c0 === 'object' ? c0 : { text: c0 };
      const mark = CHOICE_MARKS[j] || `${j + 1}번`;
      const verdict = pick('verdict', c.verdict, null);
      if (!verdict) e.push(`선택지 ${mark}: "verdict" 값 "${c.verdict ?? ''}"을 알 수 없습니다(correct·partial·mis·slip 중 하나).`);
      let mid = null;
      if (c.misconception != null && c.misconception !== '') {
        mid = midOf(c.misconception);
        if (!mid) e.push(`선택지 ${mark}: 오개념 "${c.misconception}"이 앱 오개념 사전에도, 파일 "misconceptions"에도 없습니다.`);
        else usedMis.add(str(c.misconception));
        if (verdict && verdict !== 'mis') w.push(`선택지 ${mark}: 오개념 판정이 아닌데 오개념이 연결되어 있어 연결을 뺍니다.`);
      }
      const text = str(c.text);
      const fb = str(c.feedback);
      const note = str(c.note);
      if (text.length > LIMITS.choice) e.push(`선택지 ${mark}: 글은 ${LIMITS.choice}자까지입니다.`);
      if (fb.length > LIMITS.fb) e.push(`선택지 ${mark}: feedback은 ${LIMITS.fb}자까지입니다.`);
      if (note.length > LIMITS.note) e.push(`선택지 ${mark}: note는 ${LIMITS.note}자까지입니다.`);
      const ch = { text, verdict: verdict || 'slip', score: c.score == null ? defaultScore(verdict, points) : Number(c.score), mid: verdict === 'mis' ? mid : null, fb, note };
      const cf = fig(c.figure, false);
      if (cf) ch.fig = cf;
      it.choices.push(ch);
    });
    // 앱의 문항 검사(정답 1개, 오개념 연결, 점수 규칙 등)를 그대로 쓴다. 성취기준이 'new:'여도 통과하도록 검사용 값을 넣는다.
    const chk = checkItem(it);
    for (const x of chk.errors) if (!e.includes(x) && !(x.includes('주 성취기준') && !cid)) e.push(x);
    w.push(...chk.warnings);
    const similar = similarItems({ ...it, id: null }, app.bank || [], 0.85).slice(0, 1).map((s) => ({ prompt: s.item.prompt, sim: Math.round(s.sim * 100) }));
    if (similar.length) w.push(`문항 은행에 비슷한 문항이 있습니다(${similar[0].sim}% 겹침): "${similar[0].prompt.slice(0, 40)}"`);
    out.items.push({ n: i + 1, code, item: it, errors: e.map((x) => `${at}: ${x}`), warnings: w.map((x) => `${at}: ${x}`), similar });
  });
  for (const x of out.items) errors.push(...x.errors);
  for (const x of out.items) warnings.push(...x.warnings);

  for (const ps of passages.values()) if (!ps.used) warnings.push(`지문 ${ps.id}: 어느 문항에도 쓰이지 않습니다.`);
  out.newCriteria = [...usedCodes].filter((c) => !appCrit.has(c)).map((c) => fileCrit.get(c));
  for (const c of fileCrit.values()) {
    const a = appCrit.get(c.code);
    if (a && c.text && a.text !== c.text) warnings.push(`${showCode(c.code)}: 앱에 이미 있는 성취기준이라 앱의 문구를 씁니다(파일 문구와 다름).`);
  }
  out.newMis = out.dictOnly ? [...fileMis.values()].filter((m) => !appMis.has(m.code)) : [...usedMis].filter((c) => !appMis.has(c)).map((c) => fileMis.get(c));
  const dup = [...fileMis.keys()].filter((c) => appMis.has(c));
  if (dup.length) warnings.push(`오개념 ${dup.join(', ')}: 앱 사전에 이미 있어 앱의 것을 씁니다.`);
  if (!out.dictOnly) for (const c of fileMis.keys()) if (!usedMis.has(c) && !appMis.has(c)) warnings.push(`오개념 ${c}: 어느 선택지에도 쓰이지 않아 넣지 않습니다.`);
  return out;
}

/** 참고 수준 알림(문항을 쓰는 데 지장이 없는 것). 이런 알림만 있으면 교사가 확인하고 누를 때 한 번에 '검수 완료'로 넣을 수 있다 */
export const SOFT_WARNINGS = ['오개념 선택지가 없습니다', '학생용 해설이 비었습니다'];
export const isSoft = (w) => SOFT_WARNINGS.some((t) => w.includes(t));
/** 참고 수준 알림만 있는 문항 수(비슷한 문항 알림은 따로 셈) */
export const softCount = (x) => x.warnings.filter(isSoft).length;
/** 알림이 없거나 참고 수준 알림뿐이어서(비슷한 문항 알림은 빼고) 교사가 확인하면 바로 '검수 완료'로 넣을 수 있는 문항인가 */
export const isClean = (x) => !x.errors.length && x.warnings.length - softCount(x) === (x.similar.length ? 1 : 0);
/** 참고 수준 알림이 있는 채로 넣게 되는 문항인가(화면 안내용) */
export const hasSoftOnly = (x) => isClean(x) && softCount(x) > 0;

/**
 * 가져온 문항 가운데 지금 만드는 시험에 넣을 것. 오류 없이 읽힌 문항은 건너뛰기로 뺀 것 말고 모두 파일 순서대로 넣는다
 * (알림이 있거나 보충·심화 용도여도 빼지 않는다. 알림 있는 문항은 초안으로 들어가 시험 화면에서 "검수 완료 아님"으로 보인다).
 * skip: 건너뛸 문항 번호, room: 시험에 남은 자리. 반환 { pick: 넣을 번호, held: 초안으로 들어가는 수, other: 0, over: 자리가 없어 은행에만 가는 수 }
 */
export function examPicks(items, { skip = new Set(), room = 50 } = {}) {
  const list = items.filter((x) => !skip.has(x.n) && !x.errors.length);
  const pick = list.slice(0, Math.max(0, room)).map((x) => x.n);
  const inExam = new Set(pick);
  return { pick, held: list.filter((x) => inExam.has(x.n) && !isClean(x)).length, other: 0, over: list.length - pick.length };
}

/**
 * 가져온 문항마다 시험에 들어가는지, 안 들어가면 왜인지(마지막 확인 단계에서 한눈에 보이게).
 * 반환 { rows: [{ n, state: 'in'|'draft'|'out', why }], counts: { in, draft, out } }
 * in: 검수 완료로 시험에 들어감, draft: 알림이 있어 초안으로 들어감, out: 시험에는 안 들어가고 은행에만(또는 아예 못 들어감).
 */
export function importOutcome(items, { skip = new Set(), room = 50 } = {}) {
  const { pick } = examPicks(items, { skip, room });
  const inExam = new Set(pick);
  const rows = items.map((x) => {
    if (x.errors.length) return { n: x.n, state: 'out', why: '오류가 있어 넣을 수 없음' };
    if (skip.has(x.n)) return { n: x.n, state: 'out', why: '비슷한 문항이 은행에 있어 건너뜀(고른 것)' };
    if (!inExam.has(x.n)) return { n: x.n, state: 'out', why: '시험에 자리가 없어 은행에만 저장(시험은 최대 50문항)' };
    return isClean(x) ? { n: x.n, state: 'in', why: '' } : { n: x.n, state: 'draft', why: '확인할 알림이 있어 초안으로 들어감(공개 전 은행에서 승인)' };
  });
  const counts = { in: 0, draft: 0, out: 0 };
  for (const r of rows) counts[r.state] += 1;
  return { rows, counts };
}
