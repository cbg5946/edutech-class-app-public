// 3학년 분수 시작 세트: PRD "3학년 분수 시작 세트 (초안)"의 오개념 13개와 예시 문항 8개를 그대로 옮긴 것.
// PRD에서 모두 "AI 제안, 검증 전" 상태이므로 오개념은 verified: false, 문항은 status: 'draft', source: 'ai'로 들어간다.
// 성취기준 문구는 여기 없다. 교사가 고시 원문을 등록해야 문항을 불러올 수 있다(코드로 연결).
// 학생용 피드백·해설은 PRD에 없으므로 비워 두고, PRD의 "진단"은 교사용 진단 메모(note)에 넣는다.

export const STARTER_CODES = ['4수01-09', '4수01-10', '4수01-11'];

// [id, 성취기준 코드, 오개념, 전형적 오답, 보충 지도 방향]
const MIS = [
  ['F01', '4수01-09', '똑같이 나누지 않은 조각도 분수로 나타냄', '크기가 다른 4조각 중 1조각을 1/4이라고 함', '똑같이 나누었는지 먼저 확인하기, 조각 겹쳐 보기'],
  ['F02', '4수01-09', '부분을 전체가 아니라 나머지 부분과 비교', '4조각 중 1조각을 1/3로 씀', '분모는 "전체 조각 수"임을 말로 확인'],
  ['F03', '4수01-09', '분자·분모 자리 혼동', '4분의 1을 4/1로 씀', '"몇 분의 몇" 읽기와 쓰기 순서 연결'],
  ['F04', '4수01-09', '이산량 분수에서 묶음 수와 개수 혼동', '12의 1/4을 4개 또는 1개라고 함', '실제로 묶어 보고 "한 묶음에 몇 개?" 묻기'],
  ['F05', '4수01-10', '분수는 항상 1보다 작다', '가분수를 분수가 아니라고 함', '수직선에서 1을 넘는 분수 찾기'],
  ['F06', '4수01-10', '대분수의 자연수 부분이 "1이 몇 개"인지 모름', '2 1/3을 3/3 또는 21/3로 바꿈', '1 = 3/3을 그림으로 확인하고 조각 세기'],
  ['F07', '4수01-10', '가분수를 대분수로 바꿀 때 분자에서 분모를 빼기만 함', '7/4을 3 1/4로 바꿈', '1/4이 4개 모이면 1이 됨을 조각으로 묶기'],
  ['F08', '4수01-10', '분수를 단위분수의 모임으로 보지 못함', '5/8을 1/8이 8개인 수라고 함', '1/8 조각을 하나씩 세어 5/8 만들기'],
  ['F09', '4수01-11', '분모가 클수록 큰 분수 (자연수 크기를 그대로 적용)', '1/6이 1/4보다 크다고 함', '같은 크기 띠를 4조각·6조각으로 나눠 비교'],
  ['F10', '4수01-11', '분자만 보고 비교', '분자가 같으면 크기도 같다고 함', '조각 수와 조각 크기를 함께 보기'],
  ['F11', '4수01-11', '단위분수 비교 규칙을 다른 분수에도 적용', '분모가 같아도 분자가 작을수록 크다고 함', '같은 크기 조각이 몇 개인지 세기'],
  ['F12', '4수01-11', '분모가 같으면 크기가 같다', '3/7과 5/7이 같다고 함', '분모는 조각 크기, 분자는 조각 수임을 구분'],
  ['F13', '4수01-11', '전체 크기가 다른데 분수만 비교', '큰 피자의 1/4과 작은 피자의 1/4이 같다고 함', '분수 비교는 같은 전체에서만 가능함을 확인'],
];

export const STARTER_MIS = MIS.map(([code, ccode, name, typical, remedy]) => ({
  id: code, code, ccode, subject: '수학', unit: '', name, desc: '', typical, remedy, basis: 'ai', verified: false,
}));

// 선택지: [글, 판정, 오개념 ID 또는 null, 진단]
const C = (text, verdict, mid, note) => ({ text, verdict, mid, note });
const ITEMS = [
  { code: '4수01-09', cog: 'apply', diff: 'low', use: 'main', prompt: '피자 한 판을 똑같이 4조각으로 나누어 1조각을 먹었습니다. 먹은 양을 분수로 나타내면?', choices: [
    C('1/4', 'correct', null, ''), C('1/3', 'mis', 'F02', '먹은 1조각을 남은 3조각과 비교'), C('4/1', 'mis', 'F03', '분자·분모 자리 혼동'), C('3/4', 'slip', null, '묻는 대상(먹은 양)을 남은 양과 혼동')] },
  { code: '4수01-09', cog: 'apply', diff: 'mid', use: 'main', prompt: '사탕 12개의 1/4은 몇 개인가요?', choices: [
    C('3개', 'correct', null, ''), C('4개', 'mis', 'F04', '묶음 수(4)를 답으로 고름'), C('1개', 'mis', 'F04', '묶음 하나를 사탕 하나로 봄'), C('8개', 'slip', null, '12에서 4를 뺌')] },
  { code: '4수01-10', cog: 'know', diff: 'low', use: 'main', prompt: '5/8은 1/8이 몇 개인 수인가요?', choices: [
    C('5개', 'correct', null, ''), C('8개', 'mis', 'F08', '분모를 개수로 봄'), C('3개', 'slip', null, '8에서 5를 뺌'), C('13개', 'slip', null, '5와 8을 더함')] },
  { code: '4수01-10', cog: 'apply', diff: 'mid', use: 'main', prompt: '7/4을 대분수로 나타내면?', choices: [
    C('1 3/4', 'correct', null, ''), C('1 1/4', 'partial', null, '1은 만들었으나 남은 조각 수를 잘못 셈'), C('7 1/4', 'mis', 'F06', '분자를 자연수 부분으로 옮김'), C('3 1/4', 'mis', 'F07', '7에서 4를 빼기만 함')] },
  { code: '4수01-10', cog: 'apply', diff: 'mid', use: 'main', prompt: '2 1/3을 가분수로 나타내면?', choices: [
    C('7/3', 'correct', null, ''), C('6/3', 'partial', null, '2 = 6/3은 알지만 1/3을 빠뜨림'), C('3/3', 'mis', 'F06', '자연수 2를 분자에 그대로 더함'), C('21/3', 'mis', 'F06', '자연수와 분자를 이어 붙임')] },
  { code: '4수01-11', cog: 'reason', diff: 'mid', use: 'main', prompt: '1/4과 1/6 중 더 큰 것과 그 이유를 고르세요.', choices: [
    C('1/4, 전체를 적게 나눌수록 한 조각이 커서', 'correct', null, ''), C('1/4, 4가 6보다 작아서', 'partial', null, '답은 맞았지만 이유를 모름'),
    C('1/6, 6이 4보다 커서', 'mis', 'F09', '자연수 크기를 그대로 적용'), C('두 분수는 분자가 같아서 크기가 같음', 'mis', 'F10', '분자만 보고 비교')] },
  { code: '4수01-11', cog: 'know', diff: 'low', use: 'main', prompt: '3/7과 5/7 중 더 큰 것은?', choices: [
    C('5/7', 'correct', null, ''), C('3/7', 'mis', 'F11', '단위분수 규칙을 거꾸로 적용'), C('두 분수의 크기가 같다', 'mis', 'F12', '분모가 같으면 같다고 봄'), C('비교할 수 없다', 'slip', null, '')] },
  { code: '4수01-11', cog: 'reason', diff: 'high', use: 'enrich', prompt: '1/□가 1/5보다 크고 1/2보다 작을 때, □에 들어갈 수 있는 자연수를 모두 고르면?', choices: [
    C('3, 4', 'correct', null, ''), C('3', 'partial', null, '조건에 맞는 수를 일부만 찾음'), C('2, 3, 4, 5', 'partial', null, '경계값(같은 경우)까지 포함'), C('6, 7', 'mis', 'F09', '분모가 클수록 크다고 봄')] },
];

/** 배점 2점(정답 2, 부분 이해 1, 나머지 0) 문항으로 바꾼다. codeToCid: {'4수01-09': cid} */
export function starterItems(codeToCid) {
  return ITEMS.map((x) => ({
    subject: '수학', grade: 3, semester: null, unit: '', cid: codeToCid[x.code], cid2: [], element: '',
    cog: x.cog, diff: x.diff, read: 'low', points: 2, prompt: x.prompt, explain: '', explainT: '',
    choices: x.choices.map((c) => ({ text: c.text, verdict: c.verdict, score: c.verdict === 'correct' ? 2 : c.verdict === 'partial' ? 1 : 0, mid: c.mid, fb: '', note: c.note })),
    source: 'ai', status: 'draft', version: 1, use: x.use, curriculum: '2022', starter: true,
  }));
}
