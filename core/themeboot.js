// 낮·밤 모드: 화면이 그려지기 전에 먼저 실행해 깜빡임을 막는다(각 html의 <head>에서 일반 스크립트로 읽는다).
// 저장값(localStorage 'theme') = 'light' | 'dark' | 'auto'(기기 설정). 없으면 낮 모드. 같은 규칙이 core/theme.js에도 있다.
(function () {
  var p = 'light';
  try { p = localStorage.getItem('theme') || 'light'; } catch (e) { /* 저장소를 못 쓰면 낮 모드 */ }
  var dark = p === 'dark' || (p === 'auto' && window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light');
})();
// 글자 크기(core/fontsize.js와 같은 표): 단계 이름 → 퍼센트
(function () {
  var t = { xs: 90, sm: 95, md: 100, lg: 115, xl: 130 };
  var f = 'md';
  try { f = localStorage.getItem('fontSize') || 'md'; } catch (e) { /* 저장소를 못 쓰면 보통 */ }
  document.documentElement.style.fontSize = (t[f] || 100) + '%';
})();
// 학급 색 테마(core/classtheme.js): 학생이 쓰던 기기에 기억해 둔 값을 먼저 적용한다. 로그인 뒤 core/main.js가 학급 설정 값으로 맞춘다.
(function () {
  var p = '';
  try { p = localStorage.getItem('palette') || ''; } catch (e) { /* 저장소를 못 쓰면 기본 색 */ }
  if (/^(sun|candy|forest|rainbow)$/.test(p)) document.documentElement.setAttribute('data-palette', p);
})();
// 휴대폰 아이콘 열 수(core/iconcols.js와 같은 값): 3·4·5열, 없으면 3열
(function () {
  var c = '3';
  try { c = localStorage.getItem('iconCols') || '3'; } catch (e) { /* 저장소를 못 쓰면 3열 */ }
  document.documentElement.setAttribute('data-icon-cols', c === '4' || c === '5' ? c : '3');
})();
