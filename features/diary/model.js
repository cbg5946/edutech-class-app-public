// 알림장 계산(순수 함수). STAGE15.md
export const CATS = [
  { id: 'prep', name: '준비물', icon: '' },
  { id: 'homework', name: '숙제', icon: '' },
  { id: 'notice', name: '전달사항', icon: '' },
  { id: 'change', name: '시간표 변경', icon: '' },
];
export const LIMITS = { items: 20, text: 200, presets: 20, preset: 60 };
export const catOf = (id) => CATS.find((c) => c.id === id);

const pad = (n) => String(n).padStart(2, '0');
export const todayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(y, m - 1, d);
  return t.getFullYear() === y && t.getMonth() === m - 1 && t.getDate() === d;
}
export function addDays(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  return todayStr(new Date(y, m - 1, d + n));
}
const WEEK = ['일', '월', '화', '수', '목', '금', '토'];
export function dateLabel(s) {
  const [y, m, d] = s.split('-').map(Number);
  return `${m}월 ${d}일 (${WEEK[new Date(y, m - 1, d).getDay()]})`;
}
/** today부터 거꾸로 n일(오늘 포함) */
export const recentDates = (today, n) => Array.from({ length: n }, (_, i) => addDays(today, -i));

export function newId(items) {
  const used = new Set(items.map((i) => i.id));
  let n = items.length + 1;
  while (used.has(`i${n}`)) n += 1;
  return `i${n}`;
}
/** 저장 전 정리: 빈 글·잘못된 분류 빼기, 글자 수·개수 자르기, id 겹치면 새로 */
export function cleanItems(items) {
  const out = [];
  for (const it of items || []) {
    const text = String(it?.text ?? '').trim().slice(0, LIMITS.text);
    if (!text || !catOf(it?.cat)) continue;
    let id = String(it.id || '').slice(0, 12);
    if (!id || out.some((o) => o.id === id)) id = newId(out);
    out.push({ id, cat: it.cat, text });
    if (out.length >= LIMITS.items) break;
  }
  return out;
}
/** 전날 알림장 복사: 글은 그대로, id는 새로 */
export const copyItems = (items) => cleanItems((items || []).map((i, k) => ({ ...i, id: `i${k + 1}` })));
/** 분류 순서대로 묶기(비어 있는 분류는 뺀다) */
export const groupByCat = (items) => CATS.map((c) => ({ ...c, items: (items || []).filter((i) => i.cat === c.id) })).filter((g) => g.items.length);
export function normPresets(list) {
  const out = [];
  for (const p of list || []) {
    const t = String(p ?? '').trim().slice(0, LIMITS.preset);
    if (t && !out.includes(t)) out.push(t);
    if (out.length >= LIMITS.presets) break;
  }
  return out;
}
/** 확인 표시 저장 키(이 기기에만 저장) */
export const doneKey = (sid, date) => `diaryDone:${sid || 'x'}:${date}`;

/** 알림장 전체 CSV 행(날짜 순, 항목마다 한 줄). core/backup.js의 toCsv에 넣는다 */
export function diaryCsvRows(days) {
  const rows = [['날짜', '요일', '분류', '내용', '공개']];
  for (const d of (days || []).slice().sort((a, b) => (a.date < b.date ? -1 : 1))) {
    const [y, m, dd] = d.date.split('-').map(Number);
    for (const g of groupByCat(d.items)) for (const i of g.items) rows.push([d.date, WEEK[new Date(y, m - 1, dd).getDay()], g.name, i.text, d.published ? '공개' : '임시저장']);
  }
  return rows;
}
