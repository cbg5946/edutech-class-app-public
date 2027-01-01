# STAGE5.md — 5단계 설계: 학부모 코드와 학부모 화면

> 작성: 2026-12-11. 구조·권한·데이터 모델의 기준은 [ARCHITECTURE.md](ARCHITECTURE.md). 이 문서는 5단계에서 무엇을 어떤 동작으로 만드는지만 정한다.
> 구현이 끝나면 정한 세부를 ARCHITECTURE.md 6·7·10절에 옮긴다. ★ = 교사 확인이 필요한 기본안.

## 1. 목표

학부모가 **자녀 1명**의 정보만 볼 수 있게 한다.
1. 교사가 학생별 학부모 코드를 발급하고 인쇄 카드로 나눠 준다.
2. 학부모는 로그인 화면에서 '학부모'를 고르고 코드를 입력해 `#/parent`를 본다.
3. 보이는 것: ① 공개된 성취 수준 요약(`summaries`), ② 교사가 **학부모 공개를 켠** 학습지의 점수·문항별 피드백.

## 2. 결정 사항 (2026-12-11 교사 확인)

| 항목 | 결정 |
|---|---|
| 학부모 화면 내용 | 성취 수준 요약 + 학습지 점수·피드백 |
| 학습지 결과 공개 | 학습지마다 '학부모에게도 보이기'를 따로 켠다(학생 공개와 별개) |
| 코드 유효기간 | 설정에서 정한 만료일(미지정이면 다음 2월 말). 학년 말까지 1회 발급 |
| 코드 전달 | 학생 비밀번호 카드와 같은 인쇄 카드 |
| 코드 보관 | 교사만 읽는 `parentSecrets/{sid}`에 평문 보관(학생 비밀번호와 같은 방식). 입구 확인용 해시는 `parentCodes`에 따로 둠 |
| 로그인 위치 | 학생과 같은 로그인 화면에서 '학생 / 학부모' 선택 |
| 자녀 표시 | 번호만(별칭 안 보임) |
| 로그인 유지 | 브라우저를 닫아도 유지. 코드 재발급·만료·폐기 시 즉시 차단 |
| 시도 제한 | 없음(코드 10자리, 헷갈리는 글자 뺀 32글자 → 약 50비트) |

## 3. 범위

| 포함 | 미루는 것 |
|---|---|
| `parent-code` 함수(발급·재발급·폐기, 교사만) | 알림(문자·메일) |
| `parent-login` 함수(코드 → 로그인 토큰) | 형제·자매 2명 이상 한 화면 |
| 명단에서 학부모 코드 발급·보기·인쇄 카드 | 학부모가 학습지 문항·제출물 보기 |
| 로그인 화면 학생/학부모 선택, `#/parent` 화면 | 학부모 → 교사 메시지 |
| 학습지 '학부모에게도 보이기' 스위치 | |
| 규칙·테스트·문서 | |

## 4. 데이터

| 문서 | 필드 | 쓰는 쪽 |
|---|---|---|
| `parentCodes/{codeHash}` | `sid, expiresAt, revoked, createdAt` (해시 = SHA-256 hex) | 서버 함수만 |
| `parentAccess/{sid}` | `v`(숫자, 재발급마다 +1), `expiresAt` | 서버 함수만, 교사 읽기 |
| `parentSecrets/{sid}` **(새)** | `code`(10자), `updatedAt` | 서버 함수만, 교사 읽기 |
| `settings/app` | `parentExpiry`('YYYY-MM-DD', 선택) 추가 | 교사 |
| `worksheets/{wid}` | `parentVisible`(bool, 기본 false) 추가 | 교사 |

코드 글자: `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`(0/O, 1/I 제외) 10자. 학부모 입력은 대문자로 바꾸고 공백·`-`는 무시한다. 카드에는 `XXXXX-XXXXX`로 인쇄.

## 5. 서버 함수

**`parent-code`** (교사 토큰 필요, 학생 최대 40명씩) 
- `issue`: 코드가 없는 학생에게 새 코드. `parentAccess.v=1`, 만료일 = 설정 `parentExpiry`(없으면 다음 2월 말 23:59 KST).
- `reissue`: 기존 `parentCodes` 문서 `revoked`, 새 코드 발급, `v+1` → 이미 로그인한 학부모도 규칙에서 바로 막힌다.
- `revoke`: 코드 폐기, `parentAccess.expiresAt`을 과거로.
- 학생이 명단에서 삭제되면 `students-admin`의 `delete`가 이 세 문서도 지운다(고칠 파일).

**`parent-login`** (공개, 토큰 불필요) 
- 입력 `{code}` → 정규화 → 해시로 `parentCodes` 조회. 없음·폐기·만료는 **같은 문구** "코드를 확인해 주세요"(어떤 학생인지·왜 실패인지 노출 안 함).
- 성공: `createCustomToken('p_'+sid, {role:'parent', sid, pv: v})` 반환. 클라이언트는 `signInWithCustomToken` + 로컬 유지.
- 학생이 비활성이면 거부.

## 6. 규칙 변경 (firestore.rules) ★ 반영 전 확인

- `parentSecrets`: 교사 읽기, 쓰기 금지.
- `worksheets` 읽기: 학부모는 `parentVisible == true`인 것만(제목·문항 글을 피드백과 함께 보여 주기 위해). `validWorksheet` 허용 키에 `parentVisible` 추가. 정답은 `answerKeys`에 있어 노출되지 않는다.
- `results`: 학부모는 문서 하나씩 `get`만(ID `{wid}_{자녀 sid}`) — `isParentOf(sid)` + `released == true` + 해당 학습지 `parentVisible == true`. 목록 조회(`list`)는 학부모에게 막는다(규칙이 목록 조건에서 `wid`로 다른 문서를 읽을 수 없기 때문). 화면은 공개 학습지 목록을 먼저 받고 학습지마다 결과를 get한다.
- `summaries`: 이미 `isParentOf` 허용(변경 없음).
- 학부모의 학습지 목록 조회는 `where('parentVisible','==',true)`를 넣어야 한다.
- `tests/rules.test.mjs`에 학부모 케이스 추가: 자녀 외 학생 거부, 코드 재발급 후 거부, 만료 후 거부, 비공개 학습지·미공개 결과 거부, 답안·명단·정답·비밀번호 거부.

환경변수 추가 없음. 규칙은 Firebase 콘솔에서 따로 게시해야 한다(INSTALL.md 절차).

## 7. 화면

- **로그인**(`core/launcher.js`/인증 화면): '학생 · 학부모' 선택. 학부모는 코드 입력 한 칸.
- **`#/parent`** (`core/parent.js`, 새): "N번 학생 보호자님" 머리글, 로그아웃. ① 나의 성취 수준 카드(기존 `myLevelsCard` 재사용) ② 학습지 목록(제목·점수/만점·날짜) → 누르면 문항별 피드백. 오류 문구는 학생 화면과 같은 방식.
- **라우터**: 역할 `parent`는 `#/parent`만. 교사·학생 주소는 `#/parent`로 돌려보낸다. 사이드바·키트·탭 없음.
- **명단**(`core/roster.js`): '학부모 코드' 열(발급 전/발급됨), 일괄 발급, '👁 보기', 재발급·폐기, 인쇄 카드(학생 비밀번호 카드 코드 재사용, 주소·코드·만료일·안내 문구).
- **학습지 결과**(`features/worksheet/results.js`): '학부모에게도 보이기' 스위치(`parentVisible`).
- **설정**(`core/settings.js`): 학부모 코드 만료일.

## 8. 구현 순서와 배포

한 PR에 묶고(운영 배포 1회 = 15크레딧) 미리보기에서 확인한다.
1. 규칙·테스트 → 2. 함수(`parent-code`, `parent-login`, `students-admin` 정리) → 3. 로그인·`#/parent` → 4. 명단·카드·스위치·설정 → 5. 문서(ARCHITECTURE 6·7·10절, INSTALL, CHECKLIST C, docs/learn).

## 9. 열린 문제

- 학부모 화면에서 학생 `ai`·`manual` 같은 내부 표시는 숨긴다(학생 화면과 같은 처리).
- 학교 단위 공용 기기에서 학부모 로그인이 유지되는 점은 안내 문구로 알린다.
