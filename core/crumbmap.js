// 주소(#/…) → 경로 표시 단계. 화면·Firebase 없이 테스트한다. 홈은 router가 역할별로 붙인다.
// 단계: { label, href? }(href 없으면 현재 위치). dyn: true면 화면이 setTitle로 정한 이름(공지 제목 등)을 쓰고, 정하기 전에는 label을 보인다.
// null이면 경로 표시 없음: 홈 화면, 로그인·접근 불가, 별도 창 키트(#/kit), 학생 응시·이야기 작성(도중에 나가면 작성 내용이 사라질 수 있음)
const T = (label, href) => ({ label, href });
const D = (label) => ({ label, dyn: true });

// [패턴, 단계 만드는 함수(params, role)] 위에서부터 맞는 첫 것
const MAP = [
  [/^\/(home|me|parent|login|no-access)$/, () => null],
  [/^\/kit\/[\w-]+$/, () => null],
  [/^\/kits$/, () => [T('키트 모음')]],
  [/^\/schedule$/, () => [T('일정')]],
  [/^\/meal$/, () => [T('급식')]],
  [/^\/links$/, () => [T('링크')]],
  [/^\/roster$/, () => [T('설정·백업', '#/settings'), T('학생 명단')]],
  [/^\/settings$/, () => [T('설정·백업')]],
  [/^\/report$/, () => [T('오류·건의 신고')]],
  [/^\/setup$/, () => [T('처음 설정')]],
  [/^\/term-end$/, () => [T('학기 말 정리')]],
  [/^\/restore$/, () => [T('학기 말 정리', '#/term-end'), T('백업 파일로 복원')]],
  [/^\/prefs$/, () => [T('설정')]],
  [/^\/privacy$/, () => [T('개인정보 처리방침')]],
  [/^\/ws$/, () => [T('학습지')]],
  [/^\/ws\/([\w-]+)\/edit$/, () => [T('학습지', '#/ws'), T('편집')]],
  [/^\/ws\/([\w-]+)\/results$/, () => [T('학습지', '#/ws'), T('제출·채점')]],
  [/^\/ws\/([\w-]+)$/, () => [T('학습지', '#/ws'), D('학습지')]],
  [/^\/survey$/, () => [T('교우 관계')]],
  [/^\/survey\/([\w-]+)\/care$/, () => [T('교우 관계', '#/survey'), T('돌봄')]],
  [/^\/survey\/([\w-]+)$/, () => [T('교우 관계', '#/survey'), D('조사 결과')]],
  [/^\/story$/, () => [T('우리 반 이야기')]],
  [/^\/story\/[\w-]+$/, () => null],
  [/^\/notes$/, () => [T('누가기록')]],
  [/^\/notes\/q$/, () => [T('누가기록', '#/notes'), T('빠른 기록')]],
  [/^\/notes\/([\w-]+)$/, () => [T('누가기록', '#/notes'), D('학생 기록')]],
  [/^\/photos$/, () => [T('사진첩')]],
  [/^\/budget$/, () => [T('예산')]],
  [/^\/budget\/upload$/, () => [T('예산', '#/budget'), T('파일 올리기')]],
  [/^\/budget\/calc$/, () => [T('예산', '#/budget'), T('수량 계산')]],
  [/^\/diary$/, () => [T('알림장')]],
  [/^\/attendance\/stats$/, () => [T('출결', '#/attendance'), T('통계')]],
  [/^\/attendance(\/[\w-]+)?$/, () => [T('출결')]],
  [/^\/notices$/, () => [T('공지사항')]],
  [/^\/notice\/([\w-]+)$/, () => [T('공지사항', '#/notices'), D('공지')]],
  [/^\/notice-edit\/([\w-]+)$/, () => [T('공지사항', '#/notices'), T('공지 쓰기')]],
  [/^\/termreport$/, () => [T('단원평가', '#/exam'), T('학기 안내서')]],
  [/^\/criteria$/, () => [T('성취기준')]],
  [/^\/exam$/, () => [T('단원평가')]],
  [/^\/exam\/bank$/, () => [T('단원평가', '#/exam'), T('문항 은행')]],
  [/^\/exam\/mis$/, () => [T('단원평가', '#/exam'), T('오개념 사전')]],
  [/^\/exam\/import$/, () => [T('단원평가', '#/exam'), T('문항 은행', '#/exam/bank'), T('가져오기')]],
  [/^\/exam\/item\/([\w-]+)$/, () => [T('단원평가', '#/exam'), T('문항 은행', '#/exam/bank'), D('문항')]],
  [/^\/exam\/([\w-]+)\/edit$/, () => [T('단원평가', '#/exam'), T('시험 구성')]],
  [/^\/exam\/([\w-]+)\/results$/, () => [T('단원평가', '#/exam'), T('응시·분석')]],
  [/^\/exam\/([\w-]+)$/, (_m, role) => (role === 'student' ? null : [T('단원평가', '#/exam'), D('시험')])],
  [/^\/parent\/(diary|notices|schedule|reports|term|ws)$/, (m) => [T({ diary: '알림장', notices: '공지사항', schedule: '학급 일정', reports: '단원평가 안내', term: '학기 안내서', ws: '학습지 결과' }[m[1]])]],
  [/^\/class-schedule$/, () => [T('학급 일정')]],
  [/^\/parent\/guide$/, () => [T('학기 안내서')]],
  [/^\/pn\/([\w-]+)$/, () => [T('공지사항', '#/parent/notices'), D('공지')]],
];

/** path('/ws/abc/edit' 꼴), role → 단계 배열 또는 null */
export function trailFor(path, role) {
  for (const [re, make] of MAP) {
    const m = path.match(re);
    if (m) return make(m, role);
  }
  return null;
}

/** 현재 위치(맨 끝) 이름: dyn이면 화면이 정한 제목(없거나 앞 단계와 같으면 label) */
export const lastLabel = (step, docTitle, prevLabel) => {
  if (!step.dyn) return step.label;
  const t = String(docTitle || '').replace(/ · 우리 반$/, '').trim();
  return t && t !== '우리 반' && t !== prevLabel ? t : step.label;
};
