// 공지 알림 보내기 (교사만, 수동). 학부모 기기로 웹 푸시(FCM)를 보낸다. STAGE8.md.
// mode: all=대상 전체 / unread=아직 안 읽은 보호자 / unsubmitted=아직 제출 안 한 가정(보호자 모두)
// 알림에는 공지 제목만 들어간다(학생 이름·번호 없음). 잘못된 토큰은 지운다.
import { getFirestore, FieldValue } from 'firebase-admin/firestore';
import { getMessaging } from 'firebase-admin/messaging';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { targetSids, pickGuardians, pushText, tokenStillValid, gOf } from './_lib/notice.js';
import { accessId } from './_lib/parent.js';
import { syncCount } from './_lib/push.js';

const NID_RE = /^[A-Za-z0-9]{10,40}$/;
const DEAD = ['messaging/registration-token-not-registered', 'messaging/invalid-registration-token', 'messaging/invalid-argument'];
const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    await verifyRequest(req, { role: 'teacher' });
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    const { nid, mode = 'all' } = body || {};
    if (typeof nid !== 'string' || !NID_RE.test(nid)) throw httpError(400, '공지 번호가 잘못되었습니다.');
    const db = getFirestore(adminApp());
    const snap = await db.doc(`notices/${nid}`).get();
    const notice = snap.data();
    if (!notice) throw httpError(404, '공지를 찾지 못했습니다.');
    if (notice.published !== true) throw httpError(400, '공개하지 않은 공지입니다. 공개한 뒤 알림을 보내세요.');
    if (mode === 'unsubmitted' && !notice.form) throw httpError(400, '제출 서식이 없는 공지입니다.');

    const students = (await db.collection('students').get()).docs.map((d) => ({ sid: d.id, ...d.data() }));
    const targets = targetSids(notice, students);
    // 보호자별 읽음(문서 ID: 보호자 1 {nid}_{sid}, 보호자 2 {nid}_{sid}_2), 제출은 학생당 1건
    const [reads, replies, acc2] = await Promise.all([
      targets.length ? db.collection('noticeReads').where('nid', '==', nid).get().then((q) => q.docs) : [],
      targets.length ? db.getAll(...targets.map((s) => db.doc(`noticeReplies/${nid}_${s}`))) : [],
      targets.length ? db.getAll(...targets.map((s) => db.doc(`parentAccess/${accessId(s, 2)}`))) : [],
    ]);
    const now = Date.now();
    const slots = Object.fromEntries(targets.map((s, i) => [s, acc2[i].exists && acc2[i].data().expiresAt?.toMillis?.() > now ? [1, 2] : [1]]));
    const recipients = pickGuardians(mode, targets, slots,
      reads.map((d) => `${d.data().sid}:${gOf(d.data())}`), replies.filter((d) => d.exists).map((d) => d.data().sid));
    const wanted = new Set(recipients);
    const recipientSids = [...new Set(recipients.map((k) => k.split(':')[0]))];

    const tokenDocs = [];
    for (const part of chunk(recipientSids, 10)) tokenDocs.push(...(await db.collection('pushTokens').where('sid', 'in', part).get()).docs);
    const keyOf = (d) => `${d.data().sid}:${gOf(d.data())}`;
    // 코드가 재발급·폐기·만료됐거나 비활성 학생이면 그 기기 토큰은 보내지 않고 지운다
    const accIds = [...new Set(tokenDocs.map((d) => accessId(d.data().sid, gOf(d.data()))))];
    const accessBy = Object.fromEntries((accIds.length ? await db.getAll(...accIds.map((id) => db.doc(`parentAccess/${id}`))) : []).map((d) => [d.id, d.data()]));
    const studentBy = Object.fromEntries(students.map((s) => [s.sid, s]));
    const stale = tokenDocs.filter((d) => !tokenStillValid(d.data(), accessBy[accessId(d.data().sid, gOf(d.data()))], studentBy[d.data().sid]));
    await Promise.all(stale.map((d) => d.ref.delete()));
    const staleSids = new Set(stale.map((d) => d.data().sid));
    // 받을 보호자의 기기만 남긴다(안 읽은 사람 알림이면 이미 읽은 보호자 기기는 뺀다)
    tokenDocs.splice(0, tokenDocs.length, ...tokenDocs.filter((d) => !stale.includes(d) && wanted.has(keyOf(d))));
    const withDevice = new Set(tokenDocs.map(keyOf));
    const { title, body: text } = pushText(notice, mode);
    const data = { title, body: text, url: `/parent#/pn/${nid}`, nid };

    let sent = 0;
    let failed = 0;
    const touched = new Set();
    for (const part of chunk(tokenDocs, 500)) {
      const res = await getMessaging(adminApp()).sendEachForMulticast({
        tokens: part.map((d) => d.data().token), data,
        webpush: { headers: { TTL: String(3 * 86400), Urgency: 'high' } },
      });
      await Promise.all(res.responses.map(async (r, i) => {
        if (r.success) { sent += 1; return; }
        failed += 1;
        if (DEAD.includes(r.error?.code)) { touched.add(part[i].data().sid); await part[i].ref.delete(); }
      }));
    }
    for (const sid of new Set([...touched, ...staleSids])) await syncCount(db, sid);
    await snap.ref.update({ lastPushAt: FieldValue.serverTimestamp(), pushCount: FieldValue.increment(1) });
    console.log(`notice-push mode=${mode} recipients=${recipients.length} sent=${sent} failed=${failed}`);
    return json(200, { recipients: recipients.length, sent, failed, noDevice: recipients.filter((k) => !withDevice.has(k)).length });
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/notice-push' };
