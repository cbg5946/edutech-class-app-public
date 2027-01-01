// 실시간 퀴즈 판 만들기·끝내기 (교사 전용). 접속 코드 6자리가 겹치지 않게 서버가 발급한다. 설계: STAGE19.md
// 정답은 private/quiz 문서(교사만 읽음)에 두고, 학생이 읽는 세션 문서에는 지금 문제의 보기만 올린다.
import { randomInt } from 'node:crypto';
import { getFirestore, Timestamp, FieldValue } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { CODE_LEN, MAX_Q, TITLE_MAX, SESSION_TTL_MS, STALE_MS, normQuestions } from '../../features/quiz/model.js';

const newCode = () => String(randomInt(0, 10 ** CODE_LEN)).padStart(CODE_LEN, '0');
const clean = (s, n) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);

async function mySession(db, qid, uid) {
  if (typeof qid !== 'string' || !/^[A-Za-z0-9]{10,40}$/.test(qid)) throw httpError(400, '퀴즈 번호가 잘못되었습니다.');
  const ref = db.doc(`qzSessions/${qid}`);
  const snap = await ref.get();
  if (!snap.exists || snap.data().ownerUid !== uid) throw httpError(404, '없는 퀴즈입니다.');
  return { ref, data: snap.data() };
}

/** 코드를 놓아 주고, 참여 기록·답·점수를 모두 지운다(퀴즈 판은 끝나면 남기지 않는다) */
async function wipe(db, ref, data) {
  if (data.code) {
    const c = db.doc(`qzCodes/${data.code}`);
    const s = await c.get();
    if (s.exists && s.data().qid === ref.id) await c.delete();
  }
  await db.recursiveDelete(ref);
}

async function cleanOld(db, uid) {
  const cutoff = Date.now() - STALE_MS;
  const old = await db.collection('qzSessions').where('ownerUid', '==', uid).get();
  for (const d of old.docs) if ((d.data().createdAt?.toMillis?.() ?? Infinity) < cutoff) await wipe(db, d.ref, d.data());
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
      const title = clean(body.title, TITLE_MAX);
      if (!title) throw httpError(400, '퀴즈 이름이 없습니다.');
      if (Array.isArray(body.questions) && body.questions.length > MAX_Q) throw httpError(400, `문제는 ${MAX_Q}개까지입니다.`);
      const { questions, errors } = normQuestions(body.questions);
      if (errors.length) throw httpError(400, `${errors.join('·')}번 문제를 확인하세요(보기 4개가 서로 다르고 정답이 있어야 합니다).`);
      if (!questions.length) throw httpError(400, '문제가 없습니다.');
      const ref = db.collection('qzSessions').doc();
      const now = Date.now();
      let code = null;
      for (let i = 0; i < 30 && !code; i++) {
        const c = newCode();
        const ok = await db.runTransaction(async (tx) => {
          const s = await tx.get(db.doc(`qzCodes/${c}`));
          if (s.exists && s.data().expiresAt.toMillis() > now) return false;
          tx.set(db.doc(`qzCodes/${c}`), { qid: ref.id, expiresAt: Timestamp.fromMillis(now + SESSION_TTL_MS) });
          return true;
        });
        if (ok) code = c;
      }
      if (!code) throw httpError(503, '코드를 만들지 못했습니다. 잠시 뒤 다시 시도하세요.');
      await ref.set({
        ownerUid: uid, title, auto: body.auto === true, code, status: 'lobby', qIndex: -1, total: questions.length,
        cur: null, ans: null, qStart: null,
        createdAt: FieldValue.serverTimestamp(), expiresAt: Timestamp.fromMillis(now + SESSION_TTL_MS),
      });
      await ref.collection('private').doc('quiz').set({ questions });
      cleanOld(db, uid).catch((e) => console.error('qz 정리 실패', e.message));
      return json(200, { qid: ref.id, code });
    }

    const { ref, data } = await mySession(db, body?.qid, uid);
    if (body.action === 'end') {
      await wipe(db, ref, data);
      return json(200, { ok: true });
    }
    throw httpError(400, '알 수 없는 요청입니다.');
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/qz-session' };
