// 전체 백업·복원의 서버 쪽 계산. 함수(backup.js·restore.js)와 시험이 함께 쓴다. STAGE27.md.
// Admin SDK로 읽고 쓰므로 보안 규칙이 막지 못한다. 그래서 "어느 컬렉션을 건드려도 되는가"를 core/backupmodel.js의 목록으로만 정한다.
import { FieldPath, Timestamp } from 'firebase-admin/firestore';
import { BACKUP_TOP, SENSITIVE_TOP, NESTED_TOP, pathAllowed, encodeValue, decodeValue, stableStr } from '../../../core/backupmodel.js';
import { httpError } from './http.js';

export const PAGE_COUNT = 400;
export const PAGE_CHARS = 2_500_000;   // 응답 한도(6MB)보다 한참 작게
const WRITE_BATCH = 400;

/** 하위 컬렉션까지 따라가며 경로를 모은다(키트·기능만) */
async function walk(colRef, out, depth = 0) {
  out.push(colRef.path);
  if (depth >= 3) return;
  for (const d of await colRef.listDocuments()) for (const c of await d.listCollections()) await walk(c, out, depth + 1);
}

/** 담을 컬렉션 경로 목록. sensitive가 true면 출결·누가기록·교우 조사도 */
export async function listPaths(db, { sensitive = false } = {}) {
  const tops = [...BACKUP_TOP, ...(sensitive ? SENSITIVE_TOP : [])];
  const out = [];
  for (const t of tops) {
    if (NESTED_TOP.includes(t)) await walk(db.collection(t), out);
    else out.push(t);
  }
  return out;
}

/** 한 컬렉션의 문서 한 쪽(문서 ID 순). after = 직전 쪽의 마지막 ID. next가 null이면 끝 */
export async function readPage(db, path, { after = '', maxCount = PAGE_COUNT, maxChars = PAGE_CHARS } = {}) {
  if (!pathAllowed(path, { sensitive: true })) throw httpError(400, '백업할 수 없는 항목입니다.');
  let q = db.collection(path).orderBy(FieldPath.documentId()).limit(maxCount);
  if (after) q = q.startAfter(after);
  const snap = await q.get();
  const docs = []; let size = 0; let last = '';
  for (const d of snap.docs) {
    const enc = encodeValue(d.data(), `${path}/${d.id}`);
    const n = JSON.stringify(enc).length;
    if (docs.length && size + n > maxChars) return { docs, next: last };
    docs.push([d.id, enc]); size += n; last = d.id;
  }
  return { docs, next: snap.size < maxCount ? null : last };
}

const makeTs = (s, n) => new Timestamp(s, n);

/** 한 묶음을 비교하고(dry) 쓴다. mode: 'fill' = 없는 문서만 새로 만든다 / 'overwrite' = 달라진 문서도 파일 내용으로 바꾼다 */
export async function applyChunk(db, path, docs, { mode = 'fill', dry = true } = {}) {
  if (!pathAllowed(path, { sensitive: true })) throw httpError(400, '복원할 수 없는 항목입니다.');
  if (!['fill', 'overwrite'].includes(mode)) throw httpError(400, '복원 방식이 잘못되었습니다.');
  if (!Array.isArray(docs) || docs.length > 500) throw httpError(400, '한 번에 보낼 수 있는 문서 수를 넘었습니다.');
  const refs = docs.map(([id]) => db.collection(path).doc(id));
  let decoded;
  try { decoded = docs.map(([, data]) => decodeValue(data, makeTs)); } catch (e) { throw httpError(400, e.message); }
  const snaps = refs.length ? await db.getAll(...refs) : [];
  const todo = []; let nNew = 0; let same = 0; let differ = 0;
  snaps.forEach((s, i) => {
    if (!s.exists) { nNew += 1; todo.push([refs[i], decoded[i], 'create']); return; }
    if (stableStr(encodeValue(s.data())) === stableStr(docs[i][1])) { same += 1; return; }
    differ += 1;
    if (mode === 'overwrite') todo.push([refs[i], decoded[i], 'set']);
  });
  let written = 0;
  if (!dry) {
    for (let i = 0; i < todo.length; i += WRITE_BATCH) {
      const batch = db.batch();
      for (const [ref, data, kind] of todo.slice(i, i + WRITE_BATCH)) {
        // 새 문서는 create로 써서, 그 사이에 같은 문서가 생겼다면 덮어쓰지 않고 멈춘다
        if (kind === 'create') batch.create(ref, data); else batch.set(ref, data);
      }
      try { await batch.commit(); } catch (e) {
        if (e.code === 6) throw httpError(409, '복원하는 사이에 같은 문서가 새로 생겼습니다. 미리보기부터 다시 하세요.');
        throw e;
      }
      written += Math.min(WRITE_BATCH, todo.length - i);
    }
  }
  return { path, new: nNew, same, differ, written };
}

/** 이 서버가 연결된 Firebase 프로젝트 ID(다른 프로젝트의 파일을 막는 데 쓴다) */
export function serverProjectId() {
  const sa = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (sa) { try { return JSON.parse(sa).project_id || ''; } catch { /* 아래로 */ } }
  return process.env.GCLOUD_PROJECT || 'demo-edutech';
}
