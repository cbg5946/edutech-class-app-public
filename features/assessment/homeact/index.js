// 보호자 안내문에 넣을 "집에서 할 활동". 오개념 코드로 찾는다. 글은 과목별 파일에 있다(AI 초안).
// 각 항목: note(헷갈린 점) / act(집에서 5분 활동) / say(이렇게 말하면 됐어요). 모두 보호자에게 보이는 글이다.
import math from './math.js';
import korean from './korean.js';
import social from './social.js';
import science from './science.js';
import english from './english.js';

export const HOME_LIMITS = { note: 90, act: 220, say: 90 };
const ALL = { ...math, ...korean, ...social, ...science, ...english };

/** 코드(예: 5N02, KO3-01)에 맞는 { note, act, say }. 없으면 null */
export function homeActOf(code) {
  const v = ALL[String(code || '').trim()];
  return v ? { note: v[0], act: v[1], say: v[2] } : null;
}
/** 시험 안내문에서 쓸 코드가 몇 개나 있는지 세는 용도(시험·점검) */
export const HOME_CODES = Object.keys(ALL);
