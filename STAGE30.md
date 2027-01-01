# 30단계: 빠른 투표 키트

키트 모음의 **빠른 투표**. 교사가 질문과 보기(2~4개)를 내고 투영하면, 학생이 **로그인 없이 QR 또는 6자리 코드**로 들어와 **한 번** 투표하고, 막대가 실시간으로 자란다. 워드클라우드(STAGE17)와 같은 접속 구조를 쓰되 **번호·승인 없이 익명**이다.

## 정한 것
| 항목 | 결정 |
|---|---|
| 접속 | 학생은 `/v?c=123456`(QR, 코드 입력 없이 바로 투표 화면) 또는 `/v`에서 코드 입력. 서버 함수 `/api/poll-join`이 임시 토큰(`role: pollguest`, `wid`)을 준다. Firebase 앱 이름 `poll` |
| 익명 | 이름·번호를 받지 않는다. 표 문서 id = 참여자 uid(기기에서 만든 값의 해시)라서 **같은 기기는 한 번만** 투표(규칙이 고칠 수 없게 막음). 저장소를 지운 기기가 다시 투표하는 것까지는 막지 않는다 |
| 보기 | 2~4개, 각 20자, 질문 80자. 바로 채우기: 찬성·반대 / O·X / 1~4번 |
| 결과 | 교사 화면에만 막대·표·퍼센트(합 100). **결과 가리기**를 켜면 `?`로 보이고 마감하면 자동으로 보인다. 학생은 결과를 보지 않는다 |
| 마감 | "마감"(학생은 더 못 냄) ↔ "다시 열기". 마감은 규칙이 검사(`status == 'open'`). 끝내기는 서버 함수(코드 닫고 참여 기록 삭제, 표는 남김) |
| 투영 | "크게 보기"(전체 화면) |
| 저장 | CSV(BOM·수식 문자 방지). 끝낸 투표는 "이전 투표"에서 다시 봄, 교사가 지울 수 있음(30일 뒤 새 투표를 만들 때 정리) |
| 남용 방지 | 1인 1표(규칙), 세션당 참여 200명, 코드 24시간 만료 |

## 효과음
공통 `core/sfx.js`(PR 140)를 쓴다. 표가 들어올 때 `up`(150ms 안에 여러 표가 와도 한 번), 시작·다시 열기 `question`, 마감 `reveal`(교사), 학생이 보냈을 때 `done`. 켜짐/꺼짐은 `soundButton()`이며 다른 키트와 **같은 설정**(`localStorage['kit.sfx.muted']`)이라 한 곳에서 끄면 빠른 투표도 꺼진다. 학생 화면(`/v`)도 같은 파일을 쓰되, 이 기기에 저장한 설정이 없으면 **소리 꺼짐으로 시작**한다(`createSfx({ defaultMuted: true })`, 학생이 켜면 기억). 교사 키트는 기본 켜짐.

## 데이터
- `pollCodes/{코드}` `{ wid, expiresAt }` — 서버 함수만
- `pollSessions/{wid}` `{ ownerUid, question, options[], code, status(open|closed|ended), createdAt, expiresAt }` — 교사: 내 것만 읽기, `status`(open↔closed)만 고침. 만들기·끝내기·지우기는 서버 함수 `/api/poll-session`
- `pollSessions/{wid}/members/{uid}` `{ at }` — 서버 함수만 쓰기(인원 세기용), 교사 읽기
- `pollSessions/{wid}/votes/{uid}` `{ choice(0..보기 수-1), at }` — 참여자가 열려 있는 동안 만들기만(고칠 수 없음), 자기 것만 읽기. 교사 읽기·삭제

## 파일
`features/kits/poll.js`(교사) · `features/poll/model.js`(정리·집계·CSV, 테스트 `tests/poll.test.mjs`) · `features/poll/join.js` + `v.html`(학생) · `netlify/functions/poll-session.js`·`poll-join.js` · `firestore.rules`(빠른 투표 구간, `tests/rules.test.mjs`) · `netlify.toml`(`/v` → `v.html`) · 화면 테스트 `ui.test.mjs`("빠른 투표").

## 설치
`firestore.rules`가 바뀌었다 → main 병합 시 자동 게시(Secrets 없으면 Firebase 콘솔에서 수동 게시, `INSTALL.md` 7절). 새 환경변수 없음.
