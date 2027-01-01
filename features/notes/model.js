// 학생 관찰 누가기록 순수 함수(화면·저장과 무관). tests/notes.test.mjs. STAGE14.md.

import { keywordsOf } from './keywords.js';

export const TEXT_MAX = 300;
export const AREAS_MAX = 8;
export const DEFAULT_AREAS = [
  { id: 'learn', name: '학습', icon: '' },
  { id: 'life', name: '생활·태도', icon: '' },
  { id: 'peer', name: '교우', icon: '' },
  { id: 'talent', name: '특기·진로', icon: '' },
  { id: 'etc', name: '기타', icon: '' },
];
export const DEFAULT_SETTINGS = { areas: DEFAULT_AREAS, keywords: {}, pinGate: true, staleDays: 30 };

const clampInt = (v, lo, hi, d) => { const n = Math.trunc(Number(v)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : d; };

/** 저장된 설정 → 안전한 설정(없는 값은 기본값) */
export function normSettings(raw) {
  const r = raw && typeof raw === 'object' ? raw : {};
  let areas = Array.isArray(r.areas) ? r.areas : [];
  const seen = new Set();
  areas = areas.map((a) => ({ id: String(a?.id ?? '').slice(0, 20), name: String(a?.name ?? '').trim().slice(0, 12), icon: String(a?.icon ?? '').slice(0, 4) }))
    .filter((a) => a.id && a.name && !seen.has(a.id) && seen.add(a.id)).slice(0, AREAS_MAX);
  if (!areas.length) areas = DEFAULT_AREAS.map((a) => ({ ...a }));
  const keywords = {};
  for (const a of areas) keywords[a.id] = keywordsOf(a.id, r.keywords?.[a.id], r.phrases?.[a.id]);
  return { areas, keywords, pinGate: r.pinGate !== false, staleDays: clampInt(r.staleDays, 7, 365, 30) };
}

/** 새 영역 id(겹치지 않게) */
export function newAreaId(areas) {
  let i = areas.length + 1;
  while (areas.some((a) => a.id === `a${i}`)) i++;
  return `a${i}`;
}

// ----- 날짜 -----
const pad = (n) => String(n).padStart(2, '0');
export const dateStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const validDate = (s) => /^\d{4}-\d{2}-\d{2}$/.test(String(s)) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`)) && new Date(`${s}T00:00:00Z`).toISOString().slice(0, 10) === s;
/** 'YYYY-MM-DD'에서 n일 전/후('YYYY-MM-DD') */
export function addDays(s, n) {
  const d = new Date(`${s}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
export const daysBetween = (a, b) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 864e5);

// ----- 글 -----
export const normText = (t) => String(t ?? '').replace(/\r\n?/g, '\n').trim().slice(0, TEXT_MAX);
/** 보이는 글자 수(이모지 등은 한 글자로 센다). 한도는 없고 참고용이다 */
export const charCount = (t) => [...String(t ?? '')].length;

/** 한 번에 저장할 문서들. 여러 학생이면 학생마다 따로 한 건씩 */
export function buildNotes(sids, { date, area, text, src }) {
  const t = normText(text);
  if (!t) throw new Error('내용을 적어 주세요.');
  if (!validDate(date)) throw new Error('날짜가 올바르지 않습니다.');
  if (!area) throw new Error('영역을 골라 주세요.');
  const uniq = [...new Set(sids)].sort();
  if (!uniq.length) throw new Error('학생을 골라 주세요.');
  return uniq.map((sid) => ({ sid, date, area, text: t, star: false, ...(src ? { src } : {}) }));
}

// ----- 정렬·필터 -----
const ms = (t) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : Number(t) || 0);
/** 날짜 내림차순(같은 날은 늦게 쓴 것이 위) */
export const newestFirst = (a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : ms(b.createdAt) - ms(a.createdAt));

export function filterNotes(notes, { sid, area, from, to, star, q } = {}) {
  const needle = String(q ?? '').trim().toLowerCase();
  return notes.filter((n) => (!sid || n.sid === sid) && (!area || n.area === area) && (!from || n.date >= from) && (!to || n.date <= to)
    && (!star || n.star) && (!needle || n.text.toLowerCase().includes(needle))).sort(newestFirst);
}

export function countByArea(notes) {
  const c = {};
  for (const n of notes) c[n.area] = (c[n.area] || 0) + 1;
  return c;
}

/** 기간 필터 이름 → {from,to} */
export function rangeOf(kind, today, custom = {}) {
  if (kind === 'month') return { from: `${today.slice(0, 7)}-01`, to: today };
  if (kind === 'term') return { from: addDays(today, -183), to: today };
  if (kind === 'custom') return { from: validDate(custom.from) ? custom.from : '', to: validDate(custom.to) ? custom.to : '' };
  return {};
}

/** 학생별 마지막 기록일과 '오래 기록 없음' 목록. 돌려줌: { last: Map sid→date, stale: [sid…](번호 순) } */
export function staleStudents(sids, notes, today, days = 30) {
  const last = new Map();
  for (const n of notes) if (!last.has(n.sid) || n.date > last.get(n.sid)) last.set(n.sid, n.date);
  const cutoff = addDays(today, -days);
  const stale = sids.filter((sid) => !last.has(sid) || last.get(sid) < cutoff);
  return { last, stale };
}

/** 오늘 기록이 있는 학생 집합 */
export const notedOn = (notes, date) => new Set(notes.filter((n) => n.date === date).map((n) => n.sid));

// ----- 종합의견 초안 도우미 -----
/** 영역 순서대로 묶기: [{area, notes}] (★ 먼저, 그 안은 오래된 날짜 먼저). 비어 있는 영역은 뺀다 */
export function groupByArea(notes, areas) {
  const order = areas.map((a) => a.id);
  const ids = [...order, ...[...new Set(notes.map((n) => n.area))].filter((x) => !order.includes(x))];
  return ids.map((id) => ({
    area: areas.find((a) => a.id === id) || { id, name: '(없는 영역)', icon: '' },
    notes: notes.filter((n) => n.area === id).sort((a, b) => (b.star - a.star) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)),
  })).filter((g) => g.notes.length);
}

/** 체크한 기록 → 한 덩어리 글(영역 순서, 같은 영역은 날짜순). 날짜·영역 표시는 넣지 않는다. 문장을 고치거나 만들지 않는다 */
export function gatherDraft(notes, checkedIds, areas) {
  const picked = notes.filter((n) => checkedIds.has(n.id));
  const order = areas.map((a) => a.id);
  const rank = (a) => { const i = order.indexOf(a); return i < 0 ? 99 : i; };
  return picked.sort((a, b) => rank(a.area) - rank(b.area) || (a.date < b.date ? -1 : a.date > b.date ? 1 : 0)).map((n) => n.text).join('\n');
}

// ----- 내려받기 -----
export function notesCsvRows(notes, numberOf, areaName) {
  const rows = [['번호', '날짜', '영역', '내용', '★']];
  for (const n of notes.slice().sort((a, b) => (numberOf(a.sid) - numberOf(b.sid)) || (a.date < b.date ? -1 : 1))) {
    rows.push([numberOf(n.sid), n.date, areaName(n.area), n.text, n.star ? '★' : '']);
  }
  return rows;
}
