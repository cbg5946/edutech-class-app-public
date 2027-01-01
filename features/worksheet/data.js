// 학습지 Firestore 읽기·쓰기. 조회 조건은 firestore.rules와 같아야 한다(학생: 공개된 것, 내 것만).
const subId = (wid, sid) => `${wid}_${sid}`;
const byCreated = (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);

export async function listForTeacher(ctx) {
  const { F, db } = ctx;
  const snap = await F.getDocs(F.collection(db, 'worksheets'));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byCreated);
}

/** 학습지마다 제출 수(제출·잠김). 집계 조회라 학생 수만큼 읽지 않는다. */
export async function submittedCount(ctx, wid) {
  const { F, db } = ctx;
  const q = F.query(F.collection(db, 'submissions'), F.where('wid', '==', wid), F.where('status', 'in', ['submitted', 'locked']));
  return (await F.getCountFromServer(q)).data().count;
}

export async function listForStudent(ctx) {
  const { F, db, sid } = ctx;
  const [ws, subs, res] = await Promise.all([
    F.getDocs(F.query(F.collection(db, 'worksheets'), F.where('published', '==', true))),
    F.getDocs(F.query(F.collection(db, 'submissions'), F.where('sid', '==', sid))),
    F.getDocs(F.query(F.collection(db, 'results'), F.where('sid', '==', sid), F.where('released', '==', true))),
  ]);
  const subMap = Object.fromEntries(subs.docs.map((d) => [d.data().wid, d.data()]));
  const resMap = Object.fromEntries(res.docs.map((d) => [d.data().wid, d.data()]));
  return ws.docs.map((d) => ({ id: d.id, ...d.data(), sub: subMap[d.id] || null, result: resMap[d.id] || null })).sort(byCreated);
}

export async function getWorksheet(ctx, wid) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'worksheets', wid));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}

export async function getKey(ctx, wid) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'answerKeys', wid));
  return s.exists() ? s.data() : {};
}

export async function createWorksheet(ctx, title) {
  const { F, db } = ctx;
  const ref = F.doc(F.collection(db, 'worksheets'));
  const b = F.writeBatch(db);
  b.set(ref, { title, intro: '', published: false, closed: false, dueAt: null, files: [], questions: [], createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() });
  b.set(F.doc(db, 'answerKeys', ref.id), {});
  await b.commit();
  return ref.id;
}

/** 문항·정답을 한 번에 저장 (정답은 학생이 못 읽는 answerKeys에) */
export async function saveWorksheet(ctx, wid, ws, key) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  b.update(F.doc(db, 'worksheets', wid), {
    title: ws.title, intro: ws.intro || '', dueAt: ws.dueAt ? F.Timestamp.fromDate(ws.dueAt) : null,
    files: ws.files || [], questions: ws.questions, updatedAt: F.serverTimestamp(),
  });
  b.set(F.doc(db, 'answerKeys', wid), key);
  await b.commit();
}

export const patchWorksheet = (ctx, wid, patch) =>
  ctx.F.updateDoc(ctx.F.doc(ctx.db, 'worksheets', wid), { ...patch, updatedAt: ctx.F.serverTimestamp() });

/** 학습지와 정답·답안·결과·AI 제안(서술형 문항 qids)을 모두 지운다 (Drive 파일은 따로) */
export async function deleteWorksheet(ctx, wid, essayQids = []) {
  const { F, db } = ctx;
  const [subs, res] = await Promise.all([
    F.getDocs(F.query(F.collection(db, 'submissions'), F.where('wid', '==', wid))),
    F.getDocs(F.query(F.collection(db, 'results'), F.where('wid', '==', wid))),
  ]);
  const b = F.writeBatch(db);
  for (const d of [...subs.docs, ...res.docs]) b.delete(d.ref);
  for (const qid of essayQids) b.delete(F.doc(db, 'aiSuggestions', `${wid}_${qid}`));
  b.delete(F.doc(db, 'answerKeys', wid));
  b.delete(F.doc(db, 'worksheets', wid));
  await b.commit();
}

// ----- 학생 답안 -----

export async function getMySubmission(ctx, wid) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'submissions', subId(wid, ctx.sid)));
  return s.exists() ? s.data() : null;
}

export async function getMyResult(ctx, wid) {
  try {
    const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'results', subId(wid, ctx.sid)));
    return s.exists() ? s.data() : null;
  } catch (e) {
    if (e.code === 'permission-denied') return null;   // 아직 돌려받지 않음(또는 결과 없음)
    throw e;
  }
}

export function saveMySubmission(ctx, wid, answers, status) {
  const { F, db, sid } = ctx;
  return F.setDoc(F.doc(db, 'submissions', subId(wid, sid)), { wid, sid, answers, status, updatedAt: F.serverTimestamp() });
}

// ----- 교사: 제출 현황·채점 -----

export async function loadResultsData(ctx, wid) {
  const { F, db } = ctx;
  const [subs, res] = await Promise.all([
    F.getDocs(F.query(F.collection(db, 'submissions'), F.where('wid', '==', wid))),
    F.getDocs(F.query(F.collection(db, 'results'), F.where('wid', '==', wid))),
  ]);
  return {
    subs: Object.fromEntries(subs.docs.map((d) => [d.data().sid, d.data()])),
    results: Object.fromEntries(res.docs.map((d) => [d.data().sid, d.data()])),
  };
}

/** 결과 여러 개 쓰기 (500개 한도 안: 학생 99명까지) */
export async function writeResults(ctx, wid, map) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  for (const [sid, r] of Object.entries(map)) b.set(F.doc(db, 'results', subId(wid, sid)), { ...r, wid, sid, updatedAt: F.serverTimestamp() });
  await b.commit();
}

export async function setLocked(ctx, wid, sids, locked) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  for (const sid of sids) b.update(F.doc(db, 'submissions', subId(wid, sid)), { status: locked ? 'locked' : 'submitted' });
  await b.commit();
}
