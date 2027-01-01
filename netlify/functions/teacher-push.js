// 교사 휴대폰 푸시 알림 기기 등록·해제 (교사만). 🔴 신호가 제출되면 survey-submit이 이 기기들로 "확인할 응답이 있습니다"만 보낸다. STAGE12.md 8절.
// 알림 주소(토큰)는 teacherPushTokens/{해시}에 서버만 쓰고 읽는다.
import { createHash } from 'node:crypto';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';

export const MAX_DEVICES = 5;
const tokenId = (t) => createHash('sha256').update(t).digest('hex');

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    const who = await verifyRequest(req, { role: 'teacher' });
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    const { action, token } = body || {};
    if (!['register', 'unregister'].includes(action)) throw httpError(400, '알 수 없는 작업입니다.');
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) throw httpError(400, '알림 주소가 잘못되었습니다.');
    const db = getFirestore(adminApp());
    const ref = db.doc(`teacherPushTokens/${tokenId(token)}`);
    if (action === 'unregister') { await ref.delete(); return json(200, { ok: true }); }
    const mine = await db.collection('teacherPushTokens').where('uid', '==', who.uid).get();
    if (!mine.docs.some((d) => d.id === ref.id) && mine.size >= MAX_DEVICES) throw httpError(400, `알림 기기는 ${MAX_DEVICES}대까지입니다.`);
    await ref.set({ token, uid: who.uid, createdAt: FieldValue.serverTimestamp() });
    return json(200, { ok: true, devices: mine.docs.some((d) => d.id === ref.id) ? mine.size : mine.size + 1 });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/teacher-push' };
