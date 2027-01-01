// 백업 파일로 복원 (교사만). STAGE27.md.
// { path, docs:[[id, 자료], …], mode:'fill'|'overwrite', dry, projectId } 한 묶음씩 받는다.
// dry:true면 쓰지 않고 새것·같은것·달라진것 개수만 돌려준다(미리보기). 다른 프로젝트의 파일은 거절한다.
// 학생 비밀번호·학부모 코드·동의 기록·접속 설정은 목록에 없어 건드리지 않는다.
import { getFirestore } from 'firebase-admin/firestore';
import { adminApp, verifyRequest, json, errorResponse, httpError } from './_lib/verify.js';
import { applyChunk, serverProjectId } from './_lib/backup.js';

export default async (req) => {
  if (req.method !== 'POST') return json(405, { error: 'POST만 허용됩니다.' });
  try {
    await verifyRequest(req, { role: 'teacher' });
    let body;
    try { body = await req.json(); } catch { throw httpError(400, '요청 형식이 잘못되었습니다.'); }
    if (body?.projectId !== serverProjectId()) throw httpError(400, '다른 학급(다른 Firebase 프로젝트)에서 만든 백업 파일입니다. 복원하지 않습니다.');
    if (typeof body.path !== 'string') throw httpError(400, '경로가 필요합니다.');
    const db = getFirestore(adminApp());
    return json(200, await applyChunk(db, body.path, body.docs, { mode: body.mode, dry: body.dry !== false }));
  } catch (e) {
    return errorResponse(e);
  }
};

export const config = { path: '/api/restore' };
