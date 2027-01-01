// 학생 계정: /api/students-admin 호출, 비밀번호 카드(한 번만 보여 주고 인쇄). 교사 화면(학생 명단)에서 쓴다.
import { h } from './ui.js';
import { addSecrets, track } from './errors.js';
import { appAddress } from './audience.js';

// ----- 순수 함수 (tests/unit.test.mjs) -----

export const sidOfNumber = (n) => `s${String(Math.trunc(Number(n))).padStart(2, '0')}`;
export const studentEmail = (n) => `${sidOfNumber(n)}@class.local`;

/** 번호(1~99)와 비밀번호(6자리 숫자) 입력 검사. 문제가 있으면 안내 문구, 없으면 null */
export function checkStudentInput(number, password) {
  const n = Number(String(number).trim());
  if (!Number.isInteger(n) || n < 1 || n > 99) return '번호를 숫자로 적어 주세요.';
  if (!/^[0-9]{6}$/.test(String(password).trim())) return '비밀번호 6자리를 적어 주세요.';
  return null;
}

/** 계정이 필요한 학생: 활성이고 아직 발급 안 됨 */
export const needsAccount = (rows) => rows.filter((r) => r.active && !r.account);

/** 비밀번호 카드 인쇄 묶음: A4 한 장에 12장 */
export const PER_PAGE = 12;
export const chunk = (list, n = PER_PAGE) => Array.from({ length: Math.ceil(list.length / n) }, (_, i) => list.slice(i * n, i * n + n));

/** action: issue | reset | set | disable | enable. set은 extra.passwords { sid: '123456' }. 결과 [{ sid, ok, password?, error? }] */
export async function callAdmin(ctx, action, sids, extra = {}) {
  const res = await fetch('/api/students-admin', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` },
    body: JSON.stringify({ action, sids, ...extra }),
  });
  let body = {};
  try { body = await res.json(); } catch { /* 빈 응답 */ }
  if (!res.ok) throw Object.assign(new Error(body.error || `학생 계정 처리 실패 (HTTP ${res.status})`), { code: `admin-${res.status}` });
  const passwords = [...body.results.map((r) => r.password), ...Object.values(extra.passwords || {})].filter(Boolean);
  addSecrets(passwords);   // 오류 복사에 비밀번호가 섞이지 않게
  track(`학생 계정 ${action} ${sids.length}명`);
  return body.results;
}

/** 교사 전용: 보관된 학생 비밀번호 { sid: password } */
export async function loadPasswords(ctx) {
  const snap = await ctx.F.getDocs(ctx.F.collection(ctx.db, 'studentSecrets'));
  const out = Object.fromEntries(snap.docs.map((d) => [d.id, d.data().password]));
  addSecrets(Object.values(out));
  track('학생 비밀번호 보기');
  return out;
}

/**
 * 학생 비밀번호 창(표 + 카드 인쇄). 발급·재설정 직후와 '비밀번호 보기'에서 쓴다.
 * list: [{ number, password }]
 * onResetMissing: 있으면 '저장 안 됨' 학생들의 비밀번호를 새로 만드는 버튼을 보인다(창을 닫고 부른다).
 */
export function showPasswordCards(list, { className = '', onResetMissing = null } = {}) {
  const close = () => {
    overlay.remove();
    document.body.classList.remove('printing-cards');
  };
  const missing = list.filter((r) => !r.password);
  const table = h('table', { class: 'roster pw-table' },
    h('thead', {}, h('tr', {}, h('th', {}, '번호'), h('th', {}, '비밀번호'))),
    h('tbody', {}, list.map((r) => h('tr', {}, h('td', {}, `${r.number}번`),
      r.password ? h('td', { class: 'pw' }, r.password) : h('td', { class: 'muted small' }, '저장 안 됨')))));
  const sheets = h('div', { class: 'pw-print' }, chunk(list.filter((r) => r.password)).map((page) => h('div', { class: 'pw-sheet' },
    page.map((r) => h('div', { class: 'pw-card' },
      h('div', { class: 'pw-class' }, className || '우리 반'),
      h('div', { class: 'pw-who' }, `${r.number}번`),
      h('div', {}, '번호 ', h('b', {}, String(r.number))),
      h('div', {}, '비밀번호 ', h('b', { class: 'pw' }, r.password)),
      h('div', { class: 'pw-site' }, `학생 앱 ${appAddress('student')}`))))));
  const overlay = h('div', { class: 'modal-backdrop pw-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '학생 비밀번호' },
    h('div', { class: 'modal card' },
      h('h2', {}, `학생 비밀번호 ${list.length}명`),
      h('p', { class: 'muted small' }, '학생 명단의 "비밀번호 보기"로 언제든 다시 볼 수 있습니다. 다른 사람이 화면을 보지 않을 때 여세요.'),
      h('div', { class: 'pw-scroll' }, table),
      missing.length && onResetMissing ? h('p', { class: 'small' },
        `${missing.length}명은 비밀번호 보기 기능이 생기기 전에 발급되어 비밀번호가 저장되어 있지 않습니다. 이전 비밀번호는 되찾을 수 없으니 새로 만들어 나눠 주세요.`) : null,
      h('div', { class: 'row' },
        missing.length && onResetMissing ? h('button', { type: 'button', class: 'btn', id: 'reset-missing', onclick: () => { close(); onResetMissing(); } },
          `저장 안 된 ${missing.length}명 비밀번호 새로 만들기`) : null,
        h('button', { type: 'button', class: 'btn primary', onclick: () => { document.body.classList.add('printing-cards'); window.print(); } }, '카드 인쇄'),
        h('button', { type: 'button', class: 'btn ghost', onclick: close }, '닫기'))),
    sheets);
  document.body.append(overlay);
  window.addEventListener('afterprint', () => document.body.classList.remove('printing-cards'), { once: true });
  return overlay;
}

// ----- 학부모 코드 (5단계, STAGE5.md) -----

/**
 * action: issue | reissue | revoke | label. 결과 { results: [{ sid, g, ok, code?, rel?, skipped?, error? }], expiresAt }
 * opts.g: 보호자 1|2(없으면 발급은 보호자 1, 재발급·폐기는 있는 보호자 모두), opts.rel: 어머니|아버지|보호자
 */
export async function callParent(ctx, action, sids, opts = {}) {
  const res = await fetch('/api/parent-code', {
    method: 'POST',
    headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` },
    body: JSON.stringify({ action, sids, ...(opts.g ? { g: opts.g } : {}), ...(opts.rel != null ? { rel: opts.rel } : {}) }),
  });
  let body = {};
  try { body = await res.json(); } catch { /* 빈 응답 */ }
  if (!res.ok) throw Object.assign(new Error(body.error || `학부모 코드 처리 실패 (HTTP ${res.status})`), { code: `parent-${res.status}` });
  addSecrets(body.results.map((r) => r.code).filter(Boolean));
  track(`학부모 코드 ${action} ${sids.length}명`);
  return body;
}

/** 교사 전용: { sid: { 1: { code, expiresAt(Date|null), rel }, 2?: {...} } } (보호자 2는 문서 ID {sid}_2) */
export async function loadParentCodes(ctx) {
  const [sec, acc] = await Promise.all([
    ctx.F.getDocs(ctx.F.collection(ctx.db, 'parentSecrets')),
    ctx.F.getDocs(ctx.F.collection(ctx.db, 'parentAccess')),
  ]);
  const exp = Object.fromEntries(acc.docs.map((d) => [d.id, d.data().expiresAt?.toDate?.() || null]));
  const out = {};
  for (const d of sec.docs) {
    const [sid, two] = d.id.split('_');
    (out[sid] ||= {})[two === '2' ? 2 : 1] = { code: d.data().code, expiresAt: exp[d.id] || null, rel: d.data().rel || '' };
  }
  addSecrets(Object.values(out).flatMap((x) => Object.values(x).map((y) => y.code)));
  return out;
}

export const GUARDIAN_RELS = ['어머니', '아버지', '보호자'];
/** 보호자 이름표: 관계가 있으면 관계, 없으면 '보호자 1·2' */
export const guardianLabel = (g, rel) => rel || `보호자 ${g}`;
/** 카드·표에 넣을 목록: [{ number, g, rel, code, expiresAt }] */
export function parentCardList(rows, pcodes) {
  return rows.flatMap((r) => [1, 2].filter((g) => pcodes[r.sid]?.[g]).map((g) => ({ number: r.number, g, ...pcodes[r.sid][g] })));
}

export const prettyParentCode = (c) => (c && c.length === 10 ? `${c.slice(0, 5)}-${c.slice(5)}` : c || '');
export const dateLabel = (d) => (d ? `${d.getFullYear()}.${d.getMonth() + 1}.${d.getDate()}까지` : '');

/** 학부모 코드 창(표 + 카드 인쇄). list: [{ number, code, expiresAt }] */
export function showParentCards(list, { className = '' } = {}) {
  const close = () => { overlay.remove(); document.body.classList.remove('printing-cards'); };
  const table = h('table', { class: 'roster pw-table' },
    h('thead', {}, h('tr', {}, h('th', {}, '번호'), h('th', {}, '보호자'), h('th', {}, '학부모 코드'), h('th', {}, '유효'))),
    h('tbody', {}, list.map((r) => h('tr', {}, h('td', {}, `${r.number}번`), h('td', {}, guardianLabel(r.g || 1, r.rel)),
      h('td', { class: 'pw' }, prettyParentCode(r.code)), h('td', { class: 'muted small' }, dateLabel(r.expiresAt))))));
  const sheets = h('div', { class: 'pw-print' }, chunk(list).map((page) => h('div', { class: 'pw-sheet' },
    page.map((r) => h('div', { class: 'pw-card parent-card' },
      h('div', { class: 'pw-class' }, `${className || '우리 반'} 학부모님께`),
      h('div', { class: 'pw-who' }, `${r.number}번 학생 ${r.rel || (r.g === 2 ? '보호자 2' : '')}`.trim()),
      h('div', {}, '학부모 코드 ', h('b', { class: 'pw' }, prettyParentCode(r.code))),
      h('div', { class: 'pw-site' }, `학부모 앱 ${appAddress('parent')}`),
      r.expiresAt ? h('div', { class: 'pw-site' }, dateLabel(r.expiresAt)) : null)))));
  const overlay = h('div', { class: 'modal-backdrop pw-modal parent-modal', role: 'dialog', 'aria-modal': 'true', 'aria-label': '학부모 코드' },
    h('div', { class: 'modal card' },
      h('h2', {}, `학부모 코드 ${list.length}명`),
      h('p', { class: 'muted small' }, '"학부모 코드 보기"로 언제든 다시 볼 수 있습니다. 코드를 아는 사람은 그 학생의 공개된 결과를 볼 수 있으니 해당 보호자에게만 전달하세요. 보호자 2명이면 코드도 따로 나눠 주세요.'),
      h('div', { class: 'pw-scroll' }, table),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn primary', onclick: () => { document.body.classList.add('printing-cards'); window.print(); } }, '카드 인쇄'),
        h('button', { type: 'button', class: 'btn ghost', onclick: close }, '닫기'))),
    sheets);
  document.body.append(overlay);
  window.addEventListener('afterprint', () => document.body.classList.remove('printing-cards'), { once: true });
  return overlay;
}

/** 번호별 마지막 접속 시각 { sid: { student, parent } } (교사만, 새로 저장하지 않고 로그인 계정의 기록을 읽는다) */
export async function loadLoginTimes(ctx, sids) {
  const out = {};
  for (let i = 0; i < sids.length; i += 60) {
    const res = await fetch('/api/login-times', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` }, body: JSON.stringify({ sids: sids.slice(i, i + 60) }) });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || `접속 시각 읽기 실패 (HTTP ${res.status})`);
    Object.assign(out, body.times);
  }
  return out;
}
