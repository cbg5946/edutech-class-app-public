// 글자 선택(블록)·오른쪽 클릭·그림 끌기 막기. 각 html의 <head>에서 일반 스크립트로 읽는다.
// 입력칸(input·textarea·글 고치는 칸)은 예외: 고치고 붙여 넣을 수 있어야 한다. 화면 캡처·개발자 도구까지는 막지 못한다.
(function () {
  var st = document.createElement('style');
  st.textContent =
    'html,body{-webkit-user-select:none;user-select:none;-webkit-touch-callout:none}' +
    'input,textarea,select,[contenteditable="true"],[contenteditable=""],.allow-select,.allow-select *{-webkit-user-select:text;user-select:text;-webkit-touch-callout:default}' +
    'img{-webkit-user-drag:none}';
  document.head.appendChild(st);
  function editable(t) {
    return !!(t && t.closest && t.closest('input,textarea,select,[contenteditable="true"],[contenteditable=""],.allow-select'));
  }
  document.addEventListener('contextmenu', function (e) { if (!editable(e.target)) e.preventDefault(); });
  document.addEventListener('selectstart', function (e) { if (!editable(e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', function (e) { if (!editable(e.target)) e.preventDefault(); });
  ['copy', 'cut'].forEach(function (n) {
    document.addEventListener(n, function (e) { if (!editable(e.target)) e.preventDefault(); });
  });
})();
