# 20단계: 학기 안내서 (수시 최신화 공개 + 공지 알림)

> 원본 PRD v0.3(성취수준 리포트 메이커)을 이 저장소에 맞춰 다시 쓴 명세이자 구현 기록. 별도 제품이 아니라 **보호자 단원평가 안내문(`parentReports`, [STAGE18.md](STAGE18.md) "보호자 안내") 위에 얹는 "학기 종합 + 과목 탭" 화면**이다.
> 상태: 1차 구현됨(2026-12-17). 처음 초안(학기말 1회 발행)은 "교사가 원할 때 수시로 최신화" 모델로 개정했다.

## 1. 목표
- 교사: 보호자 안내문을 공개해 둔 학생의 결과를 **학기 단위로 모아**, 원할 때 언제든 **학생 × 과목** 단위로 골라 공개(최신화)한다. 자료를 새로 올리지 않는다.
- 보호자: `#/parent`의 "📘 학기 안내서"에서 자녀(번호만 표시)의 학기 누적 모습과 강점·더 도울 점을 본다. 최신화될 때마다 **공지 푸시 + 카드의 NEW 뱃지**로 안다.
- 권한·로그인은 기존 학부모 코드(`parentAccess`, `isParentOf`)를 그대로 쓴다. 새 권한 모델 없음.

## 2. 이미 정한 것(바꾸지 않는다)
- 레이더 차트 없음. 보호자에게 점수·퍼센트·개수·반 비교·순위·수준 이름("집중 지원")은 보이지 않는다.
- 단계는 앱의 3단계(`reach/support/focus`, 참고용 `ref`)를 쉬운 말로(`PARENT_LEVELS`). 4단계·라벨 사용자 정의 없음.
- 교사가 검토해 공개해야 보호자에게 보인다(초안은 안 보임). 하락은 강조하지 않는다(공개본에 `down`을 저장하지 않고, 타임라인은 "좋아진 칸"만 테두리).
- 학생 이름·담임 이름 없음(번호만).

## 3. 코드에 맞춰 고친 점(개정 문서 → 실제 구조)
| 개정 문서 | 이 저장소 | 처리 |
|---|---|---|
| `core/notice.js`, `core/termreset.js` | 공지 화면은 `core/noticeparent.js`·`core/notices.js`, 초기화는 `netlify/functions/term-reset.js`(`RESET_COLLECTIONS`) | 파일명을 실제 것으로 |
| `termreportserver.js` "서버 로직" | 앱에 학기 서버는 없다(Netlify 함수는 푸시·계정 등). 교사 1명이 쓰는 앱 | 공개를 **교사 브라우저의 Firestore 트랜잭션**(`termdata.js publishTerm`)으로. 알림만 기존 `/api/notice-push` 호출 |
| 계산을 `model.js`에 | `model.js`가 이미 800줄 | 새 순수 함수는 `features/assessment/termmodel.js`(테스트 `tests/termreport.test.mjs`) |
| `pushDevices/{sid}.count` | 실제 필드는 `n`(전체)·`g1`·`g2` | 미등록 수 = `n`이 0이거나 문서 없음 |
| 공지 본문 `{{번호}}` 치환 | 공지 시스템에 그런 치환이 없다 | 치환 없이 "자녀의 학기 안내서에 국어·수학 내용이 들어왔어요"(알림에는 번호·이름이 없음) |
| 딥링크 `#/parent?open=termreport` | `core/router.js`는 해시 쿼리를 읽지 않는다(`^경로$`로만 맞춤) | 별도 주소 `#/parent/guide`(카드가 자동으로 열림) |
| 과목 키 `settings/app.reportSubjects` | 설정에 그런 필드가 없다 | 국어·수학·사회·과학·영어 5개 **상수**(`TERM_SUBJECTS`). 5개 밖 성취기준은 안내서에서 제외(표의 "통합"은 두지 않음) |
| 공지 상세 `#/pn/:id` | 그대로(`parentNoticePage`) | `kind==='termreport'`면 제출 서식 대신 "📘 안내서 열기" 버튼 |
| `cleanTermReport`가 숨긴 줄 제거 | 초안에서 숨김을 되살릴 수 있어야 한다 | 초안 정리는 숨김을 남기고, **공개본을 만들 때** 숨긴 줄을 뺀다(`buildPubFromDraft`) |
| 단조 증가 `pubVer >` | 과목 공개 취소는 회차를 유지 | 규칙은 `>=`(줄어들 수 없음) |
| 공개 가능한 안내문 | `parentReports`는 교사 초안(미공개)도 있음 | 교사가 확인해 **공개한(`published`) 안내문만** 학기 안내서의 재료로 쓴다 |

## 4. 데이터 모델
학기 키 `term` = `'2027-1'`(학년도-학기). 학년도는 `settings/app.year`, 기본 학기는 3~7월 1학기·그 밖 2학기(`defaultTerm`), 화면에서 바꾼다.

**`termReports/{term}_{sid}`** (교사 초안, 학부모·학생 ✕): `term, sid, note(종합 선생님 한마디), subs{kor|mat|soc|sci|eng: {publish, crit[{code,label,level,unit,eid,hide,pin,edited?}], note(한 줄 평), good, more, tip}}, top{good[code], more[code]}, pubVer, updatedAt, updatedBy`. `publish`는 "이번 회차에 공개할 과목" 표시(공개하면 꺼진다).

**`termReportsPub/{term}_{sid}`** (공개본, 학부모는 `published`인 자녀 것만 읽기): `term, sid, pubVer(1,2,3… 줄지 않음), pubAt, pubBy, published, subsPubAt{과목:ts}, summaryCard{subjects:[{key,reach,support,focus,trend:'up'|'flat'}]}, subs{과목: {pubAt, crit[{code,label,level,pin,unit,prev?{level}}], note, good, more, tip, timeline[{pubVer,pubAt,byCode{code:level}}]}}, top, note`.
- 최신본 1개만 둔다. 과거 이력은 과목별 `timeline`(최대 12줄)에만 쌓인다. 비공개 과목은 이전 값을 그대로 잇는다.
- `hide`한 줄은 공개본에 아예 넣지 않는다. `prev.level`은 같은 코드가 이전 공개본에 있을 때만. `trend`에 `down`은 저장하지 않는다. 점수·퍼센트 칸은 없다(규칙 `hasOnly`).
- 개수(`reach/support/focus`)는 막대 비율용으로만 저장하고 화면에 숫자로 보이지 않는다.

**`notices`** 필드 추가(뒤호환): `kind: 'normal'|'termreport'`(없으면 normal), `termReportLink:{term}`(`termreport`일 때만).
**`parentReports.crit`** 항목에 `subj`(과목 이름)·`unit`(문항 메타 `unit` 중 가장 많은 것) 추가. 예전 안내문은 `subj`가 없으므로 성취기준 코드 글자(수·국·사·과·영)로 과목을 가린다.
**학년 초기화**: `RESET_COLLECTIONS`에 `termReports`, `termReportsPub` 추가(공지는 기존대로 같이 지워짐).

## 5. 계산 (`termmodel.js`, 순수 함수)
`mergeTermCrit`(같은 코드는 최신 평가 단계, 최신이 참고용이면 다른 평가 판정) · `termReportDraft`(과목별로 묶고 추천, 안내문이 없는 과목은 만들지 않고 보호자 화면에서도 숨긴다(2026-12-22)) · `refreshTermDraft`(새 안내문 반영: 교사가 고친 글·숨김·강조·직접 바꾼 단계 유지) · `recommend`(점수 없이 단계 순서: 강점=reach 중 강조·최근 평가 우선, 보완=focus→support, 동률은 최근 평가→코드, 과목별 2개·종합 3개) · `cleanTermReport` · `diffSubjectChanged`/`changedSubjects`(변경 감지) · `buildPubFromDraft`(공개본 만들기: `prev` 복사, `timeline` 추가, 비공개 과목 승계, `trend`, `pubVer+1`) · `withoutSubject`(과목 공개 취소) · `publishedSubjectSummary`·`countUnregisteredParents` · 학부모용 `newSubjectsSince`·`hasNewVersion`·`timelineRows`.

## 6. 화면
**교사 `#/termreport`** (`termreport.js`; 진입: 단원평가 분석 화면 "👪 보호자 안내문" 카드의 "📘 학기 안내서", 사이드바 항목 없음)
- 학기 고르기 → "초안 만들기/새 안내문 반영". 학생 줄마다 과목 체크(공개 표시) + 뱃지(변경됨 / 공개 중 / 변경 없음 / 미작성) + 지난 공개 날짜 + 과목별 "공개 취소".
- "확인·수정": 탭(종합·과목들). 종합=선생님 한마디, 강점·보완 고르기. 과목=한 줄 평, 줄별 문구·단계·강조·보이기, 잘한 점·더 도울 점·집에서 할 활동. 아래에 보호자 화면 미리보기. 저장하면 바뀐 과목의 공개 표시가 켜진다(공개는 따로).
- "변경 있는 N명 선택" → "고른 학생 공개" → 확인창(대상·과목별 인원·☑ 알림도 함께 보내기(기본 체크)·알림 미등록 보호자 N명).
**보호자 `#/parent`** (`termview.js`): "📘 학기 안내서" 카드(학기·마지막 최신화 날짜·이번에 새로 들어온 과목·NEW 뱃지·열어보기). 마지막으로 본 기록은 이 기기의 `localStorage`(`termSeen_{term}_{sid}`)이고 열면 NEW가 사라진다. 마지막 탭도 기억한다.
- 종합 탭(2026-12-22 개정): 선생님 한마디 → **성장 글**(`growthText`, 내려간 내용은 "다시 살펴보면 좋은 내용 N가지"로 부드럽게만(색·테두리·아이콘 강조 없음), 평가 1번뿐인 과목은 "다음 평가부터") → 접는 구역 4개: **성장 그래프**(과목 × 달 작은 쌓은 막대 `growthGrid`, 평가 없는 달은 빈칸, 평가 2번 이상인 과목이 있을 때만) · **좋아진 내용 처음→지금 표**(`growthItems`, 좋아진 칸만 테두리, 좋아진 것 → 다시 살펴보면 좋은 것 → 그대로 순으로 최대 8줄) · **과목별 지금 모습**(아래 옛 막대, 그래프가 없으면 처음부터 열림) · 잘하고 있어요/더 도와주면 좋아요. 옛 설명: 과목별 **가로 비율 막대**(숫자·퍼센트·아이콘 없음, 범례 1줄, 좋아졌을 때만 "지난번보다 좋아졌어요", 비공개 과목은 "준비 중"), 잘하는 것·더 도우면 좋은 것.
- 과목 탭: 한 줄 평, **성취기준 × 공개 회차 타임라인**(셀 = 아이콘+글자, 좋아진 칸만 테두리), 잘한 점·더 도울 점·집에서 할 활동.
**공지 상세 `#/pn/:id`**: `kind==='termreport'`면 서식·서명·마감 없이 "안내서 열기"만(`#/parent/guide`). 기존 읽음 기록(`noticeReads`)은 그대로라 교사가 공지 화면에서 "봤는지" 본다.

## 7. 공개 흐름 (`termdata.js publishTerm`)
학생마다 Firestore 트랜잭션: 초안·기존 공개본 읽기 → `buildPubFromDraft`(공개 표시가 켜지고 바뀐 과목만) → 공개본 덮어쓰기 + 초안의 공개 표시 끄기·`pubVer` 갱신. 바뀐 게 없는 학생은 건너뛴다. 알림을 고르면 **실제 공개된 학생만** `sids`로 한 공지(`kind:'termreport'`)를 만들고 `/api/notice-push`(mode `all`)를 부른다. 알림 실패해도 공개와 공지는 그대로(교사에게 안내). 변경 없는 학생의 보호자는 공지 목록·푸시를 받지 않는다.
- 공개 취소는 **과목 단위만**(`unpublishTermSubject`): 공개본에서 그 과목을 지운다(이력 포함), `pubVer` 유지, 알림 없음. 과목이 모두 없어지면 `published:false`.

## 8. 규칙·배포
`firestore.rules`: `termReports`(교사만), `termReportsPub`(교사 쓰기·`pubVer` 감소 금지, 학부모 get은 문서 ID `{term}_{sid}`+`published`, list는 `sid`·`published` 조건), `notices`에 `kind`·`termReportLink`. `ARCHITECTURE.md` 7·10절, `tests/rules.test.mjs` 갱신. **규칙은 자동 반영되지 않는다**: PR 합친 뒤(배포 전) Firebase 콘솔 → Firestore → 규칙에 새 `firestore.rules` 전체를 붙여넣고 "게시"(PR 66의 `parentReports` 규칙과 같은 파일이라 한 번에). 환경변수·서버 함수 추가 없음.

## 9. 테스트
`tests/termreport.test.mjs`(합치기·추천·변경 감지·공개본·`trend`가 `down`을 안 저장·타임라인·점수/퍼센트 문자열 없음), `tests/rules.test.mjs`(학부모는 공개된 자녀 것만, 남의 자녀·초안·학생 거부, `pubVer` 감소·점수 칸 거부, `notices.kind`), 화면 `tests/ui.test.mjs` 1개(초안→공개+공지→보호자 NEW·열기→재공개로 타임라인 2회차).

## 10. 하지 않은 것 / 2차
- **인쇄 A4 1장**(모든 과목을 이어 붙이는 `@media print`): 지금은 탭·버튼만 숨긴다. 2차.
- 앱 밖 평가(수행평가 등) 수기·CSV 입력, 지난 학기 문구 가져오기, 최초 열람 시각·마지막 탭 기록(`views`), 학생 본인 열람, 교사 목록의 열람 점(●/○), 과목별 푸시 끄기, 공개 이력 전체 보관(`history/`), `{{번호}}` 치환자.
- 하지 않음: 레이더 차트, 학급 평균, 공유 링크, ZIP, 다국어, 실명·담임 이름, 블록 드래그, 체류시간 로그, 생활기록부 연동, 공지 자동 발송(교사가 매번 선택).
- iOS 등 알림을 못 받는 보호자는 확인창의 "알림 미등록 N명" 안내와 카드 NEW 뱃지로 대신한다.

## 11. 결정 이력
| 결정 | 선택 | 날짜 |
|---|---|---|
| 레이더 차트 | 넣지 않음 | 2026-12-17 |
| 모델 | 학기말 1회 → 수시 최신화 공개 | 2026-12-17 |
| 이력 | 최신본 1개 + 과목별 `timeline` | 2026-12-17 |
| 공개 단위 | 학생 × 과목 | 2026-12-17 |
| 비교 시각화 | 종합=가로 비율 막대, 과목=타임라인 | 2026-12-17 |
| 알림 | 공지(`notices`) 재사용 + `notice-push`, NEW 뱃지 병행 | 2026-12-17 |
| NEW 해제 | 카드를 연 순간(이 기기 기준) | 2026-12-17 |
| 공지 대상 | 이번에 실제 공개된 학생만 | 2026-12-17 |
| 성장 글·표의 내려간 내용 | 빼지 않고 "다시 살펴보면 좋은 내용"으로 부드럽게 알림(공개본 `trend`에는 여전히 down 안 저장) | 2026-12-22 |
| 종합 탭 성장 표시 | 글 + 과목×달 작은 막대 + 처음→지금 표(접는 구역) | 2026-12-22 |
| 구현 구조 | 서버 없이 교사 브라우저 트랜잭션, 계산은 `termmodel.js` | 2026-12-17 |
| 종합 추천 | 새 안내문을 반영할 때마다 다시 뽑고 과목을 번갈아 고른다. 교사가 직접 고르면(`top.edited`) 그대로 둔다. 과목 이름을 붙여 보여 준다 | 2026-12-22 |
| 종합만 바뀐 경우 | 과목이 그대로여도 한마디·추천이 바뀌면 공개할 수 있다(`summaryChanged`, 회차는 오르고 과목 이력은 늘지 않음) | 2026-12-22 |
| 새 안내문 반영 | 손대지 않은 제목(`crit.src`)·글·활동(`tipSrc`)은 새 안내문 것으로, 고친 것은 그대로 | 2026-12-22 |
| 수준을 정하지 않은 내용 | 표에서 "-" 줄로 두지 않고 따로 모아 알린다(`untested`) | 2026-12-22 |
