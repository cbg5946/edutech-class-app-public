# STAGE1.md — 1단계 설계

> 작성: 2026-12-09. 0단계 [ARCHITECTURE.md](ARCHITECTURE.md)(커밋 6575ada, 키트 교사 전용 반영본) 위에 쌓는다.
> 구조·권한·데이터 모델은 ARCHITECTURE.md가 기준이다. 이 문서는 **1단계에서 무엇을, 어떤 순서로, 어떤 동작으로 만드는지**만 정한다.
> 1단계 구현이 끝나면 여기서 정한 세부(화면 주소, 키트 동작)를 ARCHITECTURE.md에 옮기고 이 문서는 기록으로 남긴다.

## 0. 구현 기록 (2026-12-09)

- 2~11절대로 구현. 설계와 달라진 점:
  - 명단 CSV 파일 이름은 `roster_YYYYMMDD.csv`(영문). 한글 파일 이름은 일부 브라우저에서 `download`로 바뀌어 저장되는 것을 확인했다.
  - 제비뽑기의 "뽑힌 학생" 목록은 이 기기의 브라우저(localStorage)에 남는다. 키트를 닫았다 열어도 이어서 뽑는다. "뽑힌 학생 초기화"로 비운다. 오늘 제외는 닫으면 초기화.
  - 파일 추가: `core/main.js`(시작점), `core/fb.js`(SDK 버전 한 곳), `core/pages.js`(로그인·권한 없음), `core/settings.js`, `firebase.json`(에뮬레이터), `tests/dev-server.mjs`.
- 테스트: 단위 12개, 보안 규칙 15개, 화면(에뮬레이터) 11개 모두 통과.
- 남은 일: 교사 설치(INSTALL.md) → 운영 배포 → CHECKLIST B·C-2 실제 점검.

## 1. 목표

교사 혼자 로그인해서 **수업 중에 타이머와 제비뽑기를 바로 꺼내 쓸 수 있는 상태**까지 만든다.
배포하고 교사가 1~2주 실제 수업에서 써 본 뒤 2단계(탭)로 넘어간다.

## 2. 범위

| 포함 (1단계) | 미루는 것 |
|---|---|
| 교사 Google 로그인 + 교사 권한 자동 부여 | 학생 계정 발급·학생 로그인 → 3단계 (8절) |
| 학생 명단(번호) 입력·수정·비활성 | 학부모 코드·학부모 화면 → 5단계 |
| 메인 화면: 즐겨찾기 키트 줄 | 탭 만들기·배치 → 2단계 |
| 키트 모음 화면(아이콘 격자, 검색, ☆) | 학습지·채점 → 3단계 |
| 키트 2개: 타이머, 제비뽑기 | AI 채점 → 4단계 |
| 명단 CSV 내보내기(백업) | 성적 CSV → 3단계 |
| 오류 표시 + "오류 복사" 버튼 | |
| 설치 안내서(클릭 순서) | |

1단계에서 만드는 파일은 ARCHITECTURE.md 3절 폴더 구조 중 아래뿐이다. 나머지 파일은 만들지 않는다(빈 파일도 두지 않음).

```
index.html
netlify.toml  package.json
core/  config.js auth.js router.js home.js launcher.js favorites.js
       registry.js roster.js backup.js errors.js ui.js
features/kits/  timer.js draw.js
styles/  base.css
netlify/functions/  config.js bootstrap-teacher.js _lib/verify.js
tests/  rules.test.mjs(기존) unit.test.mjs(신규)
INSTALL.md   설치 안내서
```

## 3. 화면과 주소

빌드 도구가 없으므로 주소는 `#` 뒤 해시로 나눈다(`core/router.js`). 새로고침해도 같은 화면이 열린다.

| 주소 | 화면 | 볼 수 있는 사람 |
|---|---|---|
| `#/login` | 로그인 (Google 로그인 버튼 하나) | 모두 |
| `#/home` | 메인: 즐겨찾기 키트 줄 + "키트 모음 전체 보기" + 학생 명단 / 백업 바로가기 | 교사 |
| `#/kits` | 키트 모음 | 교사 |
| `#/kit/{kitId}` | 키트 전체 화면 실행 | 교사 |
| `#/roster` | 학생 명단 | 교사 |
| `#/settings` | 학급 이름·학년도, 명단 CSV 내보내기 | 교사 |
| `#/no-access` | "이 계정에는 권한이 없습니다" | 역할 없는 계정 |

**접근 막기 (router)**: 화면을 그리기 전에 로그인 상태와 역할(claim)을 확인한다.
- 로그인 안 됨 → `#/login`
- 역할 없음 → `#/no-access` + 로그아웃 버튼
- 교사가 아닌데 `#/kit/...`, `#/kits` 등을 직접 입력 → `#/no-access`
- 실제 보호는 Firestore 규칙이 한다. 화면에서 막는 것은 안내용이다.

**처음 로그인 흐름**
1. Google 로그인 → ID 토큰에 `role`이 없으면 `/api/bootstrap-teacher` 호출
2. 함수가 이메일이 `TEACHER_EMAIL`과 같고 인증된 이메일인지 확인 → `role: 'teacher'` 부여
3. 화면이 토큰을 강제 갱신(`getIdToken(true)`) → `#/home`
4. 다르면 403 → `#/no-access`

## 4. 메인 화면과 키트 모음

ARCHITECTURE.md 4-1절을 그대로 따르고, 1단계에서 정하는 세부만 적는다.

**메인 화면 (`#/home`)**
- 맨 위: 학급 이름(`settings/app.className`)과 로그아웃
- 즐겨찾기 줄: 큰 아이콘(최소 96px, 전자칠판에서 손가락으로 누르기 쉬운 크기). 처음엔 비어 있고 안내 문구 + "키트 모음 열기" 버튼
- "편집" → 편집 모드(끌기, ◀ ▶, ✕) → "완료"에서 한 번에 저장. "취소"는 편집 전 순서로 되돌림
- 아래: "키트 모음 전체 보기", "학생 명단", "설정" 카드

**끌어서 배치 (`core/favorites.js`)**
- 라이브러리 없이 Pointer Events로 구현(마우스·터치·펜 공통). 길게 누르기 없이 편집 모드에서만 끌 수 있게 해 수업 중 실수로 순서가 바뀌지 않게 한다.
- 순서 계산(`move(list, from, to)`, `toggle(list, id, max=24)`)은 화면과 분리된 순수 함수로 두고 단위 테스트한다.
- 저장: `userPrefs/{교사 uid}`에 `{ favorites, updatedAt: serverTimestamp() }`. localStorage 사본 키는 `kitFavorites:{uid}`.
- 25번째를 ☆하면 "즐겨찾기는 24개까지" 안내, 저장하지 않음.

**키트 모음 (`#/kits`)**
- `core/registry.js`의 `kind: 'kit'` 모듈을 이름순 격자로 표시. 검색창은 입력하는 즉시 거름.
- 아이콘 누르기 → `#/kit/{id}`, ☆ 누르기 → 즐겨찾기 추가·해제(바로 저장).

**키트 실행 화면 (`#/kit/{id}`)**
- 열면 브라우저 전체 화면(Fullscreen API) 요청. 거부되거나 지원하지 않으면 창 전체를 채우는 것으로 대신한다.
- 오른쪽 위 닫기(✕) 버튼과 Esc 키 → 이전 화면으로. 닫을 때 모듈이 돌려준 정리 함수를 호출한다.
- 글자 크기는 화면 크기에 맞춰 커진다(`clamp`, `vmin` 단위). 교실 뒤에서도 읽혀야 한다.

## 5. 키트 동작

아래는 기본안이다. 바꾸고 싶은 점은 구현 전에 알려 주면 반영한다.

### 5-1. 타이머 (`features/kits/timer.js`)

| 항목 | 기본안 |
|---|---|
| 모드 | 카운트다운(기본), 스톱워치 전환 버튼 |
| 시간 설정 | 빠른 버튼 1·3·5·10분 + 분·초 직접 입력, ±1분 버튼 |
| 조작 | 시작 / 일시정지 / 다시 시작 / 초기화. 스페이스바 = 시작·일시정지 |
| 표시 | 화면 가득 큰 숫자 `mm:ss`, 남은 시간 막대. 남은 10초부터 색 변경 |
| 종료 | 알림음(파일 없이 Web Audio로 생성) 3회 + 화면 깜빡임. 소리 켬/끔 버튼 |
| 화면 꺼짐 방지 | 실행 중에는 Screen Wake Lock 요청(지원 브라우저만) |
| 정확도 | `setInterval` 횟수가 아니라 시작 시각과 현재 시각 차이로 계산(탭이 백그라운드여도 정확) |
| 저장 | 마지막으로 쓴 설정 시간만 localStorage. Firestore 저장 없음 |
| 닫으면 | 타이머 중지 |

### 5-2. 제비뽑기 (`features/kits/draw.js`)

| 항목 | 기본안 |
|---|---|
| 대상 | 학생 명단(`active: true`)에서 뽑는다. 표시는 "번호" |
| 오늘 제외 | 화면에서 결석생 등을 눌러 제외(저장 안 함, 키트를 닫으면 초기화) |
| 뽑는 수 | 1명(기본) ~ 명단 수까지 |
| 중복 | "뽑힌 학생 다시 안 뽑기" 켜짐이 기본. 모두 뽑히면 자동 초기화 안내 |
| 연출 | 이름이 빠르게 바뀌다 멈추는 효과 약 2초. "연출 끄기" 가능 |
| 공정성 | `crypto.getRandomValues`로 뽑음(Math.random 안 씀) |
| 기록 | `kits/draw/history/{자동ID}`: `{ at, picked: [sid], count }`. 최근 30건을 화면 하단에서 볼 수 있다. 교사만 읽고 씀(기존 규칙으로 충분) |
| 명단이 비었을 때 | "학생 명단을 먼저 입력하세요" + 명단 화면 버튼 |

뽑기 계산(`pick(pool, n, excluded, rng)`)은 순수 함수로 분리해 단위 테스트한다.

## 6. 학생 명단 (`#/roster`, `core/roster.js`)

- 처음 입력: "학생 수" 입력 → `s01`~`sNN` 자동 생성 
- 학생 추가(다음 번호), 비활성(전학 등). **삭제 대신 비활성**: 나중에 성적 기록과 연결이 끊기지 않게 한다.
- 저장: `students/{sid}` = `{ number, nickname, active }`. 교사 쓰기는 현재 규칙에서 허용된다.
- `sid` 형식은 `s` + 두 자리 번호(`s01`). 40명 넘는 학급은 없다고 보고 두 자리로 고정.

## 7. 백업과 오류 복사

**명단 CSV 내보내기 (`core/backup.js`)**
- 설정 화면의 "명단 CSV 내려받기": `번호,성별,상태` 열, UTF-8 BOM을 붙여 엑셀에서 한글이 깨지지 않게 한다.
- 파일 이름 `명단_{학급이름}_{YYYYMMDD}.csv`. 1단계에서는 교사 PC로 내려받기만 하고, Drive 보관은 3단계(Drive 연결 후)에 추가한다.
- CSV 만들기(`toCsv(rows)`: 쉼표·따옴표·줄바꿈 처리)는 순수 함수로 테스트한다.

**오류 복사 (`core/errors.js`)**
- `window.onerror`, `unhandledrejection`, Firestore 오류를 모아 화면 아래에 빨간 알림 + "오류 복사" 버튼.
- 복사되는 내용: 시각, 앱 버전(배포 커밋 앞 7자리), 화면 주소, 역할, 브라우저 종류, 오류 메시지·코드·스택, 직전 동작 기록 20줄.
- **넣지 않는 것**: 이메일, uid, 토큰. 복사 전에 한 번 더 걸러 낸다.
- Firestore `permission-denied`는 "권한이 없습니다" 문구로 바꿔 보여 준다.

## 8. 확정: 학생 계정은 3단계에서 발급 (2026-12-09)

키트가 교사 전용이라 1단계에는 학생이 쓸 기능이 없다. 그래서 **학생 계정 발급(`students-admin`)과 학생 로그인 화면은 3단계(학습지)에서 만든다.**
- 1단계 서버 함수는 `config`, `bootstrap-teacher` 2개뿐이다.
- 1단계 명단은 번호만 입력한다. 3단계에서 이 명단으로 계정을 일괄 발급한다.
- CHECKLIST C(학생 권한 실제 점검)는 3단계부터 한다.

## 9. 보안 규칙

1단계는 **규칙을 바꾸지 않는다.** 필요한 경로가 모두 이미 있다.

| 1단계에서 쓰는 경로 | 규칙 |
|---|---|
| `settings/app` | 교사 쓰기 |
| `students/{sid}` | 교사 쓰기 |
| `userPrefs/{교사 uid}` | 교사 본인, 필드·24개 제한 |
| `kits/draw/history/...` | 교사만 |

구현하다 규칙 변경이 필요해지면 ARCHITECTURE.md 11절 순서(문서 7·10절 + 규칙 + 테스트)를 따른다.

## 10. 테스트

| 종류 | 대상 | 실행 |
|---|---|---|
| 보안 규칙 | `tests/rules.test.mjs` 기존 15개 | 에뮬레이터 (tests/README.md) |
| 단위 | `tests/unit.test.mjs`: `move`, `toggle`(24개 상한), `pick`(중복 없음·제외·개수), `toCsv`(쉼표·따옴표·BOM), 오류 정보에서 이메일·uid 제거 | `npx vitest run tests/unit.test.mjs` |
| 화면 | Playwright로 로그인 이후 화면은 Firebase 에뮬레이터(Auth+Firestore)에 붙여 확인: 즐겨찾기 추가→새로고침 유지, 끌어서 순서 변경, 타이머 종료 알림, 제비뽑기 중복 없음 | 작업 공간에서 Claude가 실행 |

체크리스트에 추가할 항목(구현 완료 시 CHECKLIST.md에 반영):
- [ ] ✱ 교사가 아닌 Google 계정 → `#/no-access`, `/api/bootstrap-teacher` 403
- [ ] 타이머: 탭을 다른 창으로 옮겼다 와도 남은 시간이 맞음, 종료 소리가 남
- [ ] 제비뽑기: 제외한 학생이 뽑히지 않음, 기록이 남음
- [ ] 명단 CSV를 엑셀로 열어 한글이 깨지지 않음
- [ ] 일부러 오류를 낸 뒤 "오류 복사" 내용에 이메일이 없음

## 11. 만드는 순서

각 단계 끝에 미리보기 배포(크레딧 미차감)로 확인하고, 운영 배포는 마지막에 한 번만 한다.

1. 뼈대: `index.html`, `netlify.toml`, `core/config.js`, `/api/config`, `core/router.js`, `core/ui.js`, `core/errors.js`
2. 로그인: `core/auth.js`, `bootstrap-teacher`, `_lib/verify.js`, `#/no-access`
3. 명단: `core/roster.js`, 설정 화면, `core/backup.js`
4. 키트 구조: `core/registry.js`, 키트 모음, 키트 실행 화면(전체 화면·닫기)
5. 키트: 타이머 → 제비뽑기
6. 즐겨찾기: `core/favorites.js`, 메인 화면 편집 모드
7. 단위 테스트·화면 테스트, CHECKLIST.md 갱신
8. `INSTALL.md` 설치 안내서(ARCHITECTURE.md 5절 1~7번을 클릭 순서와 화면 위치로 풀어 씀)
9. 교사 설치 → 운영 배포 → CHECKLIST A·B(1~3, 5)·C-2 점검

## 12. 완료 기준

- 교사가 INSTALL.md만 보고 설치를 마치고 Google 로그인으로 메인 화면에 들어간다.
- 명단을 입력하고, 타이머와 제비뽑기를 즐겨찾기에서 한 번 눌러 전체 화면으로 쓴다.
- 다른 기기에서 로그인해도 즐겨찾기 순서가 같다.
- 규칙 테스트 15개와 단위 테스트가 모두 통과한다.
- CHECKLIST.md의 1단계 해당 ✱ 항목이 모두 확인된다.
