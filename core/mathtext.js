// 수식 표기 보여 주기. 글 안의 \( … \) 부분만 수식으로 바꿔 그린다(라이브러리 없이, 표준 LaTeX 문법의 일부만 지원).
// 지원: \frac{분자}{분모}(대분수는 3\frac{1}{6}), ^{} _{} \sqrt{} \times \div \cdot \pm \le \ge \neq \approx \circ \pi \angle \triangle
// 모르는 명령은 그대로 글자로 보인다. innerHTML은 쓰지 않는다(요소를 직접 만든다).

const SYM = {
  times: '×', div: '÷', cdot: '·', pm: '±', le: '≤', leq: '≤', ge: '≥', geq: '≥', neq: '≠', ne: '≠', approx: '≈',
  circ: '°', pi: 'π', angle: '∠', triangle: '△', therefore: '∴', infty: '∞', ldots: '…', cdots: '⋯',
  '%': '%', '{': '{', '}': '}', ',': ' ', ';': ' ', ' ': ' ',
};

/** 수식 한 덩어리 → 노드 목록. 노드: {t:'txt',s} {t:'frac',n,d} {t:'sup'|'sub'|'sqrt',c} */
export function parseMath(src) {
  const s = String(src);
  let i = 0;
  const group = () => { // { … } 하나, 또는 글자 하나
    while (s[i] === ' ') i++;
    if (s[i] === '{') { i++; const c = seq(true); return c; }
    if (s[i] === '\\') { const n = one(); return n ? [n] : []; }
    return i < s.length ? [{ t: 'txt', s: s[i++] }] : [];
  };
  const one = () => {
    const ch = s[i];
    if (ch === '\\') {
      const m = /^\\([A-Za-z]+|.)/.exec(s.slice(i));
      if (!m) { i++; return { t: 'txt', s: '\\' }; }
      i += m[0].length;
      const name = m[1];
      if (name === 'frac' || name === 'dfrac') { const n = group(); const d = group(); return { t: 'frac', n, d }; }
      if (name === 'sqrt') return { t: 'sqrt', c: group() };
      if (name in SYM) return { t: 'txt', s: SYM[name] };
      return { t: 'txt', s: m[0] };
    }
    if (ch === '^') { i++; return { t: 'sup', c: group() }; }
    if (ch === '_') { i++; return { t: 'sub', c: group() }; }
    if (ch === '{') { i++; return { t: 'grp', c: seq(true) }; }
    i++;
    return { t: 'txt', s: ch };
  };
  const seq = (untilBrace) => {
    const out = [];
    while (i < s.length) {
      if (untilBrace && s[i] === '}') { i++; return out; }
      const n = one();
      if (n.t === 'grp') out.push(...n.c);
      else if (n.t === 'txt' && out.length && out[out.length - 1].t === 'txt') out[out.length - 1].s += n.s;
      else out.push(n);
    }
    return out;
  };
  return seq(false);
}

/** 글 → 조각 목록. 조각: 문자열 또는 {math: 노드목록, src} (\( … \) 짝이 안 맞으면 그냥 글) */
export function splitMath(text) {
  const s = String(text ?? '');
  const out = [];
  let pos = 0;
  while (pos < s.length) {
    const a = s.indexOf('\\(', pos);
    const b = a < 0 ? -1 : s.indexOf('\\)', a + 2);
    if (a < 0 || b < 0) break;
    if (a > pos) out.push(s.slice(pos, a));
    out.push({ math: parseMath(s.slice(a + 2, b)), src: s.slice(a + 2, b) });
    pos = b + 2;
  }
  if (pos < s.length) out.push(s.slice(pos));
  return out;
}

/** 수식 코드를 뺀 읽을 글(화면 읽기·검사용): 분수는 "a/b" */
export function mathPlain(nodes) {
  return nodes.map((n) => {
    if (n.t === 'txt') return n.s;
    if (n.t === 'frac') return `${mathPlain(n.n)}/${mathPlain(n.d)}`;
    if (n.t === 'sup') return `^${mathPlain(n.c)}`;
    if (n.t === 'sub') return `_${mathPlain(n.c)}`;
    if (n.t === 'sqrt') return `√${mathPlain(n.c)}`;
    return '';
  }).join('');
}

const el = (tag, cls, kids) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  for (const k of kids) e.append(k);
  return e;
};
function draw(nodes) {
  return nodes.map((n) => {
    if (n.t === 'txt') return document.createTextNode(n.s);
    if (n.t === 'frac') return el('span', 'mx-frac', [el('span', 'mx-n', draw(n.n)), el('span', 'mx-d', draw(n.d))]);
    if (n.t === 'sup') return el('sup', 'mx-sup', draw(n.c));
    if (n.t === 'sub') return el('sub', 'mx-sub', draw(n.c));
    return el('span', 'mx-sqrt', ['√', el('span', 'mx-sqrt-in', draw(n.c))]);
  });
}

/** 글(수식 표기 포함) → h()의 자식으로 넣을 목록. 수식이 없으면 [글] 그대로 */
export function mathText(text) {
  const parts = splitMath(text);
  if (!parts.length) return [];
  return parts.map((p) => {
    if (typeof p === 'string') return p;
    const span = el('span', 'mx', draw(p.math));
    span.setAttribute('role', 'math');
    span.setAttribute('aria-label', mathPlain(p.math));
    return span;
  });
}
