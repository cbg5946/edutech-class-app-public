// 학기 말 정리 #/term-end (교사). STAGE6.md.
// 1) 백업 CSV(명단·성적 전체·공지, 있으면 단원평가·알림장) + 민감한 자료(출결·누가기록·교우 조사)는 따로 묻고 → 2) 학부모 코드 전체 재발급/폐기, 열린 학습지 일괄 마감, 체크한 학생 비활성.
// 3) 새 학년 초기화(STAGE9.md): 백업 뒤 학습지·공지와 학생 개인 기록을 지운다(/api/term-reset). 실행 전에 하는 일과 인원을 확인 창으로 보여 준다.
import { h, kids, setTitle } from './ui.js';
import { track } from './errors.js';
import { toCsv, csvFileName, download, rosterRows } from './backup.js';
import { callAdmin, callParent } from './accounts.js';
import { patchWorksheet } from '../features/worksheet/data.js';
import { maxScore } from './grading.js';
import { allNoticeRows } from './noticemodel.js';
import { trash, driveReady } from './drive.js';
import { LEVELS } from '../features/assessment/model.js';
import { ask } from './ask.js';
import { fullBackupFlow } from './restorepage.js';
import { loadGate, setGate } from './access.js';
import { clearSavedLog } from '../features/kits/prize.js';
import { confirmPin, pinReady } from './lock.js';
import { listAllDays } from '../features/diary/data.js';
import { diaryCsvRows } from '../features/diary/model.js';
import { listAllRecords } from '../features/attendance/data.js';
import { listAll as listBudget } from '../features/budget/data.js';
import { budgetCsvRows } from '../features/budget/model.js';
import { allRecordRows } from '../features/attendance/model.js';
import { listAll as listAllNotes, getSettings as notesSettings } from '../features/notes/data.js';
import { notesCsvRows } from '../features/notes/model.js';
import { loadModel as loadSurvey } from '../features/survey/load.js';
import { surveyCsvRows } from '../features/survey/model.js';
import { subTabs } from './subtabs.js';

export const RESET_WORD = '초기화';

/** 성적 전체 CSV: 번호, 학습지마다 총점(만점은 머리글에). 결과가 없으면 빈 칸. */
export function allGradesRows(worksheets, roster, results) {
  const byKey = new Map(results.map((r) => [`${r.wid}_${r.sid}`, r]));
  const head = ['번호', ...worksheets.map((w) => `${w.title} (${maxScore(w)}점)`)];
  return [head, ...roster.map((s) => [s.number, ...worksheets.map((w) => byKey.get(`${w.id}_${s.sid}`)?.score ?? '')])];
}

/** 단원평가 결과 CSV(18단계): 번호, 시험마다 총점과 성취기준별 수준. 순위 없음. 결과가 없으면 빈 칸 */
export function allExamRows(exams, roster, results, levelName = (l) => l) {
  const byKey = new Map(results.map((r) => [`${r.eid}_${r.sid}`, r]));
  const head = ['번호', ...exams.flatMap((e) => [`${e.title} 점수`, `${e.title} 성취기준별 수준`])];
  return [head, ...roster.map((s) => [s.number, ...exams.flatMap((e) => {
    const r = byKey.get(`${e.id}_${s.sid}`);
    if (!r) return ['', ''];
    return [`${r.score}/${r.max}`, (r.crit || []).map((c) => `${c.code} ${c.ref ? '참고용' : levelName(c.level)}`).join(' / ')];
  })])];
}

/** 학기 말에 닫을 학습지: 아직 마감 안 한 것 */
export const openWorksheets = (worksheets) => worksheets.filter((w) => !w.closed);

/** 비활성할 학생 중 계정이 있는 학생 / 학부모 코드가 있는 학생 */
export const needsDisable = (rows, picked) => rows.filter((r) => picked.has(r.sid) && r.active);

export async function termEndPage(el, _p, ctx) {
  setTitle('학기 말 정리');
  const { F, db } = ctx;
  let roster; let worksheets; let results; let pcodes; let gateOpen = true;
  const load = async () => {
    const [r, ws, res, pc] = await Promise.all([
      ctx.roster(), F.getDocs(F.collection(db, 'worksheets')), F.getDocs(F.collection(db, 'results')),
      F.getDocs(F.collection(db, 'parentSecrets')),
    ]);
    roster = r;
    worksheets = ws.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
    results = res.docs.map((d) => d.data());
    gateOpen = await loadGate(ctx).catch(() => true);
    pcodes = new Set(pc.docs.map((d) => d.id.split('_')[0]));   // 코드가 있는 학생(보호자 2는 {sid}_2)
  };
  try { await load(); } catch (e) { return ctx.reportError(e, '학기 말 정리 불러오기'); }

  let backedUp = false;
  let privateDone = '';
  let fullDone = '';   // 복원용 전체 백업(JSON)을 받았으면 받은 때와 내용 안내
  let renewAccess = true;   // 새 학년 초기화 때 학생 비밀번호·학부모 코드도 새로 발급(작년 접속 끊기, 26단계)
  const picked = new Set();
  const box = h('div', { id: 'term-end' });
  el.append(box);

  async function backup(btn) {
    btn.disabled = true;
    try {
      const students = roster.filter((s) => s.active);
      download(csvFileName('roster'), toCsv(rosterRows(roster)));
      download(csvFileName('grades_all'), toCsv(allGradesRows(worksheets, students, results)));
      // 공지 읽음·제출·답(서명 여부) 전체
      const [ns, rd, rp] = await Promise.all([F.getDocs(F.collection(db, 'notices')), F.getDocs(F.collection(db, 'noticeReads')), F.getDocs(F.collection(db, 'noticeReplies'))]);
      const notices = ns.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
      download(csvFileName('notices_all'), toCsv(allNoticeRows(notices, roster, rd.docs.map((d) => d.data()), rp.docs.map((d) => d.data()))));
      // 단원평가 결과(18단계). 시험이 없으면 받지 않는다.
      const [exs, ers] = await Promise.all([F.getDocs(F.collection(db, 'exams')), F.getDocs(F.collection(db, 'examResults'))]);
      const exams = exs.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.createdAt?.toMillis?.() || 0) - (b.createdAt?.toMillis?.() || 0));
      if (exams.length) download(csvFileName('exams_all'), toCsv(allExamRows(exams, students, ers.docs.map((d) => d.data()), (l) => LEVELS[l]?.t || '')));
      const diary = diaryCsvRows(await listAllDays(ctx));
      if (diary.length > 1) download(csvFileName('diary_all'), toCsv(diary));
      const bud = await listBudget(ctx);   // 예산은 회계연도 자료라 학기 말 정리로 지우지 않는다. 백업만 같이 받는다
      if (bud.items.length) download(csvFileName('budget_all'), toCsv(budgetCsvRows(bud.items, bud.uses)));
      backedUp = true;
      const n = 3 + (exams.length ? 1 : 0) + (diary.length > 1 ? 1 : 0) + (bud.items.length ? 1 : 0);
      track(`학기 말 백업 CSV ${n}종`);
      ctx.toast(`CSV ${n}개를 내려받았습니다.`);
      draw();
    } catch (e) { ctx.reportError(e, '백업'); btn.disabled = false; }
  }

  /** 출결·누가기록·교우 조사: 민감한 내용이라 한 번 더 묻는다. 누가기록은 그 화면과 같이 PIN을 확인한다 */
  async function backupPrivate(btn) {
    if (!(await ask('학생별 결석 까닭과 메모, 관찰 기록, 친구 선택과 마음 체크, 선생님께 쓴 글이 들어 있습니다. 다른 사람이 볼 수 없는 곳에 보관하고, 다 쓰면 지우세요. 내려받을까요?', { ok: '내려받기' }))) return;
    btn.disabled = true;
    try {
      const nset = await notesSettings(ctx);
      const noPin = nset.pinGate && !(await pinReady(ctx));
      if (nset.pinGate && !noPin && !(await confirmPin(ctx, '민감한 자료를 내려받으려면 PIN을 입력하세요'))) return;
      const num = (sid) => Number(sid.slice(1));
      const [att, notes, survey] = await Promise.all([listAllRecords(ctx), noPin ? [] : listAllNotes(ctx), loadSurvey(ctx)]);
      const files = [
        ['출결', 'attendance_all', allRecordRows(att, num)],
        ['누가기록', 'notes_all', notesCsvRows(notes, num, (id) => nset.areas.find((a) => a.id === id)?.name || '(없는 영역)')],
        ['교우 조사', 'survey_all', surveyCsvRows(survey.rounds)],
      ];
      const got = files.filter(([, , rows]) => rows.length > 1);
      for (const [, name, rows] of got) download(csvFileName(name), toCsv(rows));
      const none = files.filter((f) => !got.includes(f) && !(noPin && f[0] === '누가기록')).map((f) => f[0]);
      privateDone = [got.length ? `받은 자료: ${got.map((f) => f[0]).join(', ')}.` : '받은 자료가 없습니다.', none.length ? `기록이 없는 자료: ${none.join(', ')}.` : '',
        noPin ? '누가기록은 받지 않았습니다. 설정의 "화면 잠금"에서 PIN을 정한 뒤 다시 눌러 주세요.' : ''].filter(Boolean).join(' ');
      track(`민감한 자료 내려받기 ${got.length}종`);
      draw();
    } catch (e) { ctx.reportError(e, '민감한 자료 내려받기'); } finally { btn.disabled = false; }
  }

  /** 복원용 전체 백업(JSON). 받으면 "백업 CSV"와 별개로 새 학년 초기화 뒤에도 되살릴 수 있다 */
  async function fullBackup(btn) {
    btn.disabled = true;
    const st = document.getElementById('te-full-status');
    try {
      const r = await fullBackupFlow(ctx, { onProgress: (d, t) => { if (st) st.textContent = `받는 중… ${d}/${t}`; } });
      if (r) {
        const n = Object.values(r.file.counts).reduce((a, b) => a + b, 0);
        fullDone = `복원용 전체 백업을 받았습니다(문서 ${n}개${r.sensitive ? ', 민감한 기록 포함' : ', 민감한 기록은 넣지 않음'}). 다운로드 폴더의 파일을 잘 보관하세요.`;
        ctx.toast('복원용 백업 파일을 내려받았습니다.');
      }
    } catch (e) { ctx.reportError(e, '전체 백업'); }
    draw();
  }

  async function parentAll(mode, btn) {
    const list = mode === 'reissue' ? roster.filter((s) => s.active) : roster.filter((s) => pcodes.has(s.sid));
    if (!list.length) return ctx.toast('대상 학생이 없습니다.', { type: 'warn' });
    const msg = mode === 'reissue'
      ? `활성 학생 ${list.length}명의 학부모 코드를 모두 새로 만듭니다. 지금 코드와 로그인한 학부모 화면은 바로 막힙니다. 새 코드 카드는 학생 명단의 "학부모 코드 보기"에서 인쇄하세요.`
      : `${list.length}가정의 학부모 코드(보호자 2 포함)를 모두 폐기합니다. 로그인한 학부모 화면도 바로 막힙니다.`;
    if (!(await ask(msg, mode === 'reissue' ? { ok: '새로 만들기' } : { ok: '폐기', danger: true }))) return;
    btn.disabled = true;
    let failed = 0;
    try {
      for (let i = 0; i < list.length; i += 40) {
        const { results: rs } = await callParent(ctx, mode === 'reissue' ? 'reissue' : 'revoke', list.slice(i, i + 40).map((s) => s.sid));
        failed += rs.filter((r) => !r.ok).length;
        for (const r of rs) if (r.ok) { if (mode === 'reissue') pcodes.add(r.sid); else pcodes.delete(r.sid); }
      }
      track(`학기 말 학부모 코드 ${mode} ${list.length}명`);
      ctx.toast(failed ? `${failed}명은 처리하지 못했습니다. 다시 눌러 주세요.` : (mode === 'reissue' ? '새로 발급했습니다. 학생 명단에서 카드를 인쇄하세요.' : '폐기했습니다.'), { type: failed ? 'warn' : 'info', ms: 5000 });
    } catch (e) { ctx.reportError(e, '학부모 코드 정리'); }
    draw();
  }

  async function toggleGate(btn, open) {
    if (!open && !(await ask('학생과 학부모의 접속을 모두 닫습니다. 비밀번호·코드가 맞아도, 이미 로그인한 기기도 바로 막힙니다. 선생님은 영향이 없고, 아래에서 언제든 다시 열 수 있습니다.', { ok: '접속 닫기', danger: true }))) return;
    if (open && !(await ask('학생과 학부모의 접속을 엽니다. 새 학년이면 먼저 ③에서 비밀번호·학부모 코드를 새로 발급했는지 확인하세요.', { ok: '접속 열기' }))) return;
    btn.disabled = true;
    try { await setGate(ctx, open); gateOpen = open; track(open ? '접속 열기' : '접속 닫기'); ctx.toast(open ? '접속을 열었습니다.' : '접속을 닫았습니다.'); } catch (e) { ctx.reportError(e, '접속 열기·닫기'); }
    draw();
  }

  async function closeAll(btn) {
    const list = openWorksheets(worksheets);
    if (!list.length) return;
    if (!(await ask(`열려 있는 학습지 ${list.length}개를 모두 마감합니다. 학생은 더 이상 답을 고칠 수 없습니다(데이터는 그대로, 학습지 화면에서 다시 열 수 있습니다).`, { ok: '마감' }))) return;
    btn.disabled = true;
    let failed = 0;
    for (const w of list) {
      try { await patchWorksheet(ctx, w.id, { closed: true }); w.closed = true; } catch { failed += 1; }
    }
    track(`학기 말 학습지 마감 ${list.length - failed}개`);
    ctx.toast(failed ? `${failed}개는 마감하지 못했습니다.` : `${list.length}개를 마감했습니다.`, { type: failed ? 'warn' : 'info' });
    draw();
  }

  async function deactivate(btn) {
    const list = needsDisable(roster, picked);
    if (!list.length) return;
    if (!(await ask(`체크한 ${list.length}명을 비활성합니다. 학생 로그인과 학부모 코드가 막힙니다(데이터는 그대로, 명단에서 다시 활성으로 되돌릴 수 있습니다).`, { ok: '비활성' }))) return;
    btn.disabled = true;
    let failed = 0;
    try {
      const withAccount = list.filter((r) => r.account);
      for (let i = 0; i < withAccount.length; i += 40) {
        const rs = await callAdmin(ctx, 'disable', withAccount.slice(i, i + 40).map((r) => r.sid));
        for (const r of rs) if (!r.ok) failed += 1;
      }
      const withCode = list.filter((r) => pcodes.has(r.sid));
      for (let i = 0; i < withCode.length; i += 40) {
        const { results: rs } = await callParent(ctx, 'revoke', withCode.slice(i, i + 40).map((r) => r.sid));
        for (const r of rs) if (r.ok) pcodes.delete(r.sid); else failed += 1;
      }
      for (const r of list) {
        try { await F.updateDoc(F.doc(db, 'students', r.sid), { active: false }); r.active = false; } catch { failed += 1; }
      }
      picked.clear();
      track(`학기 말 비활성 ${list.length}명`);
      ctx.toast(failed ? `일부(${failed}건)는 처리하지 못했습니다. 명단에서 확인하세요.` : `${list.length}명을 비활성했습니다.`, { type: failed ? 'warn' : 'info', ms: 5000 });
    } catch (e) { ctx.reportError(e, '학생 비활성'); }
    draw();
  }

  /** 작년 접속 끊기: 활성 학생 비밀번호 새로 발급(기존 로그인 끊김) + 학부모 코드 새로 발급(옛 코드·로그인 막힘). 실패 수를 돌려준다 */
  async function renewAccounts() {
    let failed = 0;
    const students = roster.filter((s) => s.active);   // 명단이 오래된 복사본일 수 있어 계정 표시(account)를 믿지 않고 모두 새로 발급한다
    for (let i = 0; i < students.length; i += 40) {
      const rs = await callAdmin(ctx, 'reset', students.slice(i, i + 40).map((s) => s.sid));
      failed += rs.filter((r) => !r.ok).length;
    }
    const active = roster.filter((s) => s.active);
    for (let i = 0; i < active.length; i += 40) {
      const { results: rs } = await callParent(ctx, 'reissue', active.slice(i, i + 40).map((s) => s.sid));
      failed += rs.filter((r) => !r.ok).length;
      for (const r of rs) if (r.ok) pcodes.add(r.sid);
    }
    return failed;
  }

  async function resetYear(btn, input) {
    if (input.value.trim() !== RESET_WORD) { ctx.toast(`확인 칸에 '${RESET_WORD}'를 적어 주세요.`, { type: 'warn' }); return; }
    if (!(await ask('학습지·정답·공지와 학생 답안·채점 결과·AI 제안·성취 수준·공지 읽음/제출/서명·푸시 알림 기기·교우 관계 조사 기록·출결 기록·알림장·관찰 누가기록을 모두 지웁니다(누가기록은 먼저 내려받으셨나요?). 되돌릴 수 없습니다.\n보호자 동의 기록도 지웁니다. 탭·일정·명단·설정·성취기준은 남습니다.' + (renewAccess ? `\n학생 비밀번호와 학부모 코드는 새로 발급하며, 지금 로그인한 학생·학부모는 모두 로그아웃됩니다.` : '\n비밀번호·학부모 코드를 새로 발급하지 않으면 작년 학생·학부모가 같은 번호로 계속 들어올 수 있습니다.') + ' 계속할까요?', { ok: '지우기', danger: true }))) return;
    btn.disabled = true;
    // 지우기 전에 학습지·공지에 붙은 Drive 파일 목록을 받아 둔다(끝난 뒤 Drive 휴지통으로)
    let driveIds = [];
    try {
      const [ws, ns] = await Promise.all([F.getDocs(F.collection(db, 'worksheets')), F.getDocs(F.collection(db, 'notices'))]);
      driveIds = [...new Set([...ws.docs, ...ns.docs].flatMap((d) => (d.data().files || []).map((f) => f.driveId)).filter(Boolean))];
    } catch (e) { ctx.reportError(e, '초기화 파일 목록'); }
    const status = document.getElementById('te-reset-status');
    let total = 0;
    try {
      for (let i = 0; i < 50; i++) {
        const res = await fetch('/api/term-reset', { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` }, body: JSON.stringify({ confirm: RESET_WORD }) });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw Object.assign(new Error(out.error || `초기화 실패 (HTTP ${res.status})`), { quiet: true });
        total += out.deleted || 0;
        status.textContent = `${total}개 지움…`;
        if (!out.more) { status.textContent = `끝났습니다. 문서 ${total}개를 지웠습니다.`; break; }
      }
      if (driveIds.length && driveReady(ctx)) {
        let failed = 0;
        status.textContent += ` Drive 파일 ${driveIds.length}개를 휴지통으로 보내는 중…`;
        for (const fid of driveIds) await trash(ctx, fid).catch(() => { failed += 1; });
        status.textContent = `끝났습니다. 문서 ${total}개를 지우고 Drive 파일 ${driveIds.length - failed}개를 휴지통으로 보냈습니다(30일 뒤 영구 삭제).${failed ? ` ${failed}개는 Drive에서 직접 지워 주세요.` : ''}`;
      }
      let renewMsg = '';
      if (renewAccess) {
        status.textContent += ' 학생 비밀번호·학부모 코드를 새로 발급하는 중…';
        const failed = await renewAccounts().catch((e) => { ctx.reportError(e, '비밀번호·코드 재발급'); return -1; });
        renewMsg = failed === 0 ? ' 학생 비밀번호와 학부모 코드를 새로 발급했습니다. 학생 명단에서 카드를 인쇄하세요.' : ' 일부를 새로 발급하지 못했습니다. 학생 명단에서 다시 발급하세요.';
        status.textContent = status.textContent.replace(' 학생 비밀번호·학부모 코드를 새로 발급하는 중…', '') + renewMsg;
      }
      clearSavedLog();   // 경품뽑기 기록은 서버가 아니라 이 기기에 있다
      track(`새 학년 초기화 ${total}개`);
      await load();
      ctx.toast(renewAccess ? '새 학년 초기화를 마쳤습니다. 명단을 정리하고 새 비밀번호·학부모 코드 카드를 인쇄하세요.' : '새 학년 초기화를 마쳤습니다. 명단 정리·학생 비밀번호·학부모 코드를 새로 발급하세요.', { ms: 8000 });
    } catch (e) { status.textContent = e.message; btn.disabled = false; if (!e.quiet) ctx.reportError(e, '새 학년 초기화'); }
  }

  function draw() {
    const open = openWorksheets(worksheets);
    const active = roster.filter((s) => s.active);
    const gate = !backedUp;
    const rgate = gate || !fullDone;   // 초기화는 복원용 전체 백업(JSON)을 받은 뒤에만
    const secs = [
      h('section', { class: 'card', id: 'te-backup' }, h('h2', {}, '① 백업 CSV'),
        h('p', { class: 'muted' }, `명단, 성적 전체(학습지 ${worksheets.length}개), 공지 확인·회신을 내려받습니다. 단원평가와 알림장이 있으면 함께 받습니다. 엑셀에서 바로 열립니다. 서명 그림은 들어가지 않습니다(○ 표시만). CSV는 보관·열람용이라 앱에 다시 넣을 수 없습니다. 되살리려면 아래 "복원용 전체 백업"을 받으세요.`),
        h('button', { type: 'button', class: 'btn primary', id: 'te-backup-btn', onclick: (e) => backup(e.currentTarget) }, backedUp ? '다시 내려받기' : '백업 CSV 내려받기'),
        backedUp ? h('span', { class: 'muted small' }, ' 백업을 마쳤습니다.') : null,
        h('h3', {}, '복원용 전체 백업 (JSON)'),
        h('p', { class: 'muted small' }, '학습지·답안·채점·공지·알림장·단원평가·명단·설정 등을 한 파일에 담습니다. 새 학년 초기화나 실수로 지운 뒤에 "백업 파일로 복원"으로 되살릴 수 있습니다. 학생 비밀번호·학부모 코드·동의 기록·Drive 사진과 첨부 파일은 들어가지 않습니다.'),
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', class: 'btn primary', id: 'te-full-btn', onclick: (e) => fullBackup(e.currentTarget) }, fullDone ? '다시 받기' : '복원용 전체 백업 받기'),
          h('a', { class: 'btn ghost', href: '#/restore', id: 'te-restore-link' }, '백업 파일로 복원하기')),
        h('p', { class: 'small', id: 'te-full-status', role: 'status' }, fullDone),
        h('h3', {}, '출결·누가기록·교우 조사'),
        h('p', { class: 'muted small' }, '학생의 민감한 내용이라 따로 받습니다. 새 학년 초기화를 하면 지워지니 필요하면 먼저 받아 두세요.'),
        h('button', { type: 'button', class: 'btn', id: 'te-private-btn', onclick: (e) => backupPrivate(e.currentTarget) }, '민감한 자료 내려받기'),
        privateDone ? h('p', { class: 'small', id: 'te-private-done', role: 'status' }, privateDone) : null),
      h('section', { class: 'card', id: 'te-clean' }, h('h2', {}, '② 정리'),
        gate ? h('p', { class: 'warn-text' }, '먼저 ①의 백업을 받으면 아래 버튼이 켜집니다.') : null,
        h('label', { class: 'small row' }, h('input', { type: 'checkbox', id: 'te-skip', checked: backedUp, onchange: (e) => { backedUp = e.currentTarget.checked; draw(); } }), '백업을 이미 했습니다(받지 않고 진행)'),
        h('h3', {}, '학부모 코드'),
        h('p', { class: 'muted small' }, `코드가 있는 가정 ${pcodes.size}곳(보호자 2명이면 코드 2개 모두 처리). 새 학기에는 전체 재발급, 전학·졸업 때는 폐기합니다.`),
        h('div', { class: 'row wrap' },
          h('button', { type: 'button', class: 'btn', id: 'te-reissue', disabled: gate || !active.length, onclick: (e) => parentAll('reissue', e.currentTarget) }, `전체 재발급 (${active.length}명)`),
          h('button', { type: 'button', class: 'btn ghost', id: 'te-revoke', disabled: gate || !pcodes.size, onclick: (e) => parentAll('revoke', e.currentTarget) }, `전체 폐기 (${pcodes.size}가정)`)),
        h('h3', {}, '열린 학습지 마감'),
        h('p', { class: 'muted small' }, open.length ? `아직 마감하지 않은 학습지 ${open.length}개: ${open.slice(0, 5).map((w) => w.title).join(', ')}${open.length > 5 ? ' …' : ''}` : '열려 있는 학습지가 없습니다.'),
        h('button', { type: 'button', class: 'btn', id: 'te-close', disabled: gate || !open.length, onclick: (e) => closeAll(e.currentTarget) }, `모두 마감 (${open.length}개)`),
        h('h3', {}, '학생 비활성 (전출·졸업)'),
        h('p', { class: 'muted small' }, '체크한 학생만 비활성합니다. 기본은 아무도 체크되지 않습니다.'),
        h('div', { class: 'te-students' }, active.map((s) => h('label', { class: 'small te-student', 'data-sid': s.sid },
          h('input', { type: 'checkbox', checked: picked.has(s.sid), 'aria-label': `${s.number}번 비활성`, onchange: (e) => { if (e.currentTarget.checked) picked.add(s.sid); else picked.delete(s.sid); draw(); } }),
          ` ${s.number}번`))),
        h('button', { type: 'button', class: 'btn', id: 'te-deactivate', disabled: gate || !picked.size, onclick: (e) => deactivate(e.currentTarget) }, `체크한 ${picked.size}명 비활성`)),
      h('section', { class: 'card', id: 'te-reset' }, h('h2', {}, '③ 새 학년 초기화'),
        h('p', {}, '학생 ID가 번호(1번 = s01)라서, 지우지 않으면 내년 같은 번호의 학생·학부모가 올해 기록을 보게 됩니다.'),
        h('p', { class: 'muted small' }, '지우는 것: 보호자 개인정보 동의 기록, 학습지·정답·공지(Drive 첨부 파일은 휴지통으로), 답안, 채점 결과, AI 제안, 성취 수준, 공지 읽음·제출·서명, 푸시 알림 기기, 관찰 누가기록 전부, 알림장, 출결 기록·확정 표시, 단원평가 시험·응시·결과, 교우 관계 조사 전부(응답·마음 체크·글·확인 기록). 출결·누가기록·교우 조사는 ①의 "민감한 자료 내려받기"로 먼저 받아 두세요. 남는 것: 사진첩의 사진(필요 없으면 사진첩에서 직접 지우세요), 탭·링크, 일정, 명단, 설정, 성취기준, 단원평가 문항 은행·오개념 사전. 되돌릴 수 없습니다.'),
        rgate ? h('p', { class: 'warn-text', id: 'te-reset-gate' }, gate ? '먼저 ①의 백업 CSV를 받으면 켜집니다.' : '먼저 ①의 "복원용 전체 백업"을 받으면 켜집니다. 초기화로 지운 자료는 이 파일로만 되살릴 수 있습니다.') : null,
        h('label', { class: 'small row' }, h('input', { type: 'checkbox', id: 'te-renew', checked: renewAccess, onchange: (e) => { renewAccess = e.currentTarget.checked; } }),
          ' 학생 비밀번호와 학부모 코드도 새로 발급(작년 학생·학부모 접속 끊기, 권장)'),
        h('div', { class: 'row' },
          h('input', { type: 'text', id: 'te-reset-word', placeholder: `'${RESET_WORD}'라고 적기`, 'aria-label': '초기화 확인 글자', disabled: rgate }),
          h('button', { type: 'button', class: 'btn danger', id: 'te-reset-btn', disabled: rgate, onclick: (e) => resetYear(e.currentTarget, document.getElementById('te-reset-word')) }, '새 학년 초기화')),
        h('p', { class: 'muted small', id: 'te-reset-status', role: 'status' })),
      h('section', { class: 'card', id: 'te-gate' }, h('h2', {}, '④ 학생·학부모 접속 열기·닫기'),
        h('p', { id: 'te-gate-state', role: 'status' }, gateOpen ? '지금은 열려 있습니다.' : '지금은 닫혀 있습니다. 학생·학부모는 비밀번호·코드가 맞아도 들어올 수 없습니다.'),
        h('p', { class: 'muted small' }, '학년이 끝나면 닫고, ③ 초기화로 비밀번호·코드를 새로 발급한 뒤 새 학년에 엽니다. 선생님 화면은 영향이 없습니다. 한 학생만 막으려면 ②의 "학생 비활성"을 쓰세요(그 학생은 바로 막히고, 명단에서 다시 활성으로 풀 수 있습니다).'),
        gateOpen
          ? h('button', { type: 'button', class: 'btn danger', id: 'te-gate-close', onclick: (e) => toggleGate(e.currentTarget, false) }, '접속 닫기')
          : h('button', { type: 'button', class: 'btn primary', id: 'te-gate-open', onclick: (e) => toggleGate(e.currentTarget, true) }, '새 학년 접속 열기'))];
    // 단계마다 탭 하나. 고른 단계만 보이고, 다시 그려도(예: 백업을 마친 뒤) 보던 탭이 유지된다
    const names = ['① 백업', '② 정리', '③ 새 학년 초기화', '④ 접속 열기·닫기'];
    box.replaceChildren(...subTabs(secs.map((sec, i) => ({ id: sec.id, label: names[i], nodes: [sec] })), { key: 'term-end', label: '학기 말 정리 단계' }));
  }
  draw();
}
