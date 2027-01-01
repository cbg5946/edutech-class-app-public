// 사진첩 계산(화면·Drive 없이 테스트). STAGE21.md
export const FULL_MAX = 2000;      // 긴 변 최대 픽셀(기본 화질)
export const FULL_QUALITY = 0.8;
export const THUMB_MAX = 320;
export const THUMB_QUALITY = 0.7;

const pad = (n) => String(n).padStart(2, '0');

/** 가로·세로를 긴 변이 max 이하가 되게 줄인다(작으면 그대로). */
export function fitSize(w, h, max) {
  if (!(w > 0) || !(h > 0)) return { w: 0, h: 0 };
  const k = Math.min(1, max / Math.max(w, h));
  return { w: Math.max(1, Math.round(w * k)), h: Math.max(1, Math.round(h * k)) };
}

/** 시각(ms 또는 Date) → 'YYYY-MM-DD' (기기 시간대 기준) */
export function dateKey(t) {
  const d = t instanceof Date ? t : new Date(t);
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
export const monthOf = (date) => String(date).slice(0, 7);
export const isMonth = (s) => /^\d{4}-(0[1-9]|1[0-2])$/.test(String(s));
export const isDateKey = (s) => /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(String(s));

/** 'YYYY-MM'에서 n달 이동 */
export function shiftMonth(month, n) {
  const [y, m] = month.split('-').map(Number);
  const t = y * 12 + (m - 1) + n;
  return `${Math.floor(t / 12)}-${pad((t % 12) + 1)}`;
}

/** 파일 이름: 날짜_시분초.jpg (같은 초에 여러 장이면 번호가 붙는다) */
export function photoName(t, seq = 0) {
  const d = t instanceof Date ? t : new Date(t);
  return `${dateKey(d)}_${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}${seq ? `_${seq}` : ''}.jpg`;
}

/** [{date, ...}] → [{date, items}] 날짜 내림차순(최신 먼저), 같은 날은 이름(시각) 순 */
export function groupByDate(photos) {
  const map = new Map();
  for (const p of photos) {
    if (!isDateKey(p.date)) continue;
    if (!map.has(p.date)) map.set(p.date, []);
    map.get(p.date).push(p);
  }
  return [...map.entries()]
    .sort((a, b) => (a[0] < b[0] ? 1 : -1))
    .map(([date, items]) => ({ date, items: items.sort((a, b) => String(a.name).localeCompare(String(b.name))) }));
}

/** 한 달의 날짜별 장수 */
export const countByDate = (photos) => Object.fromEntries(groupByDate(photos).map((g) => [g.date, g.items.length]));

/** Drive 검색식 (작은따옴표·역슬래시 방지: 입력은 검증된 값만) */
export function listQuery(folderId, month) {
  if (!/^[\w-]+$/.test(String(folderId)) || !isMonth(month)) throw new Error('잘못된 검색 값');
  return `'${folderId}' in parents and trashed=false and appProperties has { key='kind' and value='thumb' } and appProperties has { key='month' and value='${month}' }`;
}

const IN_APP = /KAKAOTALK|NAVER\(inapp|Instagram|FBAN|FBAV|\bLine\/|DaumApps/i;
/** 앱 안 카메라를 못 열 때 화면에 보일 이유와 해결 방법. err: getUserMedia 오류(없으면 지원 안 함), ua: 브라우저 정보 */
export function camReason(err, ua = '') {
  const inApp = IN_APP.test(ua) ? ' 지금은 카카오톡·네이버 같은 앱 안 브라우저로 열려 있는 것 같습니다. 크롬(안드로이드)·사파리(아이폰)로 이 주소를 열어 주세요.' : '';
  const name = err?.name;
  if (!err) return `이 브라우저에서는 앱 안 카메라를 쓸 수 없습니다.${inApp || ' 크롬(안드로이드)·사파리(아이폰)로 열어 주세요.'}`;
  if (name === 'NotAllowedError' || name === 'SecurityError') return `카메라 사용이 막혀 있습니다. 주소창 왼쪽 자물쇠(또는 설정)에서 카메라를 "허용"으로 바꾼 뒤 다시 눌러 주세요.${inApp}`;
  if (name === 'NotFoundError' || name === 'OverconstrainedError') return '사용할 수 있는 카메라를 찾지 못했습니다.';
  if (name === 'NotReadableError' || name === 'AbortError') return `카메라를 열지 못했습니다. 카메라를 쓰는 다른 앱을 닫고 다시 눌러 주세요.${inApp}`;
  return `카메라를 열지 못했습니다(${name || '알 수 없는 오류'}).${inApp}`;
}
