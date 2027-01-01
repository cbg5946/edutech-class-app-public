// 학부모 코드 발급·재발급·폐기·관계 바꾸기 (교사만). STAGE5.md 5절, 보호자 2명은 STAGE10.md.
// 코드 원문은 교사만 읽는 parentSecrets/{id}에 둔다(인쇄 카드 재출력용). 로그인 확인은 해시(parentCodes)로 한다.
// id는 보호자 1이 {sid}, 보호자 2가 {sid}_2. parentAccess/{id}.v가 바뀌면 이미 로그인한 그 보호자만 규칙에서 바로 막힌다.
import { getFirestore, FieldValue, Timestamp } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { newCode, hashCode, expiryFor, SID_RE, accessId, slotsFor, cleanRel, RELS } from './_lib/parent.js';
import { clearTokens } from './_lib/push.js';

export const MAX_PER_CALL = 40;
const ACTIONS = ['issue', 'reissue', 'revoke', 'label'];

async function run(action, db, sid, g, expiresAt, rel) {
  const id = accessId(sid, g);
  const accessRef = db.doc(`parentAccess/${id}`);
  const secretRef = db.doc(`parentSecrets/${id}`);
  return db.runTransaction(async (tx) => {
    const [access, secret] = await Promise.all([tx.get(accessRef), tx.get(secretRef)]);
    const v = access.exists ? access.data().v || 0 : 0;
    const old = secret.exists ? secret.data().code : null;
    const keepRel = rel || (secret.exists ? secret.data().rel || '' : '');
    if (action === 'label') {
      if (!old) return { sid, g, ok: false, error: 'no-code' };
      tx.set(secretRef, { rel: keepRel }, { merge: true });
      tx.set(db.doc(`parentCodes/${hashCode(old)}`), { rel: keepRel }, { merge: true });   // 다음 로그인부터 인사말에 반영
      return { sid, g, ok: true, skipped: true, rel: keepRel };
    }
    if (action === 'issue' && old && access.data()?.expiresAt?.toMillis() > Date.now()) return { sid, g, ok: true, skipped: true, code: old, rel: keepRel };
    if (old) tx.set(db.doc(`parentCodes/${hashCode(old)}`), { revoked: true }, { merge: true });
    if (action === 'revoke') {
      tx.set(accessRef, { v: v + 1, expiresAt: Timestamp.fromMillis(0) });
      tx.delete(secretRef);
      return { sid, g, ok: true };
    }
    const code = newCode();
    tx.set(db.doc(`parentCodes/${hashCode(code)}`), { sid, g, rel: keepRel, expiresAt: Timestamp.fromDate(expiresAt), revoked: false, createdAt: FieldValue.serverTimestamp() });
    tx.set(accessRef, { v: v + 1, expiresAt: Timestamp.fromDate(expiresAt) });
    tx.set(secretRef, { code, rel: keepRel, updatedAt: FieldValue.serverTimestamp() });
    return { sid, g, ok: true, code, rel: keepRel };
  }).then(async (r) => {
    // 재발급·폐기하면 그 보호자가 예전 코드로 등록한 알림 기기를 지운다(새 코드로 로그인한 기기는 다시 켜야 함)
    if (!r.skipped && r.ok) await clearTokens(db, sid, g);
    return r;
  });
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    await verifyRequest(req, { role: 'teacher' });
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    const { action } = body || {};
    const sids = [...new Set(Array.isArray(body?.sids) ? body.sids : [])];
    if (!ACTIONS.includes(action)) throw httpError(400, '알 수 없는 작업입니다.');
    if (!sids.length || sids.length > MAX_PER_CALL) throw httpError(400, `학생은 한 번에 1~${MAX_PER_CALL}명입니다.`);
    if (!sids.every((s) => typeof s === 'string' && SID_RE.test(s))) throw httpError(400, '학생 번호 형식이 잘못되었습니다.');
    const g = body?.g == null ? null : Number(body.g);
    if (g != null && g !== 1 && g !== 2) throw httpError(400, '보호자는 1 또는 2입니다.');
    if (body?.rel != null && body.rel !== '' && !cleanRel(body.rel)) throw httpError(400, `관계는 ${RELS.join('·')} 중 하나입니다.`);
    if (action === 'label' && g == null) throw httpError(400, '관계를 바꿀 보호자를 고르세요.');
    const rel = cleanRel(body?.rel);

    const db = getFirestore(adminApp());
    const snaps = await db.getAll(...sids.map((s) => db.doc(`students/${s}`)));
    const missing = snaps.filter((s) => !s.exists).map((s) => s.id);
    if (missing.length) throw httpError(400, `명단에 없는 번호입니다: ${missing.join(', ')}`);
    const expiresAt = expiryFor((await db.doc('settings/app').get()).data()?.parentExpiry);
    // g 없이 온 재발급·폐기(전체 재발급 등)는 보호자 2 코드가 있는 학생이면 둘 다 처리한다
    const has2 = g == null && action !== 'issue'
      ? new Set((await db.getAll(...sids.map((s) => db.doc(`parentSecrets/${accessId(s, 2)}`)))).filter((d) => d.exists).map((d) => d.id.split('_')[0]))
      : new Set();
    const jobs = sids.flatMap((sid) => slotsFor(action, g, has2.has(sid)).map((gg) => [sid, gg]));

    const results = [];
    for (let i = 0; i < jobs.length; i += 10) {
      results.push(...await Promise.all(jobs.slice(i, i + 10).map(([sid, gg]) => run(action, db, sid, gg, expiresAt, rel)
        .catch((e) => ({ sid, g: gg, ok: false, error: e.code || 'failed' })))));
    }
    return json(200, { results, expiresAt: expiresAt.toISOString() });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/parent-code' };
