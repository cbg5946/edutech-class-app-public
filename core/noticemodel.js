// 공지사항 계산(순수 함수). 화면은 core/notices.js(교사)·core/noticeparent.js(학부모). 시험: tests/unit.test.mjs. STAGE8.md.

export const LIMITS = { title: 60, body: 3000, files: 5, fileMB: 20, fields: 30, label: 40, options: 8, option: 30, answer: 300 };
export const FIELD_TYPES = { text: '글로 쓰기', choice: '하나 고르기', multi: '여러 개 고르기', agree: '동의 확인' };
const HAS_OPTIONS = (t) => t === 'choice' || t === 'multi';
export const AUDIENCES = ['all', 'some'];
export const FILE_TYPES = { pdf: 'PDF', png: '그림', jpg: '그림', jpeg: '그림' };

/** 업로드할 수 있는 파일인가: 'pdf' | 'image' | 'hwp'(PDF로 바꿔 올림), 아니면 null */
export function fileKind(name) {
  const ext = (/\.([a-z0-9]+)$/i.exec(String(name || ''))?.[1] || '').toLowerCase();
  return ext === 'pdf' ? 'pdf' : ['png', 'jpg', 'jpeg'].includes(ext) ? 'image' : ['hwp', 'hwpx'].includes(ext) ? 'hwp' : null;
}

/** 'a.hwp' → 'a.pdf' */
export const pdfName = (name) => String(name || '문서').replace(/\.(hwpx?|HWPX?)$/, '') + '.pdf';

let seq = 0;
export const newFieldId = () => `f${Date.now().toString(36)}${(seq++).toString(36)}`;

export function newField(type = 'text') {
  return { id: newFieldId(), label: '', type, options: HAS_OPTIONS(type) ? ['예', '아니오'] : [], required: true };
}

const cut = (s, n) => String(s ?? '').trim().slice(0, n);

/** 서식(form)을 저장 가능한 모양으로 정리: 빈 항목 제거, 고르기는 보기 2개 이상, 길이 제한. 항목이 없고 서명도 없으면 null */
export function cleanForm(form) {
  if (!form) return null;
  const used = new Set();
  const fields = (form.fields || []).slice(0, LIMITS.fields).map((f) => {
    const type = FIELD_TYPES[f.type] ? f.type : 'text';
    const label = cut(f.label, LIMITS.label);
    const options = HAS_OPTIONS(type) ? [...new Set((f.options || []).map((o) => cut(o, LIMITS.option)).filter(Boolean))].slice(0, LIMITS.options) : [];
    let id = /^f[a-z0-9]{2,20}$/.test(f.id || '') && !used.has(f.id) ? f.id : newFieldId();
    while (used.has(id)) id = newFieldId();
    used.add(id);
    return { id, label, type, options, required: f.required !== false };
  }).filter((f) => f.label && (!HAS_OPTIONS(f.type) || f.options.length >= 2));
  const signature = form.signature === true;
  return fields.length || signature ? { fields, signature } : null;
}

/** AI가 찾은 서식(core/formscan.js 결과) → 편집용 form */
export const formFromScan = (scan) => cleanForm({
  fields: (scan.fields || []).map((f) => ({ ...f, id: newFieldId() })),
  signature: scan.signature,
});

/** 편집 화면 입력 검사: 오류 글(없으면 '') */
export function checkNotice(n) {
  if (!String(n.title || '').trim()) return '제목을 적어 주세요.';
  if (String(n.title).length > LIMITS.title) return `제목은 ${LIMITS.title}자까지입니다.`;
  if (String(n.body || '').length > LIMITS.body) return `본문은 ${LIMITS.body}자까지입니다.`;
  if (n.audience === 'some' && !(n.sids || []).length) return '받을 학생을 한 명 이상 고르세요.';
  if ((n.files || []).length > LIMITS.files) return `파일은 ${LIMITS.files}개까지입니다.`;
  const f = n.form;
  if (f) {
    for (const x of f.fields || []) {
      if (!String(x.label || '').trim()) return '이름이 비어 있는 제출 항목이 있습니다.';
      if (HAS_OPTIONS(x.type) && new Set((x.options || []).map((o) => String(o).trim()).filter(Boolean)).size < 2) return `'${x.label}' 항목은 보기가 2개 이상 필요합니다.`;
    }
  }
  return '';
}

/** 대상 학생(활동 중) 목록 */
export function targets(notice, roster) {
  const active = roster.filter((s) => s.active !== false);
  if (notice.audience === 'some') {
    const pick = new Set(notice.sids || []);
    return active.filter((s) => pick.has(s.sid));
  }
  return active;
}

/** 제출 마감 여부(dueAt: Date | Timestamp | null) */
export function isClosed(notice, now = Date.now()) {
  const d = notice?.dueAt;
  const t = d?.toMillis ? d.toMillis() : d instanceof Date ? d.getTime() : null;
  return t != null && now >= t;
}

export const dueLabel = (dueAt) => {
  const t = dueAt?.toDate ? dueAt.toDate() : dueAt instanceof Date ? dueAt : null;
  return t ? `${t.getMonth() + 1}월 ${t.getDate()}일 ${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}` : '';
};

/** 'YYYY-MM-DD'(날짜 입력) → 그날 23:59 (이 기기 시간). 비었거나 잘못되면 null */
export function dueFromInput(v) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || '');
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 23, 59, 0);
  return Number.isNaN(d.getTime()) ? null : d;
}
export function dueToInput(dueAt) {
  const t = dueAt?.toDate ? dueAt.toDate() : dueAt instanceof Date ? dueAt : null;
  return t ? `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}` : '';
}

const ms = (t) => (t?.toMillis ? t.toMillis() : t instanceof Date ? t.getTime() : null);

/**
 * 교사 현황표 행. reads/replies/devices는 sid로 찾는 객체.
 * state: '미열람' | '열람' | '제출' | '대리 제출'. 서식이 없으면 '미열람'·'열람'만.
 */
export function statusRows(notice, roster, reads = {}, replies = {}, devices = {}, guardians = null) {
  return targets(notice, roster).map((s) => {
    const rs = [].concat(reads[s.sid] || []);   // 보호자별 읽음 기록(예전 형식: 기록 하나)
    const rep = replies[s.sid];
    const readers = readersOf(rs, guardians?.[s.sid]);
    const first = rs.map((r) => ms(r.readAt)).filter((t) => t != null).sort((a, b) => a - b)[0];
    const state = rep ? (rep.by === 'teacher' ? '대리 제출' : '제출') : rs.length ? '열람' : '미열람';
    return {
      sid: s.sid, number: s.number,
      readAt: first ?? null, repliedAt: ms(rep?.updatedAt), signed: !!rep?.sign, by: rep?.by || '',
      devices: Number(devices[s.sid]?.n) || 0, state, reply: rep || null, readers,
      submitter: rep ? (rep.by === 'teacher' ? '선생님' : guardianName(rep.g, rep.rel)) : '',
    };
  }).sort((a, b) => a.number - b.number);
}

/** 보호자 이름: 관계(어머니·아버지·보호자)가 있으면 그것, 없으면 '보호자 1·2' */
export const guardianName = (g, rel) => rel || `보호자 ${Number(g) === 2 ? 2 : 1}`;

/** 읽음 기록을 학생별로 모으기(보호자 2명이면 기록도 2개) */
export function groupReads(list) {
  const out = {};
  for (const r of list) (out[r.sid] ||= []).push(r);
  return out;
}

/**
 * 한 학생의 보호자별 읽음: [{ g, name, at(ms|null) }].
 * known: 코드가 있는 보호자 [{ g, rel }](없으면 읽은 기록만). 코드를 폐기한 보호자의 기록도 남긴다.
 */
export function readersOf(rs, known) {
  const gOf = (x) => (Number(x?.g) === 2 ? 2 : 1);
  const list = (known || []).map((k) => ({ g: gOf(k), name: guardianName(k.g, k.rel), at: null }));
  for (const r of rs) {
    const hit = list.find((x) => x.g === gOf(r));
    if (hit) { hit.at = ms(r.readAt); if (r.rel && !known?.find((k) => gOf(k) === gOf(r))?.rel) hit.name = r.rel; } else list.push({ g: gOf(r), name: guardianName(r.g, r.rel), at: ms(r.readAt) });
  }
  return list.sort((a, b) => a.g - b.g);
}

/** parentSecrets·parentAccess 문서 ID({sid}, {sid}_2) → { sid: [{ g, rel }] } (만료된 것 제외) */
export function guardiansFrom(codes) {
  const out = {};
  for (const [sid, slots] of Object.entries(codes || {})) {
    for (const g of [1, 2]) if (slots[g] && !(slots[g].expiresAt && slots[g].expiresAt < new Date())) (out[sid] ||= []).push({ g, rel: slots[g].rel || '' });
  }
  return out;
}

export function summarize(rows, hasForm) {
  const total = rows.length;
  const read = rows.filter((r) => r.readAt != null || r.state === '제출' || r.state === '대리 제출').length;
  const submitted = rows.filter((r) => r.state === '제출' || r.state === '대리 제출').length;
  // 학부모(보호자) 단위: 코드가 있는 보호자 수, 그중 안 읽은 사람
  const parents = rows.reduce((n, r) => n + Math.max((r.readers || []).length, 1), 0);
  const parentUnread = rows.reduce((n, r) => n + ((r.readers || []).length ? r.readers.filter((x) => x.at == null).length : (r.readAt != null ? 0 : 1)), 0);
  return { total, read, unread: total - read, submitted: hasForm ? submitted : 0, missing: hasForm ? total - submitted : 0, noDevice: rows.filter((r) => !r.devices).length, parents, parentUnread };
}

const pad = (n) => String(n).padStart(2, '0');
const stamp = (t) => { if (t == null) return ''; const d = new Date(t); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`; };

/** 한 항목의 보이는 답: 동의 확인은 '동의', 나머지는 글 */
export function answerText(field, v) {
  if (v == null || v === '') return '';
  if (field.type === 'agree') return v === true || v === '동의' ? '동의' : '';
  if (Array.isArray(v)) return v.join(', ');
  return String(v);
}

/** 결과 CSV(core/backup.js의 toCsv에 넣을 2차원 배열). 서명은 '○'/'' 표시만(이미지는 화면에서 확인) */
export function resultRows(notice, rows) {
  const fields = notice.form?.fields || [];
  const head = ['번호', '알림 기기', '열람 시각', '상태', '제출 시각', '열람한 보호자', '제출한 보호자', ...(notice.form?.signature ? ['서명'] : []), ...fields.map((f) => f.label)];
  return [head, ...rows.map((r) => [
    r.number, r.devices, stamp(r.readAt), r.state, stamp(r.repliedAt),
    (r.readers || []).filter((x) => x.at != null).map((x) => x.name).join(', '), r.submitter || '',
    ...(notice.form?.signature ? [r.signed ? '○' : ''] : []),
    ...fields.map((f) => answerText(f, r.reply?.answers?.[f.id])),
  ])];
}

/** 학부모 제출 검사: 오류 글(없으면 ''). answers: {항목ID: 값}, sign: {pen,...} | null */
export function checkReply(form, answers, sign) {
  for (const f of form?.fields || []) {
    const v = answers?.[f.id];
    const empty = f.type === 'agree' ? v !== true : f.type === 'multi' ? !(Array.isArray(v) && v.length) : !String(v ?? '').trim();
    if (f.required && empty) return f.type === 'agree' ? `'${f.label}'에 동의 표시를 해 주세요.` : `'${f.label}' 항목을 적어 주세요.`;
    if (f.type === 'multi' && Array.isArray(v) && v.some((o) => !f.options.includes(o))) return `'${f.label}'의 보기가 바뀌었습니다. 화면을 새로고침해 주세요.`;
    if (f.type === 'choice' && v && !f.options.includes(v)) return `'${f.label}'의 보기가 바뀌었습니다. 화면을 새로고침해 주세요.`;
    if (typeof v === 'string' && v.length > LIMITS.answer) return `'${f.label}'은 ${LIMITS.answer}자까지입니다.`;
  }
  if (form?.signature && !sign?.pen) return '서명란에 서명해 주세요.';
  return '';
}

/** 저장할 답 정리: 이 서식에 있는 항목만, 글은 다듬기 */
export function cleanAnswers(form, answers) {
  const out = {};
  for (const f of form?.fields || []) {
    const v = answers?.[f.id];
    if (f.type === 'agree') { if (v === true) out[f.id] = true; } else if (f.type === 'multi') { const a = (Array.isArray(v) ? v : []).filter((o) => f.options.includes(o)); if (a.length) out[f.id] = f.options.filter((o) => a.includes(o)); } else if (String(v ?? '').trim()) out[f.id] = String(v).trim().slice(0, LIMITS.answer);
  }
  return out;
}

/** 학부모 목록의 한 줄 상태: 새 공지/읽음/제출 필요/제출함/마감 */
export function parentState(notice, read, reply, now = Date.now()) {
  if (notice.form) {
    if (reply) return '제출함';
    if (isClosed(notice, now)) return '마감';
    return '제출 필요';
  }
  return read ? '읽음' : '새 공지';
}

/**
 * 제출을 받은 뒤 서식을 바꿀 때 기존 답이 어긋나는 변경: 지운 항목, 종류가 바뀐 항목, 빠진 보기, 서명 끄기.
 * 돌려줌: 사람이 읽을 설명 목록(없으면 빈 목록)
 */
export function breakingFormChanges(oldForm, newForm) {
  if (!oldForm) return [];
  const out = [];
  const now = new Map((newForm?.fields || []).map((f) => [f.id, f]));
  for (const f of oldForm.fields || []) {
    const g = now.get(f.id);
    if (!g) { out.push(`'${f.label}' 항목 삭제`); continue; }
    if (g.type !== f.type) out.push(`'${f.label}' 종류 변경`);
    else if (HAS_OPTIONS(f.type)) {
      const gone = (f.options || []).filter((o) => !(g.options || []).includes(o));
      if (gone.length) out.push(`'${f.label}' 보기 ${gone.map((o) => `'${o}'`).join(', ')} 빠짐`);
    }
  }
  if (oldForm.signature && !newForm?.signature) out.push('서명 받기 끔');
  if (!newForm) out.push('제출 서식 없앰');
  return out;
}

/** 고르기 항목 집계(설문): [{ id, label, total(답한 사람), counts: [[보기, 수], …] }] */
export function tally(form, replies) {
  return (form?.fields || []).filter((f) => HAS_OPTIONS(f.type) || f.type === 'agree').map((f) => {
    const opts = f.type === 'agree' ? ['동의'] : f.options;
    const counts = new Map(opts.map((o) => [o, 0]));
    let total = 0;
    for (const r of replies) {
      const v = r?.answers?.[f.id];
      const picked = f.type === 'agree' ? (v === true ? ['동의'] : []) : Array.isArray(v) ? v : v ? [v] : [];
      if (picked.length) total += 1;
      for (const o of picked) if (counts.has(o)) counts.set(o, counts.get(o) + 1);
    }
    return { id: f.id, label: f.label, total, counts: [...counts] };
  });
}

/** 공지 복제: 내용·서식·대상만 가져오고 비공개·알림 기록 없음. 서식 항목 ID는 그대로(새 공지라 섞이지 않음) */
export function copyOf(n) {
  return {
    title: `${String(n.title || '').slice(0, LIMITS.title - 5)} (복사)`, body: n.body || '', audience: n.audience, sids: n.audience === 'some' ? [...(n.sids || [])] : [],
    files: [...(n.files || [])], published: false, dueAt: null, form: n.form ? structuredClone(n.form) : null,
  };
}

/** 다른 공지가 아직 쓰는 Drive 파일인지(복제한 공지끼리 파일을 함께 쓴다) */
export const fileInUse = (driveId, notices, exceptId) => notices.some((n) => n.id !== exceptId && (n.files || []).some((f) => f.driveId === driveId));

/** 공지 전체 백업 CSV 행: 공지마다 대상 학생 한 줄 */
export function allNoticeRows(notices, roster, readsAll, repliesAll) {
  const head = ['공지', '게시일', '번호', '상태', '열람 시각', '제출 시각', '열람한 보호자', '제출한 보호자', '서명', '답'];
  const out = [head];
  const d = (t) => { if (!t) return ''; const x = new Date(t); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`; };
  for (const n of notices) {
    const reads = groupReads(readsAll.filter((r) => r.nid === n.id));
    const replies = Object.fromEntries(repliesAll.filter((r) => r.nid === n.id).map((r) => [r.sid, r]));
    for (const r of statusRows(n, roster, reads, replies, {})) {
      const ans = (n.form?.fields || []).map((f) => `${f.label}: ${answerText(f, r.reply?.answers?.[f.id])}`).join(' / ');
      const sv = resultRows(n, [r])[1];
      out.push([n.title, d(n.createdAt?.toMillis?.()), r.number, r.state, sv[3], sv[5], sv[6], sv[7], r.signed ? '○' : '', n.form ? ans : '']);
    }
  }
  return out;
}

/** 설문·신청 틀(파일 없이 서식만 보내는 공지) */
export const TEMPLATES = {
  상담: { title: '학부모 상담 신청', fields: [
    { label: '상담 희망 여부', type: 'choice', options: ['신청', '신청 안 함'] },
    { label: '상담 방법', type: 'choice', options: ['방문', '전화', '온라인'], required: false },
    { label: '가능한 날짜·시간', type: 'text', required: false },
    { label: '상담하고 싶은 내용', type: 'text', required: false },
  ], signature: false },
  참가: { title: '참가 신청', fields: [
    { label: '참가 여부', type: 'choice', options: ['참가', '불참'] },
    { label: '건강상 유의할 점', type: 'text', required: false },
    { label: '안내 사항을 확인했습니다', type: 'agree' },
  ], signature: true },
  설문: { title: '설문', fields: [
    { label: '질문 1', type: 'choice', options: ['예', '아니오'] },
    { label: '해당하는 것을 모두 고르세요', type: 'multi', options: ['보기 1', '보기 2', '보기 3'], required: false },
    { label: '의견', type: 'text', required: false },
  ], signature: false },
};
/** 설문 틀의 연습용 글이 그대로 남은 항목 이름들. 학부모에게 공개하기 전에 묻는 데 쓴다 */
export const untouchedLabels = (form) => (form?.fields || [])
  .filter((f) => /^질문 \d+$/.test(String(f.label).trim()) || (f.options || []).some((o) => /^보기 \d+$/.test(String(o).trim())))
  .map((f) => f.label);
export const fromTemplate = (key) => {
  const t = TEMPLATES[key];
  return { title: t.title, form: cleanForm({ fields: t.fields.map((f) => ({ ...f, id: newFieldId(), required: f.required !== false })), signature: t.signature }) };
};

/**
 * 학부모 인원. access: parentAccess 문서들({ id, expiresAt }), id는 sid 또는 sid_보호자번호.
 * 만료·폐기되지 않은 코드 하나를 학부모 한 명으로 센다(재학 중인 학생만).
 */
export function parentCounts(roster, access = [], devices = [], now = Date.now()) {
  const active = new Set(roster.filter((s) => s.active !== false).map((s) => s.sid));
  const live = access.filter((a) => active.has(String(a.id).split('_')[0]) && ms(a.expiresAt) > now);
  const families = new Set(live.map((a) => String(a.id).split('_')[0]));
  return {
    students: active.size,
    parents: live.length,
    families: families.size,
    noCode: [...active].filter((sid) => !families.has(sid)).length,
    pushOn: devices.filter((d) => active.has(d.id) && Number(d.n) > 0).length,
  };
}
