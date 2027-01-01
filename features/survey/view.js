// 교우 관계 분석 #/survey/{rid} (교사): 요약, 관계도(과녁형·무리형), 변화. 살펴볼 학생은 별도 화면(care.js). STAGE12.md 6절.
import { h, setTitle, keepView } from '../../core/ui.js';
import { toCsv, csvFileName, download } from '../../core/backup.js';
import { loadModel, flagsAt } from './load.js';
import { getSettings } from './data.js';
import { go } from '../../core/router.js';
import { openGate, watchIdle, lockSurvey, needPinCard } from './gate.js';
import { relationStats, countLevels, classTrend, studentTrend, classWideDrop, seatSuggestions, PICK_LABEL, SELF_LABEL, toMs, sidNum, outOfRound, numsText, surveyCsvRows, monitorAt, MONITOR_TEXT, cellText, EXTRA_LABEL, LEVEL_RANK } from './model.js';
import { selfTotal, REASON_TEXT, LEVEL_TEXT } from './signals.js';
import { bullseye, clusters, GROUP_COLORS, inkOn } from './graph.js';
import { saveSeatSuggest } from './seatlink.js';
import { ask } from '../../core/ask.js';
import { iconEl } from '../../core/icons.js';

const SVG = 'http://www.w3.org/2000/svg';
const svg = (tag, attrs = {}, ...kidsList) => {
  const e = document.createElementNS(SVG, tag);
  for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, String(v));
  for (const c of kidsList) if (c != null) e.append(c);
  return e;
};
const STATUS_COLOR = { star: '#2f9e44', normal: '#3b5bdb', low: '#f08c00', zero: '#e03131' };
const STATUS_TEXT = { star: '많이 선택받음', normal: '보통', low: '적게 선택받음', zero: '선택받지 못함' };
const dateOf = (t) => (toMs(t) ? new Date(toMs(t)).toLocaleDateString('ko-KR', { month: 'numeric', day: 'numeric' }) : '');
const FOLLOW_TEXT = { new: '새 신호', checked: '확인함', talked: '면담함', watching: '지켜보는 중', done: '해결' };
const STEPS = [
  ['watch', '지켜볼 학생', '지금 살펴볼 학생을 급한 순서대로 모았습니다. 이번 조사의 신호와 여러 회차에 걸친 흐름이 함께 들어 있습니다.'],
  ['summary', '요약', '이번 조사의 응답과 분위기를 한눈에 봅니다.'],
  ['graph', '관계도', '누가 누구를 골랐는지 봅니다. 점을 누르면 그 학생의 자세한 내용이 보입니다.'],
  ['trend', '학급 변화', '회차가 쌓이면서 학급 전체와 학생별 점수가 어떻게 달라지는지 봅니다.'],
];
const pct = (x) => `${Math.round(x * 100)}%`;

export async function surveyViewPage(el, { rid }, ctx) {
  setTitle('교우 관계 분석');
  const box = h('div', { id: 'survey-view' }, h('p', { class: 'muted' }, '불러오는 중…'));
  el.append(box);
  // 학생별 결과가 들어 있어 PIN을 확인한 뒤에만 연다(설정에서 끌 수 있음). 쓰지 않고 5분이 지나면 닫는다
  let gate;
  try { gate = await openGate(ctx, await getSettings(ctx)); } catch (e) { return ctx.reportError(e, '교우 관계 설정 읽기'); }
  if (gate === 'nopin') { box.replaceChildren(needPinCard()); return; }
  if (gate !== 'ok') { go('#/home'); return; }
  const offIdle = watchIdle(() => { ctx.toast('오래 쓰지 않아 닫았습니다.'); go('#/home'); });
  const done = () => { offIdle(); lockSurvey(); };   // 불러오기에 실패했을 때만 잠근다(화면을 나갈 때는 잠그지 않는다: 살펴볼 학생으로 이어서 가기 위해)
  let m;
  try { m = await loadModel(ctx); } catch (e) { done(); return ctx.reportError(e, '조사 결과 읽기'); }
  let index = m.rounds.findIndex((r) => r.id === rid);
  if (index < 0) { box.replaceChildren(h('p', { class: 'muted' }, '조사를 찾을 수 없습니다. 지워졌을 수 있습니다.'), h('a', { class: 'btn', href: '#/survey' }, '목록으로')); return offIdle; }
  let tab = 'watch';
  let openWatch = null;
  let layout = 'clusters';
  let showStatus = false; // 관계도의 선택받은 정도 색·표시(눌러야 보임)
  let showOut = false; // 요약의 미응답·뺀 학생 번호(눌러야 보임)
  let qsel = 'all';
  let picked = null;

  const name = (sid) => {
    const s = m.roster.get(sid);
    const n = s ? `${s.number}번` : sid;
    return n;
  };
  const cur = () => m.rounds[index];

  function head() {
    const r = cur();
    return h('section', { class: 'card' },
      h('div', { class: 'section-head' },
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn small', id: 'sv-prev', disabled: index === 0, onclick: () => { index -= 1; picked = null; draw(); } }, iconEl('prev', 18)),
          h('h2', { id: 'sv-title' }, `${r.title} (${dateOf(r.openedAt)})`),
          h('button', { type: 'button', class: 'btn small', id: 'sv-next', disabled: index === m.rounds.length - 1, onclick: () => { index += 1; picked = null; draw(); } }, iconEl('next', 18)),
          h('span', { class: `badge ${r.status === 'open' ? 'st-공개' : 'st-마감'}` }, r.status === 'open' ? '진행 중' : '마감')),
        h('div', { class: 'row' },
          h('button', { type: 'button', class: 'btn small', id: 'sv-hide', onclick: () => box.classList.toggle('survey-blur') }, '화면 가리기'),
          h('button', { type: 'button', class: 'btn small', id: 'sv-csv', onclick: () => exportCsv() }, '결과 내려받기'),
          h('a', { class: 'btn small primary', id: 'sv-care', href: `#/survey/${r.id}/care` }, '살펴볼 학생'))),
      h('div', { class: 'tabs-bar', role: 'tablist' }, STEPS.map(([id, label], k) =>
        h('button', { type: 'button', role: 'tab', class: `btn small ${tab === id ? 'primary' : ''}`, 'aria-selected': String(tab === id), dataset: { tab: id }, onclick: () => { tab = id; draw(); } }, `${k + 1}. ${label}`))),
      h('p', { class: 'muted small', id: 'sv-stephelp' }, STEPS.find(([id]) => id === tab)[2]),
      r.stats.lowResponse ? h('p', { class: 'warn-text', id: 'sv-lowresp' }, `응답이 ${r.stats.responded.size}/${r.sids.length}명이라 해석에 주의하세요. 선택받은 수가 실제보다 적게 나올 수 있습니다.`) : null);
  }

  function summary() {
    const r = cur();
    const st = r.stats;
    const flags = flagsAt(m, index);
    const lv = countLevels(flags);
    const tr = classTrend(m.rounds, m.rounds.flatMap((x) => x.sids).filter((s, i, a) => a.indexOf(s) === i));
    const t = tr[index];
    const prevT = tr[index - 1] && tr[index - 1].qv === t.qv ? tr[index - 1] : null;
    const delta = (a, b) => (a == null || b == null ? '' : a - b > 0.05 ? ' ▲' : a - b < -0.05 ? ' ▼' : ' ―');
    const missing = r.sids.filter((s) => !st.responded.has(s));
    const dist = [1, 2, 3, 4].map((v) => [...r.peers.values()].filter((p) => p.belong === v).length);
    const maxD = Math.max(1, ...dist);
    const selfAvg = (k) => {
      const vs = [...r.care.values()].map((c) => c.self?.[k]).filter((v) => Number.isInteger(v));
      return vs.length ? Math.round((vs.reduce((a, b) => a + b, 0) / vs.length) * 100) / 100 : null;
    };
    const extraAvg = (k) => {
      const vs = [...r.care.values()].map((c) => c.extra?.[k]).filter((v) => Number.isInteger(v));
      return vs.length ? Math.round((vs.reduce((a, b) => a + b, 0) / vs.length) * 100) / 100 : null;
    };
    return h('div', { class: 'sv-cards' },
      card('응답', h('strong', {}, `${st.responded.size}/${r.sids.length}명`), missing.length ? h('p', { class: 'muted small', id: 'sv-missing' }, showOut ? `미응답: ${missing.map(name).join(', ')}` : `미응답 ${missing.length}명`) : h('p', { class: 'muted small' }, '모두 응답했어요'),
        h('p', { class: 'muted small', id: 'sv-out' }, outOfRound(r, m.rosterRows).length ? (showOut ? `조사에서 뺀 학생: ${numsText(outOfRound(r, m.rosterRows))} (지금 활성 학생 기준)` : `조사에서 뺀 학생 ${outOfRound(r, m.rosterRows).length}명`) : '조사에서 뺀 학생 없음'),
        (missing.length || outOfRound(r, m.rosterRows).length) ? h('button', { type: 'button', class: 'btn small', id: 'sv-shownums', 'aria-expanded': String(showOut), onclick: (e) => keepView(() => { showOut = !showOut; draw(); }, e.currentTarget) }, showOut ? '번호 숨기기' : '번호 보기') : null),
      card('관계', h('p', {}, `서로 선택한 짝 ${st.pairs.length}쌍 · 무리 ${st.groups.filter((g) => g.kind === 'group').length}개`),
        h('p', {}, `선택받은 친구가 적은 학생 ${r.sids.filter((s) => st.responded.has(s) && ['low', 'zero'].includes(st.status.get(s))).length}명 (이 가운데 아무에게도 선택받지 않은 학생 ${r.sids.filter((s) => st.responded.has(s) && st.status.get(s) === 'zero').length}명)`),
        h('button', { type: 'button', class: 'btn small', onclick: () => { tab = 'graph'; draw(); }, 'aria-label': '관계도 보기' }, '관계도')),
      card('마음 체크 평균', h('p', {}, `합계 ${t.avgTotal ?? '-'} / 16${prevT ? delta(t.avgTotal, prevT.avgTotal) : ''}`),
        h('div', { class: 'sv-bars' }, ['s1', 's2', 's3', 's4'].map((k) => h('div', { class: 'sv-bar-row' }, h('span', { class: 'small' }, SELF_LABEL[k]), h('div', { class: 'sv-bar' }, h('i', { style: `width:${((selfAvg(k) || 0) / 4) * 100}%` })), h('span', { class: 'small' }, selfAvg(k) ?? '-')))),
        classWideDrop(tr.slice(0, index + 1)) ? h('p', { class: 'muted small' }, '학급 전체가 같이 내려갔습니다. 학생 개인보다 시험·행사 같은 학급 사정일 수 있습니다.') : null),
      card('소속감', h('p', {}, `평균 ${t.avgBelong ?? '-'} / 4${prevT ? delta(t.avgBelong, prevT.avgBelong) : ''}`),
        h('div', { class: 'sv-bars' }, dist.map((n, k) => h('div', { class: 'sv-bar-row' }, h('span', { class: 'small' }, `${k + 1}점`), h('div', { class: 'sv-bar' }, h('i', { style: `width:${(n / maxD) * 100}%` })), h('span', { class: 'small' }, `${n}명`))))),
      card('교실 분위기', h('p', { class: 'muted small' }, '학생이 느끼는 정도(1~4, 높을수록 긍정)의 학급 평균입니다.'),
        h('div', { class: 'sv-bars', id: 'sv-extra' }, ['x1', 'x2', 'x3', 'x4'].map((k) => h('div', { class: 'sv-bar-row' }, h('span', { class: 'small' }, EXTRA_LABEL[k]), h('div', { class: 'sv-bar' }, h('i', { style: `width:${((extraAvg(k) || 0) / 4) * 100}%` })), h('span', { class: 'small' }, extraAvg(k) ?? '-'))))),
      card('살펴볼 학생', h('p', { id: 'sv-levels' }, `바로 확인 ${lv.red} · 관심 필요 ${lv.orange} · 계속 지켜보기 ${lv.yellow}`),
        h('p', { class: 'muted small' }, '학생별 이유와 확인·메모는 1단계와 "살펴볼 학생"에서 봅니다.'), h('button', { type: 'button', class: 'btn small primary', onclick: () => { tab = 'watch'; draw(); } }, '지켜볼 학생 보기')),
      card('자리 정하기', h('p', { class: 'muted small' }, '도우미 후보와 가까이 앉히면 좋은 짝을 자리 정하기에 비공개 제안으로 보냅니다.'),
        h('button', { type: 'button', class: 'btn small', id: 'sv-seat', onclick: async () => {
          try { const sg = seatSuggestions(st, r.sids); await saveSeatSuggest(ctx, r.id, sg); ctx.toast(`자리 정하기에 제안을 보냈습니다 (도우미 ${sg.helper.length}명, 짝 ${sg.together.length}쌍).`); } catch (e) { ctx.reportError(e, '자리 제안 보내기'); }
        } }, '자리 정하기에 제안 보내기')));
  }
  const card = (title, ...body) => h('section', { class: 'sv-card' }, h('h3', {}, title), ...body);

  function graph() {
    const r = cur();
    const qs = qsel === 'all' ? ['p1', 'p2', 'p3'] : [qsel];
    const st = relationStats([...r.peers.values()], r.sids, qs);
    const pts = layout === 'bullseye' ? bullseye(st, r.sids) : clusters(st, r.sids);
    const groupOf = new Map();
    st.groups.forEach((g) => g.members.forEach((s) => groupOf.set(s, g)));
    const maxN = Math.max(1, ...r.sids.map((s) => st.recv.get(s).n));
    const s = svg('svg', { viewBox: '-1.15 -1.15 2.3 2.3', class: 'sv-graph', role: 'img', 'aria-label': '교우 관계도', id: 'sv-graph' });
    s.append(svg('defs', {}, svg('marker', { id: 'arr', viewBox: '0 0 6 6', refX: 5.5, refY: 3, markerWidth: 5, markerHeight: 5, orient: 'auto' }, svg('path', { d: 'M0,0 L6,3 L0,6 z', class: 'arrow' }))));
    if (layout === 'bullseye') for (const rr of [0.35, 0.65, 0.95]) s.append(svg('circle', { cx: 0, cy: 0, r: rr, class: 'ring', fill: 'none', 'stroke-width': 0.01 }));
    const mutual = new Set(st.pairs.map(([a, b]) => `${a}|${b}`));
    for (const a of r.sids) for (const b of st.gave.get(a)) {
      const isM = mutual.has([a, b].sort().join('|'));
      if (isM && a > b) continue;
      const pa = pts[a]; const pb = pts[b];
      s.append(svg('line', { x1: pa.x, y1: pa.y, x2: pb.x, y2: pb.y, 'stroke-width': isM ? 0.022 : 0.008, 'marker-end': isM ? '' : 'url(#arr)', class: isM ? 'edge mutual' : 'edge' }));
    }
    for (const sid of r.sids) {
      const p = pts[sid]; const n = st.recv.get(sid).n; const status = st.status.get(sid);
      const g = groupOf.get(sid);
      const fill = layout === 'clusters' && g ? GROUP_COLORS[g.id % GROUP_COLORS.length] : showStatus ? STATUS_COLOR[status] : '#d9dfc8';
      const rad = showStatus ? 0.045 + 0.05 * (n / maxN) : 0.07;
      const node = svg('g', { class: `node ${picked === sid ? 'picked' : ''}`, tabindex: 0, role: 'button', 'aria-label': showStatus ? `${name(sid)} 받은 선택 ${n}` : name(sid) });
      node.dataset.sid = sid;
      node.append(svg('circle', { cx: p.x, cy: p.y, r: rad, fill: !showStatus || st.responded.has(sid) ? fill : '#fff', stroke: showStatus ? STATUS_COLOR[status] : '#3a3a30', 'stroke-width': picked === sid ? 0.03 : 0.015 }),
        Object.assign(svg('text', { x: p.x, y: p.y + 0.018, 'text-anchor': 'middle', 'font-size': 0.055, fill: inkOn(!showStatus || st.responded.has(sid) ? fill : '#ffffff') }), { textContent: String(sidNum(sid)) }));
      const pick = () => { picked = sid; draw(); };
      node.addEventListener('click', pick);
      node.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pick(); } });
      s.append(node);
    }
    const sel = (id, opts, val, on) => h('select', { id, onchange: (e) => on(e.target.value) }, opts.map(([v, l]) => h('option', { value: v, selected: v === val }, l)));
    return h('div', { class: 'sv-graph-wrap' },
      h('div', { class: 'row' },
        sel('sv-layout', [['bullseye', '과녁형 (가운데일수록 많이 선택받음)'], ['clusters', '무리형 (서로 선택한 친구끼리 모음)']], layout, (v) => { layout = v; draw(); }),
        sel('sv-q', [['all', '전체 합산'], ...['p1', 'p2', 'p3'].map((q) => [q, PICK_LABEL[q]])], qsel, (v) => { qsel = v; draw(); })),
      h('div', { class: 'sv-graph-body' }, s, graphSide(st, r)),
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'btn small', id: 'sv-showstatus', 'aria-expanded': String(showStatus), onclick: (e) => keepView(() => { showStatus = !showStatus; draw(); }, e.currentTarget) }, showStatus ? '선택받은 정도 숨기기' : '선택받은 정도 보기 (민감한 내용)')),
      h('p', { class: 'muted small' }, '굵은 선 = 서로 선택, 화살표 = 한쪽만 선택.', showStatus ? ' 테두리 색은 선택받은 정도: ' : ' 선택받은 정도(색)는 위 버튼을 누르면 보입니다. 과녁형은 위치로도 드러나므로 무리형으로 먼저 보세요.',
        showStatus ? Object.entries(STATUS_TEXT).map(([k, t]) => h('span', { class: 'sv-key' }, h('i', { style: `background:${STATUS_COLOR[k]}` }), t)) : null));
  }

  function graphSide(st, r) {
    if (!picked || !st.recv.has(picked)) {
      return h('aside', { class: 'sv-side muted' }, h('p', {}, '점을 누르면 그 학생이 고른 친구, 선택해 준 친구, 변화가 보입니다.'),
        st.groups.length ? h('ul', {}, st.groups.map((g) => h('li', {}, `${g.kind === 'group' ? '무리' : '짝'}: ${g.members.map(name).join(', ')}`))) : h('p', {}, '서로 선택한 짝이 아직 없습니다.'));
    }
    const sid = picked;
    const care = r.care.get(sid); const peers = r.peers.get(sid);
    const trend = studentTrend(m.rounds, [sid], m.settings.dropBy).get(sid);
    return h('aside', { class: 'sv-side', id: 'sv-side' }, h('h3', {}, name(sid)),
      showStatus ? h('p', {}, STATUS_TEXT[st.status.get(sid)] + ` (받은 선택 ${st.recv.get(sid).n}명)`) : null,
      h('p', { class: 'small' }, '내가 고른 친구: ', [...st.gave.get(sid)].map(name).join(', ') || '없음'),
      h('p', { class: 'small' }, '나를 고른 친구: ', [...st.recv.get(sid).by].map(name).join(', ') || '없음'),
      h('p', { class: 'small' }, '서로 선택: ', st.mutual.get(sid).map(name).join(', ') || '없음'),
      h('p', { class: 'small' }, `소속감 ${peers?.belong ?? '-'} · 마음 체크 합계 ${selfTotal(care?.self) ?? '-'}`),
      h('p', { class: 'small muted' }, '회차별: ', trend.map((c, k) => `${k + 1}회 ${cellText(c)}`).join(' → ')));
  }

  function trend() {
    const all = m.rounds.flatMap((x) => x.sids).filter((s, i, a) => a.indexOf(s) === i).sort();
    const tr = classTrend(m.rounds, all);
    const tt = studentTrend(m.rounds, all, m.settings.dropBy);
    const bands = new Set(m.rounds.map((x) => x.band));
    const qvs = new Set(m.rounds.map((x) => x.qv));
    const tone = (c) => {
      if (c.absent || c.out) return 'none';
      if (c.total == null) return '';
      return c.total <= m.settings.lowTotal ? 'low' : c.total <= 11 ? 'mid' : 'good';
    };
    return h('div', {},
      h('section', { class: 'card inner' }, h('h3', {}, '학급 추이'),
        m.rounds.length < 2 ? h('p', { class: 'muted small', id: 'sv-trend-need' }, '조사를 2회 이상 하면 변화가 보입니다. 꾸준히 살펴보려면 일정한 간격으로 이어서 해 보세요.') : null,
        h('table', { class: 'sv-table', id: 'sv-class-trend' },
          h('thead', {}, h('tr', {}, ['회차', '응답률', '마음 체크 평균', '소속감 평균', '서로 선택한 짝', '선택받지 못함'].map((t) => h('th', {}, t)))),
          h('tbody', {}, tr.map((t, k) => h('tr', { class: k === index ? 'on' : '' },
            h('td', {}, `${k + 1}. ${m.rounds[k].title}`), h('td', {}, pct(t.rate)), h('td', {}, t.avgTotal ?? '-'), h('td', {}, t.avgBelong ?? '-'), h('td', {}, `${t.pairs}쌍`), h('td', {}, `${t.zero}명`))))),
        bands.size > 1 ? h('p', { class: 'muted small' }, '회차마다 학년군(문구)이 달라 점수가 문구 차이에 영향을 받을 수 있습니다.') : null,
        qvs.size > 1 ? h('p', { class: 'warn-text small' }, '문항 세트 버전이 다른 회차는 서로 비교하지 않습니다.') : null),
      h('section', { class: 'card inner' }, h('h3', {}, '학생별 변화'),
        h('details', { id: 'sv-student-det' }, h('summary', {}, '전체 학생 표 펼치기'),
          h('p', { class: 'muted small' }, '칸: 받은 선택 수 / 소속감 / 마음 체크 합계. ▼는 지난 조사보다 많이 내려간 칸입니다. 빨강: 합계 낮음, 노랑: 보통, 초록: 좋음.'),
          h('div', { class: 'sv-scroll' }, h('table', { class: 'sv-table', id: 'sv-student-trend' },
            h('thead', {}, h('tr', {}, h('th', {}, '학생'), m.rounds.map((r, k) => h('th', {}, `${k + 1}회 ${dateOf(r.openedAt)}`)))),
            h('tbody', {}, all.map((sid) => h('tr', {}, h('th', {}, name(sid)), tt.get(sid).map((c) => h('td', { class: `sv-tone ${tone(c)}` }, c.out ? '' : c.absent ? '미응답' : `${c.recv} / ${c.belong ?? '-'} / ${c.total ?? '-'}${c.drop ? ' ▼' : ''}`))))))))));
  }

  /** 1단계: 이번 조사의 신호와 여러 회차의 흐름을 한 목록으로. 바로 확인 → 관심 필요 → 계속 지켜보기 순서 */
  function watch() {
    const r = cur();
    const flags = flagsAt(m, index);
    const mon = new Map(monitorAt(m.rounds, index, m.settings).map((x) => [x.sid, x.notes]));
    const tt = studentTrend(m.rounds, r.sids, m.settings.dropBy);
    const rows = r.sids.map((sid) => {
      const f = flags.get(sid);
      const notes = mon.get(sid) || [];
      const reasons = [
        ...(f?.reasons || [])
          .filter((x) => !(x.code === 'twoLow' && notes.includes('zeroRun')) && !(x.code === 'missed2' && notes.includes('missRun')) && !(x.code === 'drop' && notes.includes('drop')))
          .map((x) => ({ level: x.level, text: REASON_TEXT[x.code] })),
        ...notes.map((c) => ({ level: 'yellow', text: MONITOR_TEXT[c] })),
      ];
      return { sid, level: f?.level || (notes.length ? 'yellow' : null), reasons };
    }).filter((x) => x.level)
      .sort((a, b) => LEVEL_RANK[b.level] - LEVEL_RANK[a.level] || b.reasons.length - a.reasons.length || sidNum(a.sid) - sidNum(b.sid));
    const count = (lv) => rows.filter((x) => x.level === lv).length;
    const line = (sid) => tt.get(sid).slice(0, index + 1).map((c) => (c.out || c.absent ? '–' : (c.total ?? '–'))).join(' → ');
    // 누가 어느 단계인지가 민감하므로, 누르기 전에는 단계 이름만 보이고 번호·점수·이유는 숨긴다. 하나를 누르면 그 학생만 펼쳐지고, 다른 줄을 누르면 닫힌다
    const row = (x) => {
      const f = m.follows.get(x.sid);
      const open = openWatch === x.sid;
      if (!open) {
        return h('div', { class: `care-row lv-${x.level}`, dataset: { level: x.level } },
          h('button', { type: 'button', class: 'care-head care-hidden', 'aria-expanded': 'false', 'aria-label': `${LEVEL_TEXT[x.level]} (눌러서 내용 보기)`, onclick: () => { openWatch = x.sid; draw(); } },
            h('span', { class: 'badge' }, LEVEL_TEXT[x.level]), h('span', { class: 'muted' }, '눌러서 보기')));
      }
      const peers = r.peers.get(x.sid);
      return h('div', { class: `care-row lv-${x.level}`, dataset: { sid: x.sid, level: x.level } },
        h('button', { type: 'button', class: 'care-head', 'aria-expanded': 'true', onclick: () => { openWatch = null; draw(); } },
          h('span', { class: 'badge' }, LEVEL_TEXT[x.level]), h('strong', {}, name(x.sid)),
          h('span', { class: 'small' }, `마음 체크 ${line(x.sid)}`),
          f?.status && f.status !== 'new' ? h('span', { class: 'muted small' }, FOLLOW_TEXT[f.status]) : null),
        h('div', { class: 'chips' }, x.reasons.map((rs) => h('span', { class: `chip rs-${rs.level}` }, rs.text))),
        h('div', { class: 'care-detail' },
          h('p', { class: 'small' }, `소속감 ${peers?.belong ?? '-'} · 마음 체크 합계 ${selfTotal(r.care.get(x.sid)?.self) ?? '-'} · 받은 선택 ${r.stats.recv.get(x.sid)?.n ?? 0}명`),
          h('p', { class: 'small muted' }, '회차별: ', tt.get(x.sid).slice(0, index + 1).map((c, k) => `${k + 1}회 ${cellText(c)}`).join(' → ')),
          h('a', { class: 'btn small primary', href: `#/survey/${r.id}/care` }, '확인·메모 남기기 (살펴볼 학생)')));
    };
    return h('section', { class: 'card inner' }, h('h3', {}, `지켜볼 학생 (${index + 1}회까지)`),
      h('p', { id: 'sv-levels2' }, `바로 확인 ${count('red')} · 관심 필요 ${count('orange')} · 계속 지켜보기 ${count('yellow')}`),
      h('p', { class: 'muted small' }, '진단이 아니라, 직접 살펴보고 이야기해 볼 학생을 고른 것입니다. 표시가 없다고 괜찮다는 뜻은 아닙니다. 글과 확인 처리는 "살펴볼 학생"에서 합니다. 단계 이름을 누르면 그 학생의 내용이 보입니다.'),
      r.stats.lowResponse ? h('p', { class: 'warn-text small' }, '응답이 적어 친구 관계 신호는 내지 않았습니다.') : null,
      m.rounds.length < 2 ? h('p', { class: 'muted small', id: 'sv-watch-need' }, '변화는 조사를 2회 이상 해야 보입니다. 지금은 이번 조사의 신호와 응답 여부만 반영됩니다.') : null,
      rows.length ? h('div', { class: 'care-list', id: 'sv-watch' }, rows.map(row)) : h('p', { class: 'muted', id: 'sv-watch-empty' }, '지켜볼 학생이 없습니다.'),
      h('a', { class: 'btn small primary', id: 'sv-care-2', href: `#/survey/${r.id}/care` }, '살펴볼 학생 열기 (글·확인 처리)'));
  }

  async function exportCsv() {
    if (!(await ask('이 파일에는 학생의 친구 선택, 마음 체크 점수, 선생님께 쓴 글이 들어 있습니다. 다른 사람이 볼 수 없는 곳에 보관하고, 다 쓰면 지우세요. 내려받을까요?', { ok: '내려받기' }))) return;
    download(csvFileName('survey'), toCsv(surveyCsvRows([cur()])));
  }

  function draw() {
    const k = STEPS.findIndex(([id]) => id === tab);
    const to = (n) => { tab = STEPS[n][0]; draw(); window.scrollTo?.(0, 0); };
    box.replaceChildren(head(), tab === 'summary' ? summary() : tab === 'graph' ? graph() : tab === 'trend' ? trend() : watch(),
      h('div', { class: 'row sv-stepnav' },
        k > 0 ? h('button', { type: 'button', class: 'btn', id: 'sv-step-prev', onclick: () => to(k - 1) }, `이전: ${k}. ${STEPS[k - 1][1]}`) : h('span'),
        k < STEPS.length - 1 ? h('button', { type: 'button', class: 'btn primary', id: 'sv-step-next', onclick: () => to(k + 1) }, `다음: ${k + 2}. ${STEPS[k + 1][1]}`) : null));
  }
  draw();
  return offIdle;
}
