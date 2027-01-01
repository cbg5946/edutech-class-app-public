// 공지 첨부 파일 내려주기: GET /api/notice-file?nid=...&id=<Drive 파일 ID>
// 교사, 또는 그 공지를 볼 수 있는 학부모(코드가 아직 유효한 경우)만. 공지에 실제로 붙은 파일 ID만 받는다.
// PDF·PNG·JPEG만 내려준다(앞 몇 바이트로 확인). 응답은 브라우저가 1시간 보관해 같은 파일을 또 부르지 않는다.
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { parentStillValid, parentCanSee, gOf } from './_lib/notice.js';
import { accessId } from './_lib/parent.js';

const ID_RE = /^[A-Za-z0-9_-]{4,80}$/;
const NID_RE = /^[A-Za-z0-9]{10,40}$/;
const MAX_BYTES = 30 * 1024 * 1024;

/** 앞 바이트로 종류 판별: pdf·png·jpeg가 아니면 null */
export function sniff(b) {
  if (b.length >= 5 && b.subarray(0, 5).toString('latin1') === '%PDF-') return 'application/pdf';
  if (b.length >= 4 && b[0] === 0x89 && b.subarray(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  return null;
}

export default async (req) => {
  if (req.method !== 'GET') return json(405, { error: 'GET만 허용됩니다.' });
  try {
    const token = await verifyRequest(req);
    const url = new URL(req.url);
    const nid = url.searchParams.get('nid') || '';
    const id = url.searchParams.get('id') || '';
    if (!NID_RE.test(nid) || !ID_RE.test(id)) throw httpError(400, '요청 형식이 올바르지 않습니다.');
    const db = getFirestore(adminApp());
    const notice = (await db.doc(`notices/${nid}`).get()).data();
    let ok = !!notice && (notice.files || []).some((f) => f.driveId === id);
    if (ok && token.role !== 'teacher') {
      const access = token.role === 'parent' ? (await db.doc(`parentAccess/${accessId(token.sid, gOf(token))}`).get()).data() : null;
      ok = parentStillValid(token, access) && parentCanSee(notice, token.sid);
    }
    if (!ok) throw httpError(404, '열 수 없는 파일입니다.');

    const base = process.env.MATERIAL_DRIVE_BASE || 'https://drive.google.com';
    const up = await fetch(`${base}/uc?export=download&id=${encodeURIComponent(id)}`, { redirect: 'follow', signal: AbortSignal.timeout(8000) });
    const len = Number(up.headers.get('content-length')) || 0;
    if (!up.ok || !up.body || len > MAX_BYTES) { up.body?.cancel().catch(() => {}); throw httpError(502, '파일을 가져오지 못했습니다.'); }
    const reader = up.body.getReader();
    const first = await reader.read();
    const type = first.value ? sniff(Buffer.from(first.value.subarray(0, 8))) : null;
    if (!type) { reader.cancel().catch(() => {}); throw httpError(502, 'PDF·그림 파일이 아닙니다.'); }
    const stream = new ReadableStream({
      start(c) { c.enqueue(first.value); },
      async pull(c) { const r = await reader.read(); if (r.done) c.close(); else c.enqueue(r.value); },
      cancel() { reader.cancel().catch(() => {}); },
    });
    return new Response(stream, { status: 200, headers: { 'content-type': type, 'cache-control': 'private, max-age=3600', 'x-content-type-options': 'nosniff' } });
  } catch (e) {
    if (!e.status && (e.name === 'TimeoutError' || e instanceof TypeError)) return json(502, { error: '파일을 가져오지 못했습니다.' });
    return errorResponse(e);
  }
};

export const config = { path: '/api/notice-file' };
