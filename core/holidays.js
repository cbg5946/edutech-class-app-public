// 한국 공휴일 계산 (인터넷 호출 없음). 양력 공휴일 + 음력 명절 표 + 대체공휴일 규칙.
// 기준: 「관공서의 공휴일에 관한 규정」(2026년 노동절·제헌절 공휴일 지정 반영).
// 음력 명절(설날·부처님오신날·추석)은 계산이 어려워 연도별 양력 날짜 표로 둔다.
//   2025~2028: 한국천문연구원 달력자료, 2029~2034: 천문연 음양력 기준 계산표(민간 사이트) 대조.
//   표에 없는 해는 음력 명절이 빠진다 → 2034년 이후 표에 한 줄씩 더한다(LUNAR).
// 임시공휴일(정부가 그때그때 지정)은 미리 알 수 없어 ELECTIONS·EXTRA에 알려진 것만 넣는다.

// 연도: [설날, 부처님오신날, 추석] (음력 1/1, 4/8, 8/15의 양력 MM-DD)
export const LUNAR = {
  2025: ['01-29', '05-05', '10-06'],
  2026: ['02-17', '05-24', '09-25'],
  2027: ['02-07', '05-13', '09-15'],
  2028: ['01-27', '05-02', '10-03'],
  2029: ['02-13', '05-20', '09-22'],
  2030: ['02-03', '05-09', '09-12'],
  2031: ['01-23', '05-28', '10-01'],
  2032: ['02-11', '05-16', '09-19'],
  2033: ['01-31', '05-06', '09-08'],
  2034: ['02-19', '05-25', '09-27'],
};
// 선거일(공휴일, 대체공휴일 없음). 날짜가 정해진 것만.
export const ELECTIONS = { '2025-06-03': '대통령선거일', '2026-06-03': '지방선거일', '2028-04-12': '국회의원선거일' };
// 그 밖에 정부가 지정한 임시공휴일: { 'YYYY-MM-DD': '임시공휴일' }
export const EXTRA = { '2025-01-27': '임시공휴일' };

const pad = (n) => String(n).padStart(2, '0');
const iso = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const at = (s) => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const shift = (s, n) => { const d = at(s); d.setDate(d.getDate() + n); return iso(d); };
const dow = (s) => at(s).getDay();

const cache = new Map();

/** year년 공휴일 { 'YYYY-MM-DD': '이름' } (대체공휴일 포함) */
export function holidaysOf(year) {
  if (cache.has(year)) return cache.get(year);
  const y = String(year);
  const out = {};
  const add = (date, name) => { out[date] = out[date] ? `${out[date]}·${name}` : name; };

  // 대체공휴일 대상(토·일요일과 겹치면)
  const singles = [
    ['03-01', '3·1절'], ['05-05', '어린이날'], ['08-15', '광복절'], ['10-03', '개천절'],
    ['10-09', '한글날'], ['12-25', '성탄절'],
  ];
  if (year >= 2026) singles.push(['05-01', '노동절'], ['07-17', '제헌절']);
  const lunar = LUNAR[year];
  if (lunar) singles.push([lunar[1], '부처님오신날']);

  add(`${y}-01-01`, '신정');
  add(`${y}-06-06`, '현충일');
  for (const [md, name] of singles) add(`${y}-${md}`, name);
  for (const [d, name] of Object.entries({ ...ELECTIONS, ...EXTRA })) if (d.startsWith(y)) add(d, name);

  // 설날·추석 연휴(전날·당일·다음날)
  const groups = [];
  if (lunar) {
    for (const [md, name] of [[lunar[0], '설날'], [lunar[2], '추석']]) {
      const mid = `${y}-${md}`;
      const days = [shift(mid, -1), mid, shift(mid, 1)];
      groups.push({ days, name, clash: days.some((d) => dow(d) === 0 || out[d]) });
      for (const d of days) add(d, name);
    }
  }

  // 대체공휴일: 겹친 날 다음의 첫 평일(공휴일이 아닌 날)
  const subs = [];
  const nextFree = (from) => {
    let d = shift(from, 1);
    while (dow(d) === 0 || dow(d) === 6 || out[d] || subs.some((s) => s.date === d)) d = shift(d, 1);
    return d;
  };
  const inGroup = (d) => groups.some((g) => g.days.includes(d));
  const triggers = [];
  for (const g of groups) if (g.clash) triggers.push({ after: g.days[2], name: g.name });
  // 같은 날 대상 공휴일이 여럿이면(예: 어린이날·부처님오신날) 하나 빼고 모두 대체
  const byDate = {};
  for (const [md, name] of singles) (byDate[`${y}-${md}`] ||= []).push(name);
  for (const [date, names] of Object.entries(byDate)) {
    if (inGroup(date)) continue;  // 설날·추석과 겹치면 연휴 쪽 대체공휴일 하나로 처리
    const weekend = dow(date) === 0 || dow(date) === 6;
    const extra = names.length - 1 + (weekend ? 1 : 0);
    for (let i = 0; i < extra; i++) triggers.push({ after: date, name: names[names.length - 1 - i] });
  }
  triggers.sort((a, b) => a.after.localeCompare(b.after));
  for (const t of triggers) subs.push({ date: nextFree(t.after), name: `대체공휴일(${t.name})` });
  for (const s of subs) add(s.date, s.name);

  // 결과를 날짜 순으로
  const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
  cache.set(year, sorted);
  return sorted;
}

/** 'YYYY-MM-DD'의 공휴일 이름, 아니면 '' */
export function holidayName(date) {
  return holidaysOf(Number(date.slice(0, 4)))[date] || '';
}

/** 음력 명절 표가 있는 해인지 */
export const hasLunar = (year) => !!LUNAR[year];
