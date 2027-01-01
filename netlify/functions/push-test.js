// 학부모 기기 테스트 알림 (학부모 로그인 필요). STAGE11.md.
// 이 보호자가 알림을 켠 기기로 "테스트 알림"을 보낸다. delay(0~5초)만큼 기다렸다 보내므로
// 버튼을 누르고 바로 홈 화면으로 나가면, 앱을 보고 있지 않을 때(백그라운드)도 알림이 오는지 확인할 수 있다.
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { parentStillValid, gOf } from './_lib/notice.js';
import { accessId } from './_lib/parent.js';
import { syncCount } from './_lib/push.js';

export const COOLDOWN_MS = 30_000;
const DEAD = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'];
export const testDelay = (v) => Math.min(Math.max(Math.round(Number(v) || 0), 0), 5);

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    const who = await verifyRequest(req, { role: 'parent' });
    const g = gOf(who);
    const db = getFirestore(adminApp());
    const access = (await db.doc(`parentAccess/${accessId(who.sid, g)}`).get()).data();
    if (!parentStillValid(who, access)) throw httpError(403, '학부모 코드가 만료되었거나 다시 발급되었습니다.');
    let body = {};
    try { body = await req.json(); } catch { /* 빈 본문 */ }
    const docs = (await db.collection('pushTokens').where('sid', '==', who.sid).get()).docs.filter((d) => gOf(d.data()) === g);
    if (!docs.length) throw httpError(400, '이 보호자로 알림을 켠 기기가 없습니다. 먼저 "알림 켜기"를 눌러 주세요.');
    const last = Math.max(...docs.map((d) => d.data().testAt?.toMillis?.() || 0));
    if (Date.now() - last < COOLDOWN_MS) throw httpError(429, '테스트 알림은 30초에 한 번 보낼 수 있습니다.');
    await Promise.all(docs.map((d) => d.ref.update({ testAt: FieldValue.serverTimestamp() })));
    const wait = testDelay(body?.delay);
    if (wait) await new Promise((r) => setTimeout(r, wait * 1000));
    const res = await getMessaging(adminApp()).sendEachForMulticast({
      tokens: docs.map((d) => d.data().token),
      data: { title: '테스트 알림', body: '알림이 잘 옵니다. 누르면 우리 반 앱이 열립니다.', url: '/parent#/parent', nid: 'test' },
      webpush: { headers: { TTL: '600', Urgency: 'high' } },
    });
    let dead = 0;
    await Promise.all(res.responses.map(async (r, i) => { if (!r.success && DEAD.includes(r.error?.code)) { dead += 1; await docs[i].ref.delete(); } }));
    if (dead) await syncCount(db, who.sid);
    return json(200, { sent: res.successCount, failed: res.failureCount, devices: docs.length - dead });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/push-test' };
