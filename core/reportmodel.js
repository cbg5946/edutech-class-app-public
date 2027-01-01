// 신고(오류·수정·건의) 메일 만들기. 화면 없이 tests/unit.test.mjs에서 시험한다. STAGE29.md
// 메일 앱을 열어 주는 방식(mailto)이라 서버·가입·비용이 없다. 보내기는 교사가 메일 앱에서 직접 누른다.
export const KINDS = [
  { id: 'bug', label: '오류', tag: '[오류]' },
  { id: 'fix', label: '수정 요청', tag: '[수정]' },
  { id: 'idea', label: '건의', tag: '[건의]' },
  { id: 'etc', label: '기타', tag: '[기타]' },
];
export const LIMITS = { title: 60, body: 500, extra: 600 };
// 주소가 너무 길면 메일 앱이 못 열 수 있어 전체를 이 길이 안으로 줄인다.
const MAX_URL = 6000;

const clip = (s, n) => String(s ?? '').trim().slice(0, n);

/** 입력을 정리한다. */
export function cleanReport({ kind, title, body } = {}) {
  const k = KINDS.find((x) => x.id === kind) || KINDS[0];
  return { kind: k.id, tag: k.tag, label: k.label, title: clip(title, LIMITS.title), body: clip(body, LIMITS.body) };
}
/** 빠진 곳의 이름 목록 */
export const missingReport = (r) => [!r.title && '제목', !r.body && '내용'].filter(Boolean);

/** 메일 본문. extra(화면·브라우저 정보)는 있으면 아래에 붙인다. */
export function reportText(r, extra = '') {
  const e = clip(extra, LIMITS.extra);
  return `${r.body}${e ? `\n\n--- 자동으로 붙은 정보 ---\n${e}` : ''}`;
}
export const reportSubject = (r) => `${r.tag} ${r.title}`;

/** mailto 주소. 너무 길면 자동 정보부터 줄인다. */
export function mailtoUrl(to, r, extra = '') {
  const make = (x) => `mailto:${to}?subject=${encodeURIComponent(reportSubject(r))}&body=${encodeURIComponent(reportText(r, x))}`;
  let e = clip(extra, LIMITS.extra);
  let url = make(e);
  while (url.length > MAX_URL && e) { e = e.slice(0, Math.max(0, e.length - 100)); url = make(e); }
  return url.length > MAX_URL ? make('').replace(/&body=.*$/, `&body=${encodeURIComponent(clip(r.body, 600))}`) : url;
}
