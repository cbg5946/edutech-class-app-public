// 선 아이콘 모음 (DESIGN.md 6절): 24×24, stroke=currentColor, 굵기 1.7, 끝·모서리 둥글게. 이모지는 쓰지 않는다.
// iconEl('home', 20) → <svg>. 모르는 이름(예전에 저장한 이모지 등)은 fallback 아이콘으로 그린다.
const P = {
  home: '<path d="M3 11l9-7.5 9 7.5"/><path d="M5.5 9.5V20h13V9.5"/><path d="M10 20v-6h4v6"/>',
  toolbox: '<rect x="3" y="8" width="18" height="12"/><path d="M9 8V5h6v3"/><path d="M3 13h18"/><path d="M11 13v2h2v-2"/>',
  link: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18"/><path d="M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  cloud: '<path d="M7 18a4 4 0 0 1-.6-7.95A5.5 5.5 0 0 1 17 9.5a4.2 4.2 0 0 1 .5 8.5z"/>',
  chair: '<path d="M7 3v10M7 13h10v8M7 13v8M17 13V9"/><path d="M7 9h10"/>',
  dice: '<rect x="4" y="4" width="16" height="16"/><circle cx="9" cy="9" r="1" fill="currentColor"/><circle cx="15" cy="9" r="1" fill="currentColor"/><circle cx="12" cy="12" r="1" fill="currentColor"/><circle cx="9" cy="15" r="1" fill="currentColor"/><circle cx="15" cy="15" r="1" fill="currentColor"/>',
  bolt: '<path d="M13 2L5 14h6l-1 8 8-12h-6z"/>',
  trophy: '<path d="M8 4h8v6a4 4 0 0 1-8 0z"/><path d="M8 6H4v2a3 3 0 0 0 4 3M16 6h4v2a3 3 0 0 1-4 3"/><path d="M12 14v4M8 20h8"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  minus: '<path d="M5 12h14"/>',
  roulette: '<circle cx="12" cy="12" r="9"/><path d="M12 3v9l6.4 6.4M12 12L5.6 18.4M12 12h9"/><path d="M12 1.5v3"/>',
  gift: '<rect x="4" y="11" width="16" height="9"/><path d="M3 7.5h18V11H3zM12 7.5V20"/><path d="M12 7.5C9 7.500 7 6.300 7 4.700 7 3 9.500 2.800 10.500 4.300 11.300 5.500 12 7.500 12 7.500s.7-2 1.500-3.200C14.500 2.800 17 3 17 4.700c0 1.600-2 2.800-5 2.800z"/>',
  ticket: '<path d="M3 7h18v3.500a1.500 1.500 0 0 0 0 3V17H3v-3.500a1.500 1.500 0 0 0 0-3z"/><path d="M14.500 7v2M14.500 11v2M14.500 15v2"/>',
  candy: '<circle cx="12" cy="12" r="4.500"/><path d="M8.300 9.500L3.500 7v5zM15.700 14.500l4.800 2.500v-5z"/><path d="M10 14.500l4-5"/>',
  capsule: '<circle cx="12" cy="12" r="8.500"/><path d="M3.500 12h17M10 12v2h4v-2"/>',
  cards: '<rect x="8.500" y="5" width="11" height="15"/><path d="M8.500 17.500l-4-1L7.500 3l9 2"/>',
  chest: '<path d="M3.500 11V9a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4v2zM3.500 11h17v8.500h-17z"/><path d="M10.500 9.500h3v4h-3z"/>',
  balloon: '<path d="M12 15.500C7.500 13.500 6 10.500 6 8a6 6 0 0 1 12 0c0 2.500-1.500 5.500-6 7.500z"/><path d="M12 15.500c-1.500 2.500 1.500 4 0 6.500"/>',
  egg: '<path d="M5 14.500C5 8.500 9 3 12 3s7 5.500 7 11.500a7 6.500 0 0 1-14 0z"/><path d="M5.200 13l3 2 3-3 3 3 2.500-2.500 2 1.500"/>',
  volume: '<path d="M4 9.5v5h4l5 4v-13l-5 4z"/><path d="M16.5 9a4 4 0 0 1 0 6"/>',
  'volume-off': '<path d="M4 9.5v5h4l5 4v-13l-5 4z"/><path d="M16 9.5l5 5M21 9.5l-5 5"/>',
  expand: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  timer: '<circle cx="12" cy="13.5" r="7.5"/><path d="M12 13.5V9M9.5 3h5M12 3v3"/>',
  doc: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4M9 12h6M9 16h6"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1" fill="currentColor"/>',
  lock: '<rect x="5" y="11" width="14" height="10"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  unlock: '<rect x="5" y="11" width="14" height="10"/><path d="M8 11V8a4 4 0 0 1 7.5-2"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>',
  moon: '<path d="M20 14.5A8.5 8.5 0 0 1 9.5 4 8.5 8.5 0 1 0 20 14.5z"/>',
  half: '<circle cx="12" cy="12" r="8"/><path d="M12 4a8 8 0 0 1 0 16z" fill="currentColor"/>',
  menu: '<path d="M4 7h16M4 12h16M4 17h16"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  folder: '<path d="M3 6h6l2 2h10v11H3z"/>',
  book: '<path d="M5 4h11a3 3 0 0 1 3 3v13H8a3 3 0 0 1-3-3z"/><path d="M5 17a3 3 0 0 1 3-3h11"/>',
  bookmark: '<path d="M6 3h12v18l-6-4-6 4z"/>',
  notice: '<path d="M4 10v4h3l8 4V6L7 10z"/><path d="M18 9a4 4 0 0 1 0 6"/>',
  clipboard: '<rect x="5" y="4" width="14" height="17"/><path d="M9 4V2.5h6V4M9 11h6M9 15h6"/>',
  people: '<circle cx="8" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M2.5 20c.5-4 3-6 5.5-6s5 2 5.5 6M14 14.5c.9-.4 1.8-.5 2.5-.5 2.2 0 4 1.6 4.5 5"/>',
  note: '<path d="M5 3h14v18H5z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  users: '<circle cx="12" cy="8" r="3.5"/><path d="M5 20c.6-4.2 3.4-6.5 7-6.5s6.4 2.3 7 6.5"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3M5.3 5.3l2.1 2.1M16.6 16.6l2.1 2.1M18.7 5.3l-2.1 2.1M7.4 16.6l-2.1 2.1"/>',
  broom: '<path d="M14 3l4 4-6 6-4-4z"/><path d="M8 9l-4 11 11-4"/><path d="M7 14l3 3"/>',
  chat: '<path d="M4 5h16v11H11l-5 4v-4H4z"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l9-9M16 7l3 3"/>',
  bell: '<path d="M6 17V11a6 6 0 0 1 12 0v6l2 2H4z"/><path d="M10 21h4"/>',
  pencil: '<path d="M4 20l1-4L16 5l3 3L8 19z"/><path d="M14 7l3 3"/>',
  camera: '<path d="M4 8h4l1.5-2.5h5L16 8h4v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  bag: '<path d="M6 8h12l1 13H5z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  meal: '<path d="M3.5 12h17a8.500 8.500 0 0 1-17 0z"/><path d="M8 8.500c0-1.500 1-1.500 1-3M12 8.500c0-1.500 1-1.500 1-3M16 8.500c0-1.500 1-1.500 1-3"/><path d="M9 21h6"/>',
  flask: '<path d="M9 3h6M10 3v6l-5 10a1 1 0 0 0 1 2h12a1 1 0 0 0 1-2l-5-10V3"/><path d="M7.5 15h9"/>',
  calc: '<rect x="5" y="3" width="14" height="18"/><path d="M8 7h8M8 12h2M12 12h2M8 16h2M12 16h2"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18"/>',
  palette: '<path d="M12 3a9 9 0 1 0 0 18c1.5 0 2-1 1.5-2.2-.6-1.4.3-2.8 1.8-2.8H18a3 3 0 0 0 3-3c0-5-4-10-9-10z"/><circle cx="8" cy="10" r="1" fill="currentColor"/><circle cx="12" cy="7.5" r="1" fill="currentColor"/><circle cx="16" cy="10" r="1" fill="currentColor"/>',
  music: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="M12 3v18M3 12h18M5.5 5.5c4 3 9 3 13 0M5.5 18.5c4-3 9-3 13 0"/>',
  laptop: '<rect x="5" y="5" width="14" height="10"/><path d="M3 19h18"/>',
  calendar: '<rect x="4" y="5" width="16" height="16"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  school: '<path d="M3 21h18M5 21V10l7-5 7 5v11"/><path d="M10 21v-5h4v5M12 5V2"/>',
  leaf: '<path d="M5 19C5 10 10 5 20 4c0 10-5 15-13 15"/><path d="M5 19l8-8"/>',
  puzzle: '<path d="M5 8h4a2 2 0 1 1 4 0h4v4a2 2 0 1 1 0 4v4H5z"/>',
  bulb: '<path d="M9 18h6M10 21h4"/><path d="M12 3a6 6 0 0 0-3.5 10.9c.6.5 1 1.2 1 2.1h5c0-.9.4-1.6 1-2.1A6 6 0 0 0 12 3z"/>',
  trophy: '<path d="M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4v2a3 3 0 0 0 3 3M17 6h3v2a3 3 0 0 1-3 3M12 14v4M8 21h8M9 18h6"/>',
  heart: '<path d="M12 20S4 14.5 4 9a4 4 0 0 1 8-1 4 4 0 0 1 8 1c0 5.500-8 11-8 11z"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.8-4.5 4.2 1.1 6.1L12 16.800 6.600 19.700l1.100-6.100L3.200 9.400l6.100-.8z"/>',
  eye: '<path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  eyeoff: '<path d="M3 3l18 18M10 6.200A9 9 0 0 1 12 5c6 0 10 7 10 7a17 17 0 0 1-3 3.800M6.300 7.300A17 17 0 0 0 2 12s4 7 10 7c1.500 0 2.900-.4 4.100-1"/>',
  download: '<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  upload: '<path d="M12 16V5M7 10l5-5 5 5M5 20h14"/>',
  trash: '<path d="M4 7h16M9 7V4h6v3M6 7l1 14h10l1-14"/>',
  print: '<path d="M7 9V3h10v6M7 17H4v-7h16v7h-3M7 14h10v7H7z"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.500-4M4 4v3.500h3.500M4 13a8 8 0 0 0 14.500 4M20 20v-3.500h-3.500"/>',
  mobile: '<rect x="7" y="2.500" width="10" height="19"/><path d="M11 18.500h2"/>',
  save: '<path d="M4 4h13l3 3v13H4z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  check: '<path d="M5 12.500l4.500 4.500L19 7"/>',
  face1: '<circle cx="12" cy="12" r="9"/><path d="M8.500 16c1-1.300 2.200-2 3.500-2s2.500.7 3.500 2"/><circle cx="9" cy="10" r=".8" fill="currentColor"/><circle cx="15" cy="10" r=".8" fill="currentColor"/>',
  face2: '<circle cx="12" cy="12" r="9"/><path d="M8.500 15.500h7"/><circle cx="9" cy="10" r=".8" fill="currentColor"/><circle cx="15" cy="10" r=".8" fill="currentColor"/>',
  face3: '<circle cx="12" cy="12" r="9"/><path d="M8.500 14c1 1 2.200 1.500 3.500 1.500s2.500-.5 3.500-1.500"/><circle cx="9" cy="10" r=".8" fill="currentColor"/><circle cx="15" cy="10" r=".8" fill="currentColor"/>',
  face4: '<circle cx="12" cy="12" r="9"/><path d="M7.500 13.500c1 2.200 2.600 3.200 4.500 3.200s3.500-1 4.500-3.200z"/><circle cx="9" cy="10" r=".8" fill="currentColor"/><circle cx="15" cy="10" r=".8" fill="currentColor"/>',
  mail: '<rect x="3" y="5" width="18" height="14"/><path d="M3 6l9 7 9-7"/>',
};

export const ICON_NAMES = Object.keys(P);
export const hasIcon = (name) => Object.prototype.hasOwnProperty.call(P, name);

/** 이름 → <svg> (장식이면 aria-hidden). label을 주면 role=img + aria-label */
export function iconEl(name, size = 20, { label = '', fallback = 'folder' } = {}) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.7');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.classList.add('ico');
  if (label) { svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', label); } else svg.setAttribute('aria-hidden', 'true');
  svg.innerHTML = P[hasIcon(name) ? name : fallback];
  return svg;
}
