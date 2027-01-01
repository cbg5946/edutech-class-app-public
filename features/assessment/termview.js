// 보호자에게 보이는 학기 안내서(학부모 화면 카드와 교사 미리보기가 같이 쓴다). STAGE20.md.
// 점수·퍼센트·개수·반 비교·수준 이름은 없다. 종합 탭 = 과목별 가로 비율 막대, 과목 탭 = 성취기준 × 공개 회차 타임라인.
// 내려간 변화는 어디에도 강조하지 않는다(좋아진 칸만 테두리).
import { h, kids } from '../../core/ui.js';
import { fold } from '../../core/fold.js';
import { PARENT_LEVELS, REF_NOTE } from './model.js';
import { lvIcon } from './parentview.js';
import { TERM_SUBJECTS, termLabel, newSubjectsSince, hasNewVersion, timelineRows, growthGrid, growthItems, growthText, untested } from './termmodel.js';

const SHORT = { reach: '잘해요', support: '조금 더', focus: '도움 필요' };   // 셀·범례의 짧은 글(아이콘과 함께 모양+글자로 구분)
const nameOf = (k) => TERM_SUBJECTS.find((s) => s.key === k)?.name || k;
const md = (t) => { const d = t?.toDate?.() || (typeof t === 'number' ? new Date(t) : null); return d ? `${d.getMonth() + 1}/${d.getDate()}` : ''; };
const ms = (t) => t?.toMillis?.() || (typeof t === 'number' ? t : 0);

/** 마지막으로 본 기록(브라우저 저장). 보호자마다 기기가 달라 각자 따로 센다 */
export const seenKey = (pub, sid) => `termSeen_${pub.term}_${sid}`;
export function readSeen(pub, sid) {
  try { const v = JSON.parse(localStorage.getItem(seenKey(pub, sid)) || 'null'); return v && typeof v === 'object' ? v : null; } catch { return null; }
}
export function writeSeen(pub, sid) {
  const at = Math.max(0, ...Object.values(pub.subsPubAt || {}).map(ms));
  try { localStorage.setItem(seenKey(pub, sid), JSON.stringify({ v: pub.pubVer || 0, at })); } catch { /* 저장 못 해도 화면은 그대로 */ }
}

/** 한 과목의 가로 비율 막대: 칸 너비만 단계 비율을 나타내고 숫자·퍼센트는 쓰지 않는다 */
function ratioBar(s) {
  const segs = ['reach', 'support', 'focus'].filter((lv) => s[lv] > 0);
  return h('div', { class: 'tg-bar', role: 'img', 'aria-label': `${nameOf(s.key)} 과목 단계 막대` },
    segs.map((lv) => h('span', { class: `lv-${lv}`, style: `flex:${s[lv]}` })));
}

/** 과목 × 달 작은 막대: 한 칸 = 그 달에 본 단원평가의 단계 비율(아래부터 잘해요·조금 더·도움 필요). 평가가 없는 달은 빈칸 */
function growthGraph(pub) {
  const g = growthGrid(pub);
  if (!g.rows.some((r) => r.rounds >= 2) || !g.months.length) return null;
  const cols = `grid-template-columns:3.2rem repeat(${g.months.length}, 1fr)`;
  return h('div', { class: 'tg-grow' },
    h('div', { class: 'tg-grid', style: cols }, h('span'), g.months.map((m) => h('span', { class: 'tg-cap small muted' }, m.label))),
    g.rows.map((r) => h('div', { class: 'tg-grid', style: cols, 'data-subj': r.key },
      h('b', { class: 'tg-name' }, r.name),
      r.cells.map((c) => (c
        ? h('div', { class: 'tg-mini', role: 'img', 'aria-label': `${r.name} 단계 막대` }, ['focus', 'support', 'reach'].filter((lv) => c[lv] > 0).map((lv) => h('span', { class: `lv-${lv}`, style: `flex:${c[lv]}` })))
        : h('div', { class: 'tg-mini tg-none small muted' }, '-'))))),
    legend(),
    h('p', { class: 'small muted' }, '올리브색이 많이 채워질수록 잘 알게 된 내용이 늘었다는 뜻이에요. 비어 있는 달은 단원평가를 보지 않은 달이에요.'));
}

const legend = () => h('p', { class: 'tg-legend small muted' }, ['reach', 'support', 'focus'].map((lv) => h('span', { class: 'tg-key' }, h('i', { class: `lv-${lv}` }), SHORT[lv])));

/** 처음 → 지금 표: 좋아진 칸만 테두리 */
function growthTable(pub) {
  const rows = growthItems(pub);
  if (!rows.length) return null;
  const cell = (lv, up) => h('td', { class: `lv-${lv}${up ? ' tg-cell-up' : ''}` }, h('span', { class: 'tg-ico' }, PARENT_LEVELS[lv] ? lvIcon(lv) : ''), h('span', { class: 'tg-lab' }, SHORT[lv]));
  return h('div', { class: 'tg-tl table-scroll' }, h('table', { class: 'roster' },
    h('thead', {}, h('tr', {}, h('th', {}, '배운 내용'), h('th', {}, '처음'), h('th', {}, '지금'))),
    h('tbody', {}, rows.map((r) => h('tr', { 'data-code': r.code }, h('td', {}, h('span', { class: 'small muted' }, `${r.subj} · `), r.label, r.down ? h('span', { class: 'tg-again small muted' }, ' (다시 살펴보면 좋아요)') : null), cell(r.from, false), cell(r.to, r.up))))),
  h('p', { class: 'muted small' }, '테두리가 있는 칸은 처음보다 좋아진 내용이에요. "다시 살펴보면 좋아요"는 지금 한 번 더 익히면 더 좋아질 내용이에요.'));
}

function overall(pub) {
  const cards = new Map((pub.summaryCard?.subjects || []).map((s) => [s.key, s]));
  const labelOf = (code) => {
    for (const [k, s] of Object.entries(pub.subs || {})) { const c = (s.crit || []).find((x) => x.code === code); if (c) return { subj: nameOf(k), label: c.label }; }
    return null;
  };
  const li = (x) => h('li', {}, h('span', { class: 'small muted' }, `${x.subj} · `), x.label);
  const list = (codes) => (codes || []).map(labelOf).filter(Boolean);
  const good = list(pub.top?.good); const more = list(pub.top?.more);
  const gt = growthText(pub);
  const graph = growthGraph(pub);
  const table = growthTable(pub);
  const now = h('div', { class: 'tg-rows' }, TERM_SUBJECTS.filter((s) => cards.has(s.key)).map((s) => {
    const c = cards.get(s.key);
    return h('div', { class: 'tg-row', 'data-subj': s.key },
      h('b', { class: 'tg-name' }, s.name),
      ratioBar(c),
      c.trend === 'up' ? h('span', { class: 'tg-up small' }, '지난번보다 좋아졌어요 ') : null);
  }));
  const F = (title, body, key, open) => fold(title, body, { key: `tg-${pub.term}-${key}`, open, card: false, cls: 'fold-sub tg-fold' });
  return h('div', { class: 'tg-panel', id: 'tg-panel-all' }, ...kids(
    pub.note ? h('p', { class: 'pr-note' }, pub.note) : null,
    gt.lines.length ? h('div', { class: 'tg-story' }, h('h4', {}, gt.title), gt.lines.map((t) => h('p', {}, t))) : null,
    graph ? F('성장 그래프', graph, 'graph', true) : null,
    table ? F('좋아진 내용 (처음 → 지금)', table, 'table', true) : null,
    F('과목별 지금 모습', [now, legend(), cards.size < TERM_SUBJECTS.length ? h('p', { class: 'small muted', id: 'tg-rest' }, '아직 안내할 내용이 없는 과목은 나오지 않아요. 단원평가를 보고 나면 더해져요.') : null], 'now', !graph),
    good.length ? F('잘하고 있어요', h('ul', {}, good.map(li)), 'good', false) : null,
    more.length ? F('더 도와주면 좋아요', h('ul', {}, more.map(li)), 'more', false) : null));
}

function timeline(sub) {
  const tl = sub.timeline || [];
  const rows = timelineRows(sub);
  if (!rows.length) return null;
  return h('div', { class: 'tg-tl table-scroll' }, h('table', { class: 'roster' },
    h('thead', {}, h('tr', {}, h('th', {}, '배운 내용'), tl.map((t) => h('th', {}, md(t.pubAt) || `${t.pubVer}회`)))),
    h('tbody', {}, rows.map((r) => h('tr', { 'data-code': r.code },
      h('td', {}, r.label),
      r.cells.map((c) => (SHORT[c.level]
        ? h('td', { class: `lv-${c.level}${c.up ? ' tg-cell-up' : ''}`, title: PARENT_LEVELS[c.level]?.t || '' }, h('span', { class: 'tg-ico' }, PARENT_LEVELS[c.level] ? lvIcon(c.level) : ''), h('span', { class: 'tg-lab' }, SHORT[c.level]))
        : h('td', {}, h('span', { class: 'muted' }, '-'))))))),
  ), h('p', { class: 'muted small' }, lvIcon('reach'), ' 잘해요 · ', lvIcon('support'), ' 조금 더 · ', lvIcon('focus'), ' 도움 필요 · 테두리가 있는 칸은 지난번보다 좋아진 내용이에요'));
}

function subjectPanel(k, sub) {
  const rest = untested(sub);
  return h('div', { class: 'tg-panel', id: `tg-panel-${k}` }, ...kids(
    sub.note ? h('p', { class: 'pr-note' }, sub.note) : null,
    timeline(sub),
    rest.length ? h('div', { class: 'pr-block pr-ref' }, h('h4', {}, REF_NOTE), h('ul', {}, rest.map((t) => h('li', {}, t)))) : null,
    sub.good ? h('div', { class: 'pr-block pr-good' }, h('h4', {}, '잘하고 있어요'), h('p', {}, sub.good)) : null,
    sub.more ? h('div', { class: 'pr-block pr-more' }, h('h4', {}, '더 도와주면 좋아요'), h('p', {}, sub.more)) : null,
    sub.tip ? h('div', { class: 'pr-block pr-tip' }, h('h4', {}, '이렇게 살펴보세요'), h('p', {}, sub.tip)) : null));
}

/** 탭이 있는 안내서 본문. memo = { get(): 탭 key, set(key) }(마지막으로 본 탭 기억, 없어도 됨) */
export function termGuideBody(pub, memo = null) {
  const keys = TERM_SUBJECTS.map((s) => s.key).filter((k) => pub.subs?.[k]);
  const want = memo?.get?.();
  let cur = want === 'all' || keys.includes(want) ? want : 'all';
  const box = h('div', { class: 'tg-body' });
  const draw = () => {
    box.replaceChildren(
      h('div', { class: 'tg-tabs', role: 'tablist' }, ['all', ...keys].map((k) => h('button', {
        type: 'button', role: 'tab', class: `btn small${k === cur ? ' primary' : ' ghost'}`, 'aria-selected': k === cur ? 'true' : 'false', 'data-tab': k,
        onclick: () => { cur = k; memo?.set?.(k); draw(); },
      }, k === 'all' ? '종합' : nameOf(k)))),
      cur === 'all' ? overall(pub) : subjectPanel(cur, pub.subs[cur]),
      h('p', { class: 'muted small' }, '점수보다 어떤 내용을 알고 있는지를 살펴본 안내입니다. 다른 친구와 비교하지 않습니다. 궁금한 점은 알림장을 확인하신 뒤 선생님께 말씀해 주세요.'));
  };
  draw();
  return box;
}

/** 학부모 화면 카드: 마지막 최신화 날짜·새로 들어온 과목·NEW 뱃지. 열면 본문을 그리고 "본 것"으로 기록한다. open이면 자동으로 연다 */
export function termGuideSection(pub, { sid, open = false } = {}) {
  const seen = readSeen(pub, sid);
  const fresh = hasNewVersion(pub, seen);
  const news = newSubjectsSince(pub, seen);
  const badge = h('span', { class: 'badge tg-new', id: 'tg-new', hidden: !fresh }, 'NEW');
  const bodySlot = h('div', { id: 'tg-slot', hidden: true });
  const btn = h('button', { type: 'button', class: 'btn primary', id: 'tg-open', 'aria-expanded': 'false', 'aria-controls': 'tg-slot' }, '열어보기 ›');
  let drawn = false;
  const toggle = (force) => {
    const show = force ?? bodySlot.hidden;
    bodySlot.hidden = !show;
    btn.setAttribute('aria-expanded', String(show));
    btn.textContent = show ? '접기' : '열어보기 ›';
    if (show && !drawn) {
      drawn = true;
      bodySlot.replaceChildren(termGuideBody(pub, { get: () => localStorage.getItem(`termTab_${pub.term}_${sid}`) || 'all', set: (k) => { try { localStorage.setItem(`termTab_${pub.term}_${sid}`, k); } catch { /* 무시 */ } } }));
    }
    if (show) { writeSeen(pub, sid); badge.hidden = true; }
  };
  btn.onclick = () => toggle();
  const sec = h('section', { class: 'card tg', id: 'parent-termguide' },
    h('div', { class: 'row tg-head' }, h('h2', {}, '학기 안내서'), badge),
    h('p', { class: 'muted' }, `${termLabel(pub.term)} · 마지막 최신화 ${md(pub.pubAt)}`),
    news.length ? h('p', { class: 'small', id: 'tg-news' }, `이번에 새로 들어온 과목: ${news.map(nameOf).join(', ')}`) : null,
    btn, bodySlot);
  if (open) { toggle(true); setTimeout(() => sec.scrollIntoView?.({ block: 'start' }), 50); }
  return sec;
}
