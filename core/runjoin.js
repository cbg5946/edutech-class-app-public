// 한글(HWP·HWPX)에서 읽은 글 조각(run)을 줄 글로 잇는 순수 함수. 브라우저·Node 모두에서 쓴다.
// 한글 변환기는 글 조각의 폭(w)과 문단 표식(k)을 알려 준다. 같은 문단에서 맞붙은 조각은 공백 없이,
// 줄이 낱말 중간에서 바뀐 곳도 공백 없이 잇는다. 그런 정보가 없는 조각(PDF)은 예전처럼 공백으로 잇는다.

// 글 조각이 같은 문단(k)에서 글자 번호(cs)가 바로 이어지면 사이에 글자가 없다. 한 칸 건너뛰었으면 줄바꿈에서 사라진 공백이 있다.
const follows = (prev, q) => !!prev && !!q.k && q.k === prev.k && Number.isFinite(q.cs) && Number.isFinite(prev.cs) && q.cs === prev.cs + prev.text.length;

const sameParagraph = (prev, q) => !!prev && !!q.k && q.k === prev.k && Number.isFinite(q.cs) && Number.isFinite(prev.cs);

/** 같은 줄(왼쪽→오른쪽 정렬된) 조각들 → { text, last, first } */
export function joinLine(parts) {
  let raw = '';
  parts.forEach((q, i) => {
    const prev = parts[i - 1];
    // 같은 문단의 같은 줄 안에서는 진짜 공백이 글 속에 들어 있다(글자 번호가 건너뛴 자리는 각주·그림 같은 개체라 공백이 아니다)
    raw += (prev && !sameParagraph(prev, q) && !/\s$/.test(raw) ? ' ' : '') + q.text;
  });
  return { text: raw.replace(/\s+/g, ' ').trim(), last: parts[parts.length - 1], first: parts[0], endsSpace: /\s$/.test(raw) };
}

/** joinLine 결과들 → 한 덩어리 글(같은 문단에서 글자가 이어지는 줄은 공백 없이 잇고, 나머지는 줄바꿈) */
export function joinLines(lines) {
  let out = '';
  lines.forEach((l, i) => {
    const prev = lines[i - 1];
    out += i ? (!prev.endsSpace && follows(prev.last, l.first) ? '' : '\n') : '';
    out += l.text;
  });
  return out;
}

/** 한글 파일: 같은 문단의 같은 줄에서 글자 번호가 바로 이어지는 조각을 한 조각으로 합친다('[2','국','01-01]' → '[2국01-01]'). 읽은 글을 쓰는 모든 화면이 낱말 중간 공백 없이 받게 한다 */
export function mergeRuns(runs) {
  const done = new Set();
  const out = [];
  const byKey = new Map();
  for (const r of runs) {
    if (!r.k || !Number.isFinite(r.cs)) continue;
    (byKey.get(r.k) || byKey.set(r.k, []).get(r.k)).push(r);
  }
  for (const list of byKey.values()) {
    list.sort((a, b) => a.cs - b.cs);
    let cur = null;
    for (const r of list) {
      if (cur && r.cs === cur.cs + cur.text.length && Math.abs(r.y - cur.y) < 1 && r.x >= cur.x) {
        cur.text += r.text;
        cur.w = (cur.w ?? 0) + (r.w ?? 0);
      } else { cur = { ...r }; out.push(cur); }
      done.add(r);
    }
  }
  return [...out, ...runs.filter((r) => !done.has(r))];
}

function linesOf(runs, tol = 3.5) {
  const list = runs.filter((r) => String(r.text ?? '').trim()).sort((a, b) => a.y - b.y || a.x - b.x);
  const lines = [];
  for (const r of list) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(r.y - last.y) <= tol) last.runs.push(r); else lines.push({ y: r.y, runs: [r] });
  }
  for (const l of lines) l.runs.sort((a, b) => a.x - b.x);
  return lines;
}
const blockText = (runs) => joinLines(linesOf(runs).map((l) => joinLine(l.runs)).filter((l) => l.text));

/**
 * 한 쪽의 글 조각 → 읽는 순서의 글. 표(칸 정보 k가 있는 한글 파일)는 칸 하나씩 차례로, 표 밖 글은 줄 단위로 위에서 아래로 읽는다.
 * 칸 정보가 없으면(PDF) 예전처럼 줄 단위로만 읽는다. 나란한 칸의 글이 한 줄에 섞이지 않게 하려는 것이다.
 */
export function pageToText(runs) {
  const free = [];
  const tables = new Map();
  for (const r of runs) {
    const p = String(r.k || '').split('.');
    if (p.length === 6 && p[3] !== '') {
      const t = p.slice(0, 3).join('.');
      const cells = tables.get(t) || tables.set(t, new Map()).get(t);
      (cells.get(Number(p[3])) || cells.set(Number(p[3]), []).get(Number(p[3]))).push(r);
    } else free.push(r);
  }
  const tableBlocks = [...tables.values()].map((cells) => {
    const all = [...cells.values()].flat();
    return { y: Math.min(...all.map((r) => r.y)), text: [...cells.entries()].sort((a, b) => a[0] - b[0]).map(([, rs]) => blockText(rs)).filter(Boolean).join('\n') };
  });
  // 표 밖 글과 표를 위쪽부터 차례로 놓는다: 표 밖 글은 표 위·아래 어느 쪽인지 줄 높이로 나눈다
  const freeLines = linesOf(free);
  const pieces = [];
  let cur = [];
  const sortedTables = tableBlocks.sort((a, b) => a.y - b.y);
  let ti = 0;
  for (const l of freeLines) {
    while (ti < sortedTables.length && sortedTables[ti].y <= l.y) {
      if (cur.length) { pieces.push(joinLines(cur)); cur = []; }
      pieces.push(sortedTables[ti++].text);
    }
    const j = joinLine(l.runs);
    if (j.text) cur.push(j);
  }
  if (cur.length) pieces.push(joinLines(cur));
  while (ti < sortedTables.length) pieces.push(sortedTables[ti++].text);
  return pieces.filter(Boolean).join('\n');
}
