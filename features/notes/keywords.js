// 누가기록 영역별 키워드 기본값과 문장 넣기·빼기 계산(화면과 무관). tests/notes.test.mjs. STAGE14.md 4절.
// 교사가 설정에서 고치기 전까지 쓰는 값이다. 키는 model.js DEFAULT_AREAS의 id.

export const KEY_MAX = 12;
export const SENTENCE_MAX = 100;
export const KEYWORDS_PER_AREA = 20;

const list = (rows) => rows.map(([key, text]) => ({ key, text }));
export const DEFAULT_KEYWORDS = {
  learn: list([
    ['발표', '수업 시간에 자신의 생각을 또렷하게 발표함.'],
    ['경청', '선생님과 친구의 말을 끝까지 귀 기울여 들음.'],
    ['질문', '궁금한 점을 스스로 찾아 질문함.'],
    ['집중', '수업 시간 내내 집중하여 활동에 참여함.'],
    ['과제 완성', '맡은 과제를 스스로 끝까지 해냄.'],
    ['모둠 활동', '모둠 활동에서 의견을 내고 친구들과 함께 과제를 해결함.'],
    ['이해', '새로 배운 내용을 잘 이해하고 문제에 적용함.'],
    ['끈기', '어려운 문제도 포기하지 않고 여러 번 시도함.'],
    ['추가 설명', '배운 내용을 이해하는 데 추가 설명이 필요했음.'],
    ['과제 미완성', '주어진 시간 안에 과제를 마치지 못해 남은 부분을 함께 확인함.'],
  ]),
  life: list([
    ['책임감', '맡은 역할을 책임감 있게 해냄.'],
    ['규칙', '학급 규칙과 약속을 잘 지킴.'],
    ['정리 정돈', '자기 자리와 물건을 스스로 정리함.'],
    ['청소', '맡은 구역을 끝까지 깨끗하게 청소함.'],
    ['인사', '선생님과 친구들에게 먼저 밝게 인사함.'],
    ['시간 약속', '정해진 시간을 지켜 활동을 준비함.'],
    ['자기 관리', '준비물과 해야 할 일을 스스로 챙김.'],
    ['솔선수범', '학급에 필요한 일을 먼저 나서서 함.'],
    ['준비물', '준비물을 챙기지 못해 미리 확인하도록 안내함.'],
    ['감정 조절', '속상한 마음을 가라앉히는 데 도움이 필요했음.'],
  ]),
  peer: list([
    ['배려', '친구의 처지를 생각하며 배려하는 말과 행동을 함.'],
    ['도움', '어려움을 겪는 친구를 먼저 도와줌.'],
    ['협력', '친구들과 역할을 나누어 힘을 모음.'],
    ['존중', '자신과 다른 친구의 의견을 존중함.'],
    ['어울림', '여러 친구와 두루 어울려 지냄.'],
    ['이끌기', '친구들의 의견을 모아 활동을 이끎.'],
    ['갈등 해결', '친구와 생긴 다툼을 대화로 풀어 감.'],
    ['사과', '자신의 잘못을 인정하고 친구에게 먼저 사과함.'],
    ['다툼', '친구와 의견이 부딪혀 다툼이 있었고 함께 이야기를 나눔.'],
    ['혼자 있음', '쉬는 시간에 혼자 있는 모습이 보여 살펴봄.'],
  ]),
  talent: list([
    ['미술', '색과 모양을 살려 자신의 생각을 작품으로 표현함.'],
    ['음악', '노래와 악기 연주에 즐겁게 참여함.'],
    ['체육', '운동 기능을 익히려 노력하고 경기에 적극적으로 참여함.'],
    ['글쓰기', '자신의 경험과 생각을 글로 자세히 표현함.'],
    ['독서', '책을 즐겨 읽고 읽은 내용을 친구들과 나눔.'],
    ['만들기', '재료의 특징을 살려 창의적으로 만듦.'],
    ['탐구', '궁금한 것을 관찰하고 실험하며 탐구함.'],
    ['컴퓨터', '디지털 도구를 활용해 결과물을 만듦.'],
    ['진로 관심', '관심 있는 직업을 스스로 찾아보고 소개함.'],
  ]),
  etc: list([
    ['가정 연락', '학교생활에 대해 가정에 연락함.'],
    ['학생 상담', '학생과 상담을 진행함.'],
    ['보호자 상담', '보호자와 상담을 진행함.'],
    ['건강', '몸이 불편하다고 하여 상태를 확인함.'],
    ['칭찬', '잘한 일을 학급 친구들 앞에서 칭찬함.'],
  ]),
};

/** 설정 칸의 한 줄 "키워드: 문장" → {key, text}. 쌍점이 없으면 줄 전체가 키워드이자 문장. 빈 줄은 null */
export function parseKeyword(line) {
  const s = String(line ?? '').trim();
  const m = s.match(/^([^:：]{1,12})[:：](?!\d)\s*(.+)$/);   // 9:30 같은 시각은 나누지 않는다
  return cleanKeyword(m ? { key: m[1], text: m[2] } : { key: s, text: s });
}
export const keywordLine = (k) => (k.key === k.text ? k.text : `${k.key}: ${k.text}`);

function cleanKeyword(k) {
  const text = String(k?.text ?? '').replace(/\s+/g, ' ').trim().slice(0, SENTENCE_MAX);
  const key = String(k?.key ?? '').replace(/\s+/g, ' ').trim() || text;
  return text ? { key: key === text ? text : key.slice(0, KEY_MAX), text } : null;
}

/** 저장된 설정 → 그 영역의 키워드. 정한 적이 없으면 기본값 뒤에 예전의 '자주 쓰는 문구'를 붙인다. 모두 지운 영역은 빈 목록 */
export function keywordsOf(areaId, saved, oldPhrases) {
  const src = Array.isArray(saved) ? saved
    : [...(Object.hasOwn(DEFAULT_KEYWORDS, areaId) ? DEFAULT_KEYWORDS[areaId] : []), ...(Array.isArray(oldPhrases) ? oldPhrases : []).map(parseKeyword)];
  const seen = new Set();
  return src.map(cleanKeyword).filter((k) => k && !seen.has(k.text) && seen.add(k.text)).slice(0, KEYWORDS_PER_AREA);
}

/** 글 안에서 문장이 통째로 있는 자리(앞뒤가 글의 끝이거나 빈칸). 없으면 -1 */
function placeOf(text, sentence) {
  for (let i = text.indexOf(sentence); i >= 0; i = text.indexOf(sentence, i + 1)) {
    const before = text[i - 1]; const after = text[i + sentence.length];
    if ((before === undefined || /\s/.test(before)) && (after === undefined || /\s/.test(after))) return i;
  }
  return -1;
}
export const hasSentence = (text, sentence) => placeOf(text, sentence) >= 0;

/** 키워드를 눌렀을 때의 새 글. 없으면 끝에 붙이고 있으면 뺀다. 한도를 넘으면 null(문장을 자르지 않는다) */
export function toggleSentence(text, sentence, max) {
  const i = placeOf(text, sentence);
  if (i >= 0) {
    const head = text.slice(0, i); const tail = text.slice(i + sentence.length);
    return (/\s$/.test(head) || !head ? head + tail.replace(/^ /, '') : head + tail).trimEnd();
  }
  const base = text.trimEnd();
  const out = base ? `${base}${/\n$/.test(text) ? '\n' : ' '}${sentence}` : sentence;
  return out.length > max ? null : out;
}
