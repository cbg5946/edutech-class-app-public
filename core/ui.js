// 공통 UI 도우미. 사용자 입력은 항상 textContent로 넣는다(innerHTML 금지).

/** h('button', { class: 'btn', onclick }, '텍스트', childEl) */
export function h(tag, attrs = {}, ...children) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v);
    else if (k === 'class') el.className = v;
    else if (k === 'dataset') Object.assign(el.dataset, v);
    else if (k in el && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of children.flat()) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

/** replaceChildren·append에 넘길 자식에서 null·false를 뺀다(그대로 넘기면 'null' 글자가 찍힌다) */
export const kids = (...xs) => xs.flat().filter((c) => c != null && c !== false);

// 알림은 한 자리에만 뜬다. 새 알림이 오면 이전 알림을 지우고 그 자리에 덮어 보인다(쌓여서 표·목록을 가리지 않게)
export function toast(message, { type = 'info', ms = 2500 } = {}) {
  const box = document.getElementById('toasts');
  if (!box) return;
  const same = [...box.children].find((x) => x.className === `toast ${type}` && x.textContent === String(message));
  for (const x of [...box.children]) if (x !== same) { clearTimeout(x.timer); x.remove(); }
  const t = same || h('div', { class: `toast ${type}` }, message);
  clearTimeout(t.timer);
  if (!same) box.append(t);
  t.timer = setTimeout(() => t.remove(), ms);
}

export function setTitle(text) {
  document.title = text ? `${text} · 우리 반` : '우리 반';
}

// ── 다시 그려도 화면이 튀지 않게 ──────────────────────────────
// 체크·넣기·빼기처럼 같은 화면을 다시 그리는 동작은 keepView로 감싼다.
// 누른 요소(없으면 초점 요소)가 화면에서 있던 높이를 그대로 지키고, 초점도 같은 자리로 돌려준다.
const KEY_ATTRS = ['data-item', 'data-pool', 'data-pick', 'data-key', 'data-choice', 'data-id'];
function anchorsOf(el) {
  const out = [];
  for (let n = el; n && n !== document.body && n.nodeType === 1; n = n.parentElement) {
    if (n.id) { out.push(`#${CSS.escape(n.id)}`); continue; }
    const a = KEY_ATTRS.find((k) => n.hasAttribute(k));
    if (a) {
      const base = `[${a}="${CSS.escape(n.getAttribute(a))}"]`;
      if (n !== el) {
        const lab = el.getAttribute?.('aria-label');
        out.push(`${base} ${el.tagName.toLowerCase()}${lab ? `[aria-label="${CSS.escape(lab)}"]` : el.className && typeof el.className === 'string' ? `.${CSS.escape(el.className.split(/\s+/)[0])}` : ''}`);
      }
      out.push(base);
    }
  }
  const lab = el.getAttribute?.('aria-label');
  if (!el.id && lab) out.unshift(`${el.tagName.toLowerCase()}[aria-label="${CSS.escape(lab)}"]`);
  return out.filter((sel) => document.querySelectorAll(sel).length === 1);   // 겹치는 표시는 엉뚱한 곳을 잡으므로 뺀다
}
/** fn()으로 다시 그린 뒤 스크롤 위치·초점을 지킨다. from: 누른 요소(이벤트의 currentTarget) */
export function keepView(fn, from) {
  const el = from || (document.activeElement !== document.body ? document.activeElement : null);
  const y = window.scrollY;
  const marks = el ? anchorsOf(el).map((sel) => ({ sel, top: document.querySelector(sel)?.getBoundingClientRect().top })) : [];
  const focusSel = el && el === document.activeElement ? marks[0]?.sel : null;
  const r = fn();
  window.scrollTo(window.scrollX, y);
  for (const m of marks) {
    if (m.top == null) continue;
    const n = document.querySelector(m.sel);
    if (!n) continue;
    window.scrollBy(0, n.getBoundingClientRect().top - m.top);
    break;
  }
  if (focusSel) document.querySelector(focusSel)?.focus?.({ preventScroll: true });
  return r;
}
