// 교육과정 파일(HWP·HWPX·PDF)에서 쪽마다 글 조각(text, x, y)을 읽는다. 파일은 이 브라우저 안에서만 읽는다(서버로 보내지 않음).
// HWP·HWPX는 변환기(rhwp)가 쪽 배치를 알려 주는 기능으로, PDF는 pdf.js 글자층으로 읽는다. 스캔 PDF(글자층 없음)는 지원하지 않는다.
import { prepare } from './hwp2pdf.js';
import { loadPdfjs } from './pdfview.js';
import { mergeRuns } from './runjoin.js';

export const MAX_FILE_MB = 40;
export const MAX_PAGES = 400;
const tick = () => new Promise((r) => setTimeout(r));

export const fileKind = (name) => { const m = /\.(hwpx?|pdf)$/i.exec(String(name || '')); return m ? m[1].toLowerCase() : ''; };

/** pdf.js 글 조각 → { text, x, y } (y는 쪽 위에서부터) */
export function pdfRuns(items, height) {
  return items.filter((i) => typeof i.str === 'string' && i.str.trim()).map((i) => ({ text: i.str, x: i.transform[4], y: height - i.transform[5] }));
}

/** 돌려줌: [{ runs:[{text,x,y}] }] (쪽 순서). onProgress(쪽, 전체) */
export async function readPages(file, { onProgress } = {}) {
  const kind = fileKind(file.name);
  if (!kind) throw Object.assign(new Error('HWP·HWPX·PDF 파일만 읽을 수 있습니다.'), { code: 'cur/type' });
  if (file.size > MAX_FILE_MB * 1024 * 1024) throw Object.assign(new Error(`${MAX_FILE_MB}MB가 넘는 파일입니다. 학사일정이 있는 쪽만 따로 저장(PDF·hwp·hwpx)해 올려 주세요.`), { code: 'cur/big' });
  const buf = new Uint8Array(await file.arrayBuffer());
  const pages = [];
  if (kind === 'pdf') {
    const pdfjs = await loadPdfjs();
    const doc = await pdfjs.getDocument({ data: buf }).promise;
    try {
      const n = Math.min(doc.numPages, MAX_PAGES);
      for (let i = 1; i <= n; i++) {
        onProgress?.(i, n);
        const page = await doc.getPage(i);
        const vp = page.getViewport({ scale: 1 });
        pages.push({ runs: pdfRuns((await page.getTextContent()).items, vp.height) });
        if (i % 10 === 0) await tick();
      }
    } finally { doc.destroy?.(); }
    if (pages.reduce((s, p) => s + p.runs.length, 0) < 20) throw Object.assign(new Error('글자가 들어 있지 않은 스캔 PDF입니다. 한글 프로그램에서 PDF로 저장한 파일(글자가 선택되는 PDF)이나 HWPX를 올려 주세요.'), { code: 'cur/scan' });
    return pages;
  }
  const mod = await prepare();
  let doc;
  try { doc = new mod.HwpDocument(buf); } catch (e) {
    throw Object.assign(new Error('한글 파일을 읽지 못했습니다. 암호가 걸렸거나 손상된 파일일 수 있습니다. HWPX나 PDF로 저장해서 올려 주세요.'), { code: 'cur/parse', cause: e });
  }
  try {
    const n = Math.min(doc.pageCount(), MAX_PAGES);
    for (let i = 0; i < n; i++) {
      onProgress?.(i + 1, n);
      const layout = JSON.parse(doc.getPageTextLayout(i));
      pages.push({ runs: mergeRuns((layout.runs || []).map((r) => ({ text: String(r.text), x: r.x, y: r.y, cs: r.charStart, k: [r.secIdx, r.parentParaIdx, r.controlIdx, r.cellIdx, r.cellParaIdx, r.paraIdx].join('.') }))).filter((r) => r.text.trim()) });
      if (i % 10 === 9) await tick();
    }
  } finally { doc.free?.(); }
  if (!pages.length) throw Object.assign(new Error('빈 문서입니다.'), { code: 'cur/empty' });
  return pages;
}
