// 자리 정하기 연결. 키트는 다른 기능 파일을 가져오지 않으므로, 제안을 교사만 읽는 키트 데이터(kits/seats/suggest/survey)에 쓰고 자리 정하기가 읽는다. STAGE12.md 13절.
// 학생 번호 목록만 저장한다(점수·이유·글은 넣지 않는다).
export async function saveSeatSuggest(ctx, rid, sg) {
  const { F, db } = ctx;
  await F.setDoc(F.doc(db, 'kits', 'seats', 'suggest', 'survey'), {
    rid, helper: sg.helper, together: sg.together, weak: sg.weak, spread: sg.spread.map((g) => g.join(',')), updatedAt: F.serverTimestamp(),
  });
}
