// 교우 관계 조사 Firestore 읽기·쓰기. 조회 조건은 firestore.rules와 같아야 한다(학생: 열린 회차만 / 나머지는 교사 전용). STAGE12.md.
import { normSettings } from './signals.js';
import { QV, toMs } from './model.js';

const byOpened = (a, b) => toMs(a.openedAt) - toMs(b.openedAt);

/** 회차 전부(오래된 순) */
export async function listRounds(ctx) {
  const snap = await ctx.F.getDocs(ctx.F.collection(ctx.db, 'surveyRounds'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byOpened);
}

export async function getRound(ctx, rid) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'surveyRounds', rid));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}

/** 학생: 지금 열린 회차(없으면 null). 규칙상 status 조건이 있어야 조회된다 */
export async function openRound(ctx) {
  const snap = await ctx.F.getDocs(ctx.F.query(ctx.F.collection(ctx.db, 'surveyRounds'), ctx.F.where('status', '==', 'open')));
  const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byOpened);
  return rows[rows.length - 1] || null;
}

/** 열린 회차가 생기거나 닫히면 알려 준다(학생 메뉴·내 화면). 돌려줌: 해제 함수 */
export function watchOpenRound(ctx, cb) {
  const q = ctx.F.query(ctx.F.collection(ctx.db, 'surveyRounds'), ctx.F.where('status', '==', 'open'));
  return ctx.F.onSnapshot(q, (snap) => {
    const rows = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byOpened);
    cb(rows[rows.length - 1] || null);
  }, () => cb(null));
}

export async function createRound(ctx, { title, band, candidates, pickMax, dueAt, consent }) {
  const { F, db } = ctx;
  const ref = F.doc(F.collection(db, 'surveyRounds'));
  await F.setDoc(ref, {
    title, band, qv: QV, status: 'open', candidates, pickMax, consent: !!consent,
    dueAt: dueAt || null, openedAt: F.serverTimestamp(), createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp(),
  });
  return ref.id;
}

export async function closeRound(ctx, rid) {
  await ctx.F.updateDoc(ctx.F.doc(ctx.db, 'surveyRounds', rid), { status: 'closed', closedAt: ctx.F.serverTimestamp(), updatedAt: ctx.F.serverTimestamp() });
}

async function deleteWhere(ctx, col, rid) {
  const { F, db } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, col), F.where('rid', '==', rid)));
  for (let i = 0; i < snap.docs.length; i += 400) {
    const b = F.writeBatch(db);
    snap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
    await b.commit();
  }
  return snap.size;
}

/** 회차와 그 응답·신호를 모두 지운다(되돌릴 수 없음). 확인 기록(surveyFollow)은 학생별이라 남긴다 */
export async function deleteRound(ctx, rid) {
  for (const col of ['surveyPeers', 'surveyCare', 'surveyFlags']) await deleteWhere(ctx, col, rid);
  await ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'surveyRounds', rid));
}

/** 선생님께 쓴 글만 지운다(관계 선택·점수는 남김) */
export async function clearTexts(ctx, rid) {
  const { F, db } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'surveyCare'), F.where('rid', '==', rid)));
  const withText = snap.docs.filter((d) => String(d.data().msg || '').trim());
  for (let i = 0; i < withText.length; i += 400) {
    const b = F.writeBatch(db);
    withText.slice(i, i + 400).forEach((d) => b.update(d.ref, { msg: '', textCleared: true }));
    await b.commit();
  }
  return withText.length;
}

export async function responseCount(ctx, rid) {
  const { F, db } = ctx;
  return (await F.getCountFromServer(F.query(F.collection(db, 'surveyPeers'), F.where('rid', '==', rid)))).data().count;
}

/** 회차 하나의 응답·신호 → { peers: Map sid→doc, care: Map, flags: Map } */
export async function loadResponses(ctx, rid) {
  const { F, db } = ctx;
  const q = (col) => F.getDocs(F.query(F.collection(db, col), F.where('rid', '==', rid)));
  const [p, c, f] = await Promise.all([q('surveyPeers'), q('surveyCare'), q('surveyFlags')]);
  const map = (s) => new Map(s.docs.map((d) => [d.data().sid, d.data()]));
  return { peers: map(p), care: map(c), flags: map(f) };
}

export async function loadFollows(ctx) {
  const snap = await ctx.F.getDocs(ctx.F.collection(ctx.db, 'surveyFollow'));
  return new Map(snap.docs.map((d) => [d.id, d.data()]));
}

export async function saveFollow(ctx, sid, { status, note }) {
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'surveyFollow', sid), { sid, status, note: String(note || '').slice(0, 200), updatedAt: ctx.F.serverTimestamp() });
}

/** '확인함': 이 학생의 확인 안 한 신호를 모두 확인 처리 */
export async function ackStudent(ctx, sid) {
  const { F, db } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'surveyFlags'), F.where('sid', '==', sid), F.where('ack', '==', false)));
  if (!snap.size) return 0;
  const b = F.writeBatch(db);
  snap.docs.forEach((d) => b.update(d.ref, { ack: true, ackAt: F.serverTimestamp() }));
  await b.commit();
  return snap.size;
}

/** 확인 안 한 신호 수를 실시간으로: cb({ red, orange }). 돌려줌: 해제 함수 */
export function watchFlagCounts(ctx, cb) {
  const q = ctx.F.query(ctx.F.collection(ctx.db, 'surveyFlags'), ctx.F.where('ack', '==', false));
  return ctx.F.onSnapshot(q, (snap) => {
    const c = { red: 0, orange: 0 };
    for (const d of snap.docs) { const l = d.data().level; if (l === 'red' || l === 'orange') c[l] += 1; }
    cb(c);
  }, () => cb({ red: 0, orange: 0 }));
}

export async function getSettings(ctx) {
  const s = (await ctx.F.getDoc(ctx.F.doc(ctx.db, 'settings/app'))).data() || {};
  return normSettings(s.survey);
}
export async function saveSettings(ctx, raw) {
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'settings/app'), { survey: normSettings(raw) }, { merge: true });
}

/** 학생 응답 제출 (서버 함수) */
export async function submitAnswers(ctx, body) {
  const res = await fetch('/api/survey-submit', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || `제출하지 못했습니다 (HTTP ${res.status})`), { code: `survey/${res.status}` });
  return out;
}
