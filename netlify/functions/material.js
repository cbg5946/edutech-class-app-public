// 학습지 자료 PDF 내려주기: GET /api/material?wid=...&id=<Drive 파일 ID>
// 학생 브라우저는 Drive 파일을 직접 받을 수 없어(CORS) 이 함수가 대신 받아 그대로 흘려 보낸다.
// 로그인한 사람만, 그 학습지(공개됨 또는 학부모 공개, 교사는 모두)에 실제로 붙은 파일 ID만 받는다. PDF가 아니면 거부.
// 응답은 브라우저가 1시간 보관하므로 같은 학생이 다시 열어도 함수를 또 부르지 않는다(Netlify 크레딧 절약).
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';

const ID_RE = /^[A-Za-z0-9_-]{4,80}$/;
const WID_RE = /^[A-Za-z0-9]{10,40}$/;
const MAX_BYTES = 30 * 1024 * 1024;

export default async (req) => {
  if (req.method !== 'GET') return json(405, { error: 'GET만 허용됩니다.' });
  try {
    const token = await verifyRequest(req);
    const url = new URL(req.url);
    const wid = url.searchParams.get('wid') || '';
    const id = url.searchParams.get('id') || '';
    if (!WID_RE.test(wid) || !ID_RE.test(id)) throw httpError(400, '요청 형식이 올바르지 않습니다.');
    const snap = await getFirestore(adminApp()).doc(`worksheets/${wid}`).get();
    const ws = snap.exists ? snap.data() : null;
    const allowed = ws && (token.role === 'teacher' || ws.published === true || (token.role === 'parent' && ws.parentVisible === true)) && (ws.files || []).some((f) => f.driveId === id);
    if (!allowed) throw httpError(404, '열 수 없는 자료입니다.');

    const base = process.env.MATERIAL_DRIVE_BASE || 'https://drive.google.com';
    const up = await fetch(`${base}/uc?export=download&id=${encodeURIComponent(id)}`, { redirect: 'follow', signal: AbortSignal.timeout(8000) });
    const len = Number(up.headers.get('content-length')) || 0;
    if (!up.ok || !up.body || len > MAX_BYTES) { up.body?.cancel().catch(() => {}); throw httpError(502, '자료를 가져오지 못했습니다.'); }
    // 앞 5글자가 %PDF-인지 보고(Drive가 경고 화면 HTML을 줄 수 있음) 나머지는 그대로 흘려 보낸다
    const reader = up.body.getReader();
    const first = await reader.read();
    const head = first.value ? Buffer.from(first.value.subarray(0, 5)).toString('latin1') : '';
    if (head !== '%PDF-') { reader.cancel().catch(() => {}); throw httpError(502, '자료가 PDF가 아닙니다.'); }
    const stream = new ReadableStream({
      start(c) { c.enqueue(first.value); },
      async pull(c) { const r = await reader.read(); if (r.done) c.close(); else c.enqueue(r.value); },
      cancel() { reader.cancel().catch(() => {}); },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': 'application/pdf', 'cache-control': 'private, max-age=3600' } });
  } catch (e) {
    if (!e.status && (e.name === 'TimeoutError' || e instanceof TypeError)) return json(502, { error: '자료를 가져오지 못했습니다.' });
    return errorResponse(e);
  }
};

export const config = { path: '/api/material' };
