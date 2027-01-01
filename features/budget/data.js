// 예산 Firestore 읽기·쓰기 (교사 전용). STAGE24.md.
// budgetItems/{b001…} = { year, order, key, path[], project, name, category, basis, amount, fileUsed, updatedAt }
// budgetUses/{자동 ID} = { iid, key, date, amount, note, applied, createdAt, updatedAt }   applied=true: 새 파일에 이미 반영돼 차감하지 않는 내역
// budgetMeta/current   = { fileName, year, itemCount, budget, fileUsed, uploadedAt }
import { itemId, relink } from './model.js';

const dataOf = (d) => ({ id: d.id, ...d.data() });

export async function loadAll(ctx) {
  const { F, db } = ctx;
  const [meta, items, uses] = await Promise.all([
    F.getDoc(F.doc(db, 'budgetMeta/current')),
    F.getDocs(F.collection(db, 'budgetItems')),
    F.getDocs(F.collection(db, 'budgetUses')),
  ]);
  return {
    meta: meta.exists() ? meta.data() : null,
    items: items.docs.map(dataOf).sort((a, b) => a.order - b.order),
    uses: uses.docs.map(dataOf),
  };
}

export const listAll = async (ctx) => { const { items, uses } = await loadAll(ctx); return { items, uses }; };

async function inChunks(ctx, ops) {
  for (let i = 0; i < ops.length; i += 400) {
    const b = ctx.F.writeBatch(ctx.db);
    ops.slice(i, i + 400).forEach((f) => f(b));
    await b.commit();
  }
}

/**
 * 새 예산 파일 저장. 옛 항목은 덮어쓰거나 지우고, 옛 내역은 새 항목에 다시 잇는다.
 * appliedIds: 새 파일에 이미 반영돼 있다고 교사가 고른 내역 ID(기록은 남기고 다시 차감하지 않음)
 * 돌려줌: { linked, orphans }
 */
export async function saveUpload(ctx, { fileName, year, parsed, oldItems, oldUses, appliedIds }) {
  const { F, db } = ctx;
  const items = parsed.items.map((it) => ({ ...it, id: itemId(it.order) }));
  const { linked, orphans } = relink(oldUses, items);
  const ts = F.serverTimestamp();
  const ops = [];
  for (const it of items) {
    const { id, ...rest } = it;
    ops.push((b) => b.set(F.doc(db, 'budgetItems', id), { year, ...rest, updatedAt: ts }));
  }
  const keep = new Set(items.map((i) => i.id));
  for (const o of oldItems) if (!keep.has(o.id)) ops.push((b) => b.delete(F.doc(db, 'budgetItems', o.id)));
  const chosen = new Set(appliedIds);
  for (const u of linked) {
    const applied = u.applied || chosen.has(u.id);
    ops.push((b) => b.update(F.doc(db, 'budgetUses', u.id), { iid: u.iid, applied, updatedAt: ts }));
  }
  for (const u of orphans) {
    // 새 파일에 없는 항목: 기록은 남기되 어느 항목에도 잇지 않는다(차감 없음)
    ops.push((b) => b.update(F.doc(db, 'budgetUses', u.id), { iid: '', applied: u.applied || chosen.has(u.id), updatedAt: ts }));
  }
  await inChunks(ctx, ops);
  await F.setDoc(F.doc(db, 'budgetMeta/current'), {
    fileName: String(fileName).slice(0, 200), year, itemCount: items.length,
    budget: parsed.totals.budget, fileUsed: items.reduce((s, i) => s + i.fileUsed, 0), uploadedAt: ts,
  });
  return { linked, orphans };
}

export async function addUse(ctx, item, { date, amount, note }) {
  const ref = ctx.F.doc(ctx.F.collection(ctx.db, 'budgetUses'));
  await ctx.F.setDoc(ref, { iid: item.id, key: item.key, date, amount, note: note || '', applied: false, createdAt: ctx.F.serverTimestamp(), updatedAt: ctx.F.serverTimestamp() });
  return ref.id;
}
export const updateUse = (ctx, id, { date, amount, note }) => ctx.F.updateDoc(ctx.F.doc(ctx.db, 'budgetUses', id), { date, amount, note: note || '', updatedAt: ctx.F.serverTimestamp() });
export const deleteUse = (ctx, id) => ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'budgetUses', id));
/** 예산 자료 전부 지우기(새 회계연도 시작 등) */
export async function clearAll(ctx) {
  const { items, uses } = await loadAll(ctx);
  const { F, db } = ctx;
  await inChunks(ctx, [
    ...items.map((i) => (b) => b.delete(F.doc(db, 'budgetItems', i.id))),
    ...uses.map((u) => (b) => b.delete(F.doc(db, 'budgetUses', u.id))),
    (b) => b.delete(F.doc(db, 'budgetMeta/current')),
  ]);
}
