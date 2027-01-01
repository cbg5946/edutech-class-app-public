// 빠른 투표 세션 만들기·끝내기·지우기 (교사 전용). 접속 코드 6자리가 겹치지 않게 서버가 발급한다.
import { randomInt } from 'node:crypto';
import { getFirestore, Timestamp, FieldValue } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { CODE_LEN, SESSION_TTL_MS, KEEP_DAYS, cleanQuestion, cleanOptions } from '../../features/poll/model.js';

const newCode = () => String(randomInt(0, 10 ** CODE_LEN)).padStart(CODE_LEN, '0');

async function mySession(db, wid, uid) {
  if (typeof wid !== 'string' || !/^[A-Za-z0-9]{10,40}$/.test(wid)) throw httpError(400, '투표 번호가 잘못되었습니다.');
  const ref = db.doc(`pollSessions/${wid}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerUid !== uid) throw httpError(404, '없는 투표입니다.');
  return { ref, data: snap.data() };
}

/** 코드를 놓아 주고 참여 기록을 지운다(표는 남긴다) */
async function release(db, ref, data) {
  if (data.code) {
    const c = db.doc(`pollCodes/${data.code}`);
    const s = await c.get();
    if (s.exists && s.data().wid === ref.id) await c.delete();
  }
  await db.recursiveDelete(ref.collection('members'));
}

async function cleanOld(db, uid) {
  const cutoff = Date.now() - KEEP_DAYS * 864e5;
  const old = await db.collection('pollSessions').where('ownerUid', '==', uid).get();
  for (const d of old.docs) {
    if ((d.data().createdAt?.toMillis?.() ?? Infinity) < cutoff) {
      await release(db, d.ref, d.data());
      await db.recursiveDelete(d.ref);
    }
  }
}

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    const token = await verifyRequest(req, { role: 'teacher' });
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    const db = getFirestore(adminApp());
    const uid = token.uid;

    if (body?.action === 'create') {
      const question = cleanQuestion(body.question);
      if (!question) throw httpError(400, '질문을 입력하세요.');
      const options = cleanOptions(body.options);
      if (!options) throw httpError(400, '서로 다른 보기를 2개 이상 쓰세요.');
      const ref = db.collection('pollSessions').doc();
      const now = Date.now();
      let code = null;
      for (let i = 0; i < 30 && !code; i++) {
        const c = newCode();
        const ok = await db.runTransaction(async (tx) => {
          const s = await tx.get(db.doc(`pollCodes/${c}`));
          if (s.exists && s.data().expiresAt.toMillis() > now) return false;
          tx.set(db.doc(`pollCodes/${c}`), { wid: ref.id, expiresAt: Timestamp.fromMillis(now + SESSION_TTL_MS) });
          return true;
        });
        if (ok) code = c;
      }
      if (!code) throw httpError(503, '코드를 만들지 못했습니다. 잠시 뒤 다시 시도하세요.');
      await ref.set({
        ownerUid: uid, question, options, code, status: 'open',
        createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(now + SESSION_TTL_MS),
      });
      cleanOld(db, uid).catch((e) => console.error('poll 정리 실패', e.message));
      return json(200, { wid: ref.id, code });
    }

    const { ref, data } = await mySession(db, body?.wid, uid);
    if (body.action === 'end') {
      await ref.update({ status: 'ended', code: '' });
      await release(db, ref, data);
      return json(200, { ok: true });
    }
    if (body.action === 'delete') {
      await release(db, ref, data);
      await db.recursiveDelete(ref);
      return json(200, { ok: true });
    }
    throw httpError(400, '알 수 없는 요청입니다.');
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/poll-session' };
