// HWP·HWPX → PDF (교사 브라우저 안에서만. 파일이 외부로 나가지 않는다)
// rhwp(MIT, WebAssembly)로 쪽마다 캔버스에 그리고 jsPDF로 쪽 이미지를 묶는다. 버전은 여기서만 고친다.
export const RHWP_VERSION = '0.9.2';
export const JSPDF_VERSION = '2.5.2';
const RHWP = `https://cdn.jsdelivr.net/npm/@rhwp/core@${RHWP_VERSION}`;
const JSPDF = `https://cdn.jsdelivr.net/npm/jspdf@${JSPDF_VERSION}/dist/jspdf.umd.min.js`;
// 문서 글꼴이 이 컴퓨터에 없을 때 대신 쓸 웹 글꼴
const FONTS = 'https://fonts.googleapis.com/css2?family=Noto+Sans+KR:wght@400;700&family=Noto+Serif+KR:wght@400;700&family=Nanum+Gothic:wght@400;700&family=Nanum+Myeongjo:wght@400;700&display=swap';
const FONT_NAMES = ['Noto Sans KR', 'Noto Serif KR', 'Nanum Gothic', 'Nanum Myeongjo'];
export const SCALE = 2.5;   // 약 240dpi
export const MAX_PAGES = 60;

let ready = null;

function loadScript(src) {
  return new Promise((ok, fail) => {
    const s = document.createElement('script');
    s.src = src; s.onload = ok;
    s.onerror = () => fail(Object.assign(new Error('변환 프로그램을 내려받지 못했습니다. 인터넷 연결을 확인하세요.'), { code: 'hwp/load' }));
    document.head.append(s);
  });
}

async function loadFonts() {
  if (!document.querySelector('link[data-hwp-fonts]')) {
    const link = Object.assign(document.createElement('link'), { rel: 'stylesheet', href: FONTS });
    link.dataset.hwpFonts = '1';
    document.head.append(link);
  }
  // 글꼴을 못 받아도 변환은 계속한다(컴퓨터 글꼴로 그림). 최대 8초 기다림
  const wait = Promise.all(FONT_NAMES.flatMap((f) => [`16px "${f}"`, `bold 16px "${f}"`].map((x) => document.fonts.load(x, '가나다').catch(() => {}))));
  await Promise.race([wait, new Promise((r) => setTimeout(r, 8000))]);
}

/** 처음 한 번: rhwp(약 30MB)·jsPDF·글꼴 내려받기 */
export function prepare() {
  ready ||= (async () => {
    let ctx2d = null;
    let last = '';
    globalThis.measureTextWidth = (font, text) => {
      if (!ctx2d) ctx2d = document.createElement('canvas').getContext('2d');
      if (font !== last) { ctx2d.font = font; last = font; }
      return ctx2d.measureText(text).width;
    };
    const [mod] = await Promise.all([import(/* @vite-ignore */ `${RHWP}/rhwp.js`), window.jspdf ? null : loadScript(JSPDF), loadFonts()]);
    await mod.default({ module_or_path: `${RHWP}/rhwp_bg.wasm` });
    return mod;
  })().catch((e) => { ready = null; throw e; });
  return ready;
}

/**
 * 변환. onProgress(쪽, 전체 쪽). 돌려줌: { blob(PDF), pages: [미리보기 dataURL], pageCount }
 */
export async function convert(file, { onProgress } = {}) {
  const mod = await prepare();
  let doc;
  try {
    doc = new mod.HwpDocument(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    throw Object.assign(new Error('한글 파일을 읽지 못했습니다. 암호가 걸렸거나 손상된 파일일 수 있습니다. 한글 프로그램에서 PDF로 저장해 올려 주세요.'), { code: 'hwp/parse', cause: e });
  }
  try {
    const n = doc.pageCount();
    if (!n) throw Object.assign(new Error('빈 문서입니다.'), { code: 'hwp/empty' });
    if (n > MAX_PAGES) throw Object.assign(new Error(`${MAX_PAGES}쪽이 넘는 문서는 한글 프로그램에서 PDF로 저장해 올려 주세요.`), { code: 'hwp/too-many' });
    let pdf = null;
    const pages = [];
    for (let i = 0; i < n; i++) {
      onProgress?.(i + 1, n);
      await new Promise((r) => setTimeout(r));   // 화면이 멈추지 않게
      const info = JSON.parse(doc.getPageInfo(i));
      const cv = document.createElement('canvas');
      doc.renderPageToCanvas(i, cv, SCALE);
      const w = (info.width * 25.4) / 96;
      const hgt = (info.height * 25.4) / 96;
      const o = w > hgt ? 'l' : 'p';
      if (!pdf) pdf = new window.jspdf.jsPDF({ orientation: o, unit: 'mm', format: [w, hgt], compress: true });
      else pdf.addPage([w, hgt], o);
      pdf.addImage(cv.toDataURL('image/jpeg', 0.85), 'JPEG', 0, 0, w, hgt);
      // 미리보기는 작게
      const th = document.createElement('canvas');
      th.width = 300; th.height = Math.round((300 * cv.height) / cv.width);
      th.getContext('2d').drawImage(cv, 0, 0, th.width, th.height);
      pages.push(th.toDataURL('image/jpeg', 0.8));
    }
    return { blob: pdf.output('blob'), pages, pageCount: n };
  } finally {
    doc.free?.();
  }
}

/** 정답지 분석용: 쪽마다 JPEG dataURL(가로 width px), 앞에서 maxPages쪽까지 */
export async function pageImages(file, { maxPages = 10, width = 1600, onProgress } = {}) {
  const mod = await prepare();
  let doc;
  try {
    doc = new mod.HwpDocument(new Uint8Array(await file.arrayBuffer()));
  } catch (e) {
    throw Object.assign(new Error('한글 파일을 읽지 못했습니다. 한글 프로그램에서 PDF로 저장해 올려 주세요.'), { code: 'hwp/parse', cause: e });
  }
  try {
    const n = Math.min(doc.pageCount(), maxPages);
    const out = [];
    for (let i = 0; i < n; i++) {
      onProgress?.(i + 1, n);
      await new Promise((r) => setTimeout(r));
      const info = JSON.parse(doc.getPageInfo(i));
      const cv = document.createElement('canvas');
      doc.renderPageToCanvas(i, cv, Math.max(0.5, width / info.width));
      out.push(cv.toDataURL('image/jpeg', 0.85));
    }
    return { pages: out, total: doc.pageCount() };
  } finally {
    doc.free?.();
  }
}
