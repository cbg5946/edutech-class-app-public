// 알림장 Firestore 읽기·쓰기. diary/{YYYY-MM-DD} = { date, items:[{id,cat,text}], published, updatedAt }
// 자주 쓰는 항목은 settings/app.diaryPresets(교사). STAGE15.md
import { cleanItems, normPresets } from './model.js';

const ref = (ctx, date) => ctx.F.doc(ctx.db, 'diary', date);

/** 하루치 문서. 없거나(학생·학부모는 비공개도) 못 읽으면 null */
export async function getDay(ctx, date) {
  try {
    const s = await ctx.F.getDoc(ref(ctx, date));
    return s.exists() ? { id: s.id, ...s.data() } : null;
  } catch (e) {
    if (e.code === 'permission-denied') return null;   // 문서가 없거나 비공개: 규칙이 같은 거부로 답한다
    throw e;
  }
}

export async function saveDay(ctx, date, items, published) {
  const clean = cleanItems(items);
  await ctx.F.setDoc(ref(ctx, date), { date, items: clean, published: !!published, updatedAt: ctx.F.serverTimestamp() });
  return clean;
}
export const deleteDay = (ctx, date) => ctx.F.deleteDoc(ref(ctx, date));

/** date보다 앞선 가장 가까운 알림장(교사용, 어제 복사에 쓴다) */
export async function getPrevDay(ctx, date) {
  const { F, db } = ctx;
  const s = await F.getDocs(F.query(F.collection(db, 'diary'), F.where('date', '<', date), F.orderBy('date', 'desc'), F.limit(1)));
  return s.docs[0] ? { id: s.docs[0].id, ...s.docs[0].data() } : null;
}
/** 알림장 전부(교사용, 내려받기) */
export async function listAllDays(ctx) {
  const s = await ctx.F.getDocs(ctx.F.collection(ctx.db, 'diary'));
  return s.docs.map((d) => ({ id: d.id, ...d.data() }));
}
/** 최근 알림장 목록(교사용, 실시간) */
export function watchRecent(ctx, cb) {
  const { F, db } = ctx;
  return F.onSnapshot(F.query(F.collection(db, 'diary'), F.orderBy('date', 'desc'), F.limit(14)),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => ctx.reportError(e, '알림장 목록'));
}
/** 그날 일정(교사용, 읽기 전용 참고) */
export async function getEvents(ctx, date) {
  const { F, db } = ctx;
  const s = await F.getDocs(F.query(F.collection(db, 'events'), F.where('date', '==', date)));
  return s.docs.map((d) => d.data()).sort((a, b) => String(a.time).localeCompare(String(b.time)));
}

export async function getPresets(ctx) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'settings/app'));
  return normPresets(s.data()?.diaryPresets);
}
export async function savePresets(ctx, list) {
  const clean = normPresets(list);
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'settings/app'), { diaryPresets: clean }, { merge: true });
  return clean;
}
