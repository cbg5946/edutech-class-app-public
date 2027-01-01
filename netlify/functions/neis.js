// 급식·학교 검색 (나이스 교육정보 개방 포털). 로그인한 사람만(교사·학생·학부모). STAGE25.md
// - action 'schools' { q }: 학교 이름으로 찾기(교사만)
// - action 'meal' { date }: 교사가 설정에서 고른 학교(settings/app.meal)의 식단. 학급 공용 저장본(_lib/mealcache.js)에서 그 날짜가 든 묶음을 준다. 학교를 안 골랐으면 school:null
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { callNeis, fetchMealRows, parseMeals, parseSchools } from './_lib/neis.js';
import { blockFor, cachedDays, kstToday } from './_lib/mealcache.js';

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    const tok = await verifyRequest(req);
    if (!['teacher', 'student', 'parent'].includes(tok.role)) throw httpError(403, '권한이 없습니다.');
    const body = await req.json().catch(() => ({}));
    if (body.action === 'schools') {
      if (tok.role !== 'teacher') throw httpError(403, '권한이 없습니다.');
      const q = String(body.q || '').trim();
      if ([...q].length < 2 || [...q].length > 30) throw httpError(400, '학교 이름을 2자 이상 넣어 주세요.');
      const r = await callNeis('schoolInfo', { SCHUL_NM: q, SCHUL_KND_SC_NM: '초등학교', pIndex: '1', pSize: process.env.NEIS_API_KEY ? '30' : '5' });
      return json(200, { schools: parseSchools(r.rows), more: r.total > r.rows.length });
    }
    if (body.action === 'meal') {
      const db = getFirestore(adminApp());
      const school = (await db.doc('settings/app').get()).data()?.meal;
      if (!school?.office || !school?.code) return json(200, { school: null });
      const today = kstToday();
      const block = blockFor(String(body.date || ''), today, school);
      const r = await cachedDays({ db, block, key: `${school.office}/${school.code}`, today, fetchDays: async (from, to) => parseMeals(await fetchMealRows({ ATPT_OFCDC_SC_CODE: school.office, SD_SCHUL_CODE: school.code }, from, to)) });
      return json(200, { school: school.name || '', ...r });
    }
    throw httpError(400, '요청 형식이 잘못되었습니다.');
  } catch (e) { return errorResponse(e); }
};

export const config = { path: '/api/neis' };
