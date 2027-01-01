// 급식 화면의 계산(테스트 대상): 알레르기 이름, 날짜 이동, 달 범위, 그날 식단 고르기. 불러오기·화면은 meal.js
export const ALLERGENS = ['', '난류', '우유', '메밀', '땅콩', '대두', '밀', '고등어', '게', '새우', '돼지고기', '복숭아', '토마토', '아황산류', '호두', '닭고기', '쇠고기', '오징어', '조개류', '잣'];
const pad = (n) => String(n).padStart(2, '0');

/** 'YYYY-MM-DD'에 n일을 더한다 */
export function shiftDay(s, n) {
  const [y, m, d] = s.split('-').map(Number);
  const t = new Date(y, m - 1, d + n);
  return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`;
}
export const monthOf = (s) => s.slice(0, 7);
/** 'YYYY-MM' → { from, to } ('YYYY-MM-DD') */
export function monthRange(ym) {
  const [y, m] = ym.split('-').map(Number);
  return { from: `${ym}-01`, to: `${ym}-${pad(new Date(y, m, 0).getDate())}` };
}
/** 그날 끼니들에서 나온 알레르기 번호(작은 수부터, 중복 없음) */
export function allergensOf(meals) {
  return [...new Set((meals || []).flatMap((m) => m.dishes.flatMap((d) => d.al)))].sort((a, b) => a - b);
}
/** "2 우유 · 5 대두" */
export const allergenLegend = (nums) => nums.map((n) => `${n} ${ALLERGENS[n]}`).join(' · ');
/** 날짜 제목: "12월 23일 수요일" */
export function dayLabel(s) {
  const [y, m, d] = s.split('-').map(Number);
  return `${m}월 ${d}일 ${['일', '월', '화', '수', '목', '금', '토'][new Date(y, m - 1, d).getDay()]}요일`;
}
/** 학교 검색 결과 한 줄: "서울초당초등학교 · 서울특별시 도봉구 해등로32길 11" */
export const schoolLine = (s) => [s.name, s.addr || s.place].filter(Boolean).join(' · ');
export const todayStr = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
