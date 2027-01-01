// 보호자에게 보이는 단원평가 안내문(학부모 화면과 교사 미리보기가 같이 쓴다). STAGE18.md "보호자 안내".
// 본인 점수(얻은 점수/배점)는 보이고, 퍼센트·반 비교·순위·수준 이름은 없다. 쉬운 말 3단계, 잘한 점, 더 연습할 점, 살펴볼 내용 한 가지, 선생님 한마디.
import { h, kids, keepView } from '../../core/ui.js';
import { fold } from '../../core/fold.js';
import { subTabs } from '../../core/subtabs.js';
import { mathText } from '../../core/mathtext.js';
import { PARENT_LEVELS, REF_NOTE, withChanges, pageText, subjectTabs, isAutoText, parentSummary, reachPoints } from './model.js';

const CHANGE = { up: '지난번보다 좋아졌어요 ', same: '지난번처럼 잘 이어가고 있어요' };   // 내려간 변화는 보호자에게 보이지 않는다

/** 단계 기호: 꽉 찬 원·반원·빈 원(●◐○). 글자 기호는 기기마다 크기가 달라(◐가 작게 잘림) 같은 크기의 선 그림으로 그린다 */
export function lvIcon(level) {
  const ns = 'http://www.w3.org/2000/svg';
  const s = document.createElementNS(ns, 'svg');
  s.setAttribute('viewBox', '0 0 16 16'); s.setAttribute('class', 'pr-lvi'); s.setAttribute('aria-hidden', 'true');
  const add = (tag, attrs) => { const e = document.createElementNS(ns, tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); s.append(e); };
  add('circle', { cx: 8, cy: 8, r: 6.5, fill: level === 'reach' ? 'currentColor' : 'none', stroke: 'currentColor', 'stroke-width': 1.6 });
  if (level === 'support') add('path', { d: 'M8 1.5 A6.5 6.5 0 0 0 8 14.5 Z', fill: 'currentColor' });
  return s;
}

/** 범례: 기호 + 단계 이름을 가운뎃점으로 이은 노드들 */
const legendNodes = () => ['reach', 'support', 'focus'].flatMap((lv, i) => [i ? ' · ' : '', lvIcon(lv), ` ${PARENT_LEVELS[lv].t}`]);

/** 단계 막대: 3칸 중 n칸이 찬다(점수·퍼센트 없이 단계만). 참고용은 빈 칸 */
const meter = (level) => {
  const n = PARENT_LEVELS[level]?.n || 0;
  return h('span', { class: `pr-meter lv-${level}`, role: 'img', 'aria-label': `3칸 중 ${n}칸`, title: PARENT_LEVELS[level]?.t },
    [1, 2, 3].map((i) => h('i', { class: i <= n ? 'on' : '' })));
};
/** 이 학생의 점수 줄: "17 / 20점"과 가로 막대, 도달 기준 선. 다시 풀기를 반영한 최종 점수. 반 평균·순위는 없다 */
function scoreLine(sc) {
  if (!sc || !(sc.max > 0)) return null;
  const need = reachPoints(sc);
  const pct = (v) => `${Math.min(100, Math.max(0, (v / sc.max) * 100))}%`;
  return h('div', { class: 'pr-score' }, h('b', { class: 'pr-score-n' }, `${sc.got} / ${sc.max}점`),
    h('div', { class: 'pr-score-bar', role: 'img', 'aria-label': `${sc.max}점 중 ${sc.got}점${need ? `, 도달 기준 ${need}점` : ''}` },
      h('span', { style: `width:${pct(sc.got)}` }), need ? h('i', { class: 'pr-score-mark', style: `left:${pct(need)}` }) : null),
    need ? h('p', { class: 'pr-score-ref small' }, h('span', { style: `margin-left:calc(${pct(need)} - 3.5rem)` }, `도달 기준 ${need}점`)) : null);
}
const svg = (tag, attrs = {}, ...ch) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); ch.forEach((c) => e.append(c)); return e; };
/** 한눈에 보기: 성취기준을 단계별로 센 도넛 그래프(참고용 제외). 점수·퍼센트가 아니라 이 학생의 내용 수 */
export function stageBar(crit) {
  const cnt = ['reach', 'support', 'focus'].map((lv) => ({ lv, n: crit.filter((c) => c.level === lv).length }));
  const total = cnt.reduce((t, c) => t + c.n, 0);
  if (!total) return null;
  const R = 40, C = 2 * Math.PI * R;
  let off = 0;
  const segs = cnt.filter((c) => c.n).map((c) => {
    const len = (c.n / total) * C;
    const el = svg('circle', { class: `pr-seg seg-${c.lv}`, cx: 60, cy: 60, r: R, fill: 'none', 'stroke-width': 16, 'stroke-dasharray': `${Math.max(len - (cnt.filter((x) => x.n).length > 1 ? 2 : 0), 0)} ${C}`, 'stroke-dashoffset': -off, transform: 'rotate(-90 60 60)' });
    off += len;
    return el;
  });
  const ring = svg('svg', { class: 'pr-ring', viewBox: '0 0 120 120', role: 'img', 'aria-label': cnt.map((c) => `${PARENT_LEVELS[c.lv].t} ${c.n}개`).join(', ') },
    svg('circle', { cx: 60, cy: 60, r: R + 8, fill: 'none', class: 'pr-ring-line' }), svg('circle', { cx: 60, cy: 60, r: R - 8, fill: 'none', class: 'pr-ring-line' }), ...segs,
    (() => { const t = svg('text', { x: 60, y: 58, 'text-anchor': 'middle', class: 'pr-ring-n' }); t.textContent = String(total); return t; })(),
    (() => { const t = svg('text', { x: 60, y: 74, 'text-anchor': 'middle', class: 'pr-ring-u' }); t.textContent = '가지 내용'; return t; })());
  return h('div', { class: 'pr-sum' }, ring,
    h('ul', { class: 'pr-legend' }, cnt.map((c) => h('li', { class: c.n ? '' : 'zero' }, h('i', { class: `pr-dot seg-${c.lv}`, 'aria-hidden': 'true' }), h('span', {}, PARENT_LEVELS[c.lv].t), h('b', {}, `${c.n}개`)))));
}

let prSeq = 0;
/**
 * 탭 줄을 접었다 펼 수 있게 한다. 접으면 지금 탭 이름과 "펼치기" 한 줄만 남고, 탭을 고르면 저절로 접힌다.
 * sticky면 스크롤을 내려도 화면 위에 붙어 있다(학부모 화면. 교사 화면은 위쪽 탭 줄과 겹치므로 붙이지 않는다)
 */
function foldableTabs([bar, ...panels], sticky) {
  bar.classList.add('pr-tabs');
  if (sticky) bar.classList.add('pr-sticky');
  const toggle = h('button', { type: 'button', class: 'pr-tabs-toggle', 'aria-label': '탭 줄 접기·펼치기' });
  const setOpen = (v) => { bar.dataset.open = String(v); toggle.textContent = v ? '접기' : '탭 펼치기'; toggle.setAttribute('aria-expanded', String(v)); };
  toggle.onclick = () => setOpen(bar.dataset.open !== 'true');
  bar.addEventListener('click', (e) => { if (e.target.closest('[role=tab]')) setOpen(false); });
  bar.append(toggle);
  setOpen(true);
  return [bar, ...panels];
}
/**
 * r: 안내문(crit[].change는 withChanges가 붙임). 정리된 글만 그린다.
 * 내용이 길어 탭 넷으로 나눈다: 한눈에(선생님 한마디·요약·점수·그래프) / 내용별(단계별 묶음·헷갈린 점) / 살펴볼 내용(활동·교과서) / 지난 평가(trend가 있을 때만)
 * trend: 지난 평가 탭에 넣을 노드 배열(가장 최근 안내문 카드에만 받는다)
 */
export function parentReportCard(r, { trend = [], sticky = false } = {}) {
  const crit = (r.crit || []).filter((c) => PARENT_LEVELS[c.level]);
  const ref = (r.crit || []).filter((c) => c.level === 'ref');
  const rid = r.id || r.eid || '';
  const weak = crit.filter((c) => c.conf && c.level !== 'reach');
  const overview = kids(
    r.note ? h('p', { class: 'pr-note' }, r.note) : null,
    parentSummary(r) ? h('p', { class: 'pr-line' }, parentSummary(r)) : null,
    scoreLine(r.score),
    stageBar(crit));
  const detail = kids(
    // 단계별로 묶어 단계 이름은 한 번만 쓴다(줄마다 막대·단계를 되풀이하지 않는다)
    crit.length ? h('div', { class: 'pr-crit' }, ['reach', 'support', 'focus'].map((lv) => {
      const rows = crit.filter((c) => c.level === lv);
      const L = PARENT_LEVELS[lv];
      return rows.length ? h('div', { class: `pr-grp lv-${lv}-grp` },
        h('h4', { class: `pr-grp-h lv-${lv}` }, meter(lv), lvIcon(lv), ` ${L.t}`, h('span', { class: 'pr-grp-n' }, `${rows.length}개`)),
        h('ul', { class: 'pr-chips' }, rows.map((c) => h('li', {}, c.label, c.max > 0 ? h('span', { class: 'pr-crit-pt small' }, ` ${c.got}/${c.max}점`) : null, CHANGE[c.change] ? h('span', { class: 'pr-change small', title: CHANGE[c.change].trim() }, c.change === 'up' ? ' ▲ 좋아졌어요' : ' = 이어가요') : null)))) : null;
    })) : null,
    // 헷갈린 점: 더 살펴볼 내용에서 학생이 고른 답의 풀이(문항 피드백). 수식은 그려서 보인다
    weak.length ? h('div', { class: 'pr-block pr-conf' }, h('h4', {}, '이렇게 헷갈렸을 수 있어요'),
      h('ul', {}, weak.map((c) => h('li', {}, h('b', {}, `‘${c.label}’ `), ...mathText(c.conf))))) : null,
    ref.length ? fold(REF_NOTE, [h('ul', {}, ref.map((c) => h('li', {}, c.label)))], { key: `pr:${rid}:ref`, card: false, cls: 'fold-sub pr-ref' }) : null);
  const home = kids(
    // 자동으로 쓴 글은 위 묶음과 같은 말이므로 보이지 않는다. 선생님이 고쳐 쓴 글만 보인다
    r.good && !isAutoText(r.good, r, 'good') ? h('div', { class: 'pr-block pr-good' }, h('h4', {}, '잘하고 있어요'), h('p', {}, r.good)) : null,
    r.more && !isAutoText(r.more, r, 'more') ? h('div', { class: 'pr-block pr-more' }, h('h4', {}, '더 도와주면 좋아요'), h('p', {}, r.more)) : null,
    r.tip ? h('div', { class: 'pr-block pr-tip' }, h('h4', {}, '이렇게 살펴보세요'), h('p', {}, r.tip)) : null,
    (r.review || []).length ? h('div', { class: 'pr-block pr-review' }, h('h4', {}, '교과서에서 다시 살펴보세요'), h('ul', {}, r.review.map((x) => h('li', {}, x.lesson, pageText(x.page) ? h('span', { class: 'muted' }, ` (${pageText(x.page)})`) : null)))) : null);
  const tabs = [
    { id: 'all', label: '점수와 요약', nodes: overview },
    crit.length || ref.length ? { id: 'detail', label: '잘하는 점·헷갈린 점', nodes: detail } : null,
    home.length ? { id: 'home', label: '살펴볼 내용', nodes: home } : null,
    kids(trend).length ? { id: 'trend', label: '지난 평가와 비교', nodes: kids(trend) } : null,
  ].filter(Boolean);
  return h('section', { class: 'card pr-report', 'data-report': rid },
    h('h3', {}, `${r.title}`),
    ...(tabs.length > 1 ? foldableTabs(subTabs(tabs, { key: 'pr', uid: `pr${++prSeq}`, label: '안내 항목' }), sticky) : kids(overview)),
    h('p', { class: 'muted small' }, '점수보다 어떤 내용을 알고 있는지를 살펴본 안내입니다. 다른 친구와 비교하지 않습니다.'));
}

/** 변화 표: 성취기준(행) × 안내문(열, 오래된 것부터). 안내문이 2개 이상이고 두 번 이상 나온 성취기준만 */
export function trendTable(list) {
  const old = [...list].reverse();
  const rows = new Map();
  old.forEach((r, i) => (r.crit || []).forEach((c) => { if (c.code && PARENT_LEVELS[c.level]) { const row = rows.get(c.code) || { label: c.label, cells: {} }; row.cells[i] = c.level; row.label = c.label; rows.set(c.code, row); } }));
  const shown = [...rows.values()].filter((r) => Object.keys(r.cells).length >= 2);
  if (old.length < 2 || !shown.length) return null;
  const wrap = h('div', { class: 'table-scroll' }, h('table', { class: 'roster' }, h('thead', {}, h('tr', {}, h('th', {}, '배운 내용'), old.map((r) => h('th', {}, r.title)))),
      h('tbody', {}, shown.map((r) => h('tr', {}, h('td', {}, r.label), old.map((_, i) => h('td', { class: r.cells[i] ? `lv-${r.cells[i]}` : '', title: PARENT_LEVELS[r.cells[i]]?.t || '' }, r.cells[i] ? lvIcon(r.cells[i]) : '-')))))));
  // 평가가 많아 표가 화면보다 넓으면 옆으로 밀 수 있다고 알린다
  const hint = h('p', { class: 'muted small pr-scroll-hint', hidden: true }, '옆으로 밀면 더 있어요 →');
  // 폰에서는 표 자신이, 넓은 화면에서는 바깥 칸이 옆으로 밀린다. 탭이 숨겨져 있다가 보일 때도 다시 잰다
  const tbl = wrap.firstChild;
  const measure = () => { const el = [tbl, wrap].find((e) => e.scrollWidth > e.clientWidth + 1); hint.hidden = !el; };
  if (typeof ResizeObserver !== 'undefined') new ResizeObserver(measure).observe(tbl); else requestAnimationFrame(measure);
  return h('div', { class: 'pr-trend' }, h('h4', {}, '시간에 따른 변화'), wrap, hint, h('p', { class: 'muted small' }, ...legendNodes()));
}

/** 지난 평가와 비교: 안내문마다 단계별 내용 수 막대(오래된 것 위). 성취기준 코드가 같지 않아도 되고, 점수 칸이 있는 안내문은 점수도 적는다. 안내문이 2개 이상일 때만 */
export function trendBars(list) {
  if (list.length < 2) return null;
  const old = [...list].reverse();
  const rows = old.map((r) => {
    const cnt = ['reach', 'support', 'focus'].map((lv) => ({ lv, n: (r.crit || []).filter((c) => c.level === lv).length }));
    const total = cnt.reduce((t, c) => t + c.n, 0);
    return total ? h('div', { class: 'pr-trow' },
      h('span', { class: 'pr-trow-t' }, r.title),
      h('div', { class: 'pr-mini', role: 'img', 'aria-label': cnt.map((c) => `${PARENT_LEVELS[c.lv].t} ${c.n}개`).join(', ') }, cnt.filter((c) => c.n).map((c) => h('span', { class: `lv-${c.lv}`, style: `flex:${c.n}` }, String(c.n)))),
      r.score?.max > 0 ? h('b', { class: 'pr-trow-s small' }, `${r.score.got}/${r.score.max}점`) : h('span', { class: 'pr-trow-s' })) : null;
  }).filter(Boolean);
  if (rows.length < 2) return null;
  return h('div', { class: 'pr-trendbars' }, h('h4', {}, '평가마다 알고 있는 내용'), h('div', { class: 'pr-trend-bars' }, rows),
    h('p', { class: 'muted small' }, ...legendNodes(), ' (칸 안의 숫자는 내용 수). 평가마다 내용이 달라 점수는 참고로만 봐 주세요.'));
}

/** 안내문의 과목: 성취기준에서 가장 많은 과목(없으면 '기타') */
export function reportSubject(r) {
  const n = {};
  for (const c of r.crit || []) if (c.subj) n[c.subj] = (n[c.subj] || 0) + 1;
  return Object.entries(n).sort((a, b) => b[1] - a[1])[0]?.[0] || '기타';
}

/** 학부모 화면 카드: 공개된 안내문을 과목 탭으로(탭마다 최근 것을 펼치고 이전 것은 접는다. 변화는 이전 안내문과 비교). 없으면 null */
export function parentReportsSection(list) {
  if (!list.length) return null;
  const ls = withChanges(list).map((r) => ({ ...r, subject: reportSubject(r) }));
  const tabs = subjectTabs(ls).map((t) => t.key);
  let cur = ls[0].subject;   // 가장 최근 안내문의 과목
  const box = h('div', {});
  const draw = () => {
    const mine = ls.filter((r) => r.subject === cur);
    box.replaceChildren(...kids(
      tabs.length > 1 ? h('div', { class: 'tg-tabs pr-tabs', role: 'tablist' }, tabs.map((k) => h('button', { type: 'button', role: 'tab', class: `btn small${k === cur ? ' primary' : ' ghost'}`, 'aria-selected': String(k === cur), 'data-tab': k,
        onclick: (e) => keepView(() => { cur = k; draw(); }, e.currentTarget) }, k))) : null,
      ...mine.map((r, i) => (i === 0 ? parentReportCard(r, { trend: [trendBars(mine), trendTable(mine)], sticky: true }) : h('details', { class: 'pr-old' }, h('summary', {}, `이전 안내: ${r.title}`), parentReportCard(r, { sticky: true }))))));
  };
  draw();
  return h('section', { class: 'card', id: 'parent-reports' }, h('h2', {}, '단원평가 안내'), box);
}
