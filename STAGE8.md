# STAGE8.md — 공지사항 탭 (알림·제출 서식·서명·읽음 확인)

> 작성: 2026-12-11. PR 28(5단계·학기 말 정리·화면 잠금·구글 캘린더) 위에 얹는다. 같은 PR에 들어간다.

## 결정 (2026-12-11 교사 확인)

| 항목 | 결정 |
|---|---|
| 알림 | 교사가 "알림 보내기"를 누를 때만(수동). **웹 푸시(FCM)**: 학부모가 앱을 열지 않아도 기기에 알림이 뜬다 |
| 첨부 파일 | PDF·PNG·JPG만(HWP는 PDF로 바꿔 올림). 선생님 Drive "에듀테크 앱 학습지" 폴더에 저장, 학부모는 `/api/notice-file`로 본다 |
| 제출 서식 | 가정통신문 파일을 AI(Gemini)가 읽어 초안 → 교사가 항목을 고쳐 확정. 직접 만들기도 가능 |
| 서명 | 손글씨(터치·마우스). 기존 펜 형식(`core/pen.js`)으로 답안 문서에 저장, 파일 없음 |
| 마감 | 마감 전까지 고쳐서 다시 제출 가능, 마감 뒤엔 학부모 수정 불가(교사는 "제출 확인"으로 종이 제출을 기록) |
| 읽음 확인 | 열람 시 자동 기록 + 제출·서명 여부를 한 표로 + "안 읽은 사람 / 미제출자에게" 다시 알림 |
| 결과 | 화면 표(실시간) + CSV. 서명 이미지는 화면에서 열어 확인 |
| 대상 | 공지마다 학급 전체 또는 고른 학생 |

## 알아 둘 점 (한계)

- **"학부모별"은 학생별**이다. 학부모 코드가 학생 1명당 1개라서 한 학생의 보호자 둘을 구분하지 못한다.
- **아이폰(iOS 16.4+)**은 Safari 탭에서는 푸시를 받을 수 없다. 공유(□↑) → "홈 화면에 추가"한 앱 아이콘으로 열어 "알림 켜기"를 눌러야 한다. 앱이 안내 문구를 보여 준다.
- 알림을 켜지 않았거나 권한을 막은 학부모에게는 가지 않는다. 교사 현황표의 🔔 표시와 "알림 안 켠 학부모 N명"으로 확인한다. 이런 학부모는 앱을 열어 목록의 "새 공지"로 확인한다.
- 알림은 **잠금 화면에 보일 수 있어 공지 제목만** 넣는다(학생 이름·번호 없음).
- 서명은 확인용 손글씨 그림이며 공인 전자서명이 아니다.
- AI가 서식을 잘못 읽을 수 있다(항목 누락·보기 오인식). 교사가 확인·수정하는 단계를 반드시 거친다. 끝 쪽부터 최대 3쪽을 읽고, 쪽마다 월 AI 사용 한도 1회를 쓴다.
- 서명·제출 기록은 공지를 삭제할 때 함께 지워진다. **학기 말 일괄 삭제는 아직 없다**(필요하면 알려 주세요).

## 데이터

| 위치 | 필드 | 쓰기 |
|---|---|---|
| `notices/{nid}` | `title, body, audience('all'\|'some'), sids, files[{driveId,name,kind}], published, dueAt, form{fields[{id,label,type,options,required}], signature}, lastPushAt, pushCount, createdAt, updatedAt` | 교사 |
| `noticeReads/{nid}_{sid}` | `nid, sid, readAt` | 학부모(자기 것, 한 번만) |
| `noticeReplies/{nid}_{sid}` | `nid, sid, answers{항목ID: 값}, sign{pen,w,h}, by('parent'\|'teacher'), submittedAt, updatedAt` | 학부모(마감 전), 교사(제출 확인) |
| `pushTokens/{해시}` | `sid, token, createdAt` | 서버 함수만(읽기도 불가) |
| `pushDevices/{sid}` | `n`(등록된 기기 수) | 서버 함수만, 교사 읽기 |

항목 종류: `text`(글), `choice`(보기 2~8개), `agree`(동의 확인). 학생 이름·번호는 앱이 알고 있어 항목으로 받지 않는다.

학부모 공지 목록은 규칙 때문에 두 번(`audience == 'all'`, `sids array-contains 내 sid`) 나눠 읽는다. 전체 공지는 `sids`가 빈 목록이다.

## 서버 함수

- `/api/notice-push` (교사): `{nid, mode: all|unread|unsubmitted}` → 대상 중 해당하는 학부모 기기에 FCM 전송, 죽은 토큰 정리. 결과 `{recipients, sent, failed, noDevice}`.
- `/api/push-register` (학부모): `{action: register|unregister, token}`. 학생당 기기 5대까지(오래된 것부터 지움). 코드가 재발급·만료된 학부모는 거부.
- `/api/notice-file` (교사·학부모): 공지에 붙은 파일 ID만, 공개·대상 학부모만. PDF·PNG·JPEG만 내려줌.
- `/api/ai-grade` `task: 'form'`: 가정통신문 한 쪽 그림 → 제출란 항목 초안. 학생 정보 없음.
- `/api/config`: `fcmVapidKey`(공개 키) 추가.

## 화면

- 교사: 사이드바 "📢 공지사항" `#/notices`(목록) · `#/notice/:id`(현황: 열람·제출·서명, 알림 보내기, CSV, 제출 확인, 삭제) · `#/notice-edit/:id`(쓰기, id `new`는 새 공지).
- 학부모: 메인 `#/parent` 맨 위 "📢 공지사항" 카드(알림 켜기 줄 + 목록) · `#/pn/:id`(공지 보기 + 회신·서명). 알림을 누르면 `#/pn/:id`가 열린다.
- 서비스 워커 `push-sw.js`(저장소 맨 위): Firebase 코드 없이 표준 push 이벤트만 쓴다. 학부모가 로그아웃하면 이 기기의 알림도 끈다.

## 영향 (배포할 때)

1. **Firestore 규칙 다시 게시**(`firestore.rules` 변경: `notices`, `noticeReads`, `noticeReplies`, `pushTokens`, `pushDevices`) — INSTALL.md 7절.
2. **Netlify 환경변수 `FCM_VAPID_KEY` 추가** 후 다시 배포 — INSTALL.md 12절. 없으면 "알림 켜기"가 숨겨지고 나머지 기능은 그대로 동작한다.
3. Firebase 서비스 계정에 FCM 전송 권한이 필요하다(기본 서비스 계정 키는 대부분 있음). 안 되면 "Firebase Cloud Messaging API" 사용 설정(12절).
4. 운영 배포는 PR이 합쳐질 때 1회(15크레딧). PR 28과 같은 PR이라 추가 배포 없음.

## 테스트

- 규칙 5개(공지 쓰기·학부모 목록·읽음 한 번만·제출 마감/서명/남의 것·토큰 비공개), 계산 14개(`tests/notice.test.mjs`), 화면 6개(`tests/ui.test.mjs` 끝부분).
- **FCM 실제 전송과 기기 알림 표시는 자동 테스트에 없다**(외부 서비스). CHECKLIST.md C-8을 실제 기기로 확인해야 한다.
