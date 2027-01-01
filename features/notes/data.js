// 관찰 누가기록 Firestore 읽기·쓰기(교사 전용). 조회 조건은 firestore.rules와 같아야 한다. STAGE14.md 9절.
import { normSettings, normText, validDate } from './model.js';

const toRow = (d) => ({ id: d.id, ...d.data() });

/** from('YYYY-MM-DD') 이후 기록 전부 */
export async function listSince(ctx, from) {
  const { F, db } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'notes'), F.where('date', '>=', from)));
  return snap.docs.map(toRow);
}

export async function listStudent(ctx, sid) {
  const { F, db } = ctx;
  const snap = await F.getDocs(F.query(F.collection(db, 'notes'), F.where('sid', '==', sid)));
  return snap.docs.map(toRow);
}

export async function listAll(ctx) {
  const snap = await ctx.F.getDocs(ctx.F.collection(ctx.db, 'notes'));
  return snap.docs.map(toRow);
}

/** model.buildNotes가 만든 문서들을 한 번에 저장 */
export async function addNotes(ctx, docs) {
  const { F, db } = ctx;
  for (let i = 0; i < docs.length; i += 400) {
    const b = F.writeBatch(db);
    for (const d of docs.slice(i, i + 400)) b.set(F.doc(F.collection(db, 'notes')), { ...d, createdAt: F.serverTimestamp(), updatedAt: F.serverTimestamp() });
    await b.commit();
  }
  return docs.length;
}

export async function updateNote(ctx, id, patch) {
  const out = { updatedAt: ctx.F.serverTimestamp() };
  if ('text' in patch) { out.text = normText(patch.text); if (!out.text) throw new Error('내용을 적어 주세요.'); }
  if ('date' in patch) { if (!validDate(patch.date)) throw new Error('날짜가 올바르지 않습니다.'); out.date = patch.date; }
  if ('area' in patch) out.area = patch.area;
  if ('star' in patch) out.star = !!patch.star;
  await ctx.F.updateDoc(ctx.F.doc(ctx.db, 'notes', id), out);
}

export const deleteNote = (ctx, id) => ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'notes', id));

export async function getSettings(ctx) {
  const s = (await ctx.F.getDoc(ctx.F.doc(ctx.db, 'settings/app'))).data() || {};
  return normSettings(s.notes);
}
export async function saveSettings(ctx, raw) {
  const s = normSettings(raw);
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'settings/app'), { notes: s }, { merge: true });
  return s;
}
