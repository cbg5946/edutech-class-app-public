# ARCHITECTURE.md — 에듀테크 학급 웹앱

> 수정 요청 시 이 문서와 해당 파일만 읽는다. 구조·규칙이 바뀌면 이 문서를 먼저 고친다.
> 작성: 2026-12-04 (0단계)

## 1. 전제

| 항목 | 결정 |
|---|---|
| 학급 | 1개 (학급 ID 없음, 모든 데이터가 한 학급) |
| 사용자 | 교사 1명(전체 관리) · 학생(본인 결과) · 학부모(자녀 1명 수준 요약) |
| 개인정보 | 번호만 저장, 실명·별칭 미저장 |
| 평가 | 객관식·단답형 자동 채점 + 서술형 AI 채점 제안(교사가 확정) |
| 배포 | 완성된 앱을 교사마다 자기 Firebase 프로젝트·Netlify 사이트에 배포 |

## 2. 기술 구성

| 역할 | 서비스 | 비용 메모 (2026-12 확인) |
|---|---|---|
| 화면 | 순수 HTML/CSS/JS 모듈, 빌드 없음. Firebase JS SDK는 gstatic CDN에서 불러옴 | 무료 |
| 로그인 | Firebase Auth: 교사 Google 로그인 / 학생 번호+비밀번호 / 학부모 코드 | Spark(무료) |
| DB | Cloud Firestore | Spark: 하루 읽기 5만·쓰기 2만, 1학급이면 충분 |
| 학습지 파일 | **교사 본인 Google Drive** (Drive API, `drive.file` 권한) | 무료. Firebase Storage는 Blaze(유료 전환) 필요해서 쓰지 않음 |
| 서버 함수 | Netlify Functions (계정 발급, 학부모 코드, AI 채점) | 무료 플랜 월 300 크레딧, 초과 시 사이트 정지(과금 없음) |
| AI 채점 | Gemini API, 기본 모델 `gemini-2.5-flash-lite` | 무료 구간 있음. 유료 시 입력 $0.10·출력 $0.40 / 100만 토큰 |
| 웹 공개 | Netlify (GitHub 저장소 연결 배포) | 운영 배포 1회 = 15크레딧 → 월 약 20회까지 |

**Netlify 주의:** 운영 배포가 크레딧을 가장 많이 쓴다. 수정은 모아서 배포하고, 시험은 미리보기 배포(크레딧 미차감)로 한다.

## 3. 폴더 구조

```
index.html                 진입점: 로그인 → 역할별 화면
student.html / parent.html 학생(/student)·학부모(/parent) 앱 진입점. index.html과 같고 로그인 창·설치 정보(student·parent.webmanifest)만 다르다
INSTALL.md                 설치 안내서(클릭 순서)
netlify.toml               화면 파일만 _site로 복사해 공개, 함수 폴더, 보안 헤더
package.json               서버 함수용 의존성(firebase-admin)만
firebase.json              에뮬레이터 설정(테스트용)
firestore.rules            보안 규칙 (Firebase 콘솔에 붙여넣기)
ARCHITECTURE.md            이 문서
CHECKLIST.md               검증 체크리스트
core/
  main.js                  시작점: 설정 → 로그인 감시 → 화면 전환, ctx 만들기
  fb.js                    Firebase SDK(CDN)를 불러오는 유일한 파일. 버전은 여기만 고친다
  config.js                /api/config에서 Firebase 설정 받아 초기화
  pages.js                 로그인·권한 없음 화면
  audience.js              어느 신분의 주소로 열었는지(AUDIENCE), 나눠 줄 주소, 이 주소에서 쓸 역할(roleFor)
  settings.js              설정(학급 이름·학년도, 학생 명단 `#/roster` 여는 곳) + 명단 CSV 내려받기
  auth.js                  로그인 3종, 역할(claim) 읽기
  router.js                탭 → 기능 화면 전환
  sidebar.js               왼쪽 접이식 메뉴 (교사는 매일·평가·관리 세 묶음, ☰로 열고 닫기, 상태는 이 기기에 기억, 학생은 공개된 '링크'만 실시간 표시)
  parent.js                학부모 화면 #/parent(+#/parent/guide): 번호만, 공개된 성취 수준 + 학부모 공개 학습지 결과 (5단계)
  lock.js                  교사 화면 잠금: 정한 시간 무입력 시 자동 잠금, 사이드바 🔒, PIN(해시만 lockPrefs)으로 해제, 열린 대화창 위까지 덮는 <dialog>, 잠김 상태는 이 기기에 기억 (STAGE7.md)
  gcal.js                  구글 캘린더 → events 한 방향 가져오기(calendar.readonly, 버튼 눌러서), 가져올 캘린더 설정 (STAGE7.md)
  notices.js               공지사항(교사): 목록·쓰기(파일·제출 서식·AI 서식 찾기)·읽음/제출/서명 현황·알림 보내기·CSV (STAGE8.md)
  noticemodel.js           공지 계산(대상·현황·검사·CSV) 순수 함수
  noticeparent.js          학부모 공지 목록·보기·제출·손글씨 서명
  formscan.js              가정통신문 → 제출란 초안(Gemini, 끝 쪽부터 최대 3쪽)
  push.js                  푸시 알림 켜기·끄기(학부모 → /api/push-register, 교사 → /api/teacher-push, FCM 토큰), 주 1회 토큰 갱신, 테스트 알림(/api/push-test, STAGE11.md)
  pushhelp.js              알림이 막혔을 때 브라우저별 허용 방법·설정 주소 (STAGE10.md)
  install.js               휴대폰 홈 화면 설치 안내·설치 버튼(PWA, manifest.webmanifest·icons/) (STAGE11.md)
  termend.js               학기 말 정리(③ 새 학년 초기화 → /api/term-reset, STAGE9.md) · #/term-end: 백업 CSV 3종, 학부모 코드 재발급·폐기, 학습지 마감, 학생 비활성 (STAGE6.md)
  restorepage.js           백업 파일로 복원 #/restore + 복원용 전체 백업(JSON) 받기(fullBackupFlow). 모델 backupmodel.js, 서버 /api/backup·/api/restore (STAGE27.md)
  student.js               학생 첫 화면 #/me: 번호, 공개한 링크 (3단계)
  accounts.js              학생 계정: 발급·재설정 호출, 비밀번호 카드(한 번만 표시·인쇄), 번호→내부 이메일
  home.js                  메인 화면: 바로가기 앱 격자 + 월 달력(compact) + 알림 (교사)
  setupguide.js            홈의 첫날 안내(명단 → 학생 계정 → 학부모 코드, 셋을 마치면 사라짐)
  tabguide.js              선생님 탭의 첫 사용 안내 글과 "사용법" 단추(crumbs.js가 제목 아래에 붙임, 닫은 탭은 이 기기에만 기억)
  shortcuts.js             홈 바로가기 목록·저장(userPrefs.shortcuts)·설정 편집 카드
  schedulepage.js          일정 탭(#/schedule, 전체 일정 기능)
  weektodo.js              홈 '이번 주·다음 주 할 일'(2주치 일정 완료 체크 + 개인 할 일, 넓으면 오른쪽 칸에 2주 합쳐서·좁으면 달력 위에 주별 요약 2칸)
  classschedule.js         학생·학부모용 '학급 일정'(sharedEvents 읽기 전용)
  schedule.js              일정: 월 달력(홈은 compact), 날짜 두 번 누르기로 추가 (events, 교사)
  holidays.js              한국 공휴일 계산(인터넷 호출 없음): 양력 공휴일 + 음력 명절 표(LUNAR, 2025~2034) + 대체공휴일 규칙. 2035년부터는 LUNAR에 한 줄씩 추가, 임시공휴일·선거일은 EXTRA·ELECTIONS에 추가
  launcher.js              키트 모음 화면 (아이콘 격자, 교사)
  favorites.js             키트 즐겨찾기(키트 모음 편집) 순서 저장 (userPrefs.favorites)
  linkstab.js              링크 탭 #/links: 링크 모음 화면, 처음 열 때 예전 탭 링크 합치기, 학생 공개 스위치
  registry.js              기능 목록 (기능 추가 시 여기 한 줄)
  roster.js                학생 명단 (성별, 삭제, 전체 새로 발급, CSV 올리기·내려받기)
  drive.js                 Google Drive 업로드·공유·휴지통 (GIS 토큰, drive.file)
  hwp2pdf.js               HWP·HWPX → PDF (브라우저, @rhwp/core + jsPDF, CDN)
  grading.js               채점 계산: 객관식·단답형·선 잇기 자동, 서술형·피드백 유지, 펜 단답형(읽은 답), 총점·상태 (순수 함수)
  aigrade.js               AI 채점 제안·펜 판독 호출 (가리기 → 묶기 → /api/ai-grade → aiSuggestions 저장), 판독 일치율 (4단계)
  levels.js                성취기준별 점수·수준 계산(저장하지 않고 매번 계산), 수준 단계 프리셋, 요약 CSV (4단계)
  criteria.js              성취기준 관리 화면 #/criteria (교사, 4단계)
  critimport.js            교육과정 파일(PDF·hwp·hwpx·txt·csv) → 성취기준 자동 정리. 브라우저 안에서만 읽음, 저장 구조 변경 없음
  summary.js               성취 수준 화면 #/summary (교사) + 학생 #/me 수준 카드 (4단계)
  pen.js                   펜 입력판·획 저장(base36)·PNG 변환 (4단계)
  answerkey.js             정답지 파일(PDF·이미지·HWP) → 쪽 이미지 → AI 분석 → 적용 계획 (4단계, pdf.js CDN)
  backup.js                CSV 내보내기
  errors.js                오류 표시 + "오류 복사" 버튼
  ask.js                   앱 안 확인 창·입력 창 ask()·askText() (브라우저 confirm·prompt 대신)
  dirty.js                 저장하지 않은 내용이 있으면 메뉴·경로·앱 이름을 눌러 나갈 때 묻기
  refresh.js               학생·학부모가 켜 둔 화면으로 돌아왔을 때 새 소식 한 번 읽기(실시간 구독 아님, 최소 2분 간격)
  netbar.js                인터넷이 끊기면 화면 아래에 알림
  offline.js               인터넷 없이 되는 키트의 파일 목록·저장·교사 표시(번호만). 저장본은 맨 위 폴더의 kit-sw.js(범위 /k.html)가 내준다. STAGE22.md
  ui.js                    공통 UI(토스트, 모달)
  pdfview.js               학생 자료 PDF 한 쪽씩 보기(pdf.js, Drive 공개 파일을 웹 키로 받음, 못 받으면 미리보기 틀)
features/                  기능 하나 = 파일 하나 (또는 폴더 하나)
  kits/timer.js  kits/draw.js   키트 (교사 전용 간단한 도구)
  kits/prize.js  prize.css      경품뽑기 (23단계, STAGE23.md): 수량·확률·되돌리기 순수 함수 + 화면. 자료는 이 기기 localStorage에만
  worksheet/               학습지 (3-2): model.js(문항·검사·마감 계산), data.js(Firestore), list.js(목록),
                           edit.js(편집·자료 올리기·정답지로 채우기), solve.js(학생 풀기: 쪽별 자료+답안 창·임시저장·제출·펜), results.js(채점·돌려주기·CSV·AI 제안·펜 확인),
                           match.js(선 잇기 위젯, 4단계)
  curriculum*.js (core/)   교육과정 파일 → 학사일정 (16단계, STAGE16.md): curriculum.js(쪽 찾기·달력 표 풀기·미리보기 계산), curriculumread.js(HWP·HWPX·PDF 글 읽기), curriculumui.js(가져오기 창)
  attendance/              출결 기록·통계 (13단계, STAGE13.md): model.js(입력 검사·수업일·통계·경고·CSV 순수 함수), data.js, day.js(#/attendance, 날짜별 입력), stats.js(#/attendance/stats), settingsui.js
  survey/                  교우 관계 조사 (12단계, STAGE12.md): signals.js(신호 판별·위험어 사전, 화면·서버 함수 공용), model.js(문항 문구·관계 통계·무리·변화·자리 제안), graph.js(관계도 좌표),
                           data.js, list.js(회차 #/survey), answer.js(학생 #/story), view.js(분석 #/survey/{rid}), care.js(살펴볼 학생, PIN 매번), banner.js(배지·배너), settingsui.js, seatlink.js
  notes/                   학생 관찰 누가기록 (14단계, STAGE14.md): keywords.js(영역별 키워드), model.js(영역·필터·기록 적은 학생·초안 모으기), data.js, quick.js(#/notes), phone.js(#/notes/q 휴대폰), line.js(#/notes/{sid} 타임라인·초안, PIN), mini.js(입력 창·다른 화면용), settingsui.js
styles/
netlify/functions/
  config.js                공개 설정 반환 (환경변수 → JSON)
  material.js              학습지 자료 PDF 전달(학생 자료 보기용, 로그인·학습지 확인)
  bootstrap-teacher.js     TEACHER_EMAIL과 일치하면 교사 권한 부여
  survey-submit.js         교우 관계 조사 응답 검증·저장·🔴 신호 판별·교사 푸시 (학생만, 12단계)
  teacher-push.js          교사 휴대폰 알림 기기 등록·해제 (교사, 12단계)
  students-admin.js        학생 계정 발급·비밀번호 재설정·막기·되살리기 (교사, 가로챈 같은 이메일 계정은 지움)
  neis.js                  급식(학급 공용 저장본 mealCache, 하루 한 번 나이스에서 받음)·학교 검색(교사만). STAGE25.md
  link-preview.js          링크 제목·대표 이미지(og:image) 찾기 (교사, 링크 추가 때 1번, 내부 주소 거부)
  parent-code.js           학부모 코드 발급·재발급·만료 (교사)
  parent-login.js          코드 확인 → 학부모 로그인 토큰 발급
  ai-grade.js              AI 호출 한 곳: 서술형 채점 제안(grade)·펜 글씨 읽기(read)·정답지 분석(key) (교사, 월 한도, 허용 필드 외 400)
  _lib/gemini.js           Gemini REST 호출 (모델 GEMINI_MODEL, 기본 gemini-3.5-flash-lite, 8초 제한, 로그엔 상태 코드만)
  _lib/verify.js           ID 토큰 검증 + 역할 확인 공통 (firebase-admin 13.x)
  _lib/http.js             JSON 응답 도우미 (firebase-admin 안 씀, config가 사용)
tests/                     개발용(배포 안 됨). 실행법은 tests/README.md
  rules.test.mjs           보안 규칙 테스트 (Firestore 에뮬레이터)
  unit.test.mjs            계산 함수 테스트 (즐겨찾기 순서, 제비뽑기, 타이머, CSV, 오류 가리기, 명단)
  ui.test.mjs              화면 테스트 (Playwright + Auth·Firestore 에뮬레이터)
  dev-server.mjs           로컬 화면 서버 (/api/*는 실제 함수 코드)
  grading.test.mjs         채점 계산 테스트 (3단계, 4단계 소문항·선 잇기·펜 추가)
  ai.test.mjs              AI 채점·수준·펜·정답지 계산 테스트 (4단계)
```

## 4. 기능 모듈 규칙

모든 기능은 아래 형태를 지킨다. 새 기능 = 파일 추가 + `core/registry.js`에 한 줄.

```js
// features/kits/timer.js
export default {
  id: 'timer',                    // 영문 소문자, 고유
  name: '타이머',
  icon: '⏱️',
  roles: ['teacher'],             // 볼 수 있는 역할 (키트는 항상 ['teacher'])
  kind: 'kit',                    // 키트 모음에 아이콘으로 표시되는 교사용 간단한 도구
  mount(el, ctx) {                // el: 그릴 영역, ctx: 아래 참고
    // ...화면 그리기
    return () => { /* 정리(타이머 해제 등) */ };
  },
};
```

`ctx` = `{ user, role, sid, db, F, data, roster, drive, toast, reportError }` (큰 기능은 `tab: { id, name }`, `editable`이 더해진다)
- `F`: Firestore 함수 모음(`F.doc`, `F.getDocs` …). 기능 파일은 CDN을 직접 import하지 않고 이것을 쓴다(테스트에서 불러올 수 있게).
- `data`: 이 기능 전용 저장소만 다루는 도우미(`data.doc(...)`, `data.collection(...)`). 키트는 `kits/{id}/...`, 링크 탭은 `features/links/tabs/links`(경로의 `tabs`는 예전 이름). 기능끼리 데이터를 섞지 않는다. 그 밖의 기능 데이터는 `features/{id}/shared/...`.
- `roster`: 교사일 때만 학생 명단 제공.
- 다른 기능 파일을 import하지 않는다. 공통 코드는 `core/`로(예: `core/ui.js`의 `h()`).
- 계산 부분(뽑기, 시간 계산 등)은 화면과 분리된 함수로 `export`하고 `tests/unit.test.mjs`에서 시험한다.
- **학생이 쓰기를 해야 하는 기능**은 `firestore.rules`에 규칙을 추가하고 `tests/rules.test.mjs`에 테스트를 함께 추가한다.

## 4-0. 링크 탭 (예전 '탭 만들기·관리'는 없앰)

- 링크 모음은 `#/links` 하나뿐이다(`core/linkstab.js` + `features/pages/links.js`). 교사: 추가·고치기·삭제·보기 방식(제목만/썸네일)·순서(번호를 끌기나 ▲▼)·숨기기("보임/숨김"). 숨긴 링크는 교사 화면에 흐리게, 학생 화면에는 안 나온다.
- 저장: 링크 목록은 `features/links/tabs/links`, 학생 공개 여부는 `tabs/links` 문서의 `roles`(교사가 "학생에게 보이기"로 켠다). 규칙(`firestore.rules`)은 그대로다.
- 옮겨 오기: 교사가 `#/links`를 처음 열 때(`tabs/links`가 없을 때) 예전 탭들의 링크를 탭 순서대로 하나로 합쳐 복사한다(같은 주소는 한 번). 예전 `tabs/{id}`·`features/links/tabs/{id}` 문서는 지우지 않고 화면에서만 안 보인다.
- 예전 주소 `#/tabs`·`#/tab/{id}`는 `#/links`로 보낸다.

## 4-1. 키트와 즐겨찾기 (교사 전용)

**키트**: 타이머·제비뽑기처럼 수업 중 교사가 바로 꺼내 쓰는 간단한 도구. `kind: 'kit'`인 기능 모듈이다.
- **교사만 사용한다.** 학생·학부모 화면에는 키트 모음, 즐겨찾기, 키트 실행 경로가 없다. 키트 모듈은 `roles: ['teacher']`로 고정한다.
- 키트 데이터(예: 제비뽑기 기록)는 `kits/{kitId}/...`에 저장하고 교사만 읽고 쓴다. 학생 번호가 들어갈 수 있으므로 학생에게 열지 않는다.

**키트 모음 화면** (`core/launcher.js`)
- 모든 키트를 휴대폰 홈 화면처럼 아이콘+이름 격자로 보여준다.
- **키트를 누르면(어느 화면에서든) 화면 1/4 크기(가로·세로 절반) 새 창으로 연다.** 창 이름이 키트마다 정해져(`kitwin-{id}`) 같은 키트는 기존 창을 다시 쓰고, 키트 순서대로 네 귀퉁이에 배치해 대시보드처럼 나란히 띄운다. "창 닫기"로 그 창만 닫는다. 팝업이 막히면 안내 후 같은 탭에서 전체 화면으로 연다(`core/launcher.js` `installKitLinkHandler`).
- 검색창 하나(키트 이름으로 거르기). 키트가 20개를 넘으면 `category`(수업·학급운영·놀이 등)로 묶는다.
- 각 아이콘에 ☆ 버튼: 누르면 즐겨찾기에 추가·해제.

**키트 실행 화면 주소** `#/kit/{kitId}`. 화면 주소는 해시로 나눈다: `#/login`, `#/no-access`, `#/home`, `#/kits`, `#/kit/{id}`, `#/roster`, `#/settings` (`core/router.js`, 교사가 아니면 `#/no-access`).

**메인 화면 즐겨찾기 줄** (`core/home.js`, `core/favorites.js`)
- 교사가 로그인하면 메인 화면 맨 위에 즐겨찾기한 키트가 큰 아이콘으로 나열된다. 그 아래에 일정과 바로가기(키트 모음·링크 등)가 있다. 왼쪽 메뉴에는 키트 항목이 없고 키트는 '키트 모음'에서만 연다.
- "편집"을 누르면 편집 모드: 아이콘을 끌어서 순서 변경(마우스·터치 모두, Pointer Events), 아이콘마다 ◀ ▶ 버튼(끌기가 어려운 기기용), ✕로 해제. "완료"를 누르면 저장.
- 즐겨찾기 최대 24개. 처음에는 비어 있고 "키트 모음에서 ☆로 추가하세요" 안내를 보여준다.
- 저장된 목록에 지금은 없는 키트 ID가 있으면 화면에서 건너뛴다(데이터는 그대로 둠).
- 빠른 표시를 위해 브라우저(localStorage)에도 사본을 두고, Firestore 값이 오면 그것으로 맞춘다.

**저장 위치: 교사 계정 문서 `userPrefs/{교사 uid}`**
- 교사 계정에 저장하므로 교실 PC, 노트북, 태블릿 어디서 로그인해도 같은 배치가 보인다.
- 교사 본인만 읽고 쓴다. 필드를 `favorites`, `updatedAt`으로 제한하고 개수 상한(24)을 규칙에서 검사한다.

## 5. 교사별 설정 방식 (권장: Netlify 환경변수)

코드는 모두 같고, 교사마다 다른 값은 Netlify 환경변수에만 넣는다. 화면은 시작할 때 `/api/config`에서 공개 설정을 받는다. 그래서 교사가 코드를 고칠 일이 없다.

설정 화면에 입력하는 방식은 쓰지 않는다. 학생·학부모 기기마다 설정을 다시 넣어야 하고, 서버 함수가 쓸 비밀 키는 어차피 환경변수에 둬야 하기 때문이다.

| 환경변수 | 공개 여부 | 내용 |
|---|---|---|
| `FIREBASE_WEB_CONFIG` | 공개(화면에 전달) | Firebase 웹 앱 설정 JSON |
| `GOOGLE_OAUTH_CLIENT_ID` | 공개 | Drive 업로드용 OAuth 클라이언트 ID |
| `TEACHER_EMAIL` | 비밀 | 교사 Google 계정 이메일 |
| `FIREBASE_SERVICE_ACCOUNT` | **비밀** | 서비스 계정 키 JSON (계정 발급·토큰 발급용) |
| `GEMINI_API_KEY` | **비밀** | 교사 본인 Gemini API 키 |
| `GEMINI_MODEL` | 비밀 | 기본 `gemini-2.5-flash-lite` |
| `AI_MONTHLY_LIMIT` | 비밀 | 월 AI 호출 상한 (기본 300) |

**교사 1명이 처음 설치하는 순서** (1단계에서 클릭 순서 안내서 제공)
1. GitHub 가입 → 앱 저장소를 자기 계정으로 복사(템플릿 사용)
2. Firebase 프로젝트 생성 → Auth에서 Google·이메일/비밀번호 사용 설정 → Firestore 생성 → `firestore.rules` 붙여넣기 → 웹 앱 등록(설정 JSON) → 서비스 계정 키 발급
3. 같은 Google Cloud 프로젝트에서 Drive API 사용 설정 → OAuth 동의 화면(본인을 테스트 사용자로 추가) → OAuth 클라이언트 ID에 Netlify 주소 등록
4. Google AI Studio에서 Gemini API 키 발급
5. Netlify에서 GitHub 저장소 연결 → 위 환경변수 입력 → 배포
6. Firebase Auth 승인된 도메인에 Netlify 주소 추가
7. 사이트 접속 → Google 로그인 → 자동으로 교사 권한 부여(`bootstrap-teacher`)

> Netlify Drop(폴더 끌어다 놓기)은 서버 함수 지원이 확인되지 않아 GitHub 연결 배포를 기본으로 한다.

## 6. 로그인과 역할

역할은 Firebase Auth **custom claims**에 저장하며 서버 함수만 넣을 수 있다. 화면 코드나 사용자가 바꿀 수 없다.

| 사용자 | 로그인 방법 | Auth uid | claims |
|---|---|---|---|
| 교사 | Google 로그인 | Google uid | `role: 'teacher'` (`TEACHER_EMAIL`·이메일 인증 일치 시) |
| 학생 | 번호+비밀번호 (내부적으로 `s01@class.local` 형식 이메일) | `s01` | `role: 'student', sid: 's01'` |
| 학부모 | 학생별 코드 입력(로그인 화면의 "학부모") → `parent-login`이 커스텀 토큰 발급 | `p_s01` | `role: 'parent', sid: 's01', pv: 코드버전` |

- 학생 계정은 `students-admin` 함수로 발급(3단계): 명단의 활성 학생 중 계정 없는 학생을 일괄 발급, 비밀번호는 학생마다 무작위 숫자 6자리. 비밀번호는 교사만 읽는 `studentSecrets/{sid}`에 보관하고(쓰기는 서버 함수만), 명단의 "👁 비밀번호 보기"로 다시 보고 카드로 인쇄한다(2026-12-11 교사 요청). 학생은 비밀번호를 바꾸지 못하고 교사가 재설정한다. 명단에서 비활성 → 계정도 막힘.
- 학생 로그인은 브라우저(탭)를 닫으면 풀린다(`browserSessionPersistence`). 교사는 유지.
- 학생 화면: `#/me`(내 화면), `#/links`(공개했을 때만, 보기만·숨긴 링크 제외). 교사 주소를 넣으면 `#/me`로 보낸다. 교사가 링크 탭의 "학생에게 보이기"로 공개한다(`tabs/links`의 `roles`).
- 학부모 코드(5단계): 헷갈리는 글자(0/O/1/I)를 뺀 영문·숫자 10자리. 로그인 확인용 해시는 `parentCodes`, 원문은 교사만 읽는 `parentSecrets/{sid}`(인쇄 카드를 다시 뽑으려고, 학생 비밀번호와 같은 방식)에 둔다. 재발급·폐기·만료되면 `parentAccess/{sid}.v`가 바뀌어 이미 로그인한 학부모도 규칙에서 바로 막힌다. 유효기간은 설정의 `parentExpiry`(없으면 다음 2월 말). 한 학생에 보호자 2명까지 코드를 따로 발급한다(보호자 2는 `{sid}_2`, 토큰에 `g:2`·관계 `rel`, [STAGE10.md](STAGE10.md)). 학부모는 브라우저를 닫아도 로그인이 유지된다. 실패 횟수 제한은 두지 않는다(약 50비트). 화면 `#/parent`: 번호만 표시, 공개된 성취 수준 + `parentVisible` 학습지의 돌려받은 결과(점수·문항별 피드백). 설계·결정: [STAGE5.md](STAGE5.md).
- 신분별 주소(`core/audience.js`, 각 html의 `app-audience`): 선생님 `/`(Google 로그인만), 학생 `/student`(번호·비밀번호만), 학부모 `/parent`(학부모 코드만). 로그인 창에는 그 신분의 로그인만 있고, 다른 신분으로 로그인된 기기에서는 화면이 열리지 않고 자기 앱 주소 안내(`#family-only`)만 나온다. 옛 공용 주소 `/class`는 없앴다(파일·주소 삭제). 전에 `/`로 설치한 학생·학부모 앱은 열면 안내가 나온다. 화면을 나눈 것일 뿐이고 자료 보호는 여전히 `firestore.rules`가 한다.
- 역할 없는 Google 계정으로 로그인하면 아무것도 보이지 않는다(규칙에서 전부 거부).

## 7. 데이터 모델 (Firestore)

> `parentSeen/{sid}`(보호자 2는 `{sid}_2`): 학부모 앱 새 소식(N)의 "마지막으로 본 시각" `{ sid, seen:{diary,reports,ws,term}, updatedAt }`. 본인 문서만 읽고 쓴다(공지는 기존 `noticeReads`).
> `studentSeen/{sid}`: 학생 앱 새 소식(N)의 "마지막으로 본 시각" `{ sid, seen:{diary,ws,exam,story}, updatedAt }`. 본인(학생) 문서만 읽고 쓴다.

| 컬렉션/문서 | 주요 필드 | 쓰는 쪽 |
|---|---|---|
| `settings/app` | `className, grade`(3~6, 선택)`, classNo`(선택)`, textbooks`({과목: {publisher, key}}, 우리 반 교과서, 선택)`, year, aiMonthlyLimit, parentExpiry`('YYYY-MM-DD', 선택)`, gcalCalendars`([{id,name}], 가져올 구글 캘린더, 비우면 기본 캘린더) | 교사 |
| `lockPrefs/{교사 uid}` | `pinHash`(uid를 섞은 SHA-256, 원문 없음), `minutes`(0=자동 잠금 끔, 기본 10), `updatedAt` | 교사 본인 |
| `userPrefs/{교사 uid}` | `favorites: [kitId]`(순서대로, 최대 24), `updatedAt` | 교사 본인 |
| `kits/{kitId}/...` | 키트별 자유 (예: 제비뽑기 기록) | 교사 |
| `pollSessions/{wid}`(+`members`·`votes`), `pollCodes/{코드}` | 빠른 투표(STAGE30). 질문·보기·상태, 참여자 uid별 표 1개(`votes/{uid}` `{choice, at}`). 코드·참여 기록은 서버 함수(`/api/poll-*`)만 | 교사(status만)·참여자(표 만들기만)·서버 함수 |
| `tabs/{tabId}` | `name`(1~20자), `icon`, `order`, `features: [featureId]`(키트·큰 기능, 화면 순서, 최대 24), `roles: ['teacher']` 또는 `['teacher','student']`, `updatedAt` | 교사 |
| `events/{자동 ID}` | 메인 일정. `date`('YYYY-MM-DD'), `time`(자유 입력 0~20자, 예: 14:00·3교시), `title`(1~40자), `type`(수업·회의·행사·평가·상담·출장·연수·기타·휴업 — 휴업은 출결 수업일수에서 제외, 13단계), `gcalId`·`gcalCal`(구글 캘린더에서 가져온 일정만, 문서 ID `gc_{캘린더키}_{구글 일정 ID}`. 구글 할 일은 `gcalId`가 `t_`로 시작하고 `gcalList`=할 일 목록 ID, `done`은 구글 기준으로 맞추며 앱에서 바꾼 완료를 구글에 못 보냈으면 `gcalDonePending`=true), `src`('curriculum')·`batch`('cur-시각', 교육과정 파일에서 가져온 일정만, 16단계 [STAGE16.md](STAGE16.md)), `done`(완료 표시, 홈 '이번 주 할 일'·달력에서 켬. 구글 일정 가져오기는 merge로 덮어쓰지 않음, 구글 할 일은 구글 기준), `shared`(true면 학생·학부모에게 공개, 기본 꺼짐), `updatedAt`. 달력 칸 범위로 `where('date','>=')·('<=')` 조회 | 교사 |
| `sharedEvents/{원본 events ID}` | 공개한 일정의 복사본. `date`·`time`·`title`·`type`·`updatedAt`만(완료 표시 `done` 없음). 교사가 일정을 저장·삭제할 때 `core/schedule.js`의 `syncShared`가 만들고 지움(구글·교육과정 가져오기도 같이). 달력 칸 범위 조회 | 교사 쓰기, 학생·학부모 읽기 |
| `weekTodos/{자동 ID}` | 홈 '이번 주 할 일'의 날짜 없는 개인 할 일. `title`(1~40자), `week`(그 주 일요일 'YYYY-MM-DD', 이번 주·다음 주 두 값으로 조회), `done`, `createdAt`. 학생·학부모에게 안 보임 | 교사 |
| `students/{sid}` | `number, gender, active` (옛 `nickname` 필드는 2026-12 별칭 삭제 때 명단 화면이 자동으로 지움) | 교사(함수) |
| `studentSecrets/{sid}` | `password`(숫자 6자리), `updatedAt` | 서버 함수만 (교사 읽기) |
| `parentCodes/{codeHash}` | `sid, expiresAt, revoked, createdAt` | 서버 함수만 |
| `parentAccess/{sid}`, `parentAccess/{sid}_2` | `v`(코드 버전), `expiresAt` (보호자 1·2, STAGE10.md) | 서버 함수만 (교사 읽기) |
| `parentSecrets/{sid}` | `code`(10자), `updatedAt` | 서버 함수만 (교사 읽기) |
| `surveyRounds/{rid}` | 교우 관계 조사 회차(12단계, [STAGE12.md](STAGE12.md)). `title, band(low/mid/high/sec), qv, status(open/closed), candidates[{sid,number}], pickMax, dueAt, consent, openedAt, closedAt` | 교사 (학생은 열린 회차만 읽기) |
| `surveyPeers/{rid}_{sid}`, `surveyCare/{rid}_{sid}` | 친구 선택(`picks{p1,p2,p3}`)·소속감(`belong`) / 마음 체크(`self{s1~s4}`)·`talk`·`msg`. 건너뜀은 null | 서버 함수(survey-submit)만 (교사 읽기, 글만 지우기·삭제) |
| `surveyFlags/{rid}_{sid}` | 제출 때 판별한 신호 `level(red/orange/null), reasons[], ack`. 교사가 `ack`만 바꿈 | 서버 함수 (교사 확인함) |
| `surveyFollow/{sid}` | 교사 확인 기록 `status, note(200자)` | 교사 |
| `notes/{id}` | 관찰 누가기록(14단계, [STAGE14.md](STAGE14.md)). `sid, date, area, text(1~300자), star, src(worksheet/seat, 선택), createdAt, updatedAt`. 영역 이름·키워드·PIN·기준 일수는 `settings/app.notes` | 교사만 (학생·학부모 ✕, 서버 함수 없음) |
| `attendance/{YYYY-MM-DD}_{sid}` | 출결 예외 기록(13단계, [STAGE13.md](STAGE13.md)). `date, sid, items[{kind(absent/late/early/part), reason(sick/unexcused/other/approved), periods[1~8], memo(50자)}]`(1~2건), `updatedAt`. 출석은 문서 없음 | 교사만(학생·학부모 ✕) |
| `budgetItems/{b001…}`, `budgetUses/{자동 ID}`, `budgetMeta/current` | 예산 관리(24단계, [STAGE24.md](STAGE24.md)). 항목: `year, order, key, path[], project, name, category, basis, amount, fileUsed, updatedAt`(원 단위 정수) / 입력 내역: `iid, key, date, amount, note(40자), applied, createdAt, updatedAt` / 파일 정보: `fileName, year, itemCount, budget, fileUsed, uploadedAt`. 잔액은 저장하지 않고 계산 | 교사만 (학생·학부모 ✕) |
| `attendanceDays/{YYYY-MM-DD}` | `date, confirmedAt`(확정 시각|null), `extra`(주말·휴일 수업일 표시), `updatedAt` | 교사만 |
| `settings/app.attendance` | `periods, terms[{start,end}]×2, streak, unexcused, total, totalCaution, late, lateToAbsent` | 교사 |
| `teacherPushTokens/{해시}` | 교사 휴대폰 알림 주소(🔴 신호용) | 서버 함수만 |
| `worksheets/{wid}` | `title`(1~60자), `intro`(~1000자), `published, closed, parentVisible`(학부모에게도 보이기, 기본 false)`, dueAt`(null 또는 시각), `questions[{id,type(choice/short/essay/match/group),prompt,choices,points,cid?,pen?,sub?,left?,right?,note?,model?}]`(최대 50), `files[{driveId,name,kind,from}]`(최대 5), `createdAt, updatedAt`. `group`(큰 문항)은 지문만 있고 배점 없음, 뒤따르는 `sub:true` 문항이 소문항(번호 1-(1)). `cid`=성취기준. `pen`=단답형 펜 허용(서술형은 기본 허용) | 교사 |
| `answerKeys/{wid}` | `{qid: {answer, alternatives}}` (객관식 answer=보기 번호, 단답형 alternatives=허용 답, 선 잇기 answer=`['0:2','1:0']` 문자열 배열. Firestore가 배열 안 배열을 못 담아 'l:r' 문자열로 저장) | 교사 |
| `submissions/{wid}_{sid}` | `wid, sid, answers{qid: 값}, status(draft/submitted/locked), updatedAt`. 펜 답은 `{pen,w,h}`(획 문자열, 문항당 최대 150,000자), 선 잇기 답은 'l:r' 문자열 배열 | 학생(본인) / 교사 |
| `results/{wid}_{sid}` | `wid, sid, score, perQuestion{qid:{score,max,feedback,ai,manual,penText?,penOk?}}, released`. 성취기준별 점수(perCriterion)는 저장하지 않고 `core/levels.js`가 문항의 `cid`로 매번 계산 | 교사 |
| `summaries/{sid}` | `items{cid:{level,code,text,manual}}`(공개 시점 스냅샷), `comment, released, updatedAt` | 교사 |
| `criteria/{cid}` | 성취기준. `subject`(~10자), `code`(~20자), `text`(1~200자), `curriculum`('2022', 18단계), `origin`(선택, 'shared'=공용 목록에서 받아 내가 안 고친 것. 28단계), `updatedAt`. 문구는 교사가 고시 원문을 붙여넣거나 CSV로 가져온다(사이드바 "성취기준" 탭 `#/criteria`). 교육과정 PDF·한글 파일을 올리면 브라우저 안에서 읽어 코드가 붙은 성취기준을 찾아 미리보기로 보여 준다(서버로 보내지 않음) | 교사 |
| `mealCache/{window 또는 m_학교_달}` | 급식 공용 저장본(25단계). 서버 함수만 읽고 쓴다(규칙에 없어 화면은 접근 불가) | 서버 |
| `misconceptions/{mid}` | 오개념 사전(18단계, [STAGE18.md](STAGE18.md)). `code, ccode, subject, unit, lesson(단원·차시, ≤160자), name, desc, typical, remedy, basis(teacher/ai), verified` | 교사 |
| `items/{iid}` | 단원평가 문항 은행. 메타데이터(지문·자료 `passage, passageTitle, pgroup`, SVG 그림 `figure, passageFigure` 포함) + `choices[{text, verdict, score, mid, fb, note}]`(루브릭) + `status(draft/approved/archived), version, use`, `prev`(문항 수정본을 적용할 때 바로 전 내용 1개를 담은 map, 되돌리기용) | 교사 |
| `exams/{eid}` | 단원평가. `title, items[{id,prompt,choices,points,passage?,passageTitle?,pgroup?,passageFigure?,figure?,choiceFigs?}]`(판정 없는 학생용 사본)`, limitMin, startAt, endAt, published, closed, released, levels, minPerCriterion, aud`(응시 대상: `['all']` 또는 학생 번호 목록) | 교사 (학생은 공개됐고 대상인 것만 읽기) |
| `examKeys/{eid}` | 공개 시점 정답·루브릭·성취기준·오개념 사본. 수준별 시험이면 `tier, from, fromTitle`, 원래 시험이면 `tierExams{tier: eid}` | 교사 |
| `examAttempts/{eid}_{sid}` | `answers{iid:선택지}, log{iid:{ms,ch}}, status(draft/submitted), startedAt`, `redo`(선택: 교사가 마감 전에 제출한 학생에게 고른 문항만 다시 풀게 연 것 `{ids, status(open/submitted), answers, log, at, hist}`(학생마다 다른 문항, 이전에 제출한 묶음은 `hist`). 처음 답은 그대로 두고, 채점은 `effectiveAnswers`가 문항마다 높은 점수 쪽 답을 씀) | 학생(본인, 열린 시험, 제출 전. `redo`는 교사가 연 동안 `redo.answers·log·status`만) / 교사 |
| `examResults/{eid}_{sid}` | `score, max, perItem, perCriterion, check, released, crit[], view[]` | 교사 (학생은 공개된 본인 것) |
| `parentReports/{eid}_{sid}` | 보호자 안내문. `title, score{got,max,reach}, crit[{code,label,level(reach/support/focus/ref),subj,unit,got,max,conf}], good, more, tip, note, published, pubAt` (본인 점수만, 퍼센트·반 비교·순위 없음) | 교사 쓰기, 학부모는 `published` 인 자녀 것만 읽기(목록은 `sid`·`published` 조건 필수) |
| `termReports/{term}_{sid}` | 학기 안내서 교사 초안(20단계, [STAGE20.md](STAGE20.md)). `note, subs{kor/mat/soc/sci/eng:{publish,crit[],note,good,more,tip}}, top, pubVer` | 교사만 |
| `termReportsPub/{term}_{sid}` | 학기 안내서 공개본(최신 1개). `pubVer, pubAt, subsPubAt, summaryCard, subs{…,timeline[]}, top, note, published` (점수·퍼센트 없음, `pubVer` 감소 불가) | 교사 쓰기, 학부모는 `published` 인 자녀 것만 읽기(목록은 `sid`·`published` 조건 필수) |
| `aiSuggestions/{wid}_{qid}` | AI 채점 제안 `{sid:{score,reason,feedback,hash}}`, 펜 판독 `reads{sid:{text,confidence,hash,ok?}}`. 답이 바뀌면 hash가 달라져 다시 제안 | 교사 |
| `features/{featureId}/tabs/{tabId}` | 큰 기능의 데이터. 지금은 링크 탭 하나(`features/links/tabs/links`)만 쓴다: `items: [{title, url, image, hidden}]`(최대 100, http/https만, `hidden: true`는 숨김), `view: 'title'|'thumb'`(보기 방식) | 교사 |
| `features/{featureId}/shared/...` | 탭과 상관없는 기능 데이터 | 교사 (예외는 규칙 추가) |
| `privacy/notice` | 처리방침에 들어갈 설치자 정보(26단계, [STAGE26.md](STAGE26.md)). `school, teacher, officer, contact, retention, region, aiOn, aiPaid, updatedAt` | 교사 쓰기, 교사·학생·학부모 읽기 |
| `consents/{sid}`, `consents/{sid}_2` | 보호자 개인정보 동의 기록 `{sid, g, v(문구 버전), agreed, at}`. 이름·서명 없음. 새 학년 초기화 때 삭제 | 보호자 본인 쓰기, 교사 읽기·삭제 |
| `gate/students` | `open`(false면 학생·학부모 접속 전부 막힘), `updatedAt`. 문서 없으면 열림. `students/{sid}.active == false`인 학생도 규칙이 즉시 막음 | 교사 쓰기, 로그인한 누구나 읽기 |
| `aiUsage/{yyyy-mm}` | `calls, inputTokens, outputTokens` | 서버 함수만 |

설계 이유
- **정답 분리**: 학습지 문서에는 정답이 없고 `answerKeys`는 교사만 읽는다. 학생이 개발자 도구로 봐도 정답이 노출되지 않는다.
- **채점은 교사 화면에서 실행**: 교사가 "채점"을 누르면 `core/grading.js`가 답안과 정답을 비교해 `results`를 만든다. 학생에게는 `released: true`로 돌려준 것만 보인다.
- **답안 문서 ID 고정**(`{wid}_{sid}`): 학생당 학습지 1개 답안, 중복 없음.
- 1 MiB 문서 한도: 파일은 Drive에, Firestore에는 Drive 파일 ID만 저장.

## 8. 학습지 파일 업로드 (Google Drive)

1. 교사가 업로드 버튼을 누르면 Google 권한 창(`drive.file`, 앱이 만든 파일만 접근)이 뜬다. 처음 한 번 동의하면 이후에는 1시간 단위로 조용히 갱신된다.
2. 교사 Drive에 `에듀테크 앱 학습지` 폴더를 만들고 업로드한다.
3. 파일 권한을 "링크가 있는 모든 사용자: 보기"로 설정한다. 학생은 Google 계정 없이 미리보기(`/file/d/{id}/preview`)로 본다.
4. `worksheets/{wid}.files`에 파일 ID 저장. 학습지나 파일을 지우면 Drive 파일은 휴지통으로 보낸다.
5. HWP·HWPX는 올리기 전에 브라우저에서 PDF로 바꾼다(`core/hwp2pdf.js`: jsDelivr의 `@rhwp/core` WASM으로 쪽마다 캔버스에 그리고 jsPDF로 묶음). 교사가 미리보기를 확인한 뒤 올린다.
6. 코드: `core/drive.js`(Google Identity Services 토큰, 폴더·업로드·공유·휴지통), 클라이언트 ID는 `/api/config`의 `googleClientId`(`GOOGLE_OAUTH_CLIENT_ID`).

주의: 학교 Google Workspace 계정이면 관리자가 외부 링크 공유를 막아둘 수 있다. 막혀 있으면 개인 Gmail 계정의 Drive를 쓰거나, 학생도 학교 계정으로 로그인한 상태에서 보는 방식으로 바꿔야 한다. 설치할 때 바로 확인한다(체크리스트 B-4).

## 9. 서술형 AI 채점 (Gemini)

- 모델: `GEMINI_MODEL`(기본 `gemini-3.5-flash-lite`). 함수 하나(`ai-grade`)가 세 가지 일을 한다: `grade`(서술형 답 4개씩, 펜 서술형은 이미지로), `read`(펜 단답형 이미지 10개씩 글자로 읽기, 문항 지문만 보냄), `key`(정답지 1쪽 이미지 → 문항별 정답).
- 펜 판독은 **제안**이다. 원본 이미지와 나란히 보여 주고 교사가 "확인"하거나 고친다. 자신 없는 것부터 보이고, 확인 결과로 "AI 판독 일치율"을 보여 준다. 확인 안 된 펜 답이 있으면 돌려주기 전에 경고.
- 가리기: 보내기 전에 화면에서 `sNN` 형식을 ○○로 바꾼다. 별칭 기능은 없어졌다(2026-12). 펜 이미지는 가릴 수 없다.
- 흐름: 교사가 학습지 결과 화면에서 "AI 채점 제안" → `ai-grade` 함수 → Gemini → 문항별 점수·근거·피드백 **제안** → 교사가 확인·수정 후 확정. AI 결과가 바로 학생에게 가지 않는다.
- 보내는 내용: 문항, 채점 기준(루브릭), 배점, 답안 텍스트만. **번호·sid는 보내지 않고** 함수 안에서 임시 번호(1, 2, 3…)로 바꿨다가 돌아올 때 다시 연결한다.
- 무료 구간에서는 보낸 내용이 Google 제품 개선에 쓰일 수 있다. 그래서 식별정보는 보내지 않는다. 학생에게도 답안에 이름을 쓰지 않도록 안내한다. 결제를 연결하면(유료 구간) 개선용으로 쓰이지 않는다.
- 한 번 호출에 답안 여러 개를 묶어 보내 호출 수를 줄인다(무료 구간 분당 호출 제한 대응).
- 비용 감각: 학생 30명 × 서술형 5문항 ≈ 입력 12만 + 출력 4.5만 토큰 → 유료여도 약 $0.03(수십 원).
- 한도: `aiUsage/{월}`에 호출 수를 기록하고 `AI_MONTHLY_LIMIT`를 넘으면 거부한다.
- 결정(2026-12-04): **무료 사용이 필수**이므로 Gemini 무료 구간을 기본으로 한다. Claude API는 무료 구간이 없어 넣지 않는다. 다만 AI 호출을 `ai-grade` 함수 안 한 곳에 모아 두어, 나중에 다른 서비스로 바꿀 때 이 파일만 고치면 되게 한다.
- 무료 구간은 분당·일일 호출 수 제한이 있다. 제한에 걸리면 "잠시 후 다시" 안내를 띄우고, 이미 받은 제안은 저장해 두어 다시 호출하지 않는다.

## 10. 권한 요약 (상세: `firestore.rules`)

| 데이터 | 교사 | 학생 | 학부모 |
|---|---|---|---|
| 설정 | 읽기/쓰기 | 읽기 | ✕ |
| 링크 탭(`tabs/links`)·링크 데이터 | 읽기/쓰기 | 공개(`roles`에 student)일 때만 읽기 | ✕ |
| 빠른 투표(STAGE30) | 내 투표만 읽기·마감/다시 열기·표 삭제 | ✕ (참여자는 코드로 받은 임시 토큰 `pollguest`: 열린 동안 내 표 1개 쓰기) | ✕ |
| 키트 데이터·키트 즐겨찾기·잠금 설정 | 읽기/쓰기 (즐겨찾기·잠금 설정은 본인 것) | ✕ | ✕ |
| 일정(메인 달력, `events`·`weekTodos`) | 읽기/쓰기 | ✕ | ✕ |
| 공개 일정(`sharedEvents`) | 읽기/쓰기 | 읽기 | 읽기(코드 유효할 때만) |
| 학생 명단 | 읽기/쓰기 | 본인만 읽기 | ✕ |
| 학습지(문항) | 읽기/쓰기 | 공개된 것만 읽기 | `parentVisible`인 것만 읽기(목록은 `where('parentVisible','==',true)`) |
| 정답 | 읽기/쓰기 | ✕ | ✕ |
| 답안 | 전체 | 본인 것 작성·수정(공개·마감 전·잠금 전) | ✕ |
| 채점 결과 | 전체 | 돌려받은 본인 것만 | 돌려준 자녀 것 + 그 학습지가 `parentVisible`일 때만, 문서 ID(`{wid}_{sid}`)로 하나씩 get만(목록 조회 불가) |
| 수준 요약 | 전체 | 공개된 본인 것 | 공개된 자녀 것 (코드 유효할 때만) |
| 성취기준·AI 제안 | 읽기/쓰기 | ✕ | ✕ |
| 단원평가 문항 은행·오개념 사전·정답지 | 읽기/쓰기 | ✕ | ✕ |
| 단원평가 시험 | 읽기/쓰기 | 공개됐고 응시 대상(`aud`)인 것만 읽기·응시(문제·선택지 글) | ✕ |
| 단원평가 응시 | 전체 | 본인 것 작성·수정(열린 시험, 제출 전, 시작 시각 서버 고정) | ✕ |
| 단원평가 결과 | 전체 | 공개된 본인 것만 | ✕ |
| 보호자 안내문·학기 안내서(초안) | 읽기/쓰기 | ✕ | ✕ |
| 보호자 안내문·학기 안내서(공개본) | 읽기/쓰기 | ✕ | `published`인 자녀 것만(목록은 `sid`·`published` 조건) |
| 학생 비밀번호 | 읽기 | ✕ | ✕ |
| 교우 관계 조사 응답·신호·확인 기록 | 읽기(글만 지우기·삭제·확인함) | ✕ (열린 회차의 문항·학급 목록만 읽기, 응답은 함수로만 제출) | ✕ |
| 관찰 누가기록(`notes`) | 읽기·쓰기·삭제 | ✕ | ✕ |
| 예산(`budgetItems`·`budgetUses`·`budgetMeta`) | 읽기·쓰기·삭제 | ✕ | ✕ |
| 개인정보 안내(`privacy`) | 읽기/쓰기 | 읽기 | 읽기 |
| 보호자 동의(`consents`) | 읽기·삭제 | ✕ | 본인 것 읽기·쓰기 |
| 접속 닫기(`gate`) | 쓰기 | 읽기(닫힘 안내) | 읽기. 닫히면 학생·학부모의 다른 모든 읽기·쓰기가 막힘 |
| 학부모 코드·AI 사용량 | 코드 원문(`parentSecrets`)·`parentAccess` 읽기, 해시 문서는 ✕ / 사용량 읽기 | ✕ | ✕ |

화면 코드에서 목록을 조회할 때는 규칙과 같은 조건을 넣어야 한다. 예: 학생의 학습지 목록은 `where('published','==',true)`, 답안 목록은 `where('sid','==',내 sid)`, 탭 목록은 `where('roles','array-contains','student')`. 조건이 없으면 거부된다.

## 11. 수정 작업 규칙

- 기능 수정: 이 문서 + 해당 `features/` 파일만.
- 새 키트: `features/kits/`에 `kind: 'kit'` 파일 추가 + `core/registry.js` 한 줄 → 키트 모음에 자동 표시.
- 새 화면형 기능: `features/<기능>/`에 파일 + `core/main.js`에 route 한 줄 + 왼쪽 메뉴(`core/sidebar.js`).
- 권한·데이터 구조 변경: 이 문서 7·10절 + `firestore.rules` + `tests/rules.test.mjs`를 함께 바꾸고 테스트가 통과해야 한다.
- 채점 계산 변경: `core/grading.js` + `tests/grading.test.mjs`.
