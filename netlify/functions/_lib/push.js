// 푸시 알림 기기(pushTokens) 정리 공통. STAGE8.md.
import { FieldValue } from 'firebase-admin/firestore';

/**
 * 한 학생의 알림 기기를 지운다(코드 재발급·폐기, 학생 비활성·삭제 때).
 * g를 주면 그 보호자 기기만(예전 토큰에는 g가 없으므로 보호자 1로 본다).
 */
export async function clearTokens(db, sid, g = null) {
  const s = await db.collection('pushTokens').where('sid', '==', sid).get();
  const mine = g == null ? s.docs : s.docs.filter((d) => (Number(d.data().g) === 2 ? 2 : 1) === Number(g));
  await Promise.all(mine.map((d) => d.ref.delete()));
  if (mine.length === s.size) await db.doc(`pushDevices/${sid}`).delete();
  else await syncCount(db, sid);
}

/** pushDevices/{sid}: n = 학생 전체 기기 수, g1·g2 = 보호자별 기기 수(교사 화면 표시용) */
export async function syncCount(db, sid) {
  const docs = (await db.collection('pushTokens').where('sid', '==', sid).get()).docs;
  const g2 = docs.filter((d) => Number(d.data().g) === 2).length;
  const n = docs.length;
  await db.doc(`pushDevices/${sid}`).set({ n, g1: n - g2, g2, updatedAt: FieldValue.serverTimestamp() });
  return n;
}
