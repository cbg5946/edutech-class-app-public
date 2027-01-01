// 교우 관계 화면 공통 PIN 잠금: 분석·살펴볼 학생 화면이 같이 쓴다. 한 번 열면 5분 동안(쓰는 동안 연장) 다시 묻지 않고, 자리를 비우면 닫는다. STAGE12.md 10절.
import { h } from '../../core/ui.js';
import { confirmPin, pinReady } from '../../core/lock.js';

export const GATE_MS = 5 * 60 * 1000;
let until = 0;
const isOpen = () => Date.now() < until;

export const lockSurvey = () => { until = 0; };

/** 돌려줌: 'ok'(열림) | 'cancel'(취소·틀림) | 'nopin'(PIN을 아직 안 정함). 설정에서 잠금을 끄면 항상 'ok' */
export async function openGate(ctx, settings, message = '교우 관계 결과를 열려면 PIN을 입력하세요') {
  if (!settings.pinGate) { until = Date.now() + GATE_MS; return 'ok'; }
  if (isOpen()) { until = Date.now() + GATE_MS; return 'ok'; }
  if (!(await pinReady(ctx))) return 'nopin';
  if (!(await confirmPin(ctx, message))) return 'cancel';
  until = Date.now() + GATE_MS;
  return 'ok';
}

/** 쓰지 않은 채 5분이 지나면 잠그고 onIdle을 부른다. 돌려줌: 해제 함수 */
export function watchIdle(onIdle) {
  let t;
  const bump = () => { if (isOpen()) until = Date.now() + GATE_MS; clearTimeout(t); t = setTimeout(() => { lockSurvey(); onIdle(); }, GATE_MS); };
  const events = ['pointerdown', 'keydown', 'scroll'];
  events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));
  bump();
  return () => { clearTimeout(t); events.forEach((ev) => window.removeEventListener(ev, bump)); };
}

export const needPinCard = () => h('section', { class: 'card' }, h('h2', {}, 'PIN이 필요합니다'),
  h('p', {}, '교우 관계 결과는 민감한 내용이라 PIN을 확인한 뒤에만 열립니다. 먼저 설정에서 화면 잠금 PIN을 정해 주세요.'),
  h('a', { class: 'btn primary', href: '#/settings' }, '설정으로'));
