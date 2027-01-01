# 27단계: 전체 백업(JSON)과 백업 파일로 복원

> 2026-12-23. 교사 요청: 새 학년 초기화 뒤에도 자료를 되살릴 수 있게. 그 전까지 백업은 엑셀용 CSV뿐이라 앱에 다시 넣을 수 없었다.

## 파일
- `core/backupmodel.js`: 담는 컬렉션 목록(`BACKUP_LABELS`·`SENSITIVE_LABELS`·`NEVER_BACKED_UP`), 값 바꾸기(시각 `{ $ts }`), 파일 만들기·검사(`parseBackup`), 묶음 나누기. 서버·화면·시험이 함께 쓴다.
- `netlify/functions/_lib/backup.js` + `backup.js`(읽기) + `restore.js`(쓰기). 교사만. Admin SDK라 보안 규칙이 막지 못하므로 **허용 목록(`pathAllowed`)만** 건드린다.
- `core/fullbackup.js`(호출), `core/restorepage.js`(`#/restore` 화면, `fullBackupFlow`), 학기 말 정리 ①에 "복원용 전체 백업" 버튼.
- 시험: `tests/backup.test.mjs`(계산), `npm run backup`(`backup.db.test.mjs`, 에뮬레이터), `ui.test.mjs`("백업 파일로 복원").

## 파일 형식
`{ format:'edutech-class-backup', v:1, createdAt, projectId, app:{className,grade,classNo,year}, sensitive, counts, cols:{경로:[[문서ID, 자료]…]}, sum }`. `sum`은 `cols`의 SHA-256(잘리거나 고친 파일을 거른다). `kits`·`features`는 하위 컬렉션 경로(`kits/timer/saved`)로 담는다.

## 복원 흐름
1. 파일 고르기: 형식·검사값·경로 허용 여부 확인. CSV·깨진 파일·고친 파일 거절.
2. 미리보기: 서버가 `dry`로 비교만 한다(새로 채움·이미 같음·내용이 다름). 다른 Firebase 프로젝트의 파일은 서버가 거절한다(`projectId`).
3. 지금 자료 먼저 백업(받아야 복원 버튼이 켜짐).
4. 두 번 확인(요약 확인 → '복원' 글자 입력).
5. 방식: **채우기**(기본, 없는 문서만 `create`. 그 사이 생기면 409로 멈춤) / **덮어쓰기**(달라진 문서도 `set`).
- 여러 묶음(400개 이하)으로 나눠 쓰므로 전체가 한 번에 바뀌지는 않는다. 중간에 끊기면 같은 파일로 채우기를 다시 하면 이어진다. 되돌리려면 ③에서 받은 백업으로 복원한다.

## 파일에 넣지 않고 복원하지도 않는 것
학생 비밀번호·학부모 코드(`studentSecrets`·`parent*`), 보호자 동의(`consents`, 본인이 직접 해야 함), 접속 설정(`gate`), PIN·즐겨찾기, 푸시 기기, 진행 중 퀴즈·워드클라우드 방, 급식 저장본, AI 사용량. Drive의 사진·첨부 파일(파일에는 ID만), 이 기기에만 있는 점수판·경품뽑기 기록.
출결·누가기록·교우 조사는 "민감한 자료"라 넣을지 따로 묻고(누가기록 PIN 확인), 안 넣으면 복원해도 돌아오지 않는다.

## 새 컬렉션을 만들 때
`firestore.rules`에 최상위 컬렉션을 더하면 `backupmodel.js`의 세 목록 중 하나에 넣는다. 안 넣으면 `backup.test.mjs`가 실패한다.

## 초기화와의 관계
새 학년 초기화 버튼은 복원용 전체 백업을 받은 뒤에만 켜진다. 처리방침(보유 기간·파기 문단)에 백업 파일 보관 문구를 더했다.
