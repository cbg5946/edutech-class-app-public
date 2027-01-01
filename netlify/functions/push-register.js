// 학부모 기기의 푸시 알림 등록·해제 (학부모 로그인 필요). STAGE8.md.
// 알림 토큰(기기 주소)은 pushTokens/{해시}에 서버만 쓰고 읽는다. 교사 화면에는 학생별 기기 수(pushDevices/{sid}.n)만 보인다.
import { createHash } from 'node:crypto';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { parentStillValid, gOf } from './_lib/notice.js';
import { accessId } from './_lib/parent.js';
import { syncCount } from './_lib/push.js';

export const MAX_DEVICES = 5;
const tokenId = (t) => createHash('sha256').update(t).digest('hex');

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    const who = await verifyRequest(req, { role: 'parent' });
    const db = getFirestore(adminApp());
    const g = gOf(who);
    const access = (await db.doc(`parentAccess/${accessId(who.sid, g)}`).get()).data();
    if (!parentStillValid(who, access)) throw httpError(403, '학부모 코드가 만료되었거나 다시 발급되었습니다.');
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    const { action, token } = body || {};
    if (!['register', 'unregister'].includes(action)) throw httpError(400, '알 수 없는 작업입니다.');
    if (typeof token !== 'string' || token.length < 20 || token.length > 4096) throw httpError(400, '알림 주소가 잘못되었습니다.');
    const ref = db.doc(`pushTokens/${tokenId(token)}`);
    if (action === 'unregister') {
      const s = await ref.get();
      if (s.exists && s.data().sid === who.sid && gOf(s.data()) === g) await ref.delete();
    } else {
      await ref.set({ sid: who.sid, g, pv: who.pv, token, createdAt: FieldValue.serverTimestamp() });
      // 보호자 한 명당 기기 5대까지: 오래된 것부터 지운다
      const all = (await db.collection('pushTokens').where('sid', '==', who.sid).get()).docs
        .filter((d) => gOf(d.data()) === g)
        .sort((a, b) => (b.data().createdAt?.toMillis?.() || Infinity) - (a.data().createdAt?.toMillis?.() || Infinity));
      await Promise.all(all.slice(MAX_DEVICES).map((d) => d.ref.delete()));
    }
    const n = await syncCount(db, who.sid);
    return json(200, { ok: true, devices: n });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/push-register' };
