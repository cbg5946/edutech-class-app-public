// 실시간 퀴즈 참여 (공개 함수, 로그인 불필요). 접속 코드 + 학생 번호 + 기기 번호 → 참여 신청을 만들고 임시 로그인 토큰을 준다.
// 워드클라우드(wc-join.js)와 같은 방식: 이름은 받지 않고, 같은 기기가 다시 들어오면 같은 참여자로 돌려준다. 로그에 번호·코드를 남기지 않는다.
import { createHash } from 'node:crypto';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { adminApp, adminAuth, json, errorResponse, httpError } from './_lib/verify.js';
import { normNumber, numberLabel, joinKey } from '../../features/wordcloud/model.js';
import { MEMBER_MAX } from '../../features/quiz/model.js';

const CODE_RE = /^[0-9]{6}$/;
const DEVICE_RE = /^[A-Za-z0-9]{16,64}$/;
export const guestUid = (qid, device) => `qzg${createHash('sha256').update(`${qid}:${device}`).digest('hex').slice(0, 24)}`;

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

    if (body?.action === 'leave') {
      // 나가기: 이 기기의 참여 기록·번호를 지워, 같은 코드로 다른 번호로 다시 들어오거나 다른 코드로 갈 수 있게 한다. 코드가 이미 닫혔으면 할 일이 없다.
      const cc = await db.doc(`qzCodes/${code}`).get();
      if (cc.exists) {
        const qid = cc.data().qid;
        const sRef = db.doc(`qzSessions/${qid}`);
        const mRef = sRef.collection('members').doc(guestUid(qid, device));
        await db.runTransaction(async (tx) => {
          const m = await tx.get(mRef);
          if (!m.exists) return;
          tx.delete(sRef.collection('numbers').doc(joinKey(m.data().num)));
          tx.delete(mRef);
        });
      }
      return json(200, { ok: true });
    }

    const c = await db.doc(`qzCodes/${code}`).get();
    if (!c.exists || !(c.data().expiresAt.toMillis() > now)) throw httpError(404, '코드를 확인해 주세요.', 'code');
    const qid = c.data().qid;
    const uid = guestUid(qid, device);
    const sRef = db.doc(`qzSessions/${qid}`);
    const mRef = sRef.collection('members').doc(uid);

    // 인원수를 세션 문서에 적지 않는다. 반 전체가 한꺼번에 들어올 때 모두가 그 문서 하나를 고치려고 줄을 서서 18초 넘게 걸렸다.
    // 넘침은 들어온 번호 수를 세어 막고, 세션은 읽기만 하므로 서로 기다리지 않는다.
    const joined = (await sRef.collection('numbers').count().get()).data().count;
    const out = await db.runTransaction(async (tx) => {
      const [s, m] = await Promise.all([tx.get(sRef), tx.get(mRef)]);
      const sd = s.data();
      if (!sd || sd.status === 'done' || !(sd.expiresAt.toMillis() > now)) throw httpError(404, '끝난 퀴즈입니다.', 'ended');
      if (m.exists && m.data().status !== 'rejected') return { nick: m.data().nick, status: m.data().status };
      const num = normNumber(body?.number);
      if (!num) throw httpError(400, '내 번호를 1~99 사이로 입력하세요.', 'number');
      const nick = numberLabel(num);
      const key = joinKey(num);
      const nRef = sRef.collection('numbers').doc(key);
      const n = await tx.get(nRef);
      if (n.exists && n.data().uid !== uid) throw httpError(409, '이미 들어온 번호예요. 번호를 다시 확인해 주세요.', 'dup');
      if (!m.exists && joined >= MEMBER_MAX) throw httpError(403, '참여 인원이 가득 찼습니다.', 'full');
      if (m.exists && m.data().num !== num) tx.delete(sRef.collection('numbers').doc(joinKey(m.data().num)));   // 거절 뒤 번호를 고쳐 다시 신청
      const status = sd.auto ? 'approved' : 'pending';
      tx.set(nRef, { uid });
      tx.set(mRef, { nick, num, status, at: FieldValue.serverTimestamp() });
      return { nick, status };
    });

    const token = await adminAuth().createCustomToken(uid, { role: 'qzguest', wid: qid });
    return json(200, { token, qid, nick: out.nick, status: out.status });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/qz-join' };
