// 관계도 좌표 계산(순수 함수, 고정 난수라 같은 데이터면 항상 같은 모양). 외부 그래프 라이브러리는 쓰지 않는다. STAGE12.md 6-2.
// 좌표는 -1~1 범위(원 안). 그리는 쪽에서 크기에 맞게 늘린다.

/** 간단한 고정 난수(mulberry32) */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clampR = (x, y, max = 0.96) => {
  const d = Math.hypot(x, y);
  return d > max ? [(x / d) * max, (y / d) * max] : [x, y];
};

/** 겹친 점을 조금씩 밀어낸다(고정 순서) */
function relax(pts, min = 0.12, iters = 40) {
  const ids = Object.keys(pts).sort();
  for (let it = 0; it < iters; it++) {
    let moved = false;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = pts[ids[i]]; const b = pts[ids[j]];
      let dx = b.x - a.x; let dy = b.y - a.y;
      let d = Math.hypot(dx, dy);
      if (d >= min) continue;
      if (d < 1e-6) { dx = 1; dy = 0; d = 1; }
      const push = (min - d) / 2;
      a.x -= (dx / d) * push; a.y -= (dy / d) * push;
      b.x += (dx / d) * push; b.y += (dy / d) * push;
      moved = true;
    }
    for (const id of ids) { [pts[id].x, pts[id].y] = clampR(pts[id].x, pts[id].y); }
    if (!moved) break;
  }
  return pts;
}

/**
 * 과녁형: 가운데로 갈수록 많이 선택받은 학생. 같은 무리는 같은 부채꼴에 모인다.
 * stats: relationStats 결과, sids: 학생 목록. 돌려줌 { sid: { x, y } }
 */
export function bullseye(stats, sids) {
  const maxN = Math.max(1, ...sids.map((s) => stats.recv.get(s).n));
  const sector = new Map();      // sid → 부채꼴 자리(0부터)
  let slot = 0;
  const order = [];
  for (const g of stats.groups) for (const m of g.members) order.push(m);
  const rest = sids.filter((s) => !order.includes(s)).sort();
  order.push(...rest);
  order.forEach((s) => { sector.set(s, slot++); });
  const total = Math.max(1, order.length);
  const pts = {};
  for (const s of sids) {
    const n = stats.recv.get(s).n;
    const r = 0.1 + 0.85 * (1 - n / maxN);
    const ang = (sector.get(s) / total) * Math.PI * 2 - Math.PI / 2;
    pts[s] = { x: Math.cos(ang) * r, y: Math.sin(ang) * r };
  }
  return relax(pts);
}

/** 무리형: 서로 선택한 학생끼리 끌어당기고 나머지는 밀어내는 계산(고정 난수에서 시작) */
export function clusters(stats, sids, seed = 7) {
  const rand = rng(seed);
  const ids = [...sids].sort();
  const pts = {};
  ids.forEach((s, i) => {
    const ang = (i / Math.max(1, ids.length)) * Math.PI * 2;
    pts[s] = { x: Math.cos(ang) * 0.7 + (rand() - 0.5) * 0.1, y: Math.sin(ang) * 0.7 + (rand() - 0.5) * 0.1 };
  });
  const edges = stats.pairs;
  for (let it = 0; it < 220; it++) {
    const f = Object.fromEntries(ids.map((s) => [s, { x: 0, y: 0 }]));
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = pts[ids[i]]; const b = pts[ids[j]];
      let dx = a.x - b.x; let dy = a.y - b.y;
      const d = Math.max(0.03, Math.hypot(dx, dy));
      const rep = 0.0035 / (d * d);
      dx /= d; dy /= d;
      f[ids[i]].x += dx * rep; f[ids[i]].y += dy * rep;
      f[ids[j]].x -= dx * rep; f[ids[j]].y -= dy * rep;
    }
    for (const [u, v] of edges) {
      const a = pts[u]; const b = pts[v];
      const dx = b.x - a.x; const dy = b.y - a.y;
      const d = Math.hypot(dx, dy) || 1e-6;
      const att = (d - 0.18) * 0.05;
      f[u].x += (dx / d) * att; f[u].y += (dy / d) * att;
      f[v].x -= (dx / d) * att; f[v].y -= (dy / d) * att;
    }
    for (const s of ids) {
      f[s].x -= pts[s].x * 0.01; f[s].y -= pts[s].y * 0.01;   // 가운데로 살짝
      pts[s].x += Math.max(-0.05, Math.min(0.05, f[s].x));
      pts[s].y += Math.max(-0.05, Math.min(0.05, f[s].y));
      [pts[s].x, pts[s].y] = clampR(pts[s].x, pts[s].y);
    }
  }
  return relax(pts);
}

export const GROUP_COLORS = ['#3b5bdb', '#12b886', '#f08c00', '#d6336c', '#7048e8', '#0b7285', '#74b816', '#e8590c'];

/** 색(#rrggbb) 위에 더 잘 보이는 글자색: 흰색 또는 거의 검정 */
export function inkOn(hex) {
  const lum = (x) => { const [r, g, b] = [1, 3, 5].map((i) => parseInt(x.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const L = lum(hex);
  return 1.05 / (L + 0.05) >= (L + 0.05) / (lum('#14170f') + 0.05) ? '#ffffff' : '#14170f';
}
