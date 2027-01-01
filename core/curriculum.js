// 학교 교육과정 파일(HWP·HWPX·PDF) → 학사일정 자동 정리 (계산 부분: 화면·네트워크 없음, tests/curriculum.test.mjs).
// 흐름: 쪽마다 글 조각(runs: {text,x,y}) → 학사일정 쪽 찾기 → 달력 표의 날짜 풀기 → AI(또는 간이 규칙)로 이름·업무 정리 → 미리보기 → 반영.
// 파일은 교사 브라우저 안에서만 읽고, AI에는 학사일정 쪽의 글만(그림 없이) 보낸다. 읽기 부분은 core/curriculumread.js.
import { EVENT_TYPES, TITLE_MAX, ymd, parseYmd, addDays } from './schedule.js';

export const MAX_AI_CHARS = 12000;
export const MAX_PICK_PAGES = 6;
export const LONG_CLOSED_DAYS = 5;     // 휴업이 이보다 길면(방학 등) 날짜별 일정을 만들지 않고 학기 기간으로만 반영한다
const DAYS = ['일', '월', '화', '수', '목', '금', '토'];
const HANGUL_OR_LETTER = /[가-힣A-Za-z]/;

// ----- 쪽 찾기 -----

const KEYWORDS = ['학사일정', '재량휴업', '개교기념', '방학', '개학', '입학식', '졸업식', '종업식', '공휴일', '휴업일', '수업일수', '주요교육활동', '학기', '대체공휴', '여름방학', '겨울방학'];

/** 같은 줄(세로 위치가 비슷한) 글 조각끼리 묶어 왼쪽→오른쪽으로 */
export function toLines(runs, tol = 3.5) {
  const list = runs.filter((r) => String(r.text ?? '').trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const r of list) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(r.y - last.y) <= tol) { last.runs.push(r); } else lines.push({ y: r.y, runs: [r] });
  }
  for (const l of lines) l.runs.sort((a, b) => a.x - b.x);
  return lines;
}

/** 달력 표 머리줄(일 월 화 수 목 금 토)을 찾아 칸 위치를 돌려준다. 없으면 null */
export function findGrid(runs) {
  const heads = runs.filter((r) => r.text.length === 1 && DAYS.includes(r.text));
  const sorted = [...heads].sort((a, b) => a.y - b.y || a.x - b.x);
  for (let i = 0; i < sorted.length; i++) {
    const row = sorted.filter((r) => Math.abs(r.y - sorted[i].y) <= 3).sort((a, b) => a.x - b.x);
    for (let s = 0; s + 7 <= row.length; s++) {
      const win = row.slice(s, s + 7);
      if (win.every((r, k) => r.text === DAYS[k])) return { y: win[0].y, cols: win.map((r) => r.x) };
    }
  }
  return null;
}

/** 쪽 하나의 점수: 학사일정에 쓰는 낱말이 몇 가지 있는지(+달력 표가 있으면 가산) */
export function scorePage(runs) {
  const text = runs.map((r) => r.text).join(' ');
  let n = KEYWORDS.filter((k) => text.includes(k)).length;
  if (findGrid(runs)) n += 6;
  return n;
}

/**
 * 학사일정이 있을 법한 쪽 번호(0부터) 고르기. pages: [{ runs }].
 * 달력 표가 있는 쪽을 먼저 쓰고, 없으면 점수가 높은 쪽(낱말 3가지 이상)을 쓴다. 최대 MAX_PICK_PAGES쪽, 쪽 번호 순서.
 */
export function pickPages(pages) {
  const scored = pages.map((p, i) => ({ i, score: scorePage(p.runs), grid: !!findGrid(p.runs) }));
  const grids = scored.filter((s) => s.grid);
  const pool = grids.length ? grids : scored.filter((s) => s.score >= 3).sort((a, b) => b.score - a.score);
  return pool.slice(0, MAX_PICK_PAGES).map((s) => s.i).sort((a, b) => a - b);
}

/** '31', '31-33', '3,5-6' (사람이 보는 1부터 쪽 번호) → 0부터 번호 배열. 틀리면 null */
export function parsePageRange(text, total) {
  const out = new Set();
  for (const part of String(text || '').split(/[,\s]+/).filter(Boolean)) {
    const m = /^(\d{1,4})(?:-(\d{1,4}))?$/.exec(part);
    if (!m) return null;
    const a = Number(m[1]); const b = Number(m[2] || m[1]);
    if (a < 1 || b < a || b > total) return null;
    for (let p = a; p <= b; p++) out.add(p - 1);
  }
  return out.size && out.size <= 12 ? [...out].sort((a, b) => a - b) : null;
}

// ----- 학기 기간 -----

const RANGE_RE = /(\d)\s*학기\s*[:：(（]?\s*(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\s*\.?\s*[~∼-]\s*(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/g;
const p2 = (n) => String(n).padStart(2, '0');
const okDate = (y, m, d) => { const s = `${y}-${p2(m)}-${p2(d)}`; return ymd(parseYmd(s)) === s ? s : null; };

/** 글 → 학기 기간. '1학기 (2026.3.1. ~ 2026.8.17.)' 형식. 돌려줌 [{ term:1|2, start, end }] */
export function findTerms(text) {
  const out = new Map();
  for (const m of String(text || '').replace(/\s+/g, ' ').matchAll(RANGE_RE)) {
    const term = Number(m[1]);
    const start = okDate(m[2], m[3], m[4]); const end = okDate(m[5], m[6], m[7]);
    if ((term === 1 || term === 2) && start && end && start <= end && !out.has(term)) out.set(term, { term, start, end });
  }
  return [...out.values()].sort((a, b) => a.term - b.term);
}

const DATE_RANGE_RE = /(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})\s*\.?\s*[~∼]\s*(\d{4})\s*[.\-/]\s*(\d{1,2})\s*[.\-/]\s*(\d{1,2})/;

/**
 * 한 쪽 글에서 학기 이름과 기간이 떨어져 있을 때(예: '나. 2026학년도 2학기 … 2026.08.19.~2027.02.28.')의 보충.
 * 쪽에 '1학기'·'2학기' 중 하나만 있고 기간이 하나일 때만 인정한다. 돌려줌 { term, start, end } 또는 null
 */
export function findTermLoose(text) {
  const t = String(text || '').replace(/\s+/g, ' ');
  const terms = new Set([...t.matchAll(/([12])\s*학기/g)].map((m) => Number(m[1])));
  const m = DATE_RANGE_RE.exec(t);
  if (!m) return null;
  const start = okDate(m[1], m[2], m[3]); const end = okDate(m[4], m[5], m[6]);
  if (!start || !end || start > end) return null;
  // 쪽 제목에 먼저 나오는 학기를 쓴다
  const first = /([12])\s*학기/.exec(t);
  if (!first || terms.size < 1) return null;
  return { term: Number(first[1]), start, end };
}

/** 글에서 학년도(예: '2026학년도') */
export const findSchoolYear = (text) => { const m = /(20\d{2})\s*학년도/.exec(String(text || '')); return m ? Number(m[1]) : null; };

// ----- 달력 표 풀기 -----

// '4. ' · '3-13. ' · '1.5. '(월.일)
const NOTE_RE = /^\s*(?:(\d{1,2})\s*\.\s*(?=\d))?(\d{1,2})(?:\s*[-~∼]\s*(\d{1,2}))?\s*\.\s*/;
const isDayCell = (t) => t.length > 0 && t.length <= 3 && !HANGUL_OR_LETTER.test(t);

/**
 * 한 쪽의 달력 표를 풀어 오른쪽 칸의 '4. 재량휴업일' 같은 줄에 날짜를 붙인다.
 * start: 이 표 첫 주가 들어 있는 날(보통 학기 시작일). 맞지 않으면 날짜를 붙이지 않는다(resolved: false).
 * 돌려줌 { resolved, weeks:[{y,start}], notes:[{date,endDate,text,raw}], rest:[글 줄(달력 숫자 뺀 것)] }
 */
export function readGridPage(runs, start) {
  const grid = findGrid(runs);
  const lines = toLines(runs);
  if (!grid || !start) return { resolved: false, weeks: [], notes: [], rest: lines.map((l) => l.runs.map((r) => r.text).join(' ').trim()).filter(Boolean) };
  const right = grid.cols[6] + 40;
  const near = (x) => grid.cols.findIndex((c) => Math.abs(x - c) <= 14);
  // 날짜 칸: 머리줄 아래, 일~토 칸 위치에 놓인 짧은 숫자·기호
  const cells = runs.filter((r) => r.y > grid.y + 5 && near(r.x) >= 0 && isDayCell(r.text.trim()))
    .map((r) => ({ y: r.y, col: near(r.x), text: r.text.trim() })).sort((a, b) => a.y - b.y);
  const rows = [];
  for (const c of cells) {
    const last = rows[rows.length - 1];
    if (last && c.y - last.y <= 4) last.cells.push(c); else rows.push({ y: c.y, cells: [c] });
  }
  // 첫 주는 start가 든 주(일요일부터), 이후 7일씩. 숫자가 맞지 않는 줄(합계 줄 등)은 건너뛴다.
  let weekStart = addDays(start, -parseYmd(start).getDay());
  const weeks = [];
  for (const row of rows) {
    const nums = row.cells.filter((c) => /^\d{1,2}$/.test(c.text));
    if (nums.length < 3) continue;
    const ok = nums.every((c) => Number(c.text) === parseYmd(addDays(weekStart, c.col)).getDate());
    if (!ok) continue;
    weeks.push({ y: row.y, start: weekStart });
    weekStart = addDays(weekStart, 7);
  }
  const dateOf = (week, d, mo) => { for (let i = 0; i < 7; i++) { const s = addDays(week.start, i); if (parseYmd(s).getDate() === d && (!mo || parseYmd(s).getMonth() + 1 === mo)) return s; } return null; };
  const gaps = weeks.slice(1).map((w, i) => w.y - weeks[i].y).sort((a, b) => a - b);
  const maxDy = (gaps[Math.floor(gaps.length / 2)] || 30) * 1.6;   // 줄에서 이보다 멀리 떨어진 주에는 붙이지 않는다
  const notes = [];
  const rest = [];
  for (const line of lines) {
    const inGrid = line.runs.filter((r) => near(r.x) >= 0 && isDayCell(r.text.trim()) && r.x < right && line.y > grid.y + 5);
    const outside = line.runs.filter((r) => !inGrid.includes(r));
    // 오른쪽 칸에서 '번호.'로 시작하는 조각마다 한 항목
    const segs = [];
    for (const r of outside) {
      if (r.x > right && NOTE_RE.test(r.text)) segs.push({ x: r.x, text: r.text.replace(NOTE_RE, ''), m: NOTE_RE.exec(r.text) });
      else if (segs.length && r.x > right) segs[segs.length - 1].text += r.text;
    }
    const used = new Set();
    if (segs.length && weeks.length) {
      let idx = weeks.map((w, i) => ({ i, d: Math.abs(w.y - line.y) })).sort((a, b) => a.d - b.d)[0].i;
      for (const sg of segs) {
        const mo = sg.m[1] ? Number(sg.m[1]) : 0; const d1 = Number(sg.m[2]); const d2 = sg.m[3] ? Number(sg.m[3]) : null;
        const cand = weeks.map((w, i) => ({ w, i, d: Math.abs(w.y - line.y), at: dateOf(w, d1, mo) })).filter((c) => c.at && Math.abs(c.i - idx) <= 2 && c.d <= maxDy).sort((a, b) => a.d - b.d)[0];
        const text = sg.text.replace(/\s+/g, ' ').trim();
        if (!text) continue;
        if (cand) {
          let end = null;
          if (d2) for (let k = 1; k <= 45; k++) { const s = addDays(cand.at, k); if (parseYmd(s).getDate() === d2) { end = s; break; } }
          notes.push({ date: cand.at, endDate: end, text, raw: `${sg.m[0].trim()} ${text}` });
        } else notes.push({ date: null, endDate: null, text, raw: `${sg.m[0].trim()} ${text}` });
        used.add(sg.x);
      }
      if (segs.length) { used.add('line'); }
    }
    if (!used.has('line')) {
      const t = outside.map((r) => r.text).join(' ').replace(/\s+/g, ' ').trim();
      if (t) rest.push(t);
    }
  }
  const bullets = readBullets(runs, right, weeks, maxDy);
  if (bullets.length) {
    // 달력 오른쪽이 '▪이름(날짜)' 목록인 학교: 번호 형식으로 읽은 항목은 버리고 이쪽을 쓴다
    return { resolved: weeks.length >= 3, weeks, notes: bullets, rest: lines.map((l) => l.runs.filter((r) => r.x <= right).map((r) => r.text).join(' ').trim()).filter((t) => /[가-힣]{2,}/.test(t)) };
  }
  return { resolved: weeks.length >= 3, weeks, notes, rest };
}

// ----- '▪이름(날짜)' 목록 형식 -----

const BULLET_RE = /^\s*[▪•·●■◦▫○-]\s*/;
const PAREN_END_RE = /\(([^()]*)\)\s*$/;
const TOKEN_RE = /(?:(\d{1,2})\/)?(\d{1,2})(?:\s*[~∼-]\s*(?:(\d{1,2})\/)?(\d{1,2}))?/g;

/**
 * 달력 오른쪽 칸의 '▪삼일절(1)', '▪과학 주간(1~10)', '▪재량휴업일(1, 4)', '▪여름방학(7/23~8/18)' 같은 글을 날짜가 있는 항목으로 바꾼다.
 * 칸 안에서 여러 줄로 이어진 글은 한 항목으로 잇는다. 월이 없는 날짜는 가까운 주(위아래 두 줄 이내)에서 찾는다.
 */
export function readBullets(runs, right, weeks, maxDy) {
  if (!weeks.length) return [];
  const list = runs.filter((r) => r.x > right && String(r.text).trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const items = [];
  for (const r of list) {
    const t = String(r.text).trim();
    if (BULLET_RE.test(t)) { items.push({ x: r.x, y: r.y, lastY: r.y, text: t.replace(BULLET_RE, '') }); continue; }
    // 줄 바꿈으로 이어진 글: 같은 칸(x가 비슷), 바로 아래 줄, 앞 항목의 괄호가 아직 안 닫힘
    const open = [...items].reverse().find((it) => Math.abs(it.x - r.x) <= 12 && r.y - it.lastY > 0 && r.y - it.lastY <= 24);
    if (open && !PAREN_END_RE.test(open.text)) { open.text += (/[가-힣A-Za-z0-9]$/.test(open.text) ? ' ' : '') + t; open.lastY = r.y; }
  }
  const y0 = parseYmd(weeks[0].start);
  const yearOf = (mo, d) => { const a = ymd(new Date(y0.getFullYear(), mo - 1, d)); return a >= weeks[0].start ? a : ymd(new Date(y0.getFullYear() + 1, mo - 1, d)); };
  const dateIn = (w, d) => { for (let i = 0; i < 7; i++) { const s = addDays(w.start, i); if (parseYmd(s).getDate() === d) return s; } return null; };
  const out = [];
  maxDy = Math.max(maxDy * 1.5, 45);   // 여러 줄 항목은 달력 줄에서 조금 떨어져 있을 수 있다
  // '졸업식(1/5), 종업식(1/5)'처럼 한 칸에 둘이 이어진 글은 나눈다
  const split = [];
  for (const it of items) for (const part of it.text.replace(/\)\s*,\s*(?=[^\d\s(])/g, ')\u0000').split('\u0000')) split.push({ ...it, text: part });
  for (const it of split) {
    const m = PAREN_END_RE.exec(it.text);
    const name = (m ? it.text.slice(0, m.index) : it.text).replace(/\s+/g, ' ').trim();
    if (!name || !m) { if (name) out.push({ date: null, endDate: null, text: name, raw: it.text }); continue; }
    const idx = weeks.map((w, i) => ({ i, d: Math.abs(w.y - it.y) })).sort((a, b) => a.d - b.d)[0].i;
    const find = (d) => weeks.map((w, i) => ({ i, d: Math.abs(w.y - it.y), at: dateIn(w, d) })).filter((c) => c.at && Math.abs(c.i - idx) <= 2 && c.d <= maxDy).sort((a, b) => a.d - b.d)[0]?.at || null;
    const after = (from, d) => { for (let k = 1; k <= 200; k++) { const s = addDays(from, k); if (parseYmd(s).getDate() === d) return s; } return null; };
    let any = false;
    for (const tk of m[1].replace(/예정/g, '').matchAll(TOKEN_RE)) {
      const [, m1, d1, m2, d2] = tk;
      const at = m1 ? yearOf(Number(m1), Number(d1)) : find(Number(d1));
      if (!at) continue;
      let end = null;
      if (d2) end = m2 ? yearOf(Number(m2), Number(d2)) : after(at, Number(d2));
      if (end && end <= at) end = null;
      out.push({ date: at, endDate: end, text: name, raw: it.text });
      any = true;
    }
    if (!any) out.push({ date: null, endDate: null, text: name, raw: it.text });
  }
  return out;
}

/** 쪽들 → AI에 보낼 글 + 간이 모드용 항목. pages: 고른 쪽들의 [{ runs }] */
export function buildSchedule(pages, { year } = {}) {
  const all = pages.map((p) => p.runs.map((r) => r.text).join(' ')).join('\n');
  const terms = findTerms(all);
  const looseTerms = new Map();
  for (const p of pages) { const l = findTermLoose(p.runs.map((r) => r.text).join(' ')); if (l && !looseTerms.has(l.term)) looseTerms.set(l.term, l); }
  if (!terms.length) terms.push(...[...looseTerms.values()].sort((a, b) => a.term - b.term));
  const schoolYear = findSchoolYear(all) || year || (terms[0] ? Number(terms[0].start.slice(0, 4)) : null);
  const lines = [];
  const noted = [];
  let resolvedAny = false;
  for (const p of pages) {
    const pageText = p.runs.map((r) => r.text).join(' ');
    const own = findTerms(pageText)[0] || findTermLoose(pageText);
    const g = readGridPage(p.runs, own?.start || terms[0]?.start || null);
    resolvedAny ||= g.resolved;
    for (const t of g.rest) if (/[가-힣]{2,}/.test(t)) lines.push(t);
    for (const n of g.notes) {
      if (!/[가-힣]{2,}/.test(n.text) || /비급식일|수업\s*일수/.test(n.text)) continue;
      noted.push(n);
      lines.push(n.date ? `[${n.date}${n.endDate ? ` ~ ${n.endDate}` : ''}] ${n.text}` : n.raw);
    }
  }
  let text = lines.join('\n');
  if (text.length > MAX_AI_CHARS) text = text.slice(0, MAX_AI_CHARS);
  return { text, terms, schoolYear, notes: noted, resolved: resolvedAny };
}

// ----- 업무 분류·간이 모드 -----

/** 일정 이름 → 업무. AI가 없거나 한도를 넘었을 때 쓰는 간이 규칙 */
export function guessType(title) {
  const t = String(title || '');
  if (/재량\s*휴업|개교\s*기념|휴업일|임시\s*휴업|(?:여름|겨울|봄)\s*방학$/.test(t.trim())) return '휴업';
  if (/평가|시험|검사|진단|학업\s*성취/.test(t)) return '평가';
  if (/상담/.test(t)) return '상담';
  if (/연수/.test(t)) return '연수';
  if (/회의|협의|다모임/.test(t)) return '회의';
  return '행사';
}

/** 학년 표시('4-6학년', '5학년') → [학년들]. 없으면 [] */
export function gradesOf(title) {
  const t = String(title || '');
  const range = /([1-6])\s*[-~∼]\s*([1-6])\s*학년/.exec(t);
  if (range) { const a = Number(range[1]); const b = Number(range[2]); return Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i); }
  const one = [...t.matchAll(/([1-6])\s*학년/g)].map((m) => Number(m[1]));
  return [...new Set(one)];
}

/** 달력 표에서 읽은 항목 → 가져오기 항목 (간이 모드). 날짜가 안 풀린 항목도 넘겨 미리보기에서 '확인 필요'로 보이게 한다 */
export function simpleItems(notes) {
  return notes.map((n) => ({ date: n.date || '', endDate: n.endDate || '', title: n.text, type: guessType(n.text), grades: gradesOf(n.text) }));
}

// ----- 항목 정리·미리보기 -----

const HOLIDAY_TITLE = /^(?:대체\s*(?:공)?휴일|대체공휴일|삼일절|어린이날|부처님\s*오신\s*날|현충일|광복절|개천절|한글날|성탄절|신정|설\s*연휴|추석\s*연휴|설날|추석|지방\s*선거|제헌절|재헌절)/;
const clean = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
const cutTitle = (s) => { const t = clean(s); return [...t].length > TITLE_MAX ? `${[...t].slice(0, TITLE_MAX - 1).join('')}…` : t; };
const isWeekend = (s) => { const d = parseYmd(s).getDay(); return d === 0 || d === 6; };
const norm = (s) => clean(s).replace(/[\s·ㆍ()（）.,]/g, '');

/**
 * 항목 → 미리보기 줄. 기간 항목은 규칙대로 펼친다.
 *  - 휴업이 2~5일(주말·공휴일 뺀 날): 날짜마다 1건
 *  - 휴업이 그보다 길면(방학): 만들지 않음(학기 기간으로 반영) → skip: 'long'
 *  - 그 밖의 기간: 첫날 1건, 이름 뒤에 '(~M.D.)'
 * opts: { holiday(date) → 이름 또는 '', schoolYear }
 * 줄: { key, date, title, type, grades[], warn[], checked, skip? }
 */
export function expandItems(items, { holiday = () => '', schoolYear = null } = {}) {
  const rows = [];
  let n = 0;
  for (const it of items) {
    const warn = [];
    const type = EVENT_TYPES.includes(it.type) ? it.type : guessType(it.title);
    const title = cutTitle(it.title);
    const grades = Array.isArray(it.grades) ? it.grades.filter((g) => Number.isInteger(g) && g >= 1 && g <= 6) : [];
    const date = /^\d{4}-\d{2}-\d{2}$/.test(it.date || '') && ymd(parseYmd(it.date)) === it.date ? it.date : '';
    const end = /^\d{4}-\d{2}-\d{2}$/.test(it.endDate || '') && ymd(parseYmd(it.endDate)) === it.endDate && it.endDate > date ? it.endDate : '';
    const make = (d, t, extra = {}) => rows.push({ key: `r${n++}`, date: d, title: t, type, grades, warn: [...warn], checked: !!d && !warn.includes('확인 필요'), ...extra });
    if (!title) continue;
    if (!date) {
      // 날짜가 안 풀린 공휴일(대체공휴일·설 연휴 등)은 앱이 이미 달력에 표시하므로 확인을 요구하지 않고 끈다
      if (HOLIDAY_TITLE.test(title)) { warn.push('공휴일: 앱이 이미 표시'); make('', title, { checked: false }); continue; }
      warn.push('확인 필요'); make('', title); continue;
    }
    if (schoolYear && (date < `${schoolYear}-02-01` || date > `${schoolYear + 1}-02-28`)) warn.push('학년도 밖 날짜');
    if (!end) { make(date, title); continue; }
    const span = [];
    for (let d = date; d <= end; d = addDays(d, 1)) span.push(d);
    if (type === '휴업') {
      const school = span.filter((d) => !isWeekend(d) && !holiday(d));
      if (school.length > LONG_CLOSED_DAYS) { warn.push('기간이 길어 학기 기간으로만 반영'); make(date, title, { checked: false, skip: 'long' }); continue; }
      for (const d of school) make(d, title);
      if (!school.length) { warn.push('수업일이 없는 날'); make(date, title, { checked: false }); }
      continue;
    }
    const md = `${parseYmd(end).getMonth() + 1}.${parseYmd(end).getDate()}.`;
    make(date, cutTitle(`${title} (~${md})`));
  }
  // 공휴일과 겹치는 줄(삼일절 등)은 앱이 이미 달력에 표시하므로 기본으로 끈다
  for (const r of rows) {
    const hn = r.date && holiday(r.date);
    if (hn && r.type !== '휴업' && /공휴|대체|휴일|절$|날$|선거|현충|제헌|재헌|한글|성탄|광복|개천|연휴|추석|설날|신정|부처님/.test(r.title)) { r.warn.push('이미 공휴일로 표시됨'); r.checked = false; }
  }
  return rows;
}

/**
 * 미리보기 줄 ↔ 이미 있는 일정 비교.
 * status: 'new'(없음) · 'same'(같은 날 같은 이름) · 'moved'(같은 이름이 다른 날에 있음 → 일정이 바뀌었을 수 있음)
 * match: 겹치는 기존 일정. action 기본값: new→add(체크된 것만), same·moved→skip. 돌려줌 같은 순서의 줄(복사)
 */
export function planAgainst(rows, existing) {
  const byDate = new Map();
  const byTitle = new Map();
  for (const e of existing) {
    (byDate.get(e.date) || byDate.set(e.date, []).get(e.date)).push(e);
    (byTitle.get(norm(e.title)) || byTitle.set(norm(e.title), []).get(norm(e.title))).push(e);
  }
  return rows.map((r) => {
    if (!r.date) return { ...r, status: 'new', match: null, action: 'skip' };
    const same = (byDate.get(r.date) || []).find((e) => norm(e.title) === norm(r.title));
    if (same) return { ...r, status: 'same', match: same, action: 'skip' };
    const moved = (byTitle.get(norm(r.title)) || []).find((e) => e.date !== r.date && !e.gcalId);
    if (moved) return { ...r, status: 'moved', match: moved, action: 'skip' };
    return { ...r, status: 'new', match: null, action: r.checked ? 'add' : 'skip' };
  });
}

/** 한 줄에서 고를 수 있는 동작 */
export const actionsFor = (status) => (status === 'new' ? ['add', 'skip'] : status === 'same' ? ['skip', 'overwrite'] : ['skip', 'overwrite', 'add']);
export const ACTION_LABEL = { add: '추가', skip: '건너뛰기', overwrite: '덮어쓰기' };

/**
 * 줄 → 저장할 일. 돌려줌 { adds:[{date,time,title,type,src,batch}], updates:[{id, value}], skipped }
 * 덮어쓰기는 기존 일정의 날짜·이름·업무를 새 값으로 바꾼다(가져오기 표시는 붙이지 않아 '가져오기 취소'가 원래 일정을 지우지 않는다).
 */
export function buildWrites(rows, batch) {
  const adds = []; const updates = []; let skipped = 0;
  for (const r of rows) {
    if (r.action === 'add' && r.date) adds.push({ date: r.date, time: '', title: r.title, type: r.type, src: 'curriculum', batch });
    else if (r.action === 'overwrite' && r.match && r.date) updates.push({ id: r.match.id, value: { date: r.date, time: r.match.time || '', title: r.title, type: r.type } });
    else skipped += 1;
  }
  return { adds, updates, skipped };
}

// ----- 수업일수 검산·방학 -----


/**
 * 방학 기간들. 가져온 항목 중 긴 휴업(endDate 있고 수업일 6일 초과) + '방학식 다음 날 ~ 개학식 전날'.
 * items: [{ date, endDate, title, type }]. 돌려줌 [{ start, end, title }] (시작 순)
 */
export function vacationSpans(items, holiday = () => '') {
  const out = [];
  const real = (s, e) => { let n = 0; for (let d = s; d <= e; d = addDays(d, 1)) { const w = parseYmd(d).getDay(); if (w !== 0 && w !== 6 && !holiday(d)) n += 1; } return n; };
  for (const it of items) if ((it.type === '휴업' || /방학$/.test(it.title.trim())) && it.date && it.endDate && real(it.date, it.endDate) > LONG_CLOSED_DAYS) out.push({ start: it.date, end: it.endDate, title: it.title });
  const starts = items.filter((it) => it.date && /방학식|방학\s*시작/.test(it.title)).map((it) => it.date).sort();
  const opens = items.filter((it) => it.date && /개학/.test(it.title)).map((it) => it.date).sort();
  for (const s of starts) {
    const o = opens.find((d) => d > s);
    if (!o) continue;
    const start = addDays(s, 1); const end = addDays(o, -1);
    if (start <= end && !out.some((v) => v.start <= end && v.end >= start)) out.push({ start, end, title: '방학' });
  }
  return out.sort((a, b) => a.start.localeCompare(b.start));
}

/** 학기 기간 중 방학이 학기 끝에 걸려 있으면 방학 전날로 줄인다(출결 수업일수가 부풀지 않게). 줄인 것엔 trimmed: true */
export function trimTerms(terms, spans) {
  return terms.map((t) => {
    const v = spans.find((s) => s.start > t.start && s.start <= t.end && s.end >= addDays(t.end, -3));
    return v ? { ...t, end: addDays(v.start, -1), trimmed: true } : t;
  });
}

/** 글에서 문서가 밝힌 '연간(총) 수업일수'. 150~220 사이 숫자만 인정. 없으면 null */
export function findStatedDays(text) {
  const t = String(text || '').replace(/\s+/g, ' ');
  const m = /(?:연간\s*수업\s*일수|총\s*수업\s*일수)\s*[:：]?\s*(\d{3})\s*일?/.exec(t);
  const n = m ? Number(m[1]) : 0;
  return n >= 150 && n <= 220 ? n : null;
}

/** 학기 기간 안의 수업일 수(주말·공휴일·휴업 날짜 제외). terms: [{start,end}], closed: Set */
export function countSchoolDays(terms, { closed = new Set(), holiday = () => '' } = {}) {
  let n = 0;
  for (const t of terms) {
    if (!t.start || !t.end || t.start > t.end) continue;
    for (let d = t.start; d <= t.end; d = addDays(d, 1)) {
      const w = parseYmd(d).getDay();
      if (w !== 0 && w !== 6 && !holiday(d) && !closed.has(d)) n += 1;
    }
  }
  return n;
}
