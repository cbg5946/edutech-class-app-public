// 모든 화면 맨 아래 저작권 표시. 각 html의 <body> 끝에서 일반 스크립트로 읽는다. 저작권자 이름만 바꾸려면 OWNER.
// '신고 탭' 안내는 교사 화면에서만 보인다(body[data-role="teacher"], core/main.js가 붙임). 학생·학부모에게는 없는 탭이라 숨긴다.
(function () {
  var OWNER = '기유쌤';
  var st = document.createElement('style');
  st.textContent =
    '#copyright{background:var(--olive-tint,#dfe3c8);border-top:1px solid var(--ink,#1f2417);padding:.9rem 1.2rem;font-size:.78rem;line-height:1.6;color:var(--ink,#1f2417)}' +
    '#copyright small{display:block;font-size:inherit;color:var(--ink-muted,#4d5240)}' +
    '#copyright .cr-report{display:none}body[data-role="teacher"] #copyright .cr-report{display:block}' +
    'body.kit-mode #copyright{display:none}@media print{#copyright{display:none}}';
  document.head.appendChild(st);
  var f = document.createElement('footer');
  f.id = 'copyright';
  f.innerHTML = '<strong></strong><small>이 앱의 화면·문항·자료는 저작권법의 보호를 받으며, 허락 없이 복사·전송·배포할 수 없습니다.</small><small class="cr-report">오류·건의 신고: 사이드바 맨 아래 \'신고\' 탭</small>';
  f.firstChild.textContent = '© ' + new Date().getFullYear() + ' ' + OWNER + '. All rights reserved.';
  document.body.appendChild(f);
})();
