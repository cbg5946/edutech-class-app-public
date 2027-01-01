// 학생 계정 발급·비밀번호 재설정·직접 정하기(set)·막기·되살리기·명단에서 지우기 (교사만).
// 계정: uid = sid('s01'), 이메일 = 's01@class.local'(내부용, 메일이 가지 않음), claims = { role: 'student', sid }.
// 비밀번호는 교사만 읽을 수 있는 studentSecrets/{sid}에 보관한다(교사 '비밀번호 보기'용, 쓰기는 이 함수만).
import { randomInt } from 'node:crypto';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { hashCode, accessId } from './_lib/parent.js';
import { purgeStudent } from './_lib/purge.js';
import { clearTokens } from './_lib/push.js';
import { adminApp, adminAuth, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';

export const MAX_PER_CALL = 40;
export const SID_RE = /^s[0-9]{2}$/;
export const studentEmail = (sid) => `${sid}@class.local`;
export const newPassword = () => String(randomInt(0, 1_000_000)).padStart(6, '0');

export const PW_RE = /^[0-9]{6}$/;   // 직접 정하는 비밀번호도 발급과 같은 형식(숫자 6자리)
const ACTIONS = ['issue', 'reset', 'set', 'disable', 'enable', 'delete'];

async function getUser(auth, fn) {
  try { return await fn(); } catch (e) {
    if (e.code === 'auth/user-not-found') return null;
    throw e;
  }
}

/** 계정을 만들거나(없으면) 비밀번호를 새로 정한다. 같은 이메일을 다른 uid가 먼저 쓰고 있으면 지운다(가로채기 방지). */
async function issue(auth, sid, password = newPassword()) {
  const email = studentEmail(sid);
  const byEmail = await getUser(auth, () => auth.getUserByEmail(email));
  if (byEmail && byEmail.uid !== sid) await auth.deleteUser(byEmail.uid);
  const byUid = await getUser(auth, () => auth.getUser(sid));
  if (byUid) {
    await auth.updateUser(sid, { email, password, disabled: false });
    await auth.revokeRefreshTokens(sid);
  } else {
    await auth.createUser({ uid: sid, email, password, disabled: false });
  }
  await auth.setCustomUserClaims(sid, { role: 'student', sid });
  return password;
}

/** 학생을 명단에서 완전히 지운다: 로그인 계정 → 개인 기록(답안·결과·요약·공지 회신·알림 기기) → 보관 비밀번호 → 명단 문서 순서(앞에서 실패하면 명단은 남는다). */
async function remove(auth, db, sid) {
  const byUid = await getUser(auth, () => auth.getUser(sid));
  if (byUid) await auth.deleteUser(sid);
  const byEmail = await getUser(auth, () => auth.getUserByEmail(studentEmail(sid)));
  if (byEmail) await auth.deleteUser(byEmail.uid);
  // 같은 번호로 다시 추가될 학생이 이전 기록을 보지 않게 개인 기록을 지운다
  await purgeStudent(db, sid);
  // 학부모 코드도 함께 지운다(코드 문서 → 원문 → 접근 문서)
  for (const id of [sid, accessId(sid, 2)]) {   // 보호자 1·2
    const ps = await db.doc(`parentSecrets/${id}`).get();
    if (ps.exists && ps.data().code) await db.doc(`parentCodes/${hashCode(ps.data().code)}`).delete();
    await db.doc(`parentSecrets/${id}`).delete();
    await db.doc(`parentAccess/${id}`).delete();
  }
  await db.doc(`studentSecrets/${sid}`).delete();
  await db.doc(`students/${sid}`).delete();
  return { sid, ok: true };
}

async function run(action, auth, db, sid, given) {
  const ref = db.doc(`students/${sid}`);
  if (action === 'delete') return remove(auth, db, sid);
  if (action === 'issue' || action === 'reset' || action === 'set') {
    const password = await issue(auth, sid, action === 'set' ? given : undefined);
    await ref.update({ account: true, accountAt: FieldValue.serverTimestamp() });
    await db.doc(`studentSecrets/${sid}`).set({ password, updatedAt: FieldValue.serverTimestamp() });
    return { sid, ok: true, password };
  }
  if (action === 'disable') await clearTokens(db, sid);   // 비활성 학생 보호자 기기로 알림이 가지 않게
  const user = await getUser(auth, () => auth.getUser(sid));
  if (!user) return { sid, ok: true, skipped: true };   // 계정이 아직 없으면 할 일 없음
  await auth.updateUser(sid, { disabled: action === 'disable' });
  if (action === 'disable') await auth.revokeRefreshTokens(sid);
  return { sid, ok: true };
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
    // 직접 정하기: 학생마다 숫자 6자리 비밀번호가 있어야 한다(로그에는 남기지 않는다)
    const given = action === 'set' && body.passwords && typeof body.passwords === 'object' && !Array.isArray(body.passwords) ? body.passwords : {};
    if (action === 'set' && !sids.every((s) => typeof given[s] === 'string' && PW_RE.test(given[s]))) throw httpError(400, '비밀번호는 숫자 6자리로 정해 주세요.');

    const db = getFirestore(adminApp());
    const auth = adminAuth();
    // 명단에 있는 번호만 (지우기는 이미 지워진 번호도 그대로 성공 처리)
    const snaps = await db.getAll(...sids.map((s) => db.doc(`students/${s}`)));
    const missing = snaps.filter((s) => !s.exists).map((s) => s.id);
    if (missing.length && action !== 'delete') throw httpError(400, `명단에 없는 번호입니다: ${missing.join(', ')}`);

    // 10명씩 동시에 처리 (함수 시간 제한 안에 끝내기)
    const results = [];
    for (let i = 0; i < sids.length; i += 10) {
      const chunk = sids.slice(i, i + 10);
      results.push(...await Promise.all(chunk.map((sid) => run(action, auth, db, sid, given[sid])
        .catch((e) => ({ sid, ok: false, error: e.code || 'failed' })))));
    }
    return json(200, { results });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/students-admin' };
