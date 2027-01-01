// 번호별 마지막 접속 시각 (교사만). 로그인 계정(Firebase Auth)이 이미 가진 접속 시각을 읽어 줄 뿐 새로 저장하지 않는다. STAGE26.md
// 새 학년에 비밀번호 카드를 나눠 주기 전에 "이미 접속한 번호"가 있는지 알아채는 데 쓴다.
import { adminAuth, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';

const SID_RE = /^s\d{2}$/;
const MAX = 100;
const ms = (m) => Math.max(Date.parse(m?.lastRefreshTime || '') || 0, Date.parse(m?.lastSignInTime || '') || 0) || null;

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    await verifyRequest(req, { role: 'teacher' });
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    const sids = [...new Set(Array.isArray(body?.sids) ? body.sids : [])];
    if (!sids.length || sids.length > MAX) throw httpError(400, `학생은 한 번에 1~${MAX}명입니다.`);
    if (!sids.every((s) => typeof s === 'string' && SID_RE.test(s))) throw httpError(400, '학생 번호 형식이 잘못되었습니다.');
    // 계정 ID: 학생 s01, 보호자 p_s01·p_s01_2 (60명이면 180개라 100개 이하로 나눠 묻는다)
    const ids = sids.flatMap((s) => [s, `p_${s}`, `p_${s}_2`]);
    const found = new Map();
    for (let i = 0; i < ids.length; i += 100) {
      const r = await adminAuth().getUsers(ids.slice(i, i + 100).map((uid) => ({ uid })));
      for (const u of r.users) found.set(u.uid, ms(u.metadata));
    }
    const out = {};
    for (const s of sids) out[s] = { student: found.get(s) ?? null, parent: Math.max(found.get(`p_${s}`) || 0, found.get(`p_${s}_2`) || 0) || null };
    return json(200, { times: out });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/login-times' };
