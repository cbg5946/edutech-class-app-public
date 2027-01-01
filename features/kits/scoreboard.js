// 키트: 점수판. 팀별 점수를 크게 보여 준다. 활성 팀을 키보드로 고르고 스페이스로 +1, 백스페이스로 −1.
// 마우스 없이도 쓸 수 있게 만들었다. Firestore에 저장하지 않는다. 팀 수·점수는 localStorage(새로고침해도 유지).
import { h } from '../../core/ui.js';
import { iconEl } from '../../core/icons.js';
import { sfx, soundButton } from '../../core/sfx.js';

export const MIN_TEAMS = 2;
export const MAX_TEAMS = 8;
const KEY = 'kit.scoreboard';
export const NAME_MAX = 12;
export const TAP_GATE_MS = 500;

/** 화면에 보일 팀 이름. 비어 있으면 "1팀", "2팀" */
export const teamName = (names, i) => String(names[i] ?? '').trim() || `${i + 1}팀`;

/** 팀 수를 바꾼다. 늘리면 0점을 채우고, 줄이면 뒤쪽을 버린다. */
export function resizeScores(scores, n) {
  const k = Math.min(MAX_TEAMS, Math.max(MIN_TEAMS, Math.trunc(Number(n)) || MIN_TEAMS));
  return Array.from({ length: k }, (_, i) => scores[i] ?? 0);
}

/** i번 팀 점수에 delta를 더한 새 배열. 범위 밖 번호는 그대로. */
export function addScore(scores, i, delta) {
  if (!(i >= 0 && i < scores.length)) return scores;
  const next = [...scores];
  next[i] += Math.trunc(delta) || 0;
  return next;
}

/** 가장 높은 점수의 팀 번호들(0점뿐이면 없음). 공동 1등이면 여럿. */
export function leaders(scores) {
  const top = Math.max(...scores);
  return top > 0 ? scores.flatMap((s, i) => (s === top ? [i] : [])) : [];
}

/** 화면에 한 줄로 놓이는 칸 수(styles/base.css의 .sb-board[data-n]과 같아야 한다) */
export function gridCols(n) {
  if (n >= 7) return 4;
  if (n === 3 || n >= 5) return 3;
  return 2;
}

/** 방향키로 활성 팀 옮기기. 칸 배치대로 이동하고, 끝에서는 멈춘다. */
export function moveActive(i, n, key) {
  const cols = gridCols(n);
  const row = Math.floor(i / cols);
  const col = i % cols;
  let j = i;
  if (key === 'ArrowLeft' && col > 0) j = i - 1;
  else if (key === 'ArrowRight' && col < cols - 1 && i + 1 < n) j = i + 1;
  else if (key === 'ArrowUp' && row > 0) j = i - cols;
  else if (key === 'ArrowDown' && i + cols < n) j = i + cols;
  return j;
}

/** 같은 팀·같은 방향의 눌림을 ms 안에서는 한 번만 센다(손 떨림·여러 손가락·더블탭). 다른 팀·반대 방향은 막지 않는다. */
export function makeGate(ms = 500, now = () => performance.now()) {
  const last = new Map();
  return (key) => {
    const t = now();
    if (last.has(key) && t - last.get(key) < ms) return false;
    last.set(key, t);
    return true;
  };
}

function load() {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '{}');   // 예전에 저장한 step 값은 읽지 않는다(항상 1점)
    const raw = Array.isArray(v.scores) ? v.scores.map((n) => Math.trunc(Number(n)) || 0) : [];
    const names = Array.isArray(v.names) ? v.names.slice(0, MAX_TEAMS).map((n) => String(n ?? '').slice(0, NAME_MAX)) : [];
    return { scores: resizeScores(raw, raw.length || 4), names };
  } catch { return { scores: [0, 0, 0, 0], names: [] }; }
}

const typing = (t) => t instanceof Element && !!t.closest('input, textarea, select, [contenteditable]');

function mount(el) {
  const st = load();
  let active = 0;
  let asking = false;   // 초기화 확인 중이거나
  let editing = false;  // 이름 설정이 열려 있으면 키로 점수가 바뀌지 않는다
  const undo = [];      // 이전 점수 배열들 (되돌리기)
  const disarm = sfx.arm();
  const muteBtn = soundButton();
  const save = () => localStorage.setItem(KEY, JSON.stringify({ scores: st.scores, names: st.names }));

  const board = h('div', { class: 'sb-board', 'data-test': 'sb-board' });
  const teamSeg = h('div', { class: 'sb-seg', role: 'group', 'aria-label': '팀 수' });
  const undoBtn = h('button', { type: 'button', class: 'btn', onclick: () => {
    if (undo.length) { st.scores = undo.pop(); save(); draw(); }
  } }, '되돌리기');
  const namesBtn = h('button', { type: 'button', class: 'btn', 'aria-expanded': 'false', 'data-test': 'sb-names-btn', onclick: () => {
    editing = !editing; drawNames(); draw();
  } }, '팀 이름');
  const namesPanel = h('div', { class: 'row sb-controls sb-names', hidden: true, 'data-test': 'sb-names' });
  const resetArea = h('span', { class: 'row sb-reset' });
  const hint = h('div', { class: 'sb-hint muted' }, '스페이스 +1 · 백스페이스 −1 · 방향키·숫자로 팀 고르기');

  function drawNames() {
    namesPanel.hidden = !editing;
    namesBtn.setAttribute('aria-expanded', String(editing));
    namesBtn.classList.toggle('on', editing);
    if (!editing) return;
    if (namesPanel.childElementCount) return;   // 입력 중에 다시 그려 초점을 잃지 않게 한 번만 만든다
    namesPanel.replaceChildren(
      ...Array.from({ length: MAX_TEAMS }, (_, i) => h('label', { class: 'sb-name-in', 'data-i': String(i) },
        h('span', { class: 'muted' }, `${i + 1}번 칸`),
        h('input', { type: 'text', maxlength: String(NAME_MAX), placeholder: `${i + 1}팀`, value: st.names[i] ?? '', 'aria-label': `${i + 1}번 팀 이름`,
          oninput: (e) => { st.names[i] = e.target.value.slice(0, NAME_MAX); save(); drawBoardOnly(); } }))),
      h('button', { type: 'button', class: 'btn', onclick: () => { st.names = []; save(); namesPanel.replaceChildren(); drawNames(); draw(); } }, '이름 모두 지우기'));
    syncNameRows();
  }
  function syncNameRows() {
    namesPanel.querySelectorAll('.sb-name-in').forEach((row) => { row.hidden = Number(row.dataset.i) >= st.scores.length; });
  }

  const push = () => { undo.push(st.scores); if (undo.length > 100) undo.shift(); };
  const gate = makeGate(TAP_GATE_MS);
  const tap = (i, delta) => { active = i; if (gate(`${i}:${delta}`)) change(i, delta); else draw(); };   // 마우스·터치용
  const change = (i, delta) => { sfx.play(delta > 0 ? 'up' : 'down'); push(); st.scores = addScore(st.scores, i, delta); save(); draw(); };
  const select = (i) => { active = Math.min(st.scores.length - 1, Math.max(0, i)); draw(); };
  const setTeams = (n) => { push(); st.scores = resizeScores(st.scores, n); active = Math.min(active, st.scores.length - 1); asking = false; save(); draw(); };

  el.append(h('div', { class: 'sb' },
    board,
    namesPanel,
    h('div', { class: 'row controls sb-controls' }, h('span', { class: 'muted' }, '팀 수'), teamSeg, undoBtn, namesBtn, muteBtn, resetArea),
    hint));

  function drawReset() {
    if (asking) {
      resetArea.replaceChildren(
        h('span', {}, '모두 0점으로?'),
        h('button', { type: 'button', class: 'btn on', 'data-test': 'sb-reset-yes', onclick: () => {
          asking = false; sfx.play('clear'); push(); st.scores = st.scores.map(() => 0); save(); draw();
        } }, '예'),
        h('button', { type: 'button', class: 'btn', onclick: () => { asking = false; draw(); } }, '아니오'));
    } else {
      resetArea.replaceChildren(h('button', { type: 'button', class: 'btn', 'data-test': 'sb-reset', onclick: () => {
        if (st.scores.some((s) => s)) { asking = true; draw(); }
      } }, '점수 초기화'));
    }
  }

  function drawBoardOnly() { draw(); }
  function draw() {
    syncNameRows();
    const top = leaders(st.scores);
    board.dataset.n = String(st.scores.length);
    board.replaceChildren(...st.scores.map((s, i) => {
      const lead = top.includes(i);
      return h('div', { class: `sb-team${lead ? ' lead' : ''}${i === active ? ' active' : ''}`, 'data-test': 'sb-team', 'aria-current': i === active ? 'true' : null },
        h('div', { class: 'sb-name' },
          h('span', { class: 'sb-name-text', title: teamName(st.names, i) }, teamName(st.names, i)),
          lead ? h('span', { class: 'sb-badge' }, '1등') : null,
          i === active ? h('span', { class: 'sb-sel' }, '선택됨') : null),
        h('button', { type: 'button', class: 'sb-score', tabindex: '-1', 'aria-label': `${teamName(st.names, i)} ${s}점, 누르면 1점 올라감`, 'data-test': 'sb-score', onclick: () => tap(i, 1) }, String(s)),
        h('button', { type: 'button', class: 'btn sb-minus', tabindex: '-1', 'aria-label': `${teamName(st.names, i)} 1점 내리기`, onclick: () => tap(i, -1) }, iconEl('minus', 20), ' 1'));
    }));
    teamSeg.replaceChildren(...Array.from({ length: MAX_TEAMS - MIN_TEAMS + 1 }, (_, k) => {
      const n = MIN_TEAMS + k;
      return h('button', { type: 'button', class: `btn${st.scores.length === n ? ' on' : ''}`, 'aria-pressed': String(st.scores.length === n), onclick: () => setTeams(n) }, String(n));
    }));
    undoBtn.disabled = !undo.length;
    drawReset();
  }

  // 키보드. 입력 칸에 글자를 쓰는 중이거나 Ctrl·Alt·⌘를 누른 때는 건드리지 않는다.
  // 초기화 확인 중에는 점수가 바뀌지 않고, 스페이스가 확인 버튼을 누르는 기본 동작은 그대로 둔다.
  const onKey = (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
    const k = e.key;
    const space = k === ' ' || k === 'Spacebar';
    if (!(space || k === 'Backspace' || k.startsWith('Arrow') || /^[1-8]$/.test(k))) return;
    if (asking || editing) return;
    e.preventDefault();   // 스크롤·뒤로 가기·포커스된 버튼 눌림 막기
    if (e.type !== 'keydown' || e.repeat) return;   // keyup은 막기만 한다(일부 브라우저는 keyup에서 버튼을 누른다)
    if (space) change(active, 1);
    else if (k === 'Backspace') change(active, -1);
    else if (k.startsWith('Arrow')) select(moveActive(active, st.scores.length, k));
    else if (Number(k) <= st.scores.length) select(Number(k) - 1);
  };
  document.addEventListener('keydown', onKey);
  document.addEventListener('keyup', onKey);
  draw();
  return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('keyup', onKey); disarm(); muteBtn.dispose(); };
}

export default {
  id: 'scoreboard',
  name: '점수판',
  icon: 'trophy',
  roles: ['teacher'],
  kind: 'kit',
  category: '학급운영',
  mount,
};
