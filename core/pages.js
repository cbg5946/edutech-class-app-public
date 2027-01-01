// 로그인 화면과 권한 없음 화면
import { h, kids, setTitle } from './ui.js';
import { installCard } from './install.js';
import { FAMILY } from './audience.js';
import { signInTeacher, signInStudent, signInParent, checkStudentInput, signInEmulatorGoogle, signOut } from './auth.js';

export function loginPage(el, _p, ctx) {
  setTitle('로그인');
  const saved = sessionStorage.getItem('loginMode');
  const modes = [['student', '학생'], ['parent', '학부모'], ...(FAMILY ? [] : [['teacher', '선생님']])];
  let mode = modes.some(([k]) => k === saved) ? saved : 'student';
  const body = h('div', { class: 'login-body' });
  const seg = h('div', { class: 'seg-group login-mode', role: 'tablist', 'aria-label': '로그인 종류' });

  function studentForm() {
    const num = h('input', { type: 'text', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '2', autocomplete: 'username', 'aria-label': '번호', placeholder: '예: 3' });
    const pw = h('input', { type: 'password', inputmode: 'numeric', pattern: '[0-9]*', maxlength: '6', autocomplete: 'current-password', 'aria-label': '비밀번호', placeholder: '6자리' });
    const msg = h('p', { class: 'warn-text', role: 'status' });
    const btn = h('button', { type: 'submit', class: 'btn primary big' }, '들어가기');
    return h('form', { class: 'student-login', onsubmit: async (e) => {
      e.preventDefault();
      msg.textContent = checkStudentInput(num.value, pw.value) || '';
      if (msg.textContent) return;
      btn.disabled = true;
      try {
        await signInStudent(ctx.auth, num.value, pw.value);
      } catch (err) {
        const code = err?.code || '';
        // 어느 쪽이 틀렸는지 알려 주지 않는다
        if (code === 'auth/too-many-requests') msg.textContent = '여러 번 틀려서 잠시 막혔습니다. 조금 뒤에 다시 하거나 선생님께 말씀하세요.';
        else if (code === 'auth/user-disabled') msg.textContent = '이 번호는 지금 쓸 수 없습니다. 선생님께 말씀하세요.';
        else if (/invalid|wrong-password|user-not-found/.test(code)) msg.textContent = '번호나 비밀번호가 맞지 않습니다.';
        else ctx.reportError(err, '학생 로그인');
      } finally { btn.disabled = false; }
    } },
    h('label', { class: 'block' }, '번호', num),
    h('label', { class: 'block' }, '비밀번호', pw),
    msg, btn);
  }

  function parentForm() {
    const code = h('input', { type: 'text', maxlength: '14', autocomplete: 'off', autocapitalize: 'characters', spellcheck: 'false', 'aria-label': '학부모 코드', placeholder: '선생님이 나눠 준 코드 10자리' });
    const msg = h('p', { class: 'warn-text', role: 'status' });
    const btn = h('button', { type: 'submit', class: 'btn primary big' }, '들어가기');
    return h('form', { class: 'parent-login', onsubmit: async (e) => {
      e.preventDefault();
      msg.textContent = '';
      if (!code.value.trim()) { msg.textContent = '코드를 입력하세요.'; return; }
      btn.disabled = true;
      try {
        await signInParent(ctx.auth, code.value);
      } catch (err) {
        if (err?.code === 'parent/bad-code') msg.textContent = '코드를 확인해 주세요. 계속 안 되면 선생님께 말씀하세요.';
        else ctx.reportError(err, '학부모 로그인');
      } finally { btn.disabled = false; }
    } },
    h('p', { class: 'muted' }, '선생님이 나눠 준 학부모 코드를 입력하세요. 우리 아이의 결과만 볼 수 있습니다.'),
    h('label', { class: 'block' }, '학부모 코드', code), msg, btn);
  }

  function teacherForm() {
    const btn = h('button', { type: 'button', class: 'btn primary big', onclick: async () => {
      btn.disabled = true;
      try { await signInTeacher(ctx.auth); } catch (e) { ctx.reportError(e, '로그인'); } finally { btn.disabled = false; }
    } }, 'Google 계정으로 로그인');
    const box = h('div', {}, h('p', { class: 'muted' }, '선생님 Google 계정으로 로그인하세요.'), btn);
    // 로컬 테스트 서버(에뮬레이터)에서만 보이는 버튼
    if (ctx.cfg?.emulators) {
      for (const [label, email] of [['테스트: 교사', ctx.cfg.emulators.teacherEmail], ['테스트: 다른 계정', 'stranger@example.com']]) {
        box.append(h('button', { type: 'button', class: 'btn ghost', 'data-test': label,
          onclick: () => signInEmulatorGoogle(ctx.auth, email).catch((e) => ctx.reportError(e, '테스트 로그인')) }, label));
      }
    }
    return box;
  }

  function draw() {
    seg.replaceChildren(...modes.map(([k, label]) =>
      h('button', { type: 'button', role: 'tab', class: `seg${mode === k ? ' on' : ''}`, 'aria-selected': String(mode === k),
        onclick: () => { mode = k; sessionStorage.setItem('loginMode', k); draw(); } }, label)));
    body.replaceChildren(mode === 'student' ? studentForm() : mode === 'parent' ? parentForm() : teacherForm());
  }
  draw();
  // 휴대폰으로 처음 열었을 때: 홈 화면 설치 안내(PC에서는 안 보임)
  el.append(...kids(h('section', { class: 'login card' }, h('h1', {}, '우리 반'), seg, body), installCard(ctx, { compact: true, mobileOnly: true })));
}

export function noAccessPage(el, _p, ctx) {
  setTitle('권한 없음');
  if (FAMILY) {
    el.append(h('section', { class: 'login card', id: 'family-only' },
      h('h1', {}, '학생·학부모용 주소입니다'),
      h('p', { class: 'muted' }, '이 브라우저는 다른 계정으로 로그인되어 있습니다. 학생이나 학부모로 들어가려면 로그아웃하세요. 이 브라우저에 열어 둔 선생님 화면도 함께 로그아웃됩니다.'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => signOut(ctx.auth) }, '로그아웃하고 들어가기')));
    return;
  }
  el.append(h('section', { class: 'login card' },
    h('h1', {}, '이 계정에는 권한이 없습니다'),
    h('p', { class: 'muted' }, '선생님은 교사로 등록된 Google 계정으로, 학생은 번호와 비밀번호로, 학부모는 학부모 코드로 다시 로그인하세요.'),
    h('div', { class: 'row' },
      h('button', { type: 'button', class: 'btn', onclick: () => { sessionStorage.clear(); location.reload(); } }, '다시 확인'),
      h('button', { type: 'button', class: 'btn primary', onclick: () => signOut(ctx.auth) }, '다른 계정으로 로그인'))));
}
