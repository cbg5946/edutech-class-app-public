// TEACHER_EMAIL과 같은 인증된 Google 계정에 교사 역할(role: 'teacher')을 부여한다.
import { adminAuth, verifyRequest, json, errorResponse } from './_lib/verify.js';

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    const want = (process.env.TEACHER_EMAIL || '').trim().toLowerCase();
    if (!want) return json(500, { error: 'TEACHER_EMAIL 환경변수가 없습니다.' });

    const t = await verifyRequest(req);
    const isGoogle = t.firebase?.sign_in_provider === 'google.com';
    if (!isGoogle || t.email_verified !== true || (t.email || '').toLowerCase() !== want) {
      return json(403, { error: '교사 계정이 아닙니다.' });
    }
    if (t.role === 'teacher') return json(200, { ok: true, already: true });

    await adminAuth().setCustomUserClaims(t.uid, { role: 'teacher' });
    return json(200, { ok: true });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/bootstrap-teacher' };
