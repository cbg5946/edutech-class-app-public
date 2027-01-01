// 키트 효과음. 소리 파일 없이 브라우저가 직접 만든다(저작권·용량 걱정 없음). 켬/끔은 이 기기에 저장한다.
// 쓰는 법: sfx.play('up') (이름은 아래 SOUNDS), 켜고 끄는 버튼은 soundButton()
// 소리는 사용자가 한 번 누른 뒤에만 난다(브라우저 규칙). sfx.arm()이 첫 누름에 소리 장치를 깨워 둔다.
import { h } from './ui.js';
import { iconEl } from './icons.js';

export const MUTE_KEY = 'kit.sfx.muted';

/** 음 하나: [높이 Hz, 시작 초, 길이 초, 파형, 크기, (끝 높이)] */
export const SOUNDS = {
  tick: [[700, 0, 0.04, 'square', 0.05]],                                  // 돌아가는 동안 똑
  up: [[660, 0, 0.09, 'triangle', 0.18], [880, 0.07, 0.14, 'triangle', 0.18]],   // 점수 +
  down: [[440, 0, 0.09, 'triangle', 0.16], [330, 0.07, 0.14, 'triangle', 0.16]], // 점수 −
  clear: [[500, 0, 0.3, 'sine', 0.14, 200]],                               // 초기화
  pick: [[523, 0, 0.3, 'triangle', 0.24], [659, 0.12, 0.3, 'triangle', 0.24], [784, 0.24, 0.3, 'triangle', 0.24], [1047, 0.36, 0.5, 'triangle', 0.26]],
  shuffle: [0, 1, 2, 3, 4, 5].map((i) => [300 + (i % 3) * 90, i * 0.06, 0.05, 'square', 0.05]),
  place: [[600, 0, 0.1, 'triangle', 0.18, 900]],                           // 자리 한 명 공개
  done: [[523, 0, 0.18, 'triangle', 0.22], [784, 0.14, 0.4, 'triangle', 0.22]],
  question: [[587, 0, 0.14, 'triangle', 0.2], [880, 0.12, 0.3, 'triangle', 0.2]],   // 새 문제
  reveal: [[392, 0, 0.18, 'sine', 0.2], [523, 0.15, 0.18, 'sine', 0.2], [659, 0.3, 0.4, 'sine', 0.2]],
  join: [[880, 0, 0.12, 'sine', 0.1]],                                     // 입장 요청 알림(작게)
  close: [[660, 0, 0.12, 'triangle', 0.16], [440, 0.1, 0.25, 'triangle', 0.16]],
};

/** 효과음 장치. 시험에서는 storage·AC(소리 장치 흉내)를 넣어 쓴다 */
/** defaultMuted: 이 기기에 켬/끔을 저장한 적이 없을 때 처음 상태(빠른 투표 학생 화면은 꺼 둔 채 시작) */
export function createSfx({ storage = globalThis.localStorage, AC = globalThis.AudioContext || globalThis.webkitAudioContext, now = () => Date.now(), defaultMuted = false } = {}) {
  let ac = null;
  const lastAt = new Map();
  const read = () => { try { const v = storage?.getItem(MUTE_KEY); return v == null ? defaultMuted : v === '1'; } catch { return defaultMuted; } };
  let muted = read();
  const listeners = new Set();
  const wake = () => {
    if (!ac && AC) { try { ac = new AC(); } catch { ac = null; } }
    ac?.resume?.();
    return ac;
  };
  function play(name, { minGap = 0, vol = 1 } = {}) {
    const notes = SOUNDS[name];
    if (muted || !notes || !ac) return false;
    const t0 = now();
    if (minGap && lastAt.has(name) && t0 - lastAt.get(name) < minGap) return false;   // 너무 자주 울리지 않게
    lastAt.set(name, t0);
    for (const [freq, at, len, type, v, to = freq] of notes) {
      const t = ac.currentTime + at;
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (to !== freq) o.frequency.exponentialRampToValueAtTime(to, t + len);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(Math.max(0.0002, v * vol), t + 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + len);
      o.connect(g).connect(ac.destination);
      o.start(t);
      o.stop(t + len + 0.02);
    }
    return true;
  }
  return {
    play,
    wake,
    isMuted: () => muted,
    setMuted(v) {
      muted = !!v;
      try { storage?.setItem(MUTE_KEY, muted ? '1' : '0'); } catch { /* 저장 공간이 없으면 이번만 */ }
      if (!muted) wake();
      listeners.forEach((f) => f(muted));
    },
    onChange(f) { listeners.add(f); return () => listeners.delete(f); },
    /** 첫 누름·키 입력에 소리 장치를 깨운다. 화면을 닫을 때 돌려받은 함수를 부른다 */
    arm(doc = globalThis.document) {
      const go = () => wake();
      doc.addEventListener('pointerdown', go, { once: true, capture: true });
      doc.addEventListener('keydown', go, { once: true, capture: true });
      return () => { doc.removeEventListener('pointerdown', go, { capture: true }); doc.removeEventListener('keydown', go, { capture: true }); };
    },
  };
}

export const sfx = createSfx();

/** "소리 켜짐/꺼짐" 버튼. 어느 키트에서 바꿔도 같은 설정이다. 화면을 닫을 때 button.dispose()를 부른다 */
export function soundButton(dev = sfx) {
  const b = h('button', { type: 'button', class: 'btn ghost', 'data-test': 'sfx-mute', onclick: () => dev.setMuted(!dev.isMuted()) });
  const draw = (m) => { b.replaceChildren(iconEl(m ? 'volume-off' : 'volume', 20), m ? ' 소리 꺼짐' : ' 소리 켜짐'); b.setAttribute('aria-pressed', String(m)); };
  draw(dev.isMuted());
  const off = dev.onChange(draw);
  b.dispose = off;
  return b;
}
