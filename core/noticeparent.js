// 학부모 공지 화면: 메인의 공지 목록 카드 + 공지 보기·제출·서명(#/pn/:id). STAGE8.md.
// 규칙상 공지 목록은 두 번(학급 전체 / 자녀가 대상)으로 나눠 읽고, 읽음·제출 기록은 sid 조건으로 목록 조회한다.
import { h, kids, setTitle } from './ui.js';
import { materialViewer } from './pdfview.js';
import { penPad, penView } from './pen.js';
import { go } from './router.js';
import { pushState, enablePush, disablePush, refreshPush, sendTestPush } from './push.js';
import { permissionHelp } from './pushhelp.js';
import { checkReply, cleanAnswers, isClosed, dueLabel, parentState, answerText } from './noticemodel.js';
import { askText } from './ask.js';

const ms = (t) => t?.toMillis?.() || 0;
const dateText = (t) => { const d = t?.toDate?.(); return d ? `${d.getMonth() + 1}/${d.getDate()}` : ''; };

/** 공개된 공지(최근 것부터) + 이 학부모의 읽음·제출 기록 */
export async function loadParentNotices(ctx) {
  const { F, db, sid } = ctx;
  const col = F.collection(db, 'notices');
  const [a, b, reads, replies] = await Promise.all([
    F.getDocs(F.query(col, F.where('published', '==', true), F.where('audience', '==', 'all'))),
    F.getDocs(F.query(col, F.where('published', '==', true), F.where('sids', 'array-contains', sid))),
    F.getDocs(F.query(F.collection(db, 'noticeReads'), F.where('sid', '==', sid))),
    F.getDocs(F.query(F.collection(db, 'noticeReplies'), F.where('sid', '==', sid))),
  ]);
  const map = new Map();
  for (const d of [...a.docs, ...b.docs]) map.set(d.id, { id: d.id, ...d.data() });
  // 목록의 '새 공지' 표시는 이 보호자가 읽었는지로(다른 보호자가 읽은 것은 따로)
  const myG = ctx.g === 2 ? 2 : 1;
  const readBy = Object.fromEntries(reads.docs.filter((d) => (d.data().g === 2 ? 2 : 1) === myG).map((d) => [d.data().nid, d.data()]));
  const replyBy = Object.fromEntries(replies.docs.map((d) => [d.data().nid, d.data()]));
  return [...map.values()].sort((x, y) => ms(y.createdAt) - ms(x.createdAt)).map((n) => ({ ...n, read: readBy[n.id] || null, reply: replyBy[n.id] || null }));
}

/** 알림 허용 방법 상자: 브라우저별 단계 + 설정 주소 복사 + (Windows) 알림 설정 바로가기 */
export function permissionHelpBox(ctx, onRetry) {
  const help = permissionHelp();
  const copy = async (btn) => {
    try { await navigator.clipboard.writeText(help.settings); btn.textContent = '복사됨 ✓'; ctx.toast('새 탭 주소창에 붙여 넣고 Enter를 누르세요.', { ms: 5000 }); } catch { await askText('아래 주소를 복사해 새 탭 주소창에 붙여 넣으세요.', { value: help.settings }); }
  };
  return h('div', { class: 'push-help', id: 'push-help' }, ...kids(
    h('p', { class: 'small' }, h('b', {}, `${help.name}에서 알림 허용하기`)),
    h('ol', { class: 'small' }, help.steps.map((t) => h('li', {}, t))),
    h('p', { class: 'small muted', id: 'push-help-private' }, 'InPrivate·시크릿 창에서는 알림을 받을 수 없습니다. 일반 창(또는 홈 화면에 추가한 앱)에서 여세요.'),
    help.settings ? h('div', { class: 'push-help-link small' },
      '바로 가기: 아래 주소를 복사해 ', h('b', {}, '새 탭 주소창'), '에 붙여 넣으면 이 사이트의 알림 설정이 열립니다(보안상 페이지에서 직접 열 수 없습니다).',
      h('div', { class: 'row' }, h('code', { id: 'push-help-url' }, help.settings),
        h('button', { type: 'button', class: 'btn small', id: 'push-help-copy', onclick: (e) => copy(e.currentTarget) }, '주소 복사'))) : null,
    help.os ? h('p', { class: 'small muted' }, help.os.note, ' ', h('a', { href: help.os.url, id: 'push-help-os' }, help.os.label)) : null,
    h('button', { type: 'button', class: 'btn small primary', id: 'push-retry', onclick: onRetry }, '허용했어요, 다시 확인')));
}

/** 푸시 알림 켜기·끄기 줄 */
function pushRow(ctx) {
  const row = h('div', { class: 'push-row', id: 'push-row' });
  let showHelp = false;
  const turnOn = async (btn) => {
    if (btn) btn.disabled = true;
    try { await enablePush(ctx); showHelp = false; ctx.toast('알림을 켰습니다.'); } catch (err) {
      if (/^push\/(denied|default|blocked)$/.test(err.code || '')) showHelp = true;
      ctx.toast(err.message, { type: 'warn', ms: 12000 });
    }
    draw();
  };
  function draw() {
    const st = pushState(ctx);
    if (st === 'off-config') return row.replaceChildren();
    if (st === 'denied') showHelp = true;
    const msg = {
      on: '새 공지가 오면 이 기기로 알림이 옵니다.',
      off: '알림이 꺼져 있습니다. 켜면 앱을 열지 않아도 새 공지를 알려 드립니다.',
      denied: '이 브라우저에서 알림이 차단되어 있습니다. 아래 방법으로 허용해 주세요.',
      unsupported: '이 기기·브라우저는 푸시 알림을 지원하지 않습니다. 앱을 열어 공지를 확인해 주세요.',
      'needs-install': '아이폰은 Safari의 공유(□↑) → "홈 화면에 추가"를 한 뒤, 홈 화면 아이콘으로 열어야 알림을 켤 수 있습니다.',
    }[st];
    const btn = st === 'on' ? h('button', { type: 'button', class: 'btn small ghost', id: 'push-off', onclick: async () => { await disablePush(ctx); draw(); } }, '알림 끄기')
      : st === 'off' ? h('button', { type: 'button', class: 'btn small primary', id: 'push-on', onclick: (e) => turnOn(e.currentTarget) }, '알림 켜기') : null;
    const testBtn = st === 'on' ? h('button', { type: 'button', class: 'btn small', id: 'push-test', onclick: async (e) => {
      const b = e.currentTarget;
      b.disabled = true;
      ctx.toast('5초 뒤에 테스트 알림이 옵니다. 지금 홈 화면으로 나가거나 화면을 꺼 보세요.', { ms: 6000 });
      try {
        const r = await sendTestPush(ctx, 5);
        if (!r.sent) ctx.toast('알림을 보내지 못했습니다. "알림 끄기" 후 다시 켜 보세요.', { type: 'warn', ms: 8000 });
      } catch (err) { ctx.toast(err.message, { type: 'warn', ms: 8000 }); }
      setTimeout(() => { b.disabled = false; }, 30000);
    } }, '테스트 알림') : null;
    const helpBtn = (st === 'off' || st === 'denied') ? h('button', { type: 'button', class: 'btn small ghost', id: 'push-help-btn', onclick: () => { showHelp = !showHelp; draw(); } }, showHelp ? '허용 방법 닫기' : '허용 방법') : null;
    const retry = () => { if (Notification.permission === 'denied') { ctx.toast('아직 차단되어 있습니다. 설정을 바꾼 뒤 이 화면을 새로 고침해 보세요.', { type: 'warn', ms: 6000 }); draw(); } else turnOn(); };
    row.replaceChildren(...kids(h('p', { class: st === 'on' ? 'muted small' : 'small' }, msg), h('span', { class: 'row' }, ...kids(testBtn, btn, helpBtn)),
      showHelp && st !== 'on' ? permissionHelpBox(ctx, retry) : null));
  }
  // 설정에서 권한을 바꾸면 새로 고침 없이 반영(지원하는 브라우저만)
  refreshPush(ctx).catch(() => {});
  navigator.permissions?.query?.({ name: 'notifications' }).then((p) => { p.onchange = () => { if (Notification.permission === 'granted' && pushState(ctx) === 'off') turnOn(); else draw(); }; }).catch(() => {});
  draw();
  return row;
}

/** 학부모 메인에 넣는 공지 카드 */
export function parentNoticesCard(ctx) {
  const list = h('div', { class: 'notice-list', id: 'parent-notices' }, h('p', { class: 'muted' }, '불러오는 중…'));
  const card = h('section', { class: 'card', id: 'parent-notice-card' }, h('h2', {}, '공지사항'), pushRow(ctx), list);
  loadParentNotices(ctx).then((items) => {
    if (!items.length) return list.replaceChildren(h('p', { class: 'muted' }, '아직 공지가 없습니다.'));
    list.replaceChildren(...items.map((n) => {
      const st = parentState(n, n.read, n.reply);
      return h('a', { class: `notice-item st-${st === '새 공지' || st === '제출 필요' ? 'new' : 'done'}`, href: `#/pn/${n.id}`, 'data-notice': n.id },
        h('span', { class: 'ni-title' }, n.title),
        h('span', { class: 'ni-meta muted small' }, [dateText(n.createdAt), n.form && n.dueAt ? `마감 ${dueLabel(n.dueAt.toDate())}` : ''].filter(Boolean).join(' · ')),
        h('span', { class: `badge st-${st.replace(' ', '-')}` }, st));
    }));
  }).catch((e) => { list.replaceChildren(h('p', { class: 'warn-text' }, '공지를 불러오지 못했습니다. 새로고침해 보세요.')); ctx.reportError(e, '공지 목록 읽기'); });
  return card;
}

/** 첨부 파일: PDF는 쪽 넘기기 보기, 그림은 그대로 */
function fileViews(ctx, nid, files) {
  const urlOf = (f) => `/api/notice-file?nid=${encodeURIComponent(nid)}&id=${encodeURIComponent(f.driveId)}`;
  const pdfs = files.filter((f) => f.kind !== 'image');
  const out = [];
  let viewer = null;
  if (pdfs.length) { viewer = materialViewer(ctx, pdfs, { key: `notice:${nid}`, wid: nid, urlOf }); out.push(viewer.el); }
  for (const f of files.filter((x) => x.kind === 'image')) {
    const img = h('img', { class: 'notice-img', alt: f.name, loading: 'lazy' });
    ctx.user.getIdToken().then((t) => fetch(urlOf(f), { headers: { authorization: `Bearer ${t}` } }))
      .then(async (r) => { if (!r.ok) throw new Error(`http-${r.status}`); img.src = URL.createObjectURL(await r.blob()); })
      .catch(() => img.replaceWith(h('p', { class: 'warn-text small' }, `${f.name}을(를) 불러오지 못했습니다.`)));
    out.push(h('figure', { class: 'notice-fig' }, img, h('figcaption', { class: 'muted small' }, f.name)));
  }
  return { els: out, destroy: () => viewer?.destroy() };
}

/** 열람 기록(처음 한 번만). 이미 있으면 규칙이 거부하므로 먼저 확인한다. 실패해도 화면은 그대로 보여 준다 */
async function markRead(ctx, nid) {
  const { F, db, sid } = ctx;
  const g = ctx.g === 2 ? 2 : 1;   // 보호자마다 따로 기록(보호자 2는 {nid}_{sid}_2)
  const ref = F.doc(db, 'noticeReads', g === 2 ? `${nid}_${sid}_2` : `${nid}_${sid}`);
  try {
    if ((await F.getDoc(ref)).exists()) return;
    await F.setDoc(ref, { nid, sid, g, ...(ctx.rel ? { rel: ctx.rel } : {}), readAt: F.serverTimestamp() });
    import('./parentnews.js').then((m) => m.refreshNotices(ctx)).catch(() => {});   // 메뉴의 N 갱신
  } catch (e) { ctx.reportError(e, '읽음 기록'); }
}

export async function parentNoticePage(el, { id }, ctx) {
  const { F, db, sid } = ctx;
  setTitle('공지');
  const body = h('div', { id: 'pn-body' }, h('p', { class: 'muted' }, '불러오는 중…'));
  el.append(h('p', {}, h('a', { class: 'btn small ghost', href: '#/parent/notices' }, '← 공지 목록')), body);
  let notice;
  try {
    const s = await F.getDoc(F.doc(db, 'notices', id));
    if (!s.exists()) throw Object.assign(new Error('없는 공지'), { code: 'permission-denied' });
    notice = { id, ...s.data() };
  } catch (e) {
    body.replaceChildren(h('section', { class: 'card' }, h('p', {}, '볼 수 없는 공지입니다. 목록에서 다시 골라 주세요.'), h('p', {}, h('a', { class: 'btn', href: '#/parent/notices' }, '목록으로'))));
    if (e.code !== 'permission-denied') ctx.reportError(e, '공지 읽기');
    return;
  }
  setTitle(notice.title);
  markRead(ctx, id);

  const files = fileViews(ctx, id, notice.files || []);
  const head = h('section', { class: 'card' },
    h('h2', {}, notice.title),
    h('p', { class: 'muted small' }, [dateText(notice.createdAt), notice.form && notice.dueAt ? `제출 마감 ${dueLabel(notice.dueAt.toDate())}` : ''].filter(Boolean).join(' · ')),
    notice.body ? h('p', { class: 'notice-body' }, notice.body) : null);
  body.replaceChildren(...kids(head, ...files.els));

  if (notice.kind === 'termreport') {   // 학기 안내서 알림: 제출·서명·마감 없이 안내서로 가는 버튼만(STAGE20.md)
    body.append(h('p', {}, h('a', { class: 'btn primary big', id: 'open-termreport', href: '#/parent/guide' }, '안내서 열기')));
  } else if (notice.form) {
    const slot = h('section', { class: 'card', id: 'reply-card' }, h('p', { class: 'muted' }, '불러오는 중…'));
    body.append(slot);
    replyCard(ctx, notice, slot).catch((e) => { slot.replaceChildren(h('p', { class: 'warn-text' }, '제출 정보를 불러오지 못했습니다.')); ctx.reportError(e, '제출 읽기'); });
  }
  return () => files.destroy();
}

async function replyCard(ctx, notice, slot) {
  const { F, db, sid } = ctx;
  const rid = `${notice.id}_${sid}`;
  const snap = await F.getDoc(F.doc(db, 'noticeReplies', rid));
  const old = snap.exists() ? snap.data() : null;
  const form = notice.form;
  const closed = isClosed(notice);
  const byTeacher = old?.by === 'teacher';
  const locked = closed || byTeacher;
  const answers = { ...(old?.answers || {}) };
  let sign = old?.sign || null;

  // 제출은 학생당 1건: 다른 보호자가 이미 냈으면 누가 냈는지 알려 준다
  const other = old && !byTeacher && (old.g === 2 ? 2 : 1) !== (ctx.g === 2 ? 2 : 1);
  const whoSent = other ? (old.rel || `보호자 ${old.g === 2 ? 2 : 1}`) : '';
  const stateLine = old
    ? h('p', { class: 'ok-text', id: 'reply-state' }, byTeacher ? '선생님이 제출 확인으로 처리했습니다.'
      : other ? `${whoSent}께서 이미 제출하셨습니다.${closed ? '' : ' 고쳐서 다시 내면 이 가정의 제출 내용이 바뀝니다.'}`
        : `제출했습니다.${closed ? '' : ' 마감 전까지 고쳐서 다시 낼 수 있습니다.'}`)
    : closed ? h('p', { class: 'warn-text', id: 'reply-state' }, '제출 기간이 끝났습니다. 제출이 필요하면 선생님께 말씀해 주세요.') : null;
  const err = h('p', { class: 'warn-text', id: 'reply-error', role: 'alert' });

  const inputs = (form.fields || []).map((f) => {
    const label = h('label', { class: 'rf-label', for: `rf-${f.id}` }, f.label, f.required ? h('span', { class: 'req', 'aria-label': '필수' }, ' *') : null);
    let control;
    if (f.type === 'text') {
      control = h('input', { id: `rf-${f.id}`, type: 'text', maxlength: '300', value: answers[f.id] || '', disabled: locked, oninput: (e) => { answers[f.id] = e.target.value; } });
    } else if (f.type === 'choice') {
      control = h('div', { class: 'rf-choices', role: 'radiogroup', 'aria-label': f.label }, f.options.map((o) => h('label', { class: 'rf-opt' },
        h('input', { type: 'radio', name: `rf-${f.id}`, value: o, checked: answers[f.id] === o, disabled: locked, onchange: () => { answers[f.id] = o; } }), ` ${o}`)));
    } else if (f.type === 'multi') {
      const cur = new Set(Array.isArray(answers[f.id]) ? answers[f.id] : []);
      control = h('div', { class: 'rf-choices', role: 'group', 'aria-label': f.label }, f.options.map((o) => h('label', { class: 'rf-opt' },
        h('input', { type: 'checkbox', value: o, checked: cur.has(o), disabled: locked, onchange: (e) => { if (e.target.checked) cur.add(o); else cur.delete(o); answers[f.id] = [...cur]; } }), ` ${o}`)));
    } else {
      control = h('label', { class: 'rf-opt' }, h('input', { id: `rf-${f.id}`, type: 'checkbox', checked: answers[f.id] === true, disabled: locked, onchange: (e) => { answers[f.id] = e.target.checked; } }), ' 동의합니다');
    }
    return h('div', { class: 'rf-field', 'data-field': f.id }, f.type === 'agree' ? h('div', { class: 'rf-label' }, f.label, f.required ? h('span', { class: 'req' }, ' *') : null) : label, control);
  });

  let signBox = null;
  if (form.signature) {
    signBox = h('div', { class: 'rf-field', id: 'sign-box' }, h('div', { class: 'rf-label' }, '서명', h('span', { class: 'req' }, ' *')));
    if (locked) signBox.append(sign ? penView(sign, '서명') : h('p', { class: 'muted small' }, '서명 없음'));
    else signBox.append(h('p', { class: 'muted small' }, '아래 칸에 손가락이나 마우스로 서명해 주세요.'), penPad({ value: sign, kind: 'sign', label: '서명', onChange: (v) => { sign = v.pen ? v : null; }, onFull: () => { err.textContent = '서명이 너무 깁니다. 지우고 다시 해 주세요.'; } }));
  }

  const submit = h('button', { type: 'button', class: 'btn primary big', id: 'reply-submit', hidden: locked, onclick: async () => {
    err.textContent = '';
    const msg = checkReply(form, answers, sign);
    if (msg) { err.textContent = msg; return; }
    submit.disabled = true;
    try {
      await F.setDoc(F.doc(db, 'noticeReplies', rid), {
        nid: notice.id, sid, g: ctx.g === 2 ? 2 : 1, ...(ctx.rel ? { rel: ctx.rel } : {}), answers: cleanAnswers(form, answers), ...(form.signature && sign ? { sign: { pen: sign.pen, w: sign.w, h: sign.h } } : {}),
        by: 'parent', submittedAt: old?.submittedAt || F.serverTimestamp(), updatedAt: F.serverTimestamp(),
      });
      ctx.toast('제출했습니다.');
      go('#/parent/notices');
    } catch (e) {
      submit.disabled = false;
      err.textContent = e.code === 'permission-denied' ? '제출 기간이 끝났거나 권한이 없습니다. 목록으로 돌아가 다시 확인해 주세요.' : '제출하지 못했습니다. 잠시 뒤 다시 눌러 주세요.';
      if (e.code !== 'permission-denied') ctx.reportError(e, '공지 제출');
    }
  } }, old ? '다시 제출' : '제출');

  slot.replaceChildren(...kids(h('h2', {}, '회신'), stateLine, ...inputs, signBox, err, submit));
}
