// "처음 설정" 탭의 단계 목록과 진행 계산. 화면·Firebase 없이 테스트한다(tests/setup.test.mjs).
// 단계 하나 = { id, title, why, how: [순서…], check, go?: {href, label}, auto?: true }
// auto 단계는 앱이 스스로 확인해 체크가 켜지고, 손으로는 끌 수 없다. 나머지는 선생님이 직접 체크한다.
// 단추 이름은 화면 글자와 같게 큰따옴표로 적는다.

const A = [
  ['a1', 'GitHub에 내 앱 코드가 있음', '저장소를 복제(Fork)해 내 계정에 코드를 만들었습니다.'],
  ['a2', 'Firebase 프로젝트와 Google 로그인, 데이터베이스', '프로젝트를 만들고 데이터베이스(서울)와 보안 규칙까지 게시했습니다.'],
  ['a3', 'Netlify에 공개, 환경 변수 3개', 'TEACHER_EMAIL, FIREBASE_WEB_CONFIG, FIREBASE_SERVICE_ACCOUNT를 넣고 배포했습니다.'],
  ['a4', 'Firebase 승인된 도메인에 내 주소 등록', '내 Netlify 주소로 Google 로그인이 됩니다.'],
  ['a5', '내 Google 계정으로 첫 로그인', '이 화면이 열렸다는 것이 곧 그 증거입니다.'],
].map(([id, title, why]) => ({ id, title, why, how: [], check: '', auto: true }));

const B = [
  { id: 'b1', auto: true, title: '학급 정보 저장하기',
    why: '학급 이름과 학년이 단원평가 출제 범위와 교과서 진도표의 기준이 됩니다.',
    how: ['왼쪽 메뉴 "설정·백업"을 엽니다.', '"학급" 구역에 학급 이름(예: 6학년 1반), 학년, 반, 학년도를 넣습니다. 아직 모르면 비워 둬도 됩니다.', '과목별 교과서를 고릅니다. 나중에 해도 됩니다.', '"저장"을 누릅니다.'],
    check: '화면 왼쪽 위 이름이 우리 반 이름으로 바뀝니다.', go: { href: '#/settings', label: '설정으로', tab: 'settings:class' } },
  { id: 'b2', title: 'Firebase에서 학생 로그인 켜기',
    why: '학생은 번호와 비밀번호로 들어옵니다. 이 방식을 켜지 않으면 학생 계정을 만들 때 오류가 납니다. 한 번만 하면 됩니다.',
    how: ['Firebase 콘솔(console.firebase.google.com)에서 내 프로젝트를 엽니다.', '왼쪽 "빌드 → Authentication → 로그인 방법(Sign-in method)"을 엽니다.', '"새 제공업체 추가 → 이메일/비밀번호(Email/Password)"를 누릅니다.', '위쪽 첫 번째 스위치만 "사용 설정"으로 켜고 저장합니다. 아래 "이메일 링크(비밀번호가 없는 로그인)"는 켜지 않습니다.'],
    check: '로그인 방법 목록에 "이메일/비밀번호"가 "사용 설정됨"으로 보입니다.' },
  { id: 'b3', auto: true, title: '학생 명단 만들기',
    why: '이 앱은 이름 없이 번호만 씁니다. 실명은 적지 않습니다.',
    how: ['"설정·백업"의 "학생 명단 열기"를 누릅니다.', '학생 수를 넣고 만듭니다. 번호가 한꺼번에 생깁니다.', '번호·성별이 든 CSV가 있으면 "CSV 올리기"로 넣을 수도 있습니다.'],
    check: '명단에 번호가 줄지어 보입니다.', go: { href: '#/roster', label: '학생 명단으로' } },
  { id: 'b4', auto: true, title: '학생 계정 만들고 카드 나눠 주기',
    why: '학생이 번호와 6자리 숫자 비밀번호로 로그인합니다.',
    how: ['학생 명단 화면에서 "학생 계정 일괄 발급"을 누릅니다.', '뜨는 창에서 "카드 인쇄"를 눌러 인쇄하고 잘라서 학생 본인에게 줍니다.', '비밀번호는 나중에 "비밀번호 보기"로 다시 볼 수 있고, 새로 만들려면 "비밀번호 재설정"을 누릅니다.', '전학 간 학생은 명단에서 "비활성"으로 바꿉니다. 그 학생의 계정도 막힙니다.'],
    check: '명단의 학생 계정 칸이 모두 채워집니다.', go: { href: '#/roster', label: '학생 명단으로' } },
  { id: 'b5', auto: true, title: '학부모 코드 만들기',
    why: '학부모는 가정으로 보낸 코드로 자녀 화면을 봅니다. 가정에 보내기 전에 아래 "학교 절차·개인정보"를 먼저 확인하세요.',
    how: ['학생 명단 화면에서 "학부모 코드 일괄 발급"을 누릅니다.', '나오는 코드 카드를 가정으로 보냅니다.'],
    check: '명단의 학부모 코드 칸이 채워집니다.', go: { href: '#/roster', label: '학생 명단으로' } },
  { id: 'b6', title: '학생·학부모 화면으로 직접 들어가 보기',
    why: '학생 눈으로 먼저 보면 문제를 미리 잡을 수 있습니다.',
    how: ['내 휴대폰이나 시크릿 창에서 내 사이트 주소 뒤에 /student를 붙여 엽니다(학부모 앱은 /parent).', '번호 칸에 1번과 카드의 비밀번호를 넣어 들어갑니다. 선생님 로그인 단추는 보이지 않는 것이 정상입니다.', '로그아웃한 뒤 /parent를 열어 학부모 코드를 넣어 봅니다.'],
    check: '학생은 "내 화면", 학부모는 자녀 화면이 보입니다.' },
  { id: 'b7', auto: true, title: '화면 잠금 PIN 정하기 (권장)',
    why: '자리를 비운 사이 학생이 선생님 화면을 보지 못하게 합니다. 교우 관계에서 살펴볼 학생을 열 때도 이 PIN을 씁니다.',
    how: ['"설정·백업"의 "화면 잠금" 구역을 엽니다.', '4~6자리 숫자 PIN과 자동으로 잠그는 시간을 정하고 저장합니다.'],
    check: '왼쪽 메뉴 위 "잠금" 단추로 잠그고 PIN으로 풀립니다.', go: { href: '#/settings', label: '설정으로', tab: 'settings:secure' } },
  { id: 'b8', title: '자주 쓰는 키트를 메인 화면에 꺼내 두기',
    why: '수업 중에 바로 열 수 있습니다.',
    how: ['"키트 모음"을 엽니다.', '타이머·제비뽑기처럼 자주 쓰는 키트의 별표를 누릅니다.', '인터넷이 끊길 때를 대비해 "인터넷 없이 쓰는 키트"를 한 번 열어 즐겨찾기해 둡니다.'],
    check: '메인 화면 바로가기에 키트가 보입니다.', go: { href: '#/kits', label: '키트 모음으로' } },
  { id: 'b9', title: '첫 백업 받아 두기',
    why: '실수로 지웠을 때 되살리려면 "복원용 전체 백업" 파일이 필요합니다. CSV는 보관용이라 되살릴 수 없습니다.',
    how: ['"학기 말 정리"를 엽니다.', '"복원용 전체 백업 받기"를 눌러 다른 사람과 공유하지 않는 폴더에 둡니다.', '엑셀로 볼 자료가 필요하면 CSV도 받습니다.', '전체 백업은 한 달에 한 번, 그리고 초기화나 삭제를 하기 전에 받습니다.', '학생 비밀번호, 학부모 코드, 동의 기록, Drive의 사진과 파일은 백업에 들어가지 않습니다.'],
    check: '내려받은 전체 백업(JSON) 파일이 내 컴퓨터에 있습니다.', go: { href: '#/term-end', label: '학기 말 정리로' } },
];

const REDEPLOY = '환경 변수를 넣은 뒤에는 Netlify에서 "Deploys → Trigger deploy → Deploy project"로 다시 배포하고, 맨 위 배포가 Published가 될 때까지 1~2분 기다립니다. 여러 개를 한꺼번에 바꾼 뒤 한 번만 배포하면 크레딧을 아낍니다(운영 배포 1회 15크레딧, 월 300).';

const C = [
  { id: 'c1', title: '보안 규칙 자동 게시 (권장)',
    why: '앱을 업데이트할 때마다 규칙을 손으로 붙여 넣지 않아도 됩니다. 한 번만 설정합니다.',
    how: ['Google Cloud 콘솔(console.cloud.google.com) 위쪽에서 내 Firebase 프로젝트를 고릅니다.', '"IAM 및 관리자 → 서비스 계정 → 서비스 계정 만들기"로 rules-deployer 같은 이름의 계정을 만듭니다.', '역할 두 개를 줍니다: "Firebase Rules 관리자", "Service Usage 소비자".', '만든 계정의 "키 탭 → 키 추가 → 새 키 만들기 → JSON"으로 파일을 받습니다. 이 파일은 비밀번호와 같으니 보내거나 올리지 마세요.', 'GitHub 저장소의 "Settings → Secrets and variables → Actions → New repository secret"에서 FIREBASE_SERVICE_ACCOUNT(JSON 내용 전체)와 FIREBASE_PROJECT_ID(프로젝트 ID)를 만듭니다.', '받은 JSON 파일을 지웁니다.', '복제한 저장소는 Actions가 꺼져 있을 수 있습니다. GitHub의 "Actions" 탭에서 켠 뒤 "Firestore 규칙 자동 게시 → Run workflow"를 한 번 눌러 확인합니다.'],
    check: 'Actions 탭에서 실행이 초록색(성공)으로 끝납니다. 실패하면 새 규칙을 Firebase 콘솔 Firestore 규칙 탭에 직접 붙여 넣어도 됩니다.' },
  { id: 'c2', auto: true, title: '학습지 자료·사진을 내 Google Drive에 올리기',
    why: '학습지 자료(PDF·HWP)와 사진첩이 선생님 Drive에 저장됩니다. 약 10분 걸립니다.',
    how: ['Google Cloud 콘솔에서 Firebase와 같은 프로젝트를 고릅니다.', '"API 및 서비스 → 라이브러리"에서 "Google Drive API"를 찾아 "사용"을 누릅니다.', '"OAuth 동의 화면"에서 사용자 유형 "외부", 앱 이름과 지원 이메일을 넣고 저장합니다. "데이터 액세스"에서 범위 drive.file을 추가하고, "대상"의 테스트 사용자에 내 Google 계정을 넣습니다. 게시 상태는 "테스트"로 둡니다.', '"사용자 인증 정보 → 만들기 → OAuth 클라이언트 ID"에서 유형을 "웹 애플리케이션"으로 하고, "승인된 JavaScript 원본"에 내 Netlify 주소를 넣습니다(https://로 시작, 끝에 / 없이, 다른 사람의 주소가 아니라 내 주소). 리디렉션 URI는 비웁니다.', '나온 클라이언트 ID(…apps.googleusercontent.com)를 복사해 Netlify 환경 변수 GOOGLE_OAUTH_CLIENT_ID로 넣습니다. Secret 체크는 하지 않습니다.', REDEPLOY, '학습지를 열어 "자료 올리기"를 누르고, "확인되지 않은 앱" 경고가 나오면 "고급 → 이동"을 눌러 허용합니다. 내 앱이라 괜찮습니다.', '올린 파일을 시크릿 창에서 열어 로그인 없이 보이는지 확인합니다. 학교 Google Workspace 계정은 외부 공유가 막혀 있을 수 있으니 그때는 개인 Gmail로 다시 합니다.'],
    check: '이 단계의 체크가 저절로 켜집니다. 켜지지 않으면 환경 변수를 넣은 뒤 다시 배포했는지 확인하세요.' },
  { id: 'c3', title: '구글 캘린더 가져오기',
    why: '구글 캘린더의 일정을 앱 일정에 함께 봅니다. 앱은 읽기만 하고 구글 캘린더를 바꾸지 않습니다. 위 Drive 단계를 먼저 하세요.',
    how: ['Google Cloud 콘솔 같은 프로젝트에서 "Google Calendar API"를 찾아 "사용"을 누릅니다.', '"OAuth 동의 화면 → 데이터 액세스"에서 범위 calendar.readonly를 추가합니다.', '"일정" 탭에서 "구글 캘린더 가져오기"를 누르고 Google 창에서 허용합니다.', '학교 일정 캘린더 등 다른 캘린더는 "설정·백업"의 구글 캘린더 구역에서 고릅니다.'],
    check: '일정 달력에 구글 캘린더 일정이 나타납니다.', go: { href: '#/schedule', label: '일정으로' } },
  { id: 'c4', auto: true, title: 'AI 채점 켜기',
    why: '서술형 채점 제안, 펜 글씨 읽기, 정답지 분석에 Google Gemini를 씁니다. 약 5분, 무료 구간으로 씁니다.',
    how: ['aistudio.google.com에 Google 계정으로 로그인해 "Get API key → Create API key"로 키를 만듭니다. 키는 채팅이나 문서에 붙여 넣지 마세요. 다른 선생님과 함께 써도 되는지는 확인하지 못했으니 각자 받으세요.', 'Netlify 환경 변수 GEMINI_API_KEY로 넣고 "Contains secret values(Secret)"를 체크합니다.', REDEPLOY, '무료 구간은 보낸 내용이 Google 제품 개선에 쓰일 수 있습니다. 앱은 학생 번호를 보내지 않지만, 학생에게 답안에 이름을 쓰지 않도록 안내해 주세요.'],
    check: '"설정·백업"의 AI 채점 구역에 "이번 달 AI 0/300회"가 보입니다.', go: { href: '#/settings', label: '설정으로', tab: 'settings:secure' } },
  { id: 'c5', auto: true, title: '학부모 휴대폰 알림',
    why: '앱을 열지 않아도 공지가 휴대폰으로 갑니다. 하지 않으면 알림 켜기 단추만 숨겨지고 나머지는 그대로 동작합니다.',
    how: ['Firebase 콘솔의 "프로젝트 설정(톱니바퀴) → 클라우드 메시징"을 엽니다.', '"웹 푸시 인증서"에서 "키 쌍 생성"을 누르고 나온 공개 키를 복사합니다.', 'Netlify 환경 변수 FCM_VAPID_KEY로 넣습니다. 공개 키라 Secret 체크는 하지 않습니다.', 'FIREBASE_WEB_CONFIG에 messagingSenderId가 들어 있는지 확인합니다. 없으면 Firebase의 웹 앱 설정에서 찾아 추가합니다.', REDEPLOY, '학부모에게 안내합니다. 아이폰은 Safari에서 공유 단추로 "홈 화면에 추가"를 한 뒤 그 아이콘으로 열어 "알림 켜기"를 누릅니다. 안드로이드·PC 크롬은 바로 켤 수 있습니다.'],
    check: '학부모 화면에 "알림 켜기"가 나타납니다.' },
  { id: 'c6', auto: true, title: '급식 학교 고르기',
    why: '학생·학부모 화면에 오늘 급식이 보입니다. 나이스 공개 자료를 씁니다. 인증키 없이도 동작합니다.',
    how: ['"설정·백업"의 "급식 학교" 구역에서 학교 이름을 2자 이상 넣고 찾아 고릅니다.', '(선택) open.neis.go.kr에 가입해 "마이페이지 → 인증키 신청"으로 키를 받아 Netlify 환경 변수 NEIS_API_KEY로 넣으면 더 안정적입니다. Secret을 체크하고, 넣은 뒤 다시 배포합니다.'],
    check: '"고른 학교: ○○초등학교"가 보이고 급식 화면에 식단이 나옵니다.', go: { href: '#/settings', label: '설정으로', tab: 'settings:class' } },
  { id: 'c7', title: '학생 화면 색 테마 고르기',
    why: '저학년 학생에게 맞는 밝고 둥근 색 테마를 고를 수 있습니다. 교사·학부모 화면은 바뀌지 않습니다.',
    how: ['"설정·백업"의 "학생 화면 색 테마" 구역에서 마음에 드는 색을 누릅니다.', '학생 계정으로 들어가 확인합니다. 마음에 안 들면 "기본"으로 돌립니다.'],
    check: '학생 화면의 색이 바뀝니다.', go: { href: '#/settings', label: '설정으로', tab: 'settings:screen' } },
  { id: 'c8', title: '교우 관계 "확인할 응답" 알림',
    why: '학생이 "우리 반 이야기"에 쓴 응답은 교사만 봅니다. 위험 신호가 있으면 내용 없이 "확인할 응답이 있습니다"만 휴대폰으로 알립니다. 위 학부모 휴대폰 알림을 먼저 하세요.',
    how: ['내 휴대폰 홈 화면의 앱에서 "설정·백업"의 교우 관계 구역을 엽니다.', '"이 기기 알림 켜기"를 누릅니다.', '알림은 실시간 감시 장치가 아닙니다. 긴급한 일은 앱 알림에만 기대지 마세요.'],
    check: '버튼이 "이 기기 알림 끄기"로 바뀝니다.', go: { href: '#/settings', label: '설정으로', tab: 'settings:class' } },
];

const D = [
  { id: 'd1', title: '학교 정보부장·개인정보 담당자에게 알리기',
    why: '학생 개인정보를 다루는 소프트웨어는 학교운영위원회 심의 대상일 수 있습니다. 교사가 만든 앱을 따로 정한 규정은 찾지 못했으니 학교에 직접 물어보세요.',
    how: ['정보부장 또는 개인정보 담당자에게 앱의 쓰임(번호만 저장, 실명 없음)을 설명합니다.', '심의가 필요한지, 필요하면 어떤 서류가 있는지 묻습니다.'], check: '담당자의 답을 받았습니다.' },
  { id: 'd2', title: '보호자에게 안내하고 동의 받기',
    why: '만 14세 미만 학생은 보호자 동의가 필요합니다. 학부모 코드를 보내기 전에 합니다.',
    how: ['앱에서 모으는 정보(번호, 학습·출결 기록 등)와 쓰는 곳, 보관 기간을 안내문에 적습니다.', '동의를 받고, 동의하지 않은 가정은 학부모 코드를 보내지 않습니다.'], check: '동의서를 받았습니다.' },
  { id: 'd2b', title: '앱의 개인정보 처리방침 채우기',
    why: '학교 이름·보호책임자·연락처를 넣으면 학생·학부모에게 보이는 처리방침과 보호자 동의 화면이 완성됩니다. 앱의 동의는 서면 동의를 대신하지 않습니다.',
    how: ['"설정·백업"의 "개인정보 처리방침" 구역에 학교 이름, 담임 표시 이름, 개인정보 보호책임자(또는 담당 부서), 문의 연락처를 적고 저장합니다.', 'AI 채점을 쓰면 무료·유료 키 중 맞는 쪽을 체크합니다.', '"처리방침 미리 보기·동의 현황"으로 본문을 읽어 보고, 학교 담당자에게 보여 줍니다. 가정통신문 동의서는 따로 받습니다.'],
    check: '처리방침 화면에 "(선생님이 설정에서 입력해 주세요)"가 남아 있지 않습니다.', go: { href: '#/privacy', label: '처리방침 화면으로' } },
  { id: 'd3', title: '교과서 지문·그림과 진도표 출처 확인',
    why: '앱에 든 출판사별 진도표나 내가 올리는 교과서 지문·그림을 공유해도 되는지 확인합니다.',
    how: ['출처가 불확실한 자료는 올리지 않거나 뺍니다.'], check: '쓰는 자료의 출처를 확인했습니다.' },
];

export const SECTIONS = [
  { id: 'A', title: 'A. 앱 열기 전 (이미 마침)', note: '이 화면이 열렸다는 것은 아래 다섯 가지가 모두 끝났다는 뜻입니다. 막히면 저장소의 INSTALL.md 1~5번을 다시 보세요.', required: true, steps: A },
  { id: 'B', title: 'B. 우리 반 시작하기', note: '위에서부터 차례로 합니다.', required: true, steps: B },
  { id: 'C', title: 'C. 필요한 기능만 켜기 (선택)', note: '서로 독립입니다. 쓰고 싶은 것만 하세요. 환경 변수를 바꿀 때는 여러 개를 모아 한 번만 다시 배포하면 편합니다.', required: false, steps: C },
  { id: 'D', title: 'D. 학교 절차·개인정보', note: '학생과 학부모 앞에서 쓰기 전에 확인합니다.', required: false, steps: D },
];

/** 앱이 스스로 아는 단계의 완료 여부. true/false, 모르면 null. facts: { cfg, className, rosterN, accounts, codes, pin, meal } */
export function autoDone(id, f = {}) {
  const cfg = f.cfg || {};
  switch (id) {
    case 'a1': case 'a2': case 'a3': case 'a4': case 'a5': return true;
    case 'b1': return !!String(f.className || '').trim();
    case 'b3': return (f.rosterN || 0) > 0;
    case 'b4': return !!f.accounts;
    case 'b5': return !!f.codes;
    case 'b7': return !!f.pin;
    case 'c2': return !!cfg.googleClientId;
    case 'c4': return !!cfg.ai?.enabled;
    case 'c5': return !!cfg.fcmVapidKey;
    case 'c6': return !!f.meal;
    default: return null;
  }
}

/** 단계 하나의 완료 여부. 자동 확인 단계는 손으로 켤 수 없고, 나머지는 manual[id] */
export const isDone = (step, facts, manual = {}) => (step.auto ? autoDone(step.id, facts) === true : !!manual[step.id]);

/** 진행: 필수 구역(A·B)만 센다. next = 아직 안 마친 첫 필수 단계(없으면 null) */
export function progress(facts, manual) {
  const req = SECTIONS.filter((s) => s.required).flatMap((s) => s.steps);
  const done = req.filter((s) => isDone(s, facts, manual)).length;
  return { done, total: req.length, next: req.find((s) => !isDone(s, facts, manual)) || null };
}
