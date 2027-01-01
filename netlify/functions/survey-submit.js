// 교우 관계 조사 응답 저장 (학생만). STAGE12.md 12절.
// 학생은 응답 문서를 직접 쓰지 못한다(규칙 write:false). 이 함수가 검증하고 저장하며, 🔴 신호가 새로 생기면 교사 휴대폰으로 알린다(내용 없이).
// 응답에는 판별 결과를 돌려주지 않는다. 로그에 응답 내용·글·학생 번호를 남기지 않는다.
import { createHash } from 'node:crypto';
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { submitSignals, normSettings, nextFlagState, PICK_IDS, SELF_IDS, EXTRA_IDS } from '../../features/survey/signals.js';

export const MAX_SUBMITS = 20;       // 한 학생이 한 회차에 보낼 수 있는 횟수(다시 제출 허용, 남용 방지)
export const MSG_MAX = 300;
const ALLOWED = ['rid', 'picks', 'belong', 'self', 'extra', 'talk', 'msg'];
const RID_RE = /^[A-Za-z0-9]{10,40}$/;
const DEAD = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'];

const score = (v) => v === null || v === undefined || (Number.isInteger(v) && v >= 1 && v <= 4);

/** 요청 검사. round: 회차 문서 데이터, sid: 로그인한 학생. 문제가 있으면 httpError. 돌려줌: 저장할 값 */
export function checkSubmit(body, round, sid, now = Date.now()) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) throw httpError(400, '요청 형식이 잘못되었습니다.');
  if (Object.keys(body).some((k) => !ALLOWED.includes(k))) throw httpError(400, '허용되지 않은 항목이 있습니다.');
  if (!round || round.status !== 'open') throw httpError(403, '지금은 응답할 수 없는 조사입니다.');
  if (round.dueAt && now > (round.dueAt.toMillis ? round.dueAt.toMillis() : Number(round.dueAt))) throw httpError(403, '마감된 조사입니다.');
  const cands = Array.isArray(round.candidates) ? round.candidates : [];
  const ids = new Set(cands.map((c) => c.sid));
  if (!ids.has(sid)) throw httpError(403, '이 조사의 대상이 아닙니다.');
  const max = normSettings({ pickMax: round.pickMax }).pickMax;

  const picks = {};
  for (const q of PICK_IDS) {
    const list = body.picks?.[q] ?? [];
    if (!Array.isArray(list) || list.length > max) throw httpError(400, `친구는 문항마다 ${max}명까지 고를 수 있습니다.`);
    if (new Set(list).size !== list.length) throw httpError(400, '같은 친구를 두 번 고를 수 없습니다.');
    for (const t of list) {
      if (typeof t !== 'string' || !ids.has(t)) throw httpError(400, '명단에 없는 친구입니다.');
      if (t === sid) throw httpError(400, '자기 자신은 고를 수 없습니다.');
    }
    picks[q] = list;
  }
  if (body.picks && Object.keys(body.picks).some((k) => !PICK_IDS.includes(k))) throw httpError(400, '허용되지 않은 항목이 있습니다.');
  if (!score(body.belong)) throw httpError(400, '점수가 잘못되었습니다.');
  const selfIn = body.self ?? {};
  if (typeof selfIn !== 'object' || Array.isArray(selfIn) || Object.keys(selfIn).some((k) => !SELF_IDS.includes(k))) throw httpError(400, '허용되지 않은 항목이 있습니다.');
  const self = {};
  for (const k of SELF_IDS) {
    if (!score(selfIn[k])) throw httpError(400, '점수가 잘못되었습니다.');
    self[k] = selfIn[k] ?? null;
  }
  const exIn = body.extra ?? {};
  if (typeof exIn !== 'object' || Array.isArray(exIn) || Object.keys(exIn).some((k) => !EXTRA_IDS.includes(k))) throw httpError(400, '허용되지 않은 항목이 있습니다.');
  const extra = {};
  for (const k of EXTRA_IDS) {
    if (!score(exIn[k])) throw httpError(400, '점수가 잘못되었습니다.');
    extra[k] = exIn[k] ?? null;
  }
  if (body.talk !== undefined && typeof body.talk !== 'boolean') throw httpError(400, '요청 형식이 잘못되었습니다.');
  let msg = body.msg ?? '';
  if (typeof msg !== 'string') throw httpError(400, '글이 잘못되었습니다.');
  msg = msg.trim();
  if (msg.length > MSG_MAX) throw httpError(400, `글은 ${MSG_MAX}자까지 쓸 수 있습니다.`);
  return { picks, belong: body.belong ?? null, self, extra, talk: body.talk === true, msg };
}

async function notifyTeacher(db) {
  const docs = (await db.collection('teacherPushTokens').get()).docs;
  if (!docs.length) return 0;
  const res = await getMessaging(adminApp()).sendEachForMulticast({
    tokens: docs.map((d) => d.data().token),
    data: { title: '우리 반', body: '확인할 응답이 있습니다', url: '/#/survey', nid: 'survey' },
    webpush: { headers: { TTL: String(86400), Urgency: 'high' } },
  });
  await Promise.all(res.responses.map((r, i) => (!r.success && DEAD.includes(r.error?.code) ? docs[i].ref.delete() : null)));
  return res.responses.filter((r) => r.success).length;
}

export const tokenId = (t) => createHash('sha256').update(t).digest('hex');

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    const who = await verifyRequest(req, { role: 'student' });
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    if (typeof body?.rid !== 'string' || !RID_RE.test(body.rid)) throw httpError(400, '조사 번호가 잘못되었습니다.');
    const sid = who.sid;
    const db = getFirestore(adminApp());
    const round = (await db.doc(`surveyRounds/${body.rid}`).get()).data();
    const v = checkSubmit(body, round, sid);

    const id = `${body.rid}_${sid}`;
    const peerRef = db.doc(`surveyPeers/${id}`);
    const careRef = db.doc(`surveyCare/${id}`);
    const flagRef = db.doc(`surveyFlags/${id}`);
    const [oldPeer, oldFlag] = await Promise.all([peerRef.get(), flagRef.get()]);
    const n = (oldPeer.data()?.n || 0) + 1;
    if (n > MAX_SUBMITS) throw httpError(429, '너무 많이 제출했습니다. 선생님께 말해 주세요.');

    const settings = normSettings((await db.doc('settings/app').get()).data()?.survey);
    const sig = submitSignals({ self: v.self, extra: v.extra, talk: v.talk, msg: v.msg }, { belong: v.belong }, settings);
    const now = FieldValue.serverTimestamp();
    await Promise.all([
      peerRef.set({ rid: body.rid, sid, picks: v.picks, belong: v.belong, n, submittedAt: now }),
      careRef.set({ rid: body.rid, sid, self: v.self, extra: v.extra, talk: v.talk, msg: v.msg, n, submittedAt: now }),
    ]);
    // 교사가 이미 확인한 신호라도 새 이유가 생기면 다시 확인 대상이 되고, 새 빨강 이유면 알린다
    const { ack, notify } = nextFlagState(oldFlag.data(), sig);
    await flagRef.set({ rid: body.rid, sid, level: sig.level, reasons: sig.reasons, ack, updatedAt: now });
    if (notify) await notifyTeacher(db).catch(() => 0);
    console.log('survey-submit ok');
    return json(200, { ok: true });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/survey-submit' };
