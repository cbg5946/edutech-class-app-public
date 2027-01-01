// 나이스 교육정보 개방 포털(open.neis.go.kr) 호출·해석. 급식 식단·학교 기본정보. 공개 정보라 비밀은 인증키(NEIS_API_KEY, 선택)뿐이다.
// 인증키가 없어도 되지만 한 번에 5건만 준다(그래서 기간을 나눠 읽는다). 키는 서버 함수에서만 쓰고 화면에는 보내지 않는다.
import { httpError } from './http.js';
import { shiftDay } from '../../../core/mealmodel.js';

const BASE = 'https://open.neis.go.kr/hub';

/** "찹쌀밥 <br/>소고기미역국 (5.6.16)<br/>우유(급식) (2)" → [{name, al:[...]}] */
export function parseDishes(text) {
  return String(text || '').split(/<br\s*\/?>/i).map((s) => s.replace(/&amp;/g, '&').trim()).filter(Boolean).map((s) => {
    const m = s.match(/^(.*?)\s*\(((?:\d{1,2}\.)*\d{1,2})\)$/);
    if (!m) return { name: s, al: [] };
    const al = [...new Set(m[2].split('.').map(Number).filter((n) => n >= 1 && n <= 19))];
    return { name: m[1].trim() || s, al };
  });
}

/** 나이스 급식 행들 → { 'YYYY-MM-DD': [{ type, code, dishes, kcal }] } (조식·중식·석식 순) */
export function parseMeals(rows) {
  const days = {};
  for (const r of rows || []) {
    const d = String(r.MLSV_YMD || '');
    if (!/^\d{8}$/.test(d)) continue;
    const key = `${d.slice(0, 4)}-${d.slice(4, 6)}-${d.slice(6)}`;
    (days[key] ||= []).push({
      type: String(r.MMEAL_SC_NM || '급식'), code: String(r.MMEAL_SC_CODE || ''),
      dishes: parseDishes(r.DDISH_NM), kcal: String(r.CAL_INFO || '').replace(/\s*kcal$/i, '').trim(),
    });
  }
  for (const k of Object.keys(days)) days[k].sort((a, b) => a.code.localeCompare(b.code));
  return days;
}

export function parseSchools(rows) {
  return (rows || []).map((r) => ({
    office: String(r.ATPT_OFCDC_SC_CODE || ''), code: String(r.SD_SCHUL_CODE || ''), name: String(r.SCHUL_NM || ''),
    kind: String(r.SCHUL_KND_SC_NM || ''), place: String(r.LCTN_SC_NM || ''), addr: String(r.ORG_RDNMA || '').trim(),
  })).filter((s) => s.office && s.code && s.name);
}

/** 한 번 호출 → { rows, total }. 데이터 없음(INFO-200)은 빈 목록, 그 밖의 오류는 httpError */
export async function callNeis(service, params, fetchFn = fetch) {
  const q = new URLSearchParams({ Type: 'json', ...params });
  if (process.env.NEIS_API_KEY) q.set('KEY', process.env.NEIS_API_KEY);
  let res;
  try { res = await fetchFn(`${BASE}/${service}?${q}`, { signal: AbortSignal.timeout(8000) }); } catch { throw httpError(502, '나이스에 연결하지 못했습니다.', 'neis-down'); }
  if (!res.ok) throw httpError(502, '나이스에 연결하지 못했습니다.', 'neis-down');
  let data;
  try { data = await res.json(); } catch { throw httpError(502, '나이스 응답을 읽지 못했습니다.', 'neis-down'); }
  const result = data.RESULT || data[service]?.[0]?.head?.find((x) => x.RESULT)?.RESULT;
  const code = result?.CODE || '';
  if (code === 'INFO-200') return { rows: [], total: 0 };
  if (code && code !== 'INFO-000') {
    if (code === 'ERROR-290') throw httpError(500, '나이스 인증키(NEIS_API_KEY)가 올바르지 않습니다.', 'neis-key');
    throw httpError(502, `나이스에서 오류를 돌려주었습니다(${code}).`, 'neis-down');
  }
  const blocks = data[service] || [];
  return { rows: blocks.find((b) => b.row)?.row || [], total: Number(blocks[0]?.head?.[0]?.list_total_count) || 0 };
}

/**
 * 기간(YYYY-MM-DD)의 급식 행을 모두 읽는다.
 * 인증키가 없으면 나이스는 쪽 번호(pIndex)를 무시하고 늘 처음 5건만 준다(2026-12-23 실제 호출로 확인).
 * 그래서 5일씩 나눠 부르고, 그래도 잘리면 기간을 반으로 더 나눈다. 키가 있으면 100건씩 쪽을 넘긴다.
 */
export async function fetchMealRows(school, from, to, fetchFn = fetch) {
  const range = (a, b) => ({ ...school, MLSV_FROM_YMD: ymd8(a), MLSV_TO_YMD: ymd8(b) });
  if (process.env.NEIS_API_KEY) {
    const rows = [];
    for (let i = 1; i <= 5; i++) {
      const r = await callNeis('mealServiceDietInfo', { ...range(from, to), pIndex: String(i), pSize: '100' }, fetchFn);
      rows.push(...r.rows);
      if (rows.length >= r.total || !r.rows.length) break;
    }
    return rows;
  }
  const chunk = async (a, b) => {
    const r = await callNeis('mealServiceDietInfo', { ...range(a, b), pIndex: '1', pSize: '5' }, fetchFn);
    if (r.total <= r.rows.length || a === b) return r.rows;
    let mid = a;
    while (shiftDay(mid, 1) < b && daysBetween(a, mid) < daysBetween(mid, b) - 1) mid = shiftDay(mid, 1);
    return [...await chunk(a, mid), ...await chunk(shiftDay(mid, 1), b)];
  };
  const parts = [];
  for (let a = from; a <= to; a = shiftDay(a, 5)) parts.push([a, shiftDay(a, 4) < to ? shiftDay(a, 4) : to]);
  return (await Promise.all(parts.map(([a, b]) => chunk(a, b)))).flat();
}
const daysBetween = (a, b) => (Date.parse(b) - Date.parse(a)) / 864e5;

export const ymd8 = (s) => String(s).replace(/-/g, '');
