# 문항 생성 지침 형식 (edutech-item-guide, version 1)

단원평가 **응시·분석** 화면의 "🪜 성취수준별 다음 도전" 카드에서 **📋 문항 생성 지침 복사** 또는 **⬇ 지침 내려받기**로 받는 JSON이다.
Claude 문항 만들기 스킬에 붙여넣으면, 스킬이 수준마다 문항 세트([edutech-item-set](item-set-format.md))를 하나씩 만든다.
만든 세트는 그 수준의 시험을 열고 그 안의 **문항 파일 가져오기**로 넣는다.

- 만드는 코드: `features/assessment/model.js`의 `itemGuide`, 테스트 `tests/assessment.test.mjs`
- **개인정보 없음**: 학생 번호·별칭·이름은 넣지 않고 인원수만 넣는다.
- 수준은 학생의 **총점 득점률**로 나눈다: `levels.reach` 이상 도달, `levels.support` 이상 보완 필요, 그 아래 집중 지원.

## 전체 모양

```json
{
  "format": "edutech-item-guide",
  "version": 1,
  "source": {
    "exam": "분수 단원평가",
    "subject": "수학", "grade": 3, "semester": 2, "unit": "분수",
    "students": 24,
    "levels": { "reach": 80, "support": 50 },
    "criteria": [ { "code": "4수01-11", "text": "(앱에 등록된 고시 문구)", "rate": 62 } ],
    "usedPrompts": [ "1/3과 1/5 중 더 큰 수는?" ]
  },
  "tiers": [
    {
      "tier": "focus",
      "label": "집중 지원",
      "students": 5,
      "examTitle": "분수 단원평가 다음 도전 (가)",
      "purpose": "보충: 약한 성취기준의 기초 개념을 다시 확인",
      "recommend": { "items": 5, "use": "remedial", "diff": { "basic": 30, "low": 30, "mid": 40, "high": 0, "top": 0 }, "cog": { "know": 50, "apply": 50, "reason": 0 }, "read": "low" },
      "criteria": [ { "code": "4수01-11", "text": "...", "rate": 30, "weak": true } ],
      "misconceptions": [ { "code": "F09", "name": "분모가 클수록 큰 분수", "criterion": "4수01-11", "remedy": "...", "students": 4 } ]
    }
  ],
  "rules": [ "..." ]
}
```

## `source` — 원래 시험
| 필드 | 설명 |
|---|---|
| `exam` | 원래 시험 제목 |
| `subject` `grade` `semester` `unit` | 시험 문항에서 가장 많이 나온 값. 문항 세트의 같은 필드에 그대로 쓴다 |
| `students` | 채점된 학생 수(인원만) |
| `levels` | 성취수준 기준(득점률 %) |
| `criteria[]` | 시험에 나온 성취기준: `code`, `text`(앱에 등록된 문구), `rate`(학급 전체 득점률 %) |
| `usedPrompts[]` | 원래 시험 문제(앞 80자). 같거나 거의 같은 문제를 만들지 않도록 |
| `scope` | (선택) 교사가 응시·분석 화면 "출제 범위"에서 고른 차시: `pages`, `units[].lessons[]`. [edutech-scope](scope-format.md)와 같은 모양. 있으면 그 차시 밖 개념은 쓰지 않고 문항마다 `lesson`·`page`를 단다. 고르지 않으면 없음 |

## `tiers[]` — 수준별 (학생이 있는 수준만, 집중 지원 → 보완 필요 → 도달 순)
| 필드 | 설명 |
|---|---|
| `tier` | `focus`(집중 지원) / `support`(보완 필요) / `reach`(도달) |
| `label` | 교사용 수준 이름. **학생용 제목·문구에는 쓰지 않는다** |
| `students` | 그 수준 학생 수 |
| `examTitle` | 앱이 만든(또는 만들) 수준별 시험 제목. 문항 세트의 `exam.title`에 그대로 쓰면 미리보기에서 어느 시험용인지 알아보기 쉽다. 학생에게 보이는 제목이라 수준 이름 대신 (가)·(나)·(다)를 쓴다 |
| `purpose` | 이 시험의 목적 |
| `recommend.items` | 권장 문항 수(집중 지원 5, 보완 필요 6, 도달 3) |
| `recommend.use` | 문항 용도: `remedial`(보충) / `main`(본평가) / `enrich`(심화) → 세트 문항의 `use` |
| `recommend.diff` | 난이도 비율 %(`basic` `low` `mid` `high` `top`). 3개 키(`low` `mid` `high`)로 와도 받는다 |
| `recommend.cog` | 인지 수준 비율 %(`know` `apply` `reason`) |
| `recommend.read` | 권장 읽기 부담(`low` `mid` `high`) |
| `criteria[]` | 그 수준 학생들의 성취기준별 득점률(`rate` %, 낮은 순). `weak: true`는 도달 기준 미만 → 먼저 다룬다 |
| `misconceptions[]` | 그 수준 학생들이 고른 오개념(많은 순): `code` `name` `criterion` `remedy`, `students`(고른 학생 수). 오답 선택지 진단에 쓴다. 읽기 부담 높은 문항의 오개념 선택은 빼고 센다 |

## `rules[]`
스킬이 지킬 약속(사람이 읽을 수 있는 글). 지금 내용:
1. 수준마다 문항 세트 하나씩, `exam.title`은 `tiers[].examTitle` 그대로.
2. `weak` 성취기준을 먼저, `misconceptions`를 오답 선택지로 진단.
3. `usedPrompts`와 같거나 거의 같은 문제는 만들지 않음.
4. 학생용 제목·문구에 수준 이름(도달·보완 필요·집중 지원)을 쓰지 않음.
5. `source.scope`가 있으면 범위 밖 차시의 개념을 쓰지 않고, 문항마다 `lesson`·`page`를 범위의 값 그대로 단다(앱이 `scope`가 있을 때만 `rules`에 넣는다).
6. 분수·곱셈·나눗셈 같은 수식은 `\(\frac{3}{10}\)`, `\(2 \times 3\)` 형태로 쓴다(`3/10`처럼 슬래시 글자로 쓰면 분수로 그려지지 않음). JSON 안에서는 역슬래시를 두 번(`"\\(\\frac{3}{10}\\)"`). 지원 기호는 [item-set-format.md](item-set-format.md) 참고. *(이 규칙은 아직 앱이 내보내는 지침의 `rules`에는 없고 문서에만 있음. 스킬에는 따로 알려야 한다.)*

## 앱에서의 흐름
1. 원래 시험을 채점한다(응시·분석 → 마감하고 채점).
2. **📝 수준별 시험 만들기**: 학생이 있는 수준마다 공개 전 시험을 만들고 **응시 대상**을 그 수준 학생들로 정한다(시험 구성 화면에서 바꿀 수 있음).
3. **📋 문항 생성 지침 복사** → Claude 스킬에 붙여넣기 → 수준별 문항 세트 JSON.
4. 수준별 시험을 열고 그 안의 **문항 파일 가져오기**에 붙여넣기 → 확인 → 이 시험에 넣기.
5. 시험 구성에서 확인하고 공개. 응시 대상 학생에게만 보이고, 그 학생만 응시할 수 있다(보안 규칙).
