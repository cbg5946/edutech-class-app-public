// 교우 관계 조사 계산(순수 함수): 문항(학년군별 문구), 관계 통계·무리, 신호, 회차별 변화, 자리 제안. STAGE12.md.
import { PICK_IDS, SELF_IDS, RED_REASONS, selfTotal, scanText, submitSignals, normSettings } from './signals.js';

export const LEVEL_RANK = { red: 3, orange: 2, yellow: 1 };
export const QV = 1;   // 문항 세트 버전. 문항 id·척도는 학년군이 달라도 같다
export const MSG_MAX = 300;
export const MEMO_MAX = 200;

export const BANDS = [
  { id: 'low', label: '저학년 (1~2)' },
  { id: 'mid', label: '중학년 (3~4)' },
  { id: 'high', label: '고학년 (5~6)' },
  { id: 'sec', label: '중등 이상' },
];
export const bandLabel = (id) => BANDS.find((b) => b.id === id)?.label || '';

const TEXT = {
  high: {
    p1: '함께 있으면 편하고 즐거운 친구는 누구예요?', p2: '모둠 활동을 같이 하면 잘될 것 같은 친구는 누구예요?', p3: '요즘 나를 도와주었거나 고마웠던 친구는 누구예요?',
    p4: '우리 반에서 나는 편안하게 지내고 있어요.',
    s1: '나는 나 자신이 소중하다고 느껴요.', s2: '요즘 나는 기분 좋은 날이 많아요.', s3: '요즘 나는 하고 싶은 일이나 기대되는 일이 있어요.', s4: '힘들 때 이야기할 수 있는 사람(친구·가족·선생님)이 있어요.',
    x1: '아침에 일어나면 개운해요.', x2: '친구들은 나에게 고운 말을 써요.', x3: '친구들은 놀이나 활동에 나를 끼워 줘요.', x4: '학교에서 친구들과 있을 때 몸이 안전하다고 느껴요.',
    msg: '선생님께 하고 싶은 말이 있나요? 칭찬, 고민, 부탁 무엇이든 좋아요. 없으면 비워 둬도 돼요.', talk: '선생님과 따로 이야기하고 싶어요',
    scale: ['아니에요', '별로 그렇지 않아요', '그런 편이에요', '정말 그래요'],
  },
  mid: {
    p1: '같이 있으면 편하고 재미있는 친구는 누구예요?', p2: '모둠 활동을 같이 하고 싶은 친구는 누구예요?', p3: '요즘 나를 도와주었거나 고마웠던 친구는 누구예요?',
    p4: '우리 반에서 나는 편하게 지내요.',
    s1: '나는 내가 소중해요.', s2: '요즘 기분 좋은 날이 많아요.', s3: '요즘 하고 싶은 일이나 기다려지는 일이 있어요.', s4: '힘들 때 이야기할 사람이 있어요.',
    x1: '아침에 일어나면 개운해요.', x2: '친구들은 나에게 고운 말을 써요.', x3: '친구들은 놀이나 활동에 나를 끼워 줘요.', x4: '학교에서 친구들과 있을 때 내 몸이 안전해요.',
    msg: '선생님께 하고 싶은 말이 있나요? 칭찬, 고민, 부탁 무엇이든 좋아요. 없으면 비워 둬도 돼요.', talk: '선생님과 따로 이야기하고 싶어요',
    scale: ['아니에요', '별로 그렇지 않아요', '그런 편이에요', '정말 그래요'],
  },
  low: {
    p1: '같이 있으면 즐거운 친구는 누구예요?', p2: '같이 모둠을 하고 싶은 친구는 누구예요?', p3: '나를 도와줘서 고마운 친구는 누구예요?',
    p4: '우리 반이 편해요.',
    s1: '나는 내가 좋아요.', s2: '요즘 기분이 좋은 날이 많아요.', s3: '학교에서 하고 싶은 일이 있어요.', s4: '힘들 때 말할 사람이 있어요.',
    x1: '아침에 일어나면 개운해요.', x2: '친구들은 나에게 고운 말을 써요.', x3: '친구들은 나를 놀이에 끼워 줘요.', x4: '학교에서 내 몸이 안전해요.',
    msg: '선생님께 하고 싶은 말이 있나요? 없으면 비워 둬도 돼요.', talk: '선생님과 따로 이야기하고 싶어요',
    scale: ['아니에요', '조금 아니에요', '조금 그래요', '많이 그래요'],
  },
  sec: {
    p1: '함께 있으면 편하고 즐거운 친구는 누구입니까?', p2: '모둠 활동을 함께하면 잘 맞을 것 같은 친구는 누구입니까?', p3: '최근 나에게 도움이 되었거나 고마웠던 친구는 누구입니까?',
    p4: '우리 반에서 나는 편안하게 지내고 있습니다.',
    s1: '나는 나 자신을 소중한 사람이라고 느낍니다.', s2: '요즘 나는 기분 좋은 날이 많습니다.', s3: '요즘 나에게는 하고 싶은 일이나 기대되는 일이 있습니다.', s4: '힘들 때 이야기를 나눌 수 있는 사람(친구·가족·선생님)이 있습니다.',
    x1: '아침에 일어나면 개운합니다.', x2: '친구들은 나에게 고운 말을 씁니다.', x3: '친구들은 놀이나 활동에 나를 끼워 줍니다.', x4: '학교에서 친구들과 있을 때 몸이 안전하다고 느낍니다.',
    msg: '선생님께 전하고 싶은 말이 있나요? 칭찬, 고민, 부탁 무엇이든 괜찮습니다. 없으면 비워 두어도 됩니다.', talk: '선생님과 따로 이야기하고 싶습니다',
    scale: ['전혀 그렇지 않다', '그렇지 않은 편이다', '그런 편이다', '매우 그렇다'],
  },
};

/** 학년군별 문구 */
export function questionTexts(band) {
  return TEXT[band] || TEXT.high;
}

export const FACES = ['face1', 'face2', 'face3', 'face4'];
export const PICK_LABEL = { p1: '편한 친구', p2: '모둠 친구', p3: '고마운 친구' };
export const SELF_LABEL = { s1: '자존감', s2: '기분', s3: '흥미·활력', s4: '도움 받을 사람' };
export const EXTRA_LABEL = { x1: '아침 컨디션', x2: '고운 말', x3: '함께 어울림', x4: '몸이 안전함' };

// ----- 회차 날짜 -----
export const toMs = (t) => (t?.toMillis ? t.toMillis() : t instanceof Date ? t.getTime() : Number(t) || 0);
export const daysBetween = (a, b) => Math.floor((toMs(b) - toMs(a)) / 864e5);

/** 새 조사를 열 때 간격 경고: 직전 회차 마감(없으면 시작)으로부터 minGap일이 안 지났으면 안내 문구 */
export function gapWarning(rounds, now, minGapDays) {
  const last = [...rounds].sort((a, b) => toMs(b.openedAt) - toMs(a.openedAt))[0];
  if (!last || !minGapDays) return '';
  const days = daysBetween(last.closedAt || last.openedAt, now);
  return days < minGapDays ? `지난 조사가 ${Math.max(0, days)}일 전입니다. 너무 자주 하면 학생이 지치고 변화를 읽기 어렵습니다.` : '';
}

// ----- 관계 통계 -----
const pairKey = (a, b) => [a, b].sort().join('|');
export { pairKey };

/**
 * peers: [{ sid, picks:{p1,p2,p3}, belong }] (응답한 학생만), sids: 대상 학생 sid 목록, qs: 합산할 문항
 * 돌려줌: recv(받은 선택), gave, mutual(서로 선택), pairs, groups, status, responded, rate, lowResponse
 */
export function relationStats(peers, sids, qs = PICK_IDS) {
  const set = new Set(sids);
  const recv = new Map(sids.map((s) => [s, { n: 0, by: new Set(), byQ: { p1: 0, p2: 0, p3: 0 } }]));
  const gave = new Map(sids.map((s) => [s, new Set()]));
  const responded = new Set();
  for (const p of peers) {
    if (!set.has(p.sid)) continue;
    responded.add(p.sid);
    for (const q of PICK_IDS) {
      for (const t of new Set(p.picks?.[q] || [])) {
        if (!set.has(t) || t === p.sid) continue;
        recv.get(t).byQ[q] += 1;
        if (qs.includes(q)) { recv.get(t).by.add(p.sid); gave.get(p.sid).add(t); }
      }
    }
  }
  for (const r of recv.values()) r.n = r.by.size;
  const mutual = new Map(sids.map((s) => [s, []]));
  const pairs = [];
  for (const a of sids) for (const b of gave.get(a)) {
    if (a < b && gave.get(b).has(a)) { pairs.push([a, b]); mutual.get(a).push(b); mutual.get(b).push(a); }
  }
  const ns = sids.map((s) => recv.get(s).n);
  const mean = ns.length ? ns.reduce((a, b) => a + b, 0) / ns.length : 0;
  const sd = Math.sqrt(ns.reduce((a, b) => a + (b - mean) ** 2, 0) / (ns.length || 1));
  const status = new Map(sids.map((s) => {
    const n = recv.get(s).n;
    return [s, n === 0 ? 'zero' : n <= 1 ? 'low' : n >= Math.max(5, mean + sd) ? 'star' : 'normal'];
  }));
  const rate = sids.length ? responded.size / sids.length : 0;
  return { recv, gave, mutual, pairs, status, responded, rate, lowResponse: rate < 0.6, groups: groupsOf(pairs, sids), mean };
}

/** 서로 선택으로 이어진 덩어리. 3명 이상은 무리, 2명은 짝. 한 덩어리가 학급의 60%를 넘으면 모듈성 병합으로 나눈다(고정 순서라 결과가 같다) */
export function groupsOf(pairs, sids) {
  const adj = new Map(sids.map((s) => [s, []]));
  for (const [a, b] of pairs) { adj.get(a).push(b); adj.get(b).push(a); }
  const seen = new Set();
  const comps = [];
  for (const s of sids) {
    if (seen.has(s) || !adj.get(s).length) continue;
    const comp = [];
    const stack = [s];
    seen.add(s);
    while (stack.length) {
      const x = stack.pop();
      comp.push(x);
      for (const y of adj.get(x)) if (!seen.has(y)) { seen.add(y); stack.push(y); }
    }
    comps.push(comp.sort());
  }
  let out = [];
  for (const c of comps) out.push(...(sids.length >= 10 && c.length > sids.length * 0.6 ? splitByLabels(c, adj) : [c]));
  out = out.filter((c) => c.length >= 2).map((c) => c.sort());
  return out.sort((a, b) => b.length - a.length || (a[0] < b[0] ? -1 : 1)).map((members, i) => ({ id: i, members, kind: members.length >= 3 ? 'group' : 'pair' }));
}

/** 큰 덩어리 쪼개기: 모듈성(Clauset-Newman-Moore) 탐욕 병합. 학생이 99명 이하라 단순 계산으로 충분하고, 고정 순서라 결과가 같다 */
function splitByLabels(nodes, adj) {
  const idx = new Map(nodes.map((n, i) => [n, i]));
  let m = 0;
  const w = new Map();   // 'i|j' → 연결 수
  for (const n of nodes) for (const y of adj.get(n)) if (idx.get(n) < idx.get(y)) { m += 1; w.set(`${idx.get(n)}|${idx.get(y)}`, 1); }
  const comm = new Map(nodes.map((n, i) => [i, [n]]));
  const deg = new Map(nodes.map((n, i) => [i, adj.get(n).length]));
  const link = new Map(w);
  const key = (a, b) => (a < b ? `${a}|${b}` : `${b}|${a}`);
  for (;;) {
    let best = null;
    for (const [k, e] of link) {
      const [a, b] = k.split('|').map(Number);
      const dq = e / m - (deg.get(a) * deg.get(b)) / (2 * m * m);
      if (dq > 1e-12 && (!best || dq > best.dq + 1e-12)) best = { a, b, dq };
    }
    if (!best) break;
    const { a, b } = best;
    comm.get(a).push(...comm.get(b)); comm.delete(b);
    deg.set(a, deg.get(a) + deg.get(b)); deg.delete(b);
    const next = new Map();
    for (const [k, e] of link) {
      let [x, y] = k.split('|').map(Number);
      if (x === b) x = a;
      if (y === b) y = a;
      if (x === y) continue;
      const kk = key(x, y);
      next.set(kk, (next.get(kk) || 0) + e);
    }
    link.clear();
    for (const [k, e] of next) link.set(k, e);
  }
  return [...comm.values()];
}

// ----- 신호(회차 여러 개를 보고) -----

/**
 * 한 회차 기준 신호. ctx: { rounds: 오래된 순 [{ id, qv, peers: Map sid→doc, care: Map sid→doc, stats }], index, sids, settings }
 * 돌려줌 Map sid → { level: 'red'|'orange'|'yellow'|null, reasons: [{ level, code }] }
 */
export function flagsForRound({ rounds, index, sids, settings: raw }) {
  const settings = normSettings(raw);
  const cur = rounds[index];
  const prev = [...rounds.slice(0, index)].reverse().find((r) => r.qv === cur.qv);
  const totals = new Map(sids.map((s) => [s, selfTotal(cur.care.get(s)?.self)]));
  let relCut = null;
  if (settings.mode === 'relative') {
    const ts = [...totals.values()].filter((t) => t != null).sort((a, b) => a - b);
    relCut = ts.length ? ts[Math.min(settings.relativeN, ts.length) - 1] : null;
  }
  const out = new Map();
  for (const sid of sids) {
    if (!cur.stats.recv.has(sid)) continue;   // 이 회차의 대상이 아님
    const rs = [];
    const add = (level, code) => rs.push({ level, code });
    const care = cur.care.get(sid);
    const peers = cur.peers.get(sid);
    if (care || peers) {
      const sig = submitSignals(care || {}, peers || {}, settings);
      for (const code of sig.reasons) {
        if (code === 'lowTotal' && settings.mode === 'relative') continue;
        add(RED_REASONS.includes(code) ? 'red' : 'orange', code);
      }
      const total = totals.get(sid);
      if (relCut != null && total != null && total <= relCut) add('orange', 'relLow');
      const pt = prev ? selfTotal(prev.care.get(sid)?.self) : null;
      if (total != null && pt != null && pt - total >= settings.dropBy) add('orange', 'drop');
    }
    const st = cur.stats;
    if (!st.lowResponse && st.responded.has(sid)) {
      const n = st.recv.get(sid).n;
      const belong = peers?.belong;
      if (n === 0 && belong != null && belong <= settings.lowBelong) add('orange', 'belongZero');
      else if (n === 0) add('yellow', 'zero');
      const pn = prev && !prev.stats.lowResponse && prev.stats.responded.has(sid) ? prev.stats.recv.get(sid).n : null;
      if (n === 1 && pn != null && pn <= 1 && !rs.some((r) => r.code === 'zero')) add('yellow', 'twoLow');
      else if (n === 0 && pn != null && pn <= 1) add('yellow', 'twoLow');
      if (n > 0 && st.mutual.get(sid).length === 0) add('yellow', 'noMutual');
    }
    if (!(care || peers) && prev && !(prev.care.get(sid) || prev.peers.get(sid))) add('yellow', 'missed2');
    const level = rs.reduce((m, r) => ((LEVEL_RANK[r.level] || 0) > (LEVEL_RANK[m] || 0) ? r.level : m), null);
    out.set(sid, { level, reasons: dedupe(rs) });
  }
  return out;
}
const dedupe = (rs) => rs.filter((r, i) => rs.findIndex((x) => x.code === r.code) === i);

export const countLevels = (flags) => {
  const c = { red: 0, orange: 0, yellow: 0 };
  for (const f of flags.values()) if (f.level) c[f.level] += 1;
  return c;
};

// ----- 회차별 변화 -----

/** 학급 추이: 회차마다 한 줄 */
export function classTrend(rounds, sids) {
  return rounds.map((r) => {
    const ss = sids.filter((s) => r.stats.recv.has(s));
    const totals = ss.map((s) => selfTotal(r.care.get(s)?.self)).filter((t) => t != null);
    const belongs = ss.map((s) => r.peers.get(s)?.belong).filter((b) => Number.isInteger(b));
    const avg = (xs) => (xs.length ? Math.round((xs.reduce((a, b) => a + b, 0) / xs.length) * 100) / 100 : null);
    return {
      id: r.id, qv: r.qv, rate: r.stats.rate, n: ss.length, responded: r.stats.responded.size,
      avgTotal: avg(totals), avgBelong: avg(belongs), pairs: r.stats.pairs.length,
      zero: ss.filter((s) => r.stats.responded.has(s) && r.stats.recv.get(s).n === 0).length,
    };
  });
}

/**
 * 학생별 변화표: sid → 회차마다 { absent, recv, belong, total, drop }. 문항 세트(qv)가 다른 회차와는 이어서 비교하지 않는다.
 */
export function studentTrend(rounds, sids, dropBy = 4) {
  const table = new Map(sids.map((s) => [s, []]));
  rounds.forEach((r, i) => {
    const prev = rounds[i - 1]?.qv === r.qv ? rounds[i - 1] : null;
    for (const s of sids) {
      const peers = r.peers.get(s);
      const care = r.care.get(s);
      const total = selfTotal(care?.self);
      const pt = prev ? selfTotal(prev.care.get(s)?.self) : null;
      table.get(s).push({
        absent: !peers && !care,
        out: !r.stats.recv.has(s),
        recv: r.stats.recv.get(s)?.n ?? 0,
        belong: Number.isInteger(peers?.belong) ? peers.belong : null,
        total,
        drop: total != null && pt != null && pt - total >= dropBy,
      });
    }
  });
  return table;
}

/** 한 학급 전체가 같이 내려갔는지(학생 개인 변화가 아니라 학급 사정일 수 있음): 직전 회차보다 평균이 1 이상 낮으면 true */
export function classWideDrop(trend) {
  const n = trend.length;
  if (n < 2 || trend[n - 1].avgTotal == null || trend[n - 2].avgTotal == null) return false;
  return trend[n - 2].avgTotal - trend[n - 1].avgTotal >= 1;
}

// ----- 자리 정하기 제안 (kits/seats/suggest/survey) -----

/** 도우미 후보(고마운 친구로 많이 선택받음), 가까이 앉히면 좋은 짝, 연결이 약한 학생, 무리 */
export function seatSuggestions(stats, sids) {
  const byQ = (s) => stats.recv.get(s).byQ.p3;
  const helper = [...sids].filter((s) => byQ(s) >= 2).sort((a, b) => byQ(b) - byQ(a) || (a < b ? -1 : 1)).slice(0, 6);
  const together = stats.pairs.map(([a, b]) => pairKey(a, b));
  const weak = sids.filter((s) => stats.responded.has(s) && stats.recv.get(s).n <= 1);
  const near = [];
  for (const s of weak) {
    const friends = [...stats.gave.get(s)]
      .sort((a, b) => (weak.includes(a) ? 1 : 0) - (weak.includes(b) ? 1 : 0) || stats.recv.get(b).n - stats.recv.get(a).n || (a < b ? -1 : 1));
    if (friends[0] && !together.includes(pairKey(s, friends[0]))) near.push(pairKey(s, friends[0]));
  }
  return { helper, together: [...new Set([...together, ...near])], weak, spread: stats.groups.filter((g) => g.kind === 'group').map((g) => g.members) };
}

// ----- 보조 -----
export const sidNum = (sid) => Number(String(sid).slice(1));
export const hasMsg = (care) => !!String(care?.msg || '').trim();
export { scanText };

/** 조사에서 뺀 학생 번호(지금 활성 학생 가운데 이 회차의 대상 목록에 없는 학생). 조사 뒤에 명단에 넣은 학생도 여기에 든다 */
export function outOfRound(round, roster) {
  const ids = new Set((round.candidates || []).map((c) => c.sid));
  return roster.filter((s) => s.active && !ids.has(s.sid)).map((s) => s.number).sort((a, b) => a - b);
}
/** 학생 번호 목록 글: [3, 7] → '3번, 7번' */
export const numsText = (nums) => nums.map((n) => `${n}번`).join(', ');

/** 조사 결과 CSV 행. rounds: loadModel의 회차 목록(한 회차만 넣어도 된다) */
export function surveyCsvRows(rounds) {
  const rows = [['회차', '번호', '편한 친구', '모둠 친구', '고마운 친구', '받은 선택 수', '소속감', '자존감', '기분', '흥미·활력', '도움 받을 사람', '마음 체크 합계', '아침 컨디션', '고운 말', '함께 어울림', '몸이 안전함', '이야기하고 싶음', '선생님께']];
  const nums = (list) => (list || []).map((s) => sidNum(s)).join(' ');
  for (const r of rounds) for (const sid of r.sids) {
    const p = r.peers.get(sid); const c = r.care.get(sid);
    rows.push([r.title, sidNum(sid), nums(p?.picks?.p1), nums(p?.picks?.p2), nums(p?.picks?.p3), r.stats.recv.get(sid).n, p?.belong ?? '',
      c?.self?.s1 ?? '', c?.self?.s2 ?? '', c?.self?.s3 ?? '', c?.self?.s4 ?? '', selfTotal(c?.self) ?? '', c?.extra?.x1 ?? '', c?.extra?.x2 ?? '', c?.extra?.x3 ?? '', c?.extra?.x4 ?? '', c?.talk ? 'O' : '', c?.msg || '']);
  }
  return rows;
}

/** 마감일이 지났는지(마감일을 정하지 않았으면 false) */
export const isPastDue = (round, now = Date.now()) => !!toMs(round?.dueAt) && now > toMs(round.dueAt);

/** 회차 하나 칸의 쉬운 글 */
export const cellText = (c) => (c.out ? '대상 아님' : c.absent ? '미응답' : `받음 ${c.recv}/소속 ${c.belong ?? '-'}/마음 ${c.total ?? '-'}${c.drop ? '▼' : ''}`);

// ----- 계속 지켜볼 학생 (회차가 쌓이면서 보이는 흐름) -----
export const MONITOR_TEXT = {
  drop: '지난 조사보다 마음 체크 합계가 많이 내려갔어요',
  slide: '마음 체크 합계가 3회 연속 내려갔어요',
  lowRun: '마음 체크 합계가 2회 이상 계속 낮아요',
  zeroRun: '2회 이상 계속 친구에게 선택받지 못했어요',
  missRun: '2회 이상 계속 응답하지 않았어요',
};

/**
 * index번째 회차까지의 기록으로 계속 지켜볼 학생을 고른다. 이번 회차의 대상인 학생만. 문항 세트(qv)가 다른 회차는 잇지 않는다.
 * 돌려줌: [{ sid, notes: 코드 목록 }] (이유가 많은 순, 번호순)
 */
export function monitorAt(rounds, index, rawSettings) {
  const s = normSettings(rawSettings);
  const rs = rounds.slice(0, index + 1);
  const cur = rs[index];
  const tt = studentTrend(rs, cur.sids, s.dropBy);
  const out = [];
  for (const sid of cur.sids) {
    const cells = tt.get(sid);
    if (cells[cells.length - 1].out) continue;
    const run = (pred) => {
      let n = 0;
      for (let i = cells.length - 1; i >= 0; i -= 1) {
        if (rs[i].qv !== cur.qv || cells[i].out || !pred(cells[i], rs[i])) break;
        n += 1;
      }
      return n;
    };
    const notes = [];
    if (cells[cells.length - 1].drop) notes.push('drop');
    const last3 = cells.slice(-3);
    if (last3.length === 3 && rs.slice(-3).every((r) => r.qv === cur.qv) && last3.every((c) => c.total != null) && last3[0].total > last3[1].total && last3[1].total > last3[2].total) notes.push('slide');
    if (run((c) => c.total != null && c.total <= s.lowTotal) >= 2) notes.push('lowRun');
    if (run((c, r) => !r.stats.lowResponse && r.stats.responded.has(sid) && c.recv === 0) >= 2) notes.push('zeroRun');
    if (run((c) => c.absent) >= 2) notes.push('missRun');
    if (notes.length) out.push({ sid, notes });
  }
  return out.sort((a, b) => b.notes.length - a.notes.length || sidNum(a.sid) - sidNum(b.sid));
}
