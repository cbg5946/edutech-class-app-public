// 전체 백업(JSON) 내려받기와 복원 호출. 서버(/api/backup, /api/restore)와 이야기한다. STAGE27.md.
import { buildBackup, chunkFile, sumPreview } from './backupmodel.js';

async function post(ctx, url, body) {
  const res = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${await ctx.user.getIdToken()}` }, body: JSON.stringify(body) });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw Object.assign(new Error(out.error || `서버 오류 (HTTP ${res.status})`), { quiet: true, status: res.status });
  return out;
}

/** 지금 자료를 전부 읽어 백업 파일(객체)로 만든다. onProgress(done, total, 이름) */
export async function makeFullBackup(ctx, { sensitive = false, onProgress = () => {} } = {}) {
  const { projectId, paths } = await post(ctx, '/api/backup', { op: 'plan', sensitive });
  const cols = {};
  let i = 0;
  for (const path of paths) {
    const docs = [];
    let after = '';
    for (;;) {
      const page = await post(ctx, '/api/backup', { op: 'page', path, after });
      docs.push(...page.docs);
      if (!page.next) break;
      after = page.next;
    }
    cols[path] = docs;
    onProgress(++i, paths.length, path);
  }
  let app = {};
  try { const s = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'settings', 'app')); app = pickApp(s.exists() ? s.data() : {}); } catch { /* 학급 정보는 없어도 된다 */ }
  return buildBackup({ projectId, app, sensitive, cols });
}
export const pickApp = (s) => ({ className: s.className ?? '', grade: s.grade ?? '', classNo: s.classNo ?? '', year: s.year ?? '' });

export const backupFileName = (date = new Date()) => {
  const p = (n) => String(n).padStart(2, '0');
  return `class-backup_${date.getFullYear()}${p(date.getMonth() + 1)}${p(date.getDate())}_${p(date.getHours())}${p(date.getMinutes())}.json`;
};
export function downloadJson(fileName, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'application/json' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 서버에 묶음별로 보내 비교하거나(dry) 쓴다. 한 묶음이 실패하면 거기서 멈추고 오류를 던진다(이미 쓴 것은 그대로, 같은 파일로 이어서 다시 하면 된다) */
export async function sendRestore(ctx, file, { mode, dry, onProgress = () => {} }) {
  const parts = chunkFile(file);
  const out = [];
  for (let i = 0; i < parts.length; i++) {
    out.push(await post(ctx, '/api/restore', { projectId: file.projectId, path: parts[i].path, docs: parts[i].docs, mode, dry }));
    onProgress(i + 1, parts.length);
  }
  return sumPreview(out);
}
