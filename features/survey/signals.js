// 교우 관계 조사 신호 판별(순수 함수). 화면(교사 브라우저)과 서버 함수(survey-submit)가 같은 파일을 쓴다. STAGE12.md 7절.
// 점수와 단어 목록으로만 판별한다. 글을 외부 AI로 보내지 않는다. 진단·판정이 아니라 살펴볼 학생을 고르는 정렬용이다.

export const SELF_IDS = ['s1', 's2', 's3', 's4'];
export const PICK_IDS = ['p1', 'p2', 'p3'];
/** 교실 분위기 문항(긍정 문구, 4단계). 마음 체크 합계와 따로 저장한다 */
export const EXTRA_IDS = ['x1', 'x2', 'x3', 'x4'];
/** 이 이유가 하나라도 있으면 '바로 확인'(빨강) */
export const RED_REASONS = ['talk', 'strong', 'allLow'];

/**
 * 다시 제출했을 때 신호 상태. prev: 이전 신호 문서 { level, reasons, ack }, sig: 새 판별 { level, reasons }
 * 이미 확인한 신호라도 단계가 오르거나 새 이유가 생기면 다시 확인 대상이 되고, 새 빨강 이유면 알림(notify)을 보낸다
 */
export function nextFlagState(prev, sig) {
  if (!sig.level) return { ack: true, notify: false };
  const old = prev?.reasons || [];
  const fresh = sig.reasons.filter((r) => !old.includes(r));
  const notify = sig.level === 'red' && (prev?.level !== 'red' || fresh.some((r) => RED_REASONS.includes(r)));
  const ack = !notify && prev?.ack === true && prev?.level === sig.level && fresh.length === 0;
  return { ack, notify };
}

export const DEFAULT_SETTINGS = {
  pickMax: 3, lowTotal: 8, dropBy: 4, lowBelong: 1, minGapDays: 14,
  mode: 'fixed', relativeN: 3, pinGate: true, showHelpLine: true, extraSignal: 'orange',
};

/** 설정 문서 값 → 범위를 지킨 기준값 */
export function normSettings(raw = {}) {
  const num = (v, d, lo, hi) => {
    const n = Math.trunc(Number(v));
    return Number.isFinite(n) && v != null && v !== '' ? Math.min(hi, Math.max(lo, n)) : d;
  };
  const d = DEFAULT_SETTINGS;
  return {
    pickMax: num(raw.pickMax, d.pickMax, 2, 5),
    lowTotal: num(raw.lowTotal, d.lowTotal, 4, 12),
    dropBy: num(raw.dropBy, d.dropBy, 1, 12),
    lowBelong: num(raw.lowBelong, d.lowBelong, 1, 3),
    minGapDays: num(raw.minGapDays, d.minGapDays, 0, 90),
    mode: raw.mode === 'relative' ? 'relative' : 'fixed',
    relativeN: num(raw.relativeN, d.relativeN, 1, 10),
    pinGate: raw.pinGate !== false,
    showHelpLine: raw.showHelpLine !== false,
    extraSignal: raw.extraSignal === 'off' ? 'off' : 'orange',
  };
}

// ----- 글 속 단어 (정렬용: 못 잡는 표현과 잘못 잡는 표현이 반드시 있다) -----
// 강한 단어: 자해·죽음, 학대·폭력·괴롭힘 피해 표현. 일반 걱정어: 힘듦·외로움·놀림 같은 표현.
export const STRONG_WORDS = ['죽고싶', '죽을까', '죽어버리', '죽어야', '자살', '자해', '사라지고싶', '없어지고싶', '없어졌으면', '살기싫', '살고싶지않', '삶을끝', '끝내고싶',
  '목숨', '손목을', '학대', '맞았', '맞고있', '때려요', '때립니다', '때렸', '협박', '돈을뺏', '뺏어', '성추행', '몸을만', '왕따', '따돌림', '따돌려'];
export const WORRY_WORDS = ['힘들', '외롭', '혼자', '싫어', '놀려', '놀림', '무시', '짜증', '슬프', '눈물', '울었', '무서', '불안', '걱정', '괴롭', '욕을', '미워', '아무도', '학교가기싫', '가기싫'];

/** 공백·문장부호·반복 자모를 없애 비교하기 좋게 만든다 */
export const normText = (t) => String(t ?? '').toLowerCase().replace(/[\s.,!?~…·'"“”‘’()\-_:;/\\]+/g, '').replace(/[ㅋㅎㅠㅜ]+/g, '');

/** 'strong' | 'worry' | null */
export function scanText(text) {
  const t = normText(text);
  if (!t) return null;
  if (STRONG_WORDS.some((w) => t.includes(w))) return 'strong';
  if (WORRY_WORDS.some((w) => t.includes(w))) return 'worry';
  return null;
}

// ----- 마음 체크 점수 -----
const okScore = (v) => Number.isInteger(v) && v >= 1 && v <= 4;

/** 합계(4~16). 건너뛴 문항이 2개 이상이면 null. 하나만 건너뛰면 평균으로 채운 값 */
export function selfTotal(self) {
  const vals = SELF_IDS.map((k) => self?.[k]).filter(okScore);
  if (vals.length < 3) return null;
  return Math.round((vals.reduce((a, b) => a + b, 0) / vals.length) * 4);
}

/** 제출 때 바로 판별하는 신호(서버 함수와 화면이 같이 씀). level: 'red' | 'orange' | null, reasons: 코드 목록 */
export function submitSignals(care, peers, settings = DEFAULT_SETTINGS) {
  const reasons = [];
  const self = care?.self || {};
  const scan = scanText(care?.msg);
  if (care?.talk === true) reasons.push('talk');
  if (scan === 'strong') reasons.push('strong');
  if (SELF_IDS.every((k) => self[k] === 1)) reasons.push('allLow');
  const red = reasons.length > 0;
  const total = selfTotal(self);
  if (total != null && total <= settings.lowTotal && settings.mode !== 'relative') reasons.push('lowTotal');
  if (self.s2 === 1 && self.s4 === 1) reasons.push('s2s4');
  if (scan === 'worry') reasons.push('worry');
  if (peers?.belong != null && peers.belong <= settings.lowBelong && total != null && total <= settings.lowTotal) reasons.push('belongSelf');
  // 교실 분위기: 가장 낮은 답(1)이면 관심 필요까지만. 설정에서 끌 수 있다. x1(아침 컨디션)은 신호로 쓰지 않는다
  if (settings.extraSignal !== 'off') {
    const ex = care?.extra || {};
    if (ex.x2 === 1) reasons.push('xWords');
    if (ex.x3 === 1) reasons.push('xLeft');
    if (ex.x4 === 1) reasons.push('xUnsafe');
  }
  const level = red ? 'red' : reasons.length ? 'orange' : null;
  return { level, reasons };
}

/** 이유 코드 → 교사에게 보이는 쉬운 말 */
export const REASON_TEXT = {
  talk: '선생님과 따로 이야기하고 싶다고 했어요',
  strong: '선생님께 쓴 글에 살펴봐야 할 표현이 있어요',
  allLow: '마음 체크 4문항이 모두 가장 낮아요',
  lowTotal: '마음 체크 합계가 낮아요',
  s2s4: '기분이 좋지 않고 이야기할 사람도 없다고 했어요',
  worry: '선생님께 쓴 글에 걱정이 담겨 있어요',
  belongSelf: '소속감과 마음 체크가 함께 낮아요',
  drop: '지난 조사보다 마음 체크 합계가 많이 내려갔어요',
  belongZero: '소속감이 낮고 친구에게 선택받지 못했어요',
  zero: '이번에 친구에게 한 번도 선택받지 못했어요',
  twoLow: '두 번 연속 선택받은 친구가 1명 이하예요',
  noMutual: '서로 선택한 친구가 없어요',
  missed2: '두 번 연속 응답하지 않았어요',
  relLow: '마음 체크 합계가 학급에서 가장 낮은 쪽이에요',
  xWords: '친구들이 고운 말을 쓰지 않는다고 했어요',
  xLeft: '놀이나 활동에 끼지 못한다고 했어요',
  xUnsafe: '학교에서 몸이 안전하지 않다고 했어요',
};
export const LEVEL_TEXT = { red: '■ 바로 확인', orange: '▲ 관심 필요', yellow: '● 계속 지켜보기' };
