# 28단계 — 공용 성취기준 (운영자 목록을 모든 교사 앱에 자동 반영)

## 왜
성취기준은 교육과정이 바뀌기 전에는 달라지지 않는다. 교사마다 Firebase를 따로 쓰므로(교사 1명 = Firebase 1개), 다른 교사가 직접 올리지 않아도 되고 운영자가 고치면 모두에게 반영되게 한다.
운영자의 Firestore는 열지 않는다(학생 정보가 같은 DB에 있음). 대신 **공개 파일 1개**를 운영자 사이트가 내려 준다.

## 구조
- 파일: `features/assessment/shared/criteria.json` = `{format:'edutech-criteria', v, items:[{code, subject, text}]}`. 학생 정보 없음. `netlify.toml`이 이 경로만 CORS(`*`)를 연다.
- 읽기: `features/assessment/sharedcrit.js` `fetchShared`. 운영자 사이트(`SHARED_ORIGIN`)를 먼저, 안 되면 내 사이트에 들어 있는 사본.
- 자동 반영: 교사 로그인 6초 뒤(`core/main.js`) `syncShared`. `v`가 지난번과 같으면 아무것도 읽지 않는다. 성취기준 탭을 열면 `지금 확인`도 자동으로 돈다.
- 규칙(`planShared`): 새 코드는 추가, `origin:'shared'`(안 고친 것)는 문구 갱신, 문구가 같으면 `origin`만 붙임, **내가 고친 문구는 덮어쓰지 않고** 탭에서 `공용 문구로 바꾸기/내 문구 유지`를 묻는다. 직접 만든 코드는 그대로. 공용에 없는 것은 지우지 않는다.
- 이미 공개한 시험: 공개 시점 문구 사본(`examKeys`)이 있어 바뀌지 않는다.
- Firestore: `criteria`에 `origin`(≤10자) 필드 추가 → **`firestore.rules` 게시 필요**(교사마다 자기 Firebase에 INSTALL.md 7절대로).

## 운영자가 고치고 반영하는 법
1. 성취기준 탭에서 고친다 → `공용 파일로 내보내기(운영자용)`로 `criteria.json`을 받는다.
2. 그 파일로 `features/assessment/shared/criteria.json`을 바꿔 main에 합친다(운영 배포 1회). 배포 뒤 다른 교사 앱이 다음 로그인 때 받아 간다.
3. 처음에는 파일이 비어 있다(`v:0`). 내 목록을 한 번 내보내 올리면 시작된다.

## 한계
- 다른 교사 앱이 이 기능이 든 버전이어야 한다(코드는 교사마다 따로 받음). 운영자 사이트가 꺼지면 사본으로 대신한다.
- 파일이 공개되므로 교육과정 문서 원문만 넣는다(직접 쓴 비공개 내용 금지).
