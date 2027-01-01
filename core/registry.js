// 기능 목록. 새 기능 = 파일 추가 + 여기에 한 줄.
// 키트 목록(키트 모음). 링크 탭은 키트가 아니라 core/linkstab.js(#/links)에서 연다.
import timer from '../features/kits/timer.js';
import draw from '../features/kits/draw.js';
import seats from '../features/kits/seats.js';
import wordcloud from '../features/kits/wordcloud.js';
import quiz from '../features/kits/quiz.js';
import scoreboard from '../features/kits/scoreboard.js';
import roulette from '../features/kits/roulette.js';
import prize from '../features/kits/prize.js';
import poll from '../features/kits/poll.js';

export const modules = [
  timer,
  draw,
  seats,
  wordcloud,
  quiz,
  scoreboard,
  roulette,
  prize,
  poll,
];

const byName = (a, b) => a.name.localeCompare(b.name, 'ko');
export const kits = () => modules.filter((m) => m.kind === 'kit').sort(byName);
export const byId = (id) => modules.find((m) => m.id === id);
