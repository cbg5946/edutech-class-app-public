// 빠른 투표 참여 (공개 함수, 로그인 불필요). 접속 코드 + 기기 번호 → 임시 로그인 토큰을 준다.
// 이름·번호를 받지 않는다(익명 투표). 같은 기기는 같은 참여자로 돌려줘서 한 번만 투표할 수 있다.
// 로그에 코드를 남기지 않는다.
import { createHash } from 'node:crypto';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { adminApp, adminAuth, json, errorResponse, httpError } from './_lib/verify.js';
import { CODE_RE, MEMBER_MAX } from '../../features/poll/model.js';

const DEVICE_RE = /^[A-Za-z0-9]{16,64}$/;
export const guestUid = (wid, device) => `pg${createHash('sha256').update(`${wid}:${device}`).digest('hex').slice(0, 24)}`;

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    const code = String(body?.code ?? '').replace(/\s/g, '');
    const device = String(body?.device ?? '');
    if (!CODE_RE.test(code)) throw httpError(404, '코드를 확인해 주세요.', 'code');
    if (!DEVICE_RE.test(device)) throw httpError(400, '기기 정보가 잘못되었습니다.');
    const db = getFirestore(adminApp());
    const now = Date.now();

    const c = await db.doc(`pollCodes/${code}`).get();
    if (!c.exists || !(c.data().expiresAt.toMillis() > now)) throw httpError(404, '코드를 확인해 주세요.', 'code');
    const wid = c.data().wid;
    const uid = guestUid(wid, device);
    const sRef = db.doc(`pollSessions/${wid}`);
    const mRef = sRef.collection('members').doc(uid);

    const [s, m] = await Promise.all([sRef.get(), mRef.get()]);
    const sd = s.data();
    if (!sd || sd.status === 'ended' || !(sd.expiresAt.toMillis() > now)) throw httpError(404, '끝난 투표입니다.', 'ended');
    if (!m.exists) {
      // 세션 문서는 고치지 않고 참여 문서 수만 세어 넘침을 막는다(반 전체가 한꺼번에 들어와도 서로 기다리지 않게)
      const joined = (await sRef.collection('members').count().get()).data().count;
      if (joined >= MEMBER_MAX) throw httpError(403, '참여 인원이 가득 찼습니다.', 'full');
      await mRef.set({ at: FieldValue.serverTimestamp() });
    }
    const token = await adminAuth().createCustomToken(uid, { role: 'pollguest', wid });
    return json(200, { token, wid });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/poll-join' };
