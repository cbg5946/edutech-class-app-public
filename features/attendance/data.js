// 출결 Firestore 읽기·쓰기 (교사 전용). STAGE13.md 10절.
// attendance/{날짜}_{sid} = { date, sid, items:[{kind,reason,periods,memo}] 1~2건, updatedAt }  ← 예외(결석·지각·조퇴·결과)만 저장
// attendanceDays/{날짜}     = { date, extra(true면 주말·휴일이어도 수업한 날), updatedAt }  (confirmedAt은 옛 자료. 이제 쓰지 않음: 기록 없는 학생은 자동 출석)
// 설정은 settings/app.attendance
import { watchEvents } from '../../core/schedule.js';
import { DEFAULT_SETTINGS, normSettings, recordId } from './model.js';

const rangeQuery = (ctx, col, from, to) => ctx.F.query(ctx.F.collection(ctx.db, col),
  ctx.F.where('date', '>=', from), ctx.F.where('date', '<=', to), ctx.F.orderBy('date'));

/** from~to 기록을 실시간으로. 돌려줌: 해제 함수 */
export function watchRecords(ctx, from, to, cb) {
  return ctx.F.onSnapshot(rangeQuery(ctx, 'attendance', from, to),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => ctx.reportError(e, '출결 불러오기'));
}

/** from~to 확정·예외 수업일 표시를 실시간으로 */
export function watchDays(ctx, from, to, cb) {
  return ctx.F.onSnapshot(rangeQuery(ctx, 'attendanceDays', from, to),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => ctx.reportError(e, '출결 확정 불러오기'));
}

/** from~to 일정 중 업무 '휴업'인 날짜 배열을 실시간으로 */
export function watchClosed(ctx, from, to, cb) {
  return watchEvents(ctx, from, to, (list) => cb([...new Set(list.filter((e) => e.type === '휴업').map((e) => e.date))]));
}

/** 출결 기록 전부(백업용) */
export async function listAllRecords(ctx) {
  const s = await ctx.F.getDocs(ctx.F.collection(ctx.db, 'attendance'));
  return s.docs.map((d) => d.data());
}
export async function saveRecord(ctx, date, sid, items) {
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'attendance', recordId(date, sid)), { date, sid, items, updatedAt: ctx.F.serverTimestamp() });
}
export const deleteRecord = (ctx, date, sid) => ctx.F.deleteDoc(ctx.F.doc(ctx.db, 'attendance', recordId(date, sid)));

/** 주말·휴일이어도 수업한 날로 기록 */
export async function setExtra(ctx, date, on) {
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'attendanceDays', date), { date, extra: !!on, updatedAt: ctx.F.serverTimestamp() }, { merge: true });
}

export async function getSettings(ctx) {
  const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'settings/app'));
  return normSettings(s.data()?.attendance || DEFAULT_SETTINGS);
}
export async function saveSettings(ctx, s) {
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'settings/app'), { attendance: normSettings(s) }, { merge: true });
}

/** from~to 출결 기록·확정 표시를 모두 지운다(나이스에 옮겨 적은 뒤 정리용). 돌려줌: 지운 문서 수 */
export async function deleteRange(ctx, from, to) {
  const { F, db } = ctx;
  let n = 0;
  for (const col of ['attendance', 'attendanceDays']) {
    const snap = await F.getDocs(rangeQuery(ctx, col, from, to));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const b = F.writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => b.delete(d.ref));
      await b.commit();
    }
    n += snap.size;
  }
  return n;
}
