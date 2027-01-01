// 학부모 코드 → Firebase 로그인 토큰 (공개 함수, 토큰 불필요). STAGE5.md 5절.
// 실패 이유는 모두 같은 문구로만 알린다(어떤 학생인지·코드가 맞았는지 노출하지 않는다).
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp, adminAuth, json, errorResponse, httpError } from './_lib/verify.js';
import { normalizeCode, hashCode, accessId, guardianOf, cleanRel } from './_lib/parent.js';

const FAIL = '코드를 확인해 주세요.';

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    const code = normalizeCode(body?.code);
    if (!code) throw httpError(401, FAIL);
    const db = getFirestore(adminApp());
    const snap = await db.doc(`parentCodes/${hashCode(code)}`).get();
    const c = snap.data();
    if (!c || c.revoked || !c.sid || !(c.expiresAt?.toMillis() > Date.now())) throw httpError(401, FAIL);
    const g = guardianOf(c.g);   // 예전 코드에는 g가 없다 → 보호자 1
    const [access, student] = await Promise.all([db.doc(`parentAccess/${accessId(c.sid, g)}`).get(), db.doc(`students/${c.sid}`).get()]);
    if (!access.exists || !student.exists || student.data().active === false) throw httpError(401, FAIL);
    if ((await db.doc('gate/students').get()).data()?.open === false) throw httpError(403, '지금은 학생·학부모 접속이 닫혀 있습니다. 선생님께 문의하세요.');
    const claims = { role: 'parent', sid: c.sid, pv: access.data().v, g };
    if (cleanRel(c.rel)) claims.rel = c.rel;
    const token = await adminAuth().createCustomToken(g === 2 ? `p_${c.sid}_2` : `p_${c.sid}`, claims);
    return json(200, { token });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/parent-login' };
