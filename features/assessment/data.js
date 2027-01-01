// 단원평가 Firestore 읽기·쓰기. 조회 조건은 firestore.rules와 같아야 한다(학생: 공개된 시험, 내 응시·내 결과만).
// 컬렉션: criteria(성취기준, 학습지와 같이 씀), misconceptions(오개념 사전), items(문항 은행), exams(시험, 학생용 문항),
//         examKeys(정답·루브릭 사본, 교사만), examAttempts(응시), examResults(채점 결과)
import { isClean } from './importset.js';
const aid = (eid, sid) => `${eid}_${sid}`;
const rows = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
const byCreated = (a, b) => (b.createdAt?.toMillis?.() || 0) - (a.createdAt?.toMillis?.() || 0);

// ----- 성취기준 -----
export async function listCriteria(ctx) {
  return rows(await ctx.F.getDocs(ctx.F.collection(ctx.db, 'criteria')))
    .sort((a, b) => String(a.code).localeCompare(String(b.code), 'ko'));
}
export function saveCriterion(ctx, id, c) {
  const { F, db } = ctx;
  const ref = id ? F.doc(db, 'criteria', id) : F.doc(F.collection(db, 'criteria'));
  // origin: 공용 목록에서 받은 문구를 그대로 둘 때만 남긴다(고치면 빠져 '내가 고친 것'이 된다)
  return F.setDoc(ref, { subject: c.subject || '', code: c.code || '', text: c.text, curriculum: c.curriculum || '2022', ...(c.origin ? { origin: c.origin } : {}), updatedAt: F.serverTimestamp() }).then(() => ref.id);
}
/** 여러 개 한 번에 (가져오기). list: [{id?, subject, code, text, curriculum}] */
export async function saveCriteriaBatch(ctx, list) {
  const { F, db } = ctx;
  for (let i = 0; i < list.length; i += 400) {
    const b = F.writeBatch(db);
    for (const c of list.slice(i, i + 400)) {
      const ref = c.id ? F.doc(db, 'criteria', c.id) : F.doc(F.collection(db, 'criteria'));
      b.set(ref, { subject: c.subject || '', code: c.code || '', text: c.text, curriculum: c.curriculum || '2022', updatedAt: F.serverTimestamp() });
    }
    await b.commit();
  }
}
export const deleteCriterion = (ctx, id) => ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'criteria', id));

// ----- 오개념 사전 -----
export async function listMis(ctx) {
  return rows(await ctx.F.getDocs(ctx.F.collection(ctx.db, 'misconceptions')))
    .sort((a, b) => String(a.code).localeCompare(String(b.code), 'ko', { numeric: true }));
}
const MIS_KEYS = ['code', 'ccode', 'subject', 'unit', 'lesson', 'name', 'desc', 'typical', 'remedy', 'basis', 'verified'];
const pickMis = (m) => Object.fromEntries(MIS_KEYS.map((k) => [k, m[k] ?? (k === 'verified' ? false : '')]));
export function saveMis(ctx, id, m) {
  const { F, db } = ctx;
  const ref = id ? F.doc(db, 'misconceptions', id) : F.doc(F.collection(db, 'misconceptions'));
  return F.setDoc(ref, { ...pickMis(m), updatedAt: F.serverTimestamp() }).then(() => ref.id);
}
/** 시작 세트 넣기. 이미 있는 ID(F01 등)는 건너뛴다(교사가 고친 것을 덮지 않음). 넣은 수를 돌려준다. */
export async function addStarterMis(ctx, list, existingIds) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  let n = 0;
  for (const m of list) {
    if (existingIds.has(m.id)) continue;
    b.set(F.doc(db, 'misconceptions', m.id), { ...pickMis(m), updatedAt: F.serverTimestamp() });
    n += 1;
  }
  if (n) await b.commit();
  return n;
}
export const deleteMis = (ctx, id) => ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'misconceptions', id));
/** 여러 문서 한 번에 지우기(coll: 'misconceptions' | 'criteria'). 배치 하나는 500개까지라 나눠 쓴다 */
export async function deleteMany(ctx, coll, ids) {
  const { F, db } = ctx;
  for (let i = 0; i < ids.length; i += 400) {
    const b = F.writeBatch(db);
    for (const id of ids.slice(i, i + 400)) b.delete(F.doc(db, coll, id));
    await b.commit();
  }
}

// ----- 문항 은행 -----
export async function listItems(ctx) {
  return rows(await ctx.F.getDocs(ctx.F.collection(ctx.db, 'items'))).sort(byCreated);
}
export async function getItem(ctx, id) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'items', id));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}
export const ITEM_KEYS = ['subject', 'grade', 'semester', 'unit', 'publisher', 'book', 'lesson', 'page', 'cid', 'cid2', 'element', 'cog', 'diff', 'read', 'points', 'prompt', 'explain', 'explainT', 'choices', 'source', 'status', 'version', 'use', 'curriculum', 'starter', 'passage', 'passageTitle', 'pgroup', 'figure', 'passageFigure'];
const pickItem = (it) => Object.fromEntries(ITEM_KEYS.filter((k) => it[k] !== undefined).map((k) => [k, it[k]]));
export async function saveItem(ctx, id, it) {
  const { F, db } = ctx;
  const ref = id ? F.doc(db, 'items', id) : F.doc(F.collection(db, 'items'));
  const data = { ...pickItem(it), updatedAt: F.serverTimestamp() };
  if (!id) data.createdAt = F.serverTimestamp();
  else for (const k of ['figure', 'passageFigure']) if (!it[k]) data[k] = F.deleteField();   // 편집에서 그림을 뺀 경우(merge라 지워야 함)
  await F.setDoc(ref, data, { merge: true });
  return ref.id;
}
export async function addItems(ctx, list) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  for (const it of list) b.set(F.doc(F.collection(db, 'items')), { ...pickItem(it), createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() });
  await b.commit();
}
export const patchItem = (ctx, id, patch) => ctx.F.updateDoc(ctx.F.doc(ctx.db, 'items', id), { ...patch, updatedAt: ctx.F.serverTimestamp() });
export const deleteItem = (ctx, id) => ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'items', id));
/** 여러 문항 한 번에: 지우기(patch 없음) 또는 같은 값으로 고치기(예: 보관). 배치 하나는 500개까지라 나눠 쓴다 */
export async function bulkItems(ctx, ids, patch = null) {
  const { F, db } = ctx;
  for (let i = 0; i < ids.length; i += 400) {
    const b = F.writeBatch(db);
    for (const id of ids.slice(i, i + 400)) {
      const ref = F.doc(db, 'items', id);
      if (patch) b.update(ref, { ...patch, updatedAt: F.serverTimestamp() }); else b.delete(ref);
    }
    await b.commit();
  }
}

/**
 * 수정본 적용: plan.items를 순서대로 ids의 옛 문항 자리에 넣는다. 옛 내용은 문항의 prev에 한 개만 남긴다(되돌리기용).
 * 고친 문항은 초안으로 돌아가고 버전이 오른다. 새 성취기준·오개념이 있으면 함께 등록한다.
 */
export async function reviseItems(ctx, plan, ids, bank) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  const now = F.serverTimestamp();
  const cidMap = {}, midMap = {};
  for (const c of plan.newCriteria) { const ref = F.doc(F.collection(db, 'criteria')); b.set(ref, { subject: c.subject || '', code: c.code, text: c.text, curriculum: '2022', updatedAt: now }); cidMap[`new:${c.code}`] = ref.id; }
  for (const m of plan.newMis) {
    const ref = F.doc(F.collection(db, 'misconceptions'));
    const { code, ccode, subject, unit, name, desc, typical, remedy, basis, verified } = m;
    b.set(ref, { code, ccode, subject, unit, name, desc, typical, remedy, basis, verified, updatedAt: now });
    midMap[`new:${m.code}`] = ref.id;
  }
  const byId = new Map(bank.map((x) => [x.id, x]));
  plan.items.forEach((x, i) => {
    const old = byId.get(ids[i]);
    if (!old) throw new Error('고친 문항을 은행에서 찾지 못했습니다.');
    const next = { ...x.item, cid: cidMap[x.item.cid] || x.item.cid, choices: x.item.choices.map((c) => ({ ...c, mid: midMap[c.mid] || c.mid })) };
    if (old.pgroup) next.pgroup = old.pgroup; else delete next.pgroup;   // 묶음 이름은 옛 것을 지킨다(같은 지문 문항이 이어지게)
    const data = { ...pickItem({ ...old, ...next, source: old.source || 'ai', starter: old.starter }), status: 'draft', version: (old.version || 1) + 1, prev: pickItem(old), updatedAt: now };
    for (const k of ['figure', 'passageFigure', 'passage', 'passageTitle']) if (!next[k]) data[k] = F.deleteField();
    b.set(F.doc(db, 'items', old.id), data, { merge: true });
  });
  await b.commit();
}
/** 수정 전으로 되돌리기: 지금 내용과 prev를 맞바꾼다(다시 누르면 수정본으로 돌아감) */
export async function restoreItem(ctx, it) {
  const { F, db } = ctx;
  if (!it.prev) throw new Error('되돌릴 이전 내용이 없습니다.');
  const data = { ...pickItem({ ...it.prev, starter: it.starter }), status: 'draft', version: (it.version || 1) + 1, prev: pickItem(it), updatedAt: F.serverTimestamp() };
  for (const k of ['figure', 'passageFigure', 'passage', 'passageTitle', 'pgroup']) if (!it.prev[k]) data[k] = F.deleteField();
  await F.setDoc(F.doc(db, 'items', it.id), data, { merge: true });
}

// ----- 시험 -----
export async function listExamsTeacher(ctx) {
  const list = rows(await ctx.F.getDocs(ctx.F.collection(ctx.db, 'exams'))).sort(byCreated);
  // 응시 대상(aud)이 생기기 전에 만든 시험은 학생에게 안 보이므로 "반 전체"로 채운다(한 번만)
  const old = list.filter((ex) => !Array.isArray(ex.aud));
  if (old.length) {
    const b = ctx.F.writeBatch(ctx.db);
    for (const ex of old) { b.update(ctx.F.doc(ctx.db, 'exams', ex.id), { aud: ['all'] }); ex.aud = ['all']; }
    await b.commit().catch(() => {});   // 규칙을 아직 게시하지 않았으면 다음에 다시
  }
  return list;
}
export async function getExam(ctx, eid) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'exams', eid));
  return s.exists() ? { id: s.id, ...s.data() } : null;
}
export async function getExamKey(ctx, eid) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'examKeys', eid));
  return s.exists() ? s.data() : { items: {}, criteria: {}, mis: {} };
}
export async function createExam(ctx, title, defaults) {
  const { F, db } = ctx;
  const ref = F.doc(F.collection(db, 'exams'));
  const b = F.writeBatch(db);
  b.set(ref, {
    title, items: [], limitMin: defaults.minutes, startAt: null, endAt: null, published: false, closed: false, released: false, aud: defaults.aud || ['all'],
    levels: { reach: defaults.reach, support: defaults.support }, minPerCriterion: defaults.minPerCriterion,
    createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp(),
  });
  b.set(F.doc(db, 'examKeys', ref.id), { items: {}, criteria: {}, mis: {} });
  await b.commit();
  return ref.id;
}
/**
 * 성취수준별 다음 시험 만들기(공개 전, 문항 없음). 응시 대상은 그 수준 학생들. 수준·원래 시험은 정답지 사본(교사만)에 적는다.
 * groups: { focus: [sid], support: [sid], reach: [sid] }, titles: { tier: 제목 }. 반환 { tier: 새 시험 id }
 */
export async function createTierExams(ctx, src, groups, titles) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  const made = {};
  for (const [tier, sids] of Object.entries(groups)) {
    if (!sids.length) continue;
    const ref = F.doc(F.collection(db, 'exams'));
    b.set(ref, {
      title: titles[tier], items: [], limitMin: 20, startAt: null, endAt: null, published: false, closed: false, released: false,
      aud: sids.slice(0, 60), levels: src.levels || { reach: 80, support: 50 }, minPerCriterion: src.minPerCriterion ?? 2,
      createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp(),
    });
    b.set(F.doc(db, 'examKeys', ref.id), { items: {}, criteria: {}, mis: {}, tier, from: src.id, fromTitle: src.title });
    made[tier] = ref.id;
  }
  b.set(F.doc(db, 'examKeys', src.id), { tierExams: made }, { merge: true });
  await b.commit();
  return made;
}
/** 시험의 출제 범위(examKeys.scope, 교사만 읽음). null이면 지운다. 정답지 사본은 그대로 둔다(merge) */
export async function saveExamScope(ctx, eid, scope) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  b.set(F.doc(db, 'examKeys', eid), { scope: scope || null }, { merge: true });
  await b.commit();
}
/** 시험에 복사해 둔 성취기준 중 지금 문구가 다른 것 { cid: {…, text} } */
export async function changedKeyCriteria(ctx, key) {
  const { F, db } = ctx;
  const now = await Promise.all(Object.keys(key.criteria || {}).map(async (cid) => [cid, (await F.getDoc(F.doc(db, 'criteria', cid))).data()?.text]));
  return Object.fromEntries(now.filter(([cid, text]) => text && text !== key.criteria[cid].text).map(([cid, text]) => [cid, { ...key.criteria[cid], text }]));
}
export const saveKeyCriteria = (ctx, eid, criteria) => ctx.F.setDoc(ctx.F.doc(ctx.db, 'examKeys', eid), { criteria }, { merge: true });

const ts = (F, d) => (d ? F.Timestamp.fromDate(d) : null);
/** 시험 설정과 문항(학생용 사본 + 정답지 사본)을 한 번에 저장 */
export async function saveExam(ctx, eid, ex, key) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  b.update(F.doc(db, 'exams', eid), {
    title: ex.title, items: ex.items, limitMin: ex.limitMin, startAt: ts(F, ex.startAt), endAt: ts(F, ex.endAt),
    levels: ex.levels, minPerCriterion: ex.minPerCriterion, aud: ex.aud || ['all'], updatedAt: F.serverTimestamp(),
  });
  if (key) b.set(F.doc(db, 'examKeys', eid), key);
  await b.commit();
}
export const patchExam = (ctx, eid, patch) => ctx.F.updateDoc(ctx.F.doc(ctx.db, 'exams', eid), { ...patch, updatedAt: ctx.F.serverTimestamp() });

export async function deleteExam(ctx, eid) {
  const { F, db } = ctx;
  const [at, rs, pr] = await Promise.all([
    F.getDocs(F.query(F.collection(db, 'examAttempts'), F.where('eid', '==', eid))),
    F.getDocs(F.query(F.collection(db, 'examResults'), F.where('eid', '==', eid))),
    F.getDocs(F.query(F.collection(db, 'parentReports'), F.where('eid', '==', eid))),
  ]);
  const b = F.writeBatch(db);
  for (const d of [...at.docs, ...rs.docs, ...pr.docs]) b.delete(d.ref);
  b.delete(F.doc(db, 'examKeys', eid));
  b.delete(F.doc(db, 'exams', eid));
  await b.commit();
}

// ----- 학생 -----
export async function listExamsStudent(ctx) {
  const { F, db, sid } = ctx;
  const [ex, at, rs] = await Promise.all([
    F.getDocs(F.query(F.collection(db, 'exams'), F.where('published', '==', true), F.where('aud', 'array-contains-any', ['all', sid]))),   // 응시 대상(규칙과 같아야 함)
    F.getDocs(F.query(F.collection(db, 'examAttempts'), F.where('sid', '==', sid))),
    F.getDocs(F.query(F.collection(db, 'examResults'), F.where('sid', '==', sid), F.where('released', '==', true))),
  ]);
  const atMap = Object.fromEntries(at.docs.map((d) => [d.data().eid, d.data()]));
  const rsMap = Object.fromEntries(rs.docs.map((d) => [d.data().eid, d.data()]));
  return rows(ex).map((e) => ({ ...e, attempt: atMap[e.id] || null, result: rsMap[e.id] || null })).sort(byCreated);
}
export async function getMyAttempt(ctx, eid) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'examAttempts', aid(eid, ctx.sid)));
  return s.exists() ? s.data() : null;
}
export async function getMyExamResult(ctx, eid) {
  try {
    const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'examResults', aid(eid, ctx.sid)));
    return s.exists() ? s.data() : null;
  } catch (e) {
    if (e.code === 'permission-denied') return null;   // 아직 공개 전
    throw e;
  }
}
/** 응시 시작: 시작 시각은 서버 시각으로 한 번만 정한다 */
export async function startAttempt(ctx, eid) {
  const { F, db, sid } = ctx;
  const ref = F.doc(db, 'examAttempts', aid(eid, sid));
  await F.setDoc(ref, { eid, sid, answers: {}, log: {}, status: 'draft', startedAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() });
  return (await F.getDoc(ref)).data();
}
/** 문항 하나 고를 때마다 바로 저장(답·풀이 시간·바꾼 횟수) */
export function saveAttempt(ctx, eid, { answers, log, status }) {
  const { F, db } = ctx;
  return F.updateDoc(F.doc(db, 'examAttempts', aid(eid, ctx.sid)), { answers, log, status, updatedAt: F.serverTimestamp() });
}

// ----- 교사: 응시 현황·결과 -----
export async function loadExamData(ctx, eid) {
  const { F, db } = ctx;
  const [at, rs] = await Promise.all([
    F.getDocs(F.query(F.collection(db, 'examAttempts'), F.where('eid', '==', eid))),
    F.getDocs(F.query(F.collection(db, 'examResults'), F.where('eid', '==', eid))),
  ]);
  return {
    attempts: Object.fromEntries(at.docs.map((d) => [d.data().sid, d.data()])),
    results: Object.fromEntries(rs.docs.map((d) => [d.data().sid, d.data()])),
  };
}
/** 시험 목록용 개수(문서를 다 읽지 않는다): 제출한 학생 수, 저장된 채점 결과 수 */
export async function countExam(ctx, eid) {
  const { F, db } = ctx;
  const n = async (...q) => (await F.getCountFromServer(F.query(...q))).data().count;
  const [sent, graded] = await Promise.all([
    n(F.collection(db, 'examAttempts'), F.where('eid', '==', eid), F.where('status', '==', 'submitted')),
    n(F.collection(db, 'examResults'), F.where('eid', '==', eid)),
  ]);
  return { sent, graded };
}
export async function writeExamResults(ctx, eid, map) {
  const { F, db } = ctx;
  const list = Object.entries(map);
  for (let i = 0; i < list.length; i += 400) {
    const b = F.writeBatch(db);
    for (const [sid, r] of list.slice(i, i + 400)) b.set(F.doc(db, 'examResults', aid(eid, sid)), { ...r, eid, sid, updatedAt: F.serverTimestamp() });
    await b.commit();
  }
}
/** 결과 공개·공개 취소: 결과 문서 전부와 시험 문서의 released를 함께 바꾼다. 공개를 취소할 때 parentSids에 공개 중인 보호자 안내문 학생을 주면 함께 취소한다 */
export async function setReleased(ctx, eid, sids, released, parentSids = []) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  for (const sid of sids) b.update(F.doc(db, 'examResults', aid(eid, sid)), { released });
  if (!released) for (const sid of parentSids) b.update(F.doc(db, 'parentReports', aid(eid, sid)), { published: false });
  b.update(F.doc(db, 'exams', eid), { released, updatedAt: F.serverTimestamp() });
  await b.commit();
}
/** 다시 풀기 보내기: 학생마다 다른 문항을 한 번에(배치). items = [{ sid, redo }]. 처음 답·점수는 그대로 둔다 */
export async function openRedo(ctx, eid, items) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  for (const { sid, redo } of items) b.update(F.doc(db, 'examAttempts', aid(eid, sid)), { redo: { ...redo, at: F.serverTimestamp() }, updatedAt: F.serverTimestamp() });
  await b.commit();
}
/** 풀고 있는 다시 풀기 취소. items = [{ sid, redo }]에서 redo는 model.js cancelledRedo의 값(이전 묶음을 되살리거나 null) */
export async function cancelRedo(ctx, eid, items) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  for (const { sid, redo } of items) b.update(F.doc(db, 'examAttempts', aid(eid, sid)), { redo: redo ? { ...redo, at: F.serverTimestamp() } : null, updatedAt: F.serverTimestamp() });
  await b.commit();
}
/** 학생: 다시 푼 답 저장(고를 때마다). 원래 답은 건드리지 않는다 */
export function saveRedo(ctx, eid, { answers, log, status }) {
  const { F, db } = ctx;
  return F.updateDoc(F.doc(db, 'examAttempts', aid(eid, ctx.sid)), { 'redo.answers': answers, 'redo.log': log, 'redo.status': status === 'submitted' ? 'submitted' : 'open', updatedAt: F.serverTimestamp() });
}
/**
 * 문항 세트 가져오기 쓰기(importset.js의 planImport 결과). 한 번에(배치) 쓴다.
 * - 새 성취기준·새 오개념을 먼저 만들고, 문항의 'new:코드'를 새 문서 id로 바꾼다
 * - approve: 오류·알림 없는 문항(검사 통과)만 '검수 완료'로, 나머지는 '초안'
 * 시험에 넣기는 시험 구성 화면(build.js)이 한다. 돌려줌 { itemIds, approved: [{ id, n }] } (같은 지문끼리 이어진 순서)
 */
export async function importItemSet(ctx, plan, { approve = false, skip = new Set() } = {}) {
  const { F, db } = ctx;
  const b = F.writeBatch(db);
  const now = F.serverTimestamp();
  const cidMap = {};
  for (const c of plan.newCriteria) {
    const ref = F.doc(F.collection(db, 'criteria'));
    b.set(ref, { subject: c.subject || '', code: c.code, text: c.text, curriculum: '2022', updatedAt: now });
    cidMap[`new:${c.code}`] = ref.id;
  }
  const midMap = {};
  for (const m of plan.newMis) {
    const ref = F.doc(F.collection(db, 'misconceptions'));
    const { code, ccode, subject, unit, name, desc, typical, remedy, basis, verified } = m;
    b.set(ref, { code, ccode, subject, unit, name, desc, typical, remedy, basis, verified, updatedAt: now });
    midMap[`new:${m.code}`] = ref.id;
  }
  const itemIds = [];
  const approved = [];
  const placed = [];   // 시험에 넣을 문항: 검수 여부·용도와 상관없이 건너뛰지 않은 모든 문항(파일 순서)
  const batchKey = F.doc(F.collection(db, 'items')).id.slice(0, 8);   // 지문 묶음 이름이 다른 가져오기와 겹치지 않게
  for (const x of plan.items) {
    if (skip.has(x.n)) continue;
    const ref = F.doc(F.collection(db, 'items'));
    const it = { ...x.item, ...(x.item.pgroup ? { pgroup: `${batchKey}-${x.item.pgroup}` } : {}), cid: cidMap[x.item.cid] || x.item.cid, choices: x.item.choices.map((c) => ({ ...c, mid: midMap[c.mid] || c.mid })) };
    if (approve && isClean(x)) it.status = 'approved';   // 비슷한 문항 알림은 건너뛰지 않기로 고른 것이라 막지 않음
    b.set(ref, { ...it, createdAt: now, updatedAt: now });
    itemIds.push(ref.id);
    if (it.status === 'approved') approved.push({ id: ref.id, n: x.n, it });
    placed.push({ id: ref.id, n: x.n, it });
  }
  // 같은 지문 문항은 시험에서 이어지게(첫 문항 자리에 모은다)
  const firstAt = new Map();
  approved.forEach(({ it }, i) => { if (it.pgroup && !firstAt.has(it.pgroup)) firstAt.set(it.pgroup, i); });
  approved.forEach((x, i) => { x.k = x.it.pgroup ? firstAt.get(x.it.pgroup) : i; x.i = i; });
  approved.sort((x, y) => x.k - y.k || x.i - y.i);
  const pFirst = new Map();
  placed.forEach(({ it }, i) => { if (it.pgroup && !pFirst.has(it.pgroup)) pFirst.set(it.pgroup, i); });
  placed.forEach((x, i) => { x.k = x.it.pgroup ? pFirst.get(x.it.pgroup) : i; x.i = i; });
  placed.sort((x, y) => x.k - y.k || x.i - y.i);
  await b.commit();
  return { itemIds, approved: approved.map(({ id, n }) => ({ id, n })), placed: placed.map(({ id, n }) => ({ id, n })) };
}

// ----- 보호자 안내문(parentReports/{eid}_{sid}): 교사가 쓰고, 학부모는 공개(published)된 자녀 것만 읽는다 -----
/** 교사: 시험 하나의 안내문 전체 → {sid: 문서} */
export async function loadParentReports(ctx, eid) {
  const { F, db } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'parentReports'), F.where('eid', '==', eid)));
  return Object.fromEntries(snap.docs.map((d) => [d.data().sid, d.data()]));
}
/** 교사: 안내문 저장. map: {sid: {title, crit, good, more, tip, note}}. published는 건드리지 않고 새 문서만 false로 만든다 */
export async function saveParentReports(ctx, eid, map, existing = {}) {
  const { F, db } = ctx;
  const list = Object.entries(map);
  for (let i = 0; i < list.length; i += 400) {
    const b = F.writeBatch(db);
    for (const [sid, r] of list.slice(i, i + 400)) {
      b.set(F.doc(db, 'parentReports', aid(eid, sid)), { ...r, eid, sid, published: !!existing[sid]?.published, pubAt: existing[sid]?.pubAt || null, updatedAt: F.serverTimestamp() });
    }
    await b.commit();
  }
}
/** 교사: 학생 여러 명 공개·공개 취소. 공개할 때 공개 시각(pubAt)을 새로 남겨 이전 안내문과 순서를 정한다 */
export async function setParentPublished(ctx, eid, sids, published) {
  const { F, db } = ctx;
  for (let i = 0; i < sids.length; i += 400) {
    const b = F.writeBatch(db);
    for (const sid of sids.slice(i, i + 400)) b.update(F.doc(db, 'parentReports', aid(eid, sid)), published ? { published: true, pubAt: F.serverTimestamp() } : { published: false });
    await b.commit();
  }
}
/** 학부모: 내 자녀의 공개된 안내문(최근 공개 먼저). 규칙: sid·published 조건이 있는 목록 조회만 허용 */
export async function listMyParentReports(ctx) {
  const { F, db, sid } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'parentReports'), F.where('sid', '==', sid), F.where('published', '==', true)));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (b.pubAt?.toMillis?.() || 0) - (a.pubAt?.toMillis?.() || 0));
}
