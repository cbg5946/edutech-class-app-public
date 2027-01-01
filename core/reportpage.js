// 신고 탭 #/report (교사): 오류·수정·건의를 적으면 메일 앱이 열린다. STAGE29.md
// 학생·학부모 화면에는 없다. 화면·브라우저 정보에서 이메일·토큰은 errors.js scrub으로 가린다.
import { h, setTitle } from './ui.js';
import { addDirty } from './dirty.js';
import { lastErrorReport, scrub } from './errors.js';
import { REPORT_TO } from './reportconfig.js';
import { KINDS, LIMITS, cleanReport, missingReport, mailtoUrl, reportSubject, reportText } from './reportmodel.js';

export function reportPage(root) {
  setTitle('오류·건의 신고');
  const kind = h('select', { id: 'rp-kind' }, KINDS.map((k) => h('option', { value: k.id }, k.label)));
  const title = h('input', { type: 'text', id: 'rp-title', maxlength: String(LIMITS.title), placeholder: '한 줄로 적어 주세요' });
  const body = h('textarea', { id: 'rp-body', rows: '7', maxlength: String(LIMITS.body), placeholder: '어느 화면에서 무엇을 눌렀더니 어떻게 되었는지 적어 주세요.' });
  const withInfo = h('input', { type: 'checkbox', id: 'rp-info', checked: true });
  const note = h('p', { class: 'small', id: 'rp-note' });
  let sent = false;
  addDirty(() => !sent && body.isConnected && !!(title.value.trim() || body.value.trim()));   // 쓰다 만 글

  const extra = () => (withInfo.checked
    ? scrub([`화면: ${location.hash || '#/home'}`, `브라우저: ${navigator.userAgent}`, lastErrorReport() && `최근 오류:\n${lastErrorReport()}`].filter(Boolean).join('\n'))
    : '');
  const read = () => {
    const r = cleanReport({ kind: kind.value, title: title.value, body: body.value });
    const miss = missingReport(r);
    if (miss.length) { note.textContent = `${miss.join('과 ')}을 적어 주세요.`; return null; }
    note.textContent = '';
    return r;
  };
  const send = () => {
    const r = read(); if (!r) return;
    sent = true;
    const a = h('a', { href: mailtoUrl(REPORT_TO, r, extra()), id: 'rp-mailto', hidden: true });   // 링크를 눌러 메일 앱을 연다(시험에서 가로채기 쉽다)
    document.body.append(a); a.click(); a.remove();
    note.textContent = '메일 앱이 열리면 "보내기"를 눌러 주세요. 열리지 않으면 "내용 복사"로 직접 보내세요.';
  };
  const copy = async (btn) => {
    const r = read(); if (!r) return;
    const text = `받는 사람: ${REPORT_TO}\n제목: ${reportSubject(r)}\n\n${reportText(r, extra())}`;
    try { await navigator.clipboard.writeText(text); btn.textContent = '복사됨'; } catch { (await import('./ask.js')).askText('아래 내용을 복사해 메일로 보내세요.', { value: text }); }
  };

  root.replaceChildren(
    h('section', { class: 'card' },
      h('p', { class: 'small' }, `적은 내용은 메일 앱을 거쳐 ${REPORT_TO}(으)로 갑니다. 학생 이름 같은 개인정보는 적지 마세요.`),
      h('label', { class: 'rp-field' }, '종류', kind),
      h('label', { class: 'rp-field' }, '제목', title),
      h('label', { class: 'rp-field' }, '내용', body),
      h('label', { class: 'small' }, withInfo, ' 화면 주소·브라우저·최근 오류 정보를 함께 보내기'),
      note,
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', id: 'rp-send', onclick: send }, '메일로 보내기'),
        h('button', { type: 'button', class: 'btn', id: 'rp-copy', onclick: (e) => copy(e.currentTarget) }, '내용 복사'))));
}
