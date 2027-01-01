// 학생 명단: students/{sid} = { number, gender, active }. 잠시 빼 둘 때는 비활성, 완전히 뺄 때는 삭제(계정도 지움).
import { appAddress, APP_PATH, APP_NAME } from './audience.js';
import { qrSvg } from './qr.js';
import { h, kids, setTitle, keepView } from './ui.js';
import { rememberTeacher } from './offline.js';
import { track } from './errors.js';
import { loadLoginTimes, callAdmin, checkStudentInput, needsAccount, showPasswordCards, loadPasswords, callParent, loadParentCodes, showParentCards, dateLabel, parentCardList, guardianLabel, GUARDIAN_RELS } from './accounts.js';
import { toCsv, rosterRows, csvFileName, download } from './backup.js';
import { ask, askText } from './ask.js';
import { createPicker } from './picklist.js';
import { createPager } from './loadmore.js';
import { lastSeenText } from './privacymodel.js';

export const MAX_STUDENTS = 99;
export const GENDERS = ['남', '여'];
export const sidOf = (n) => `s${String(n).padStart(2, '0')}`;

/** 성별 표기 맞추기: 남/남자/M/male → '남', 여/여자/F/female → '여', 나머지 '' */
export function normGender(v) {
  const s = String(v ?? '').trim().toLowerCase();
  if (['남', '남자', '남학생', 'm', 'male'].includes(s)) return '남';
  if (['여', '여자', '여학생', 'f', 'female'].includes(s)) return '여';
  return '';
}

/** 학생 수로 명단 행(1번부터)을 만든다. 성별은 나중에 명단에서 고르거나 CSV로 넣는다. */
export function makeRoster(count) {
  const n = Math.trunc(Number(count));
  if (!(n >= 1 && n <= MAX_STUDENTS)) throw new Error(`학생 수는 1~${MAX_STUDENTS} 사이여야 합니다.`);
  return Array.from({ length: n }, (_, i) => ({ sid: sidOf(i + 1), number: i + 1, gender: '', active: true }));
}

export const nextNumber = (rows) => rows.reduce((m, r) => Math.max(m, r.number), 0) + 1;

// ----- CSV 올리기 (tests/unit.test.mjs) -----

/** 파일 내용 → 글. UTF-8(BOM 있든 없든)이 아니면 엑셀 기본 저장 형식(EUC-KR/CP949)으로 읽는다. */
export function decodeCsv(buf) {
  try { return new TextDecoder('utf-8', { fatal: true }).decode(buf).replace(/^\uFEFF/, ''); } catch {
    return new TextDecoder('euc-kr').decode(buf);
  }
}

/** CSV 글 → 2차원 배열. 따옴표 안의 쉼표·줄바꿈, ""(따옴표) 처리. 빈 줄은 뺀다. */
export function parseCsv(text) {
  const out = [];
  let row = [];
  let cell = '';
  let q = false;
  const s = String(text).replace(/^\uFEFF/, '');
  const endRow = () => { row.push(cell); cell = ''; if (row.some((c) => c.trim() !== '')) out.push(row); row = []; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (q) {
      if (c === '"' && s[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c;
    } else if (c === '"' && cell === '') q = true;
    else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n') endRow();
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) endRow();
  // 내려받기 때 수식 막으려고 붙인 ' 를 떼어 낸다
  return out.map((r) => r.map((c) => c.trim().replace(/^'(?=[=+\-@])/, '')));
}

const COLS = { number: /^(번호|no\.?|number)$/i, gender: /^(성별|gender|sex)$/i };
// 예전 파일의 별칭 열은 머리글로만 알아보고 읽지 않는다(저장 안 함)
const OLD_NICK = /^(별칭|이름|닉네임|name|nickname)$/i;

/**
 * CSV → 명단 행. 머리글(번호·성별 중 하나라도)이 있으면 그 열을 쓰고, 없으면 "번호,성별" 순서로 본다. 별칭 열은 무시한다.
 * 번호 열이 없으면 1번부터 차례로 붙인다. 상태 열은 읽지 않는다(활성·비활성은 계정도 바꾸므로 명단에서 직접).
 * 결과 { rows: [{ number, gender? }], skipped: [줄 번호], has: { gender } }
 */
export function rosterFromCsv(text) {
  const table = parseCsv(text);
  if (!table.length) return { rows: [], skipped: [], has: { gender: false } };
  const head = table[0];
  const idx = {};
  for (const [k, re] of Object.entries(COLS)) idx[k] = head.findIndex((c) => re.test(c));
  const hasHead = Object.values(idx).some((i) => i >= 0) || head.some((c) => OLD_NICK.test(c));
  let body = table;
  let first = 1;
  if (hasHead) { body = table.slice(1); first = 2; } else {
    const numeric = table.every((r) => /^[0-9]+$/.test(r[0] || ''));
    Object.assign(idx, numeric ? { number: 0, gender: 1 } : { number: -1, gender: 0 });
  }
  const has = { gender: idx.gender >= 0 };
  const rows = [];
  const skipped = [];
  const seen = new Set();
  body.forEach((r, i) => {
    const number = idx.number >= 0 ? Number(r[idx.number]) : i + 1;
    if (!Number.isInteger(number) || number < 1 || number > MAX_STUDENTS || seen.has(number)) { skipped.push(i + first); return; }
    seen.add(number);
    const row = { number };
    if (has.gender) row.gender = normGender(r[idx.gender]);
    rows.push(row);
  });
  return { rows: rows.sort((a, b) => a.number - b.number), skipped, has };
}

/** 지금 명단과 비교: add(새 번호), update(성별이 바뀐 번호, 바꿀 필드만), same(그대로) */
export function planImport(existing, incoming) {
  const bySid = new Map(existing.map((r) => [r.sid, r]));
  const add = [];
  const update = [];
  let same = 0;
  for (const r of incoming) {
    const sid = sidOf(r.number);
    const cur = bySid.get(sid);
    if (!cur) { add.push({ sid, number: r.number, gender: r.gender ?? '', active: true }); continue; }
    const patch = {};
    if ('gender' in r && r.gender !== (cur.gender || '')) patch.gender = r.gender;
    if (Object.keys(patch).length) update.push({ sid, number: r.number, patch }); else same += 1;
  }
  return { add, update, same };
}

let cache = null;
export async function loadRoster(ctx, { fresh = false } = {}) {
  if (!cache || fresh) {
    const snap = await ctx.F.getDocs(ctx.F.collection(ctx.db, 'students'));
    cache = snap.docs.map((d) => ({ sid: d.id, active: true, ...d.data() })).sort((a, b) => a.number - b.number);
  }
  if (ctx.role === 'teacher') rememberTeacher(ctx.user.uid, cache);   // 인터넷이 끊겼을 때 제비뽑기가 쓸 번호 목록
  return cache;
}

/**
 * 별칭 기능을 없앤 뒤 남은 옛 별칭을 한 번만 지운다(교사가 명단을 열 때 자동).
 * students/{sid}.nickname 필드와 교우 조사 회차의 candidates[].nickname. 지울 게 없으면 아무것도 쓰지 않는다.
 */
export async function purgeNicknames(ctx, rows) {
  const { F, db } = ctx;
  const stale = rows.filter((r) => 'nickname' in r);
  for (let i = 0; i < stale.length; i += 400) {
    const b = F.writeBatch(db);
    stale.slice(i, i + 400).forEach((r) => b.update(F.doc(db, 'students', r.sid), { nickname: F.deleteField() }));
    await b.commit();
  }
  for (const r of stale) delete r.nickname;
  const rounds = await F.getDocs(F.collection(db, 'surveyRounds'));
  for (const d of rounds.docs) {
    const c = d.data().candidates || [];
    if (!c.some((x) => 'nickname' in x)) continue;
    await F.updateDoc(d.ref, { candidates: c.map(({ sid, number }) => ({ sid, number })) });
  }
  return stale.length;
}

export async function rosterPage(el, _p, ctx) {
  setTitle('학생 명단');
  const box = h('section', { class: 'card' });
  el.append(box);
  let rows;
  try { rows = await loadRoster(ctx, { fresh: true }); } catch (e) { ctx.reportError(e, '명단 불러오기'); return; }
  const { F, db } = ctx;
  try { await purgeNicknames(ctx, rows); } catch (e) { console.warn('별칭 정리 실패', e); }
  let pcodes = {};   // { sid: { 1: { code, expiresAt, rel }, 2?: {...} } } 학부모 코드(교사만 읽음, 보호자 2명까지)
  try { pcodes = await loadParentCodes(ctx); } catch (e) { ctx.reportError(e, '학부모 코드 읽기'); }

  const pg = createPager(15);   // 학생이 많아도 처음엔 15명까지만 그린다. 계정·코드 발급과 CSV는 늘 전체 명단 기준
  const pk = createPicker({
    ctx, noun: '학생', ids: () => pg.visible(rows).map((r) => r.sid), total: () => rows.length,
    message: (ids) => `${ids.length}명을 명단에서 지웁니다. 학생 로그인 계정과 비밀번호도 함께 지워지며 되돌릴 수 없습니다.\n잠시 빼 두려면 "비활성"을 쓰세요.`,
    again: (ids) => `정말 학생 ${ids.length}명을 지울까요? 계정·비밀번호가 사라지고 이 학생들의 기록은 번호로 이어지지 않을 수 있습니다.`,
    remove: async (ids) => {
      const res = await callAdmin(ctx, 'delete', ids);
      const okIds = ids.filter((_, i) => res[i]?.ok);
      for (const sid of okIds) rows.splice(rows.findIndex((r) => r.sid === sid), 1);
      if (okIds.length < ids.length) throw Object.assign(new Error(`${ids.length - okIds.length}명은 지우지 못했습니다.`), { code: res.find((x) => !x.ok)?.error });
    },
    reload: async () => draw(),
  });
  let logins = {};   // 번호별 마지막 접속 시각(로그인 계정의 기록을 읽음, 새로 저장하지 않음)
  let openSid = null;   // "더보기"를 누른 학생(삭제 단추는 이때만 보인다)
  const draw = () => {
    cache = rows;
    box.replaceChildren(h('div', { class: 'section-head' }, h('h2', {}, '학생 명단'),
      rows.length ? h('span', { class: 'muted' }, `활성 ${rows.filter((r) => r.active).length}명 / 전체 ${rows.length}명`) : null));
    if (!rows.length) return box.append(setupForm(), csvBar());
    box.append(h('p', { class: 'muted' }, '번호·성별만 저장합니다. 실명은 쓰지 마세요. 잠시 빼 둘 때는 "비활성"(학생 계정도 막힘), 전학 등으로 완전히 뺄 때는 "더보기"를 누르면 나오는 "삭제"(계정·비밀번호도 지움)를 씁니다.'));
    const copy = async (who) => {
      try { await navigator.clipboard.writeText(`${location.origin}${APP_PATH[who]}`); ctx.toast(`${APP_NAME[who]} 앱 주소를 복사했습니다.`); } catch { ctx.toast('복사하지 못했습니다. 주소를 직접 적어 주세요.', { type: 'warn' }); }
    };
    box.append(h('div', { class: 'account-bar family-apps', id: 'family-address' },
      ...['student', 'parent'].map((who) => h('div', { class: 'row', 'data-app-address': who },
        h('span', {}, `${APP_NAME[who]}에게 나눠 줄 주소 `, h('b', {}, appAddress(who))),
        h('button', { type: 'button', class: 'btn', 'data-copy': who, onclick: () => copy(who) }, '주소 복사'))),
      h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn', id: 'family-qr-btn', 'aria-expanded': 'false', onclick: (e) => {
          const b = e.currentTarget, p = box.querySelector('#family-qr');
          p.hidden = !p.hidden;
          b.setAttribute('aria-expanded', String(!p.hidden));
          b.textContent = p.hidden ? 'QR코드 보기' : 'QR코드 닫기';
        } }, 'QR코드 보기'),
        h('span', { class: 'muted small' }, '학생 앱과 학부모 앱은 주소·설치 앱·로그인 창이 따로입니다. 비밀번호·코드 카드에도 각자의 주소가 인쇄됩니다.'))),
    h('div', { class: 'family-qr', id: 'family-qr', hidden: true },
      ...['student', 'parent'].map((who) => h('div', { class: 'family-qr-one', 'data-qr': who },
        h('div', { class: 'wc-qrwrap' }, qrSvg(`${location.origin}${APP_PATH[who]}`, `${APP_NAME[who]} 앱 주소 QR 코드`)),
        h('div', {},
          h('b', {}, `${APP_NAME[who]} 앱 설치 QR코드`),
          h('p', { class: 'muted' }, '휴대폰 카메라로 비추면 열립니다. 열린 화면에서 "홈 화면에 추가"(아이폰) 또는 "앱 설치"(안드로이드)를 누르면 앱처럼 쓸 수 있습니다.'),
          h('p', { class: 'muted small' }, `${appAddress(who)} 주소를 담고 있어, 선생님마다 다른 QR코드가 나옵니다. 화면을 투영하거나 캡처해 가정에 보내 주세요.`))))));
    const need = needsAccount(rows);
    const active = rows.filter((r) => r.active);
    box.append(h('div', { class: 'row account-bar' },
      need.length
        ? h('button', { type: 'button', class: 'btn primary', id: 'issue-all', onclick: (e) => issue(need, e.currentTarget) }, `학생 계정 일괄 발급 (${need.length}명)`)
        : h('span', { class: 'muted small' }, '활성 학생 모두 계정이 있습니다.'),
      active.some((r) => r.account) ? h('button', { type: 'button', class: 'btn', id: 'reissue-all', onclick: async (e) => {
        const btn = e.currentTarget;   // 확인 창을 기다린 뒤에는 이벤트에서 읽을 수 없다
        if (!(await ask(`활성 학생 ${active.length}명의 비밀번호를 모두 새로 만듭니다(계정이 없는 학생은 새로 발급). 지금 쓰는 비밀번호는 더 이상 쓸 수 없습니다.`, { ok: '새로 만들기' }))) return;
        issue(active, btn);
      } }, `전체 새로 발급 (${active.length}명)`) : null,
      rows.some((r) => r.account) ? h('button', { type: 'button', class: 'btn', id: 'view-pw', onclick: viewPasswords }, '비밀번호 보기') : null,
      h('span', { class: 'muted small' }, '학생은 학생 앱(/student)에서 번호와 비밀번호(숫자 6자리)로 들어옵니다.')));
    const noCode = active.filter((r) => !pcodes[r.sid]?.[1]);
    const guardians = parentCardList(active, pcodes).length;
    box.append(h('div', { class: 'row account-bar parent-bar' },
      noCode.length ? h('button', { type: 'button', class: 'btn primary', id: 'parent-issue-all', onclick: (e) => parentIssue(noCode, 'issue', e.currentTarget) }, `학부모 코드 일괄 발급 (${noCode.length}명)`)
        : h('span', { class: 'muted small' }, '활성 학생 모두 학부모 코드가 있습니다.'),
      Object.keys(pcodes).length ? h('button', { type: 'button', class: 'btn', id: 'parent-view', onclick: parentView }, '학부모 코드 보기') : null,
      h('span', { class: 'muted small', id: 'parent-total' }, `학부모 ${guardians}명(코드 기준). `),
      h('span', { class: 'muted small' }, '학부모는 학부모 앱(/parent)에서 코드로 들어옵니다. 아버지·어머니가 따로 들어오려면 "+ 보호자 2"로 코드를 하나 더 만드세요. 만료일은 설정에서 정합니다.')));
    pk.resetBoxes();
    const table = h('table', { class: 'roster people' },
      h('thead', {}, h('tr', {}, h('th', {}, ''), h('th', {}, '번호'), h('th', {}, '성별'), h('th', {}, '상태'), h('th', {}, '계정'), h('th', {}, '학부모'), h('th', {}, '마지막 접속'), h('th', {}, ''))),
      h('tbody', {}, pg.visible(rows).map(rowEl)));
    box.append(pk.bar, table, ...kids(pg.row(rows.length, (btn) => keepView(draw, btn), { noun: '명' })), h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: addOne }, '+ 학생 추가')), csvBar());
    pk.sync();
  };

  /** CSV 내려받기·올리기 */
  const csvBar = () => {
    const file = h('input', { type: 'file', accept: '.csv,text/csv', hidden: '', 'aria-label': '명단 CSV 파일' });
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) importCsv(f); });
    return h('div', { class: 'row csv-bar' },
      rows.length ? h('button', { type: 'button', class: 'btn', onclick: () => {
        download(csvFileName('roster'), toCsv(rosterRows(rows)));
        track('명단 CSV 내려받기');
      } }, 'CSV 내려받기') : null,
      h('button', { type: 'button', class: 'btn', onclick: () => file.click() }, 'CSV 올리기'),
      file,
      h('span', { class: 'muted small' }, '열: 번호, 성별(남/여). 엑셀에서 "CSV"로 저장한 파일을 올리면 같은 번호는 고치고 없는 번호는 새로 추가합니다(파일에 없는 학생은 그대로).'));
  };

  async function importCsv(f) {
    let parsed;
    try { parsed = rosterFromCsv(decodeCsv(await f.arrayBuffer())); } catch (e) { return ctx.reportError(e, 'CSV 읽기'); }
    if (!parsed.rows.length) return ctx.toast('CSV에서 학생을 찾지 못했습니다. 첫 줄에 "번호,성별"이 있는지 확인하세요.', { type: 'warn', ms: 6000 });
    const plan = planImport(rows, parsed.rows);
    if (!plan.add.length && !plan.update.length) return ctx.toast('바뀐 내용이 없습니다.');
    const msg = [`새로 추가 ${plan.add.length}명, 고침 ${plan.update.length}명, 그대로 ${plan.same}명`];
    if (parsed.skipped.length) msg.push(`번호가 없거나 겹쳐서 뺀 줄: ${parsed.skipped.join(', ')}번째 줄`);
    if (!(await ask(`${msg.join('\n')}\n\n이대로 저장할까요?`, { ok: '저장' }))) return;
    try {
      const batch = F.writeBatch(db);
      for (const r of plan.add) batch.set(F.doc(db, 'students', r.sid), { number: r.number, gender: r.gender, active: true });
      for (const u of plan.update) batch.update(F.doc(db, 'students', u.sid), u.patch);
      await batch.commit();
      for (const u of plan.update) Object.assign(rows.find((r) => r.sid === u.sid), u.patch);
      rows.push(...plan.add);
      rows.sort((a, b) => a.number - b.number);
      track(`명단 CSV 올리기 +${plan.add.length} ~${plan.update.length}`);
      ctx.toast(`CSV 저장: 추가 ${plan.add.length}명, 고침 ${plan.update.length}명`);
      draw();
    } catch (e) { ctx.reportError(e, 'CSV 저장'); }
  }

  async function removeStudent(r, btn) {
    const who = `${r.number}번`;
    if (!(await ask(`${who}을(를) 명단에서 지웁니다. 학생 로그인 계정과 비밀번호도 함께 지워지며 되돌릴 수 없습니다.\n잠시 빼 두려면 "비활성"을 쓰세요.`, { ok: '지우기', danger: true }))) return;
    btn.disabled = true;
    try {
      const [res] = await callAdmin(ctx, 'delete', [r.sid]);
      if (!res.ok) throw Object.assign(new Error('학생을 지우지 못했습니다.'), { code: res.error });
      rows.splice(rows.indexOf(r), 1);
      ctx.toast(`${r.number}번 삭제`);
      draw();
    } catch (e) { ctx.reportError(e, '학생 삭제'); btn.disabled = false; }
  }

  const rowEl = (r) => {
    const gender = h('select', { 'aria-label': `${r.number}번 성별` },
      h('option', { value: '' }, '—'), GENDERS.map((g) => h('option', { value: g }, g)));
    gender.value = r.gender || '';
    gender.addEventListener('change', async () => {
      try {
        await F.updateDoc(F.doc(db, 'students', r.sid), { gender: gender.value });
        r.gender = gender.value;
        ctx.toast(`${r.number}번 저장`);
      } catch (e) { ctx.reportError(e, '성별 저장'); gender.value = r.gender || ''; }
    });
    const status = h('button', { type: 'button', class: `btn small ${r.active ? '' : 'ghost'}`, onclick: async (e) => {
      e.currentTarget.disabled = true;
      try {
        // 계정이 있으면 먼저 막거나 되살린다(실패하면 명단도 바꾸지 않음)
        if (r.account) {
          const [res] = await callAdmin(ctx, r.active ? 'disable' : 'enable', [r.sid]);
          if (!res.ok) throw Object.assign(new Error('학생 계정을 바꾸지 못했습니다.'), { code: res.error });
        }
        await F.updateDoc(F.doc(db, 'students', r.sid), { active: !r.active });
        r.active = !r.active;
        track(`명단 상태 변경 ${r.sid}`);
        draw();
      } catch (err) { ctx.reportError(err, '상태 변경'); draw(); }
    } }, r.active ? '활성' : '비활성');
    let account;
    if (r.account) {
      account = h('span', { class: 'row' }, h('span', { class: 'muted small' }, r.active ? '발급됨' : '막힘'),
        r.active ? h('button', { type: 'button', class: 'btn small', 'aria-label': `${r.number}번 비밀번호 재설정`,
          onclick: async (e) => {
            const btn = e.currentTarget;   // 확인 창을 기다린 뒤에는 이벤트에서 읽을 수 없다
            if (!(await ask(`${r.number}번의 비밀번호를 새로 만듭니다. 지금 쓰는 비밀번호는 더 이상 쓸 수 없습니다.`, { ok: '새로 만들기' }))) return;
            issue([r], btn, 'reset');
          } }, '비밀번호 재설정') : null,
        r.active ? setPwButton(r) : null);
    } else if (r.active) {
      account = h('span', { class: 'row' },
        h('button', { type: 'button', class: 'btn small', 'aria-label': `${r.number}번 계정 발급`, onclick: (e) => issue([r], e.currentTarget) }, '발급'),
        setPwButton(r));
    } else account = h('span', { class: 'muted small' }, '—');
    const open = openSid === r.sid;
    return h('tr', { class: r.active ? '' : 'inactive', 'data-sid': r.sid },
      h('td', {}, pk.box(r.sid, `${r.number}번`)), h('td', {}, `${r.number}번`), h('td', {}, gender), h('td', {}, status), h('td', {}, account), h('td', {}, parentCell(r)), h('td', { class: 'small muted', 'data-login': r.sid }, lastSeenText(logins[r.sid])),
      h('td', {}, h('div', { class: 'row' },
        h('button', { type: 'button', class: 'btn small ghost', 'aria-expanded': String(open), 'aria-label': `${r.number}번 더보기`, onclick: (e) => { openSid = open ? null : r.sid; keepView(draw, e.currentTarget); } }, open ? '닫기' : '더보기'),
        open ? h('button', { type: 'button', class: 'btn small ghost danger', 'aria-label': `${r.number}번 삭제`, onclick: (e) => removeStudent(r, e.currentTarget) }, '삭제') : null)));
  };

  /** 학부모 칸: 보호자마다 관계(어머니·아버지·보호자) + 재발급·폐기, 보호자 2는 "+ 보호자 2"로 추가 */
  function parentCell(r) {
    const mine = pcodes[r.sid] || {};
    if (!mine[1] && !mine[2]) return r.active ? h('button', { type: 'button', class: 'btn small', 'aria-label': `${r.number}번 학부모 코드 발급`, onclick: (e) => parentIssue([r], 'issue', e.currentTarget, { g: 1 }) }, '발급') : h('span', { class: 'muted small' }, '—');
    const line = (g) => {
      const p = mine[g];
      const who = `${r.number}번 ${guardianLabel(g, p?.rel)}`;
      if (!p) return r.active ? h('button', { type: 'button', class: 'btn small ghost', 'data-g2': r.sid, 'aria-label': `${r.number}번 보호자 ${g} 코드 발급`, onclick: (e) => parentIssue([r], 'issue', e.currentTarget, { g }) }, `+ 보호자 ${g}`) : null;
      const rel = h('select', { class: 'rel-pick', 'aria-label': `${r.number}번 보호자 ${g} 관계`, onchange: async (e) => {
        const sel = e.currentTarget;
        try {
          const { results } = await callParent(ctx, 'label', [r.sid], { g, rel: sel.value });
          if (!results[0]?.ok) throw new Error('관계를 바꾸지 못했습니다.');
          p.rel = sel.value;
          ctx.toast(`${r.number}번 보호자 ${g}: ${guardianLabel(g, p.rel)} (학부모가 다음에 로그인할 때 반영)`);
        } catch (err) { ctx.reportError(err, '보호자 관계'); sel.value = p.rel; }
      } }, h('option', { value: '' }, `보호자 ${g}`), GUARDIAN_RELS.map((x) => h('option', { value: x }, x)));
      rel.value = p.rel || '';
      return h('span', { class: 'row guardian', 'data-guardian': `${r.sid}_${g}` }, rel,
        h('span', { class: 'muted small' }, p.expiresAt && p.expiresAt < new Date() ? '만료' : '발급됨'),
        h('button', { type: 'button', class: 'btn small', 'aria-label': `${r.number}번 보호자 ${g} 학부모 코드 재발급`, onclick: async (e) => {
          const btn = e.currentTarget;   // 확인 창을 기다린 뒤에는 이벤트에서 읽을 수 없다
          if (!(await ask(`${who} 코드를 새로 만듭니다. 지금 쓰는 코드와 그 코드로 로그인한 화면은 바로 막힙니다(다른 보호자는 그대로).`, { ok: '새로 만들기' }))) return;
          parentIssue([r], 'reissue', btn, { g });
        } }, '재발급'),
        h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${r.number}번 보호자 ${g} 학부모 코드 폐기`, onclick: async (e) => {
          const btn = e.currentTarget;   // 확인 창을 기다린 뒤에는 이벤트에서 읽을 수 없다
          if (!(await ask(`${who} 코드를 폐기합니다. 그 보호자의 로그인 화면도 바로 막힙니다(다른 보호자는 그대로).`, { ok: '폐기', danger: true }))) return;
          parentIssue([r], 'revoke', btn, { g });
        } }, '폐기'));
    };
    return h('div', { class: 'guardians' }, ...kids(line(1), line(2)));
  }

  async function parentView() {
    showParentCards(parentCardList(rows, pcodes), { className: await className() });
  }

  /** 학부모 코드 발급·재발급·폐기 (40명씩). 발급·재발급 뒤에는 카드 창을 연다. */
  async function parentIssue(list, action, btn, opts = {}) {
    if (btn) btn.disabled = true;
    const shown = [];
    let failed = 0;
    try {
      for (let i = 0; i < list.length; i += 40) {
        const { results, expiresAt } = await callParent(ctx, action, list.slice(i, i + 40).map((r) => r.sid), opts);
        for (const res of results) {
          const r = rows.find((x) => x.sid === res.sid);
          const g = res.g === 2 ? 2 : 1;
          if (!res.ok) { failed += 1; continue; }
          if (action === 'revoke') { if (pcodes[res.sid]) { delete pcodes[res.sid][g]; if (!Object.keys(pcodes[res.sid]).length) delete pcodes[res.sid]; } continue; }
          const p = { code: res.code, expiresAt: new Date(expiresAt), rel: res.rel || '' };
          (pcodes[res.sid] ||= {})[g] = p;
          shown.push({ number: r.number, g, ...p });
        }
      }
    } catch (e) { ctx.reportError(e, '학부모 코드'); }
    draw();
    if (failed) ctx.toast(`${failed}명은 처리하지 못했습니다. 다시 눌러 주세요.`, { type: 'warn', ms: 5000 });
    if (action === 'revoke' && !failed) ctx.toast('폐기했습니다.');
    if (shown.length) showParentCards(shown.sort((a, b) => a.number - b.number || a.g - b.g), { className: await className() });
  }

  async function className() {
    try { return (await F.getDoc(F.doc(db, 'settings/app'))).data()?.className || ''; } catch { return ''; }
  }

  async function viewPasswords(e) {
    const btn = e.currentTarget;
    btn.disabled = true;
    try {
      const pw = await loadPasswords(ctx);
      const have = rows.filter((r) => r.account && r.active);
      const list = have.map((r) => ({ number: r.number, password: pw[r.sid] || '' }));
      const missing = have.filter((r) => !pw[r.sid]);
      showPasswordCards(list, {
        className: await className(),
        onResetMissing: async () => {
          if (!(await ask(`비밀번호가 저장되지 않은 ${missing.length}명의 비밀번호를 새로 만듭니다. 이 학생들이 지금 쓰는 비밀번호는 더 이상 쓸 수 없습니다.`, { ok: '새로 만들기' }))) return;
          issue(missing, null, 'reset');
        },
      });
    } catch (err) { ctx.reportError(err, '비밀번호 보기'); } finally { btn.disabled = false; }
  }

  const setPwButton = (r) => h('button', { type: 'button', class: 'btn small ghost', 'aria-label': `${r.number}번 비밀번호 직접 설정`,
    onclick: (e) => setOwn(r, e.currentTarget) }, '직접 설정');

  /** 교사가 정한 비밀번호(숫자 6자리)로 계정을 만들거나 바꾼다. 계정이 없으면 새로 발급한다. */
  async function setOwn(r, btn) {
    const pw = ((await askText(`${r.number}번 학생의 새 비밀번호를 숫자 6자리로 적어 주세요.\n지금 쓰는 비밀번호는 더 이상 쓸 수 없습니다.`, { ok: '바꾸기', inputmode: 'numeric', maxlength: '6' })) ?? '').trim();
    if (!pw) return;
    const bad = checkStudentInput(r.number, pw);
    if (bad) return ctx.toast(bad, { type: 'warn', ms: 4000 });
    btn.disabled = true;
    try {
      const [res] = await callAdmin(ctx, 'set', [r.sid], { passwords: { [r.sid]: pw } });
      if (!res?.ok) throw new Error('설정하지 못했습니다.');
      r.account = true;
      ctx.toast(`${r.number}번 비밀번호를 설정했습니다. "비밀번호 보기"에서 다시 볼 수 있습니다.`);
    } catch (e) { ctx.reportError(e, '비밀번호 직접 설정'); }
    draw();
  }

  /** 계정 발급·재설정 → 비밀번호 카드. 40명씩 나눠 부른다. */
  async function issue(list, btn, action = 'issue') {
    if (btn) btn.disabled = true;
    const shown = [];
    let failed = 0;
    try {
      for (let i = 0; i < list.length; i += 40) {
        const part = list.slice(i, i + 40);
        const results = await callAdmin(ctx, action, part.map((r) => r.sid));
        for (const res of results) {
          const r = rows.find((x) => x.sid === res.sid);
          if (!res.ok || !res.password) { failed += 1; continue; }
          r.account = true;
          shown.push({ number: r.number, password: res.password });
        }
      }
    } catch (e) { ctx.reportError(e, action === 'reset' ? '비밀번호 재설정' : '학생 계정 발급'); }
    draw();
    if (failed) ctx.toast(`${failed}명은 처리하지 못했습니다. 다시 눌러 주세요.`, { type: 'warn', ms: 5000 });
    if (shown.length) {
      showPasswordCards(shown.sort((a, b) => a.number - b.number), { className: await className() });
    }
  }

  async function addOne() {
    const number = nextNumber(rows);
    if (number > MAX_STUDENTS) return ctx.toast(`학생은 ${MAX_STUDENTS}명까지입니다.`, { type: 'warn' });
    const row = { sid: sidOf(number), number, gender: '', active: true };
    try {
      await F.setDoc(F.doc(db, 'students', row.sid), { number, gender: '', active: true });
      rows.push(row);
      pg.reveal(rows, (r) => r.sid === row.sid);
      draw();
    } catch (e) { ctx.reportError(e, '학생 추가'); }
  }

  function setupForm() {
    const count = h('input', { type: 'number', min: '1', max: String(MAX_STUDENTS), value: '25', 'aria-label': '학생 수' });
    const btn = h('button', { type: 'button', class: 'btn primary', onclick: async () => {
      let list;
      try { list = makeRoster(count.value); } catch (e) { return ctx.toast(e.message, { type: 'warn' }); }
      btn.disabled = true;
      try {
        const batch = F.writeBatch(db);
        for (const r of list) batch.set(F.doc(db, 'students', r.sid), { number: r.number, gender: r.gender, active: true });
        await batch.commit();
        rows = list;
        track(`명단 생성 ${list.length}명`);
        ctx.toast(`${list.length}명을 만들었습니다.`);
        draw();
      } catch (e) { ctx.reportError(e, '명단 만들기'); } finally { btn.disabled = false; }
    } }, '명단 만들기');
    return h('div', { class: 'setup' },
      h('p', {}, '처음 한 번만 입력합니다. 번호는 1번부터 자동으로 붙습니다. 아래 "CSV 올리기"로 파일에서 바로 만들 수도 있습니다.'),
      h('label', {}, '학생 수 ', count),
      btn);
  }

  draw();
  const accounts = rows.filter((r) => r.active && (r.account || pcodes[r.sid])).map((r) => r.sid);
  if (accounts.length) loadLoginTimes(ctx, accounts).then((t) => { logins = t; draw(); }).catch((e) => console.error(e));   // 못 읽어도 명단은 그대로
}
