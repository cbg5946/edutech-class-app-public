// QR코드 그림(SVG). 글자(주소)를 받아 그린다. 생성기는 core/vendor/qrcode.js(MIT).
import qrcode from './vendor/qrcode.js';

const SVG = 'http://www.w3.org/2000/svg';

/** QR 모듈 표(true=검정)를 돌려준다(테스트용·그리기용) */
export function qrMatrix(text) {
  const q = qrcode(0, 'M');
  q.addData(text);
  q.make();
  const n = q.getModuleCount();
  return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => q.isDark(r, c)));
}

export function qrSvg(text, label = 'QR 코드') {
  const m = qrMatrix(text);
  const n = m.length;
  const svg = document.createElementNS(SVG, 'svg');
  svg.setAttribute('viewBox', `-2 -2 ${n + 4} ${n + 4}`);
  svg.setAttribute('class', 'wc-qr');
  svg.setAttribute('role', 'img');
  svg.setAttribute('aria-label', label);
  const bg = document.createElementNS(SVG, 'rect');
  for (const [k, v] of Object.entries({ x: -2, y: -2, width: n + 4, height: n + 4, fill: '#fff' })) bg.setAttribute(k, v);
  const path = document.createElementNS(SVG, 'path');
  let d = '';
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (m[r][c]) d += `M${c} ${r}h1v1h-1z`;
  path.setAttribute('d', d);
  path.setAttribute('fill', '#000');
  svg.append(bg, path);
  return svg;
}
