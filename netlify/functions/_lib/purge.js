// 학생 한 명의 개인 기록 지우기(학생 삭제·새 학년 초기화). 학생 ID가 번호(s01)라 지우지 않으면
// 다음에 같은 번호를 받는 학생·학부모가 이전 기록을 보게 된다.
// 지우는 것: 답안, 채점 결과, 성취 수준 요약, 공지 읽음·제출(서명), 푸시 알림 기기, 교우 관계 조사 응답·신호·확인 기록(12단계), 출결 기록(13단계), 관찰 누가기록(14단계).
// 남기는 것: 학습지·정답·공지 본문·탭·일정(학생 개인 기록이 아님), AI 사용량.
export const STUDENT_COLLECTIONS = ['submissions', 'results', 'noticeReads', 'noticeReplies', 'pushTokens', 'surveyPeers', 'surveyCare', 'surveyFlags', 'attendance', 'notes'];

async function deleteQuery(db, q) {
  let n = 0;
  for (;;) {
    const snap = await q.limit(400).get();
    if (snap.empty) return n;
    const batch = db.batch();
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
    n += snap.size;
  }
}

/** 돌려줌: 지운 문서 수 */
export async function purgeStudent(db, sid) {
  let n = 0;
  for (const col of STUDENT_COLLECTIONS) n += await deleteQuery(db, db.collection(col).where('sid', '==', sid));
  for (const path of [`summaries/${sid}`, `pushDevices/${sid}`, `surveyFollow/${sid}`]) {
    const ref = db.doc(path);
    if ((await ref.get()).exists) { await ref.delete(); n += 1; }
  }
  return n;
}
