// 가정통신문 파일에서 학부모 제출란을 찾아 서식 초안을 만든다(Gemini). 교사 화면 전용. STAGE8.md.
// 제출란은 보통 마지막 쪽에 있으므로 끝 쪽부터 최대 3쪽을 한 쪽씩 보내고, 찾으면 멈춘다(월 AI 사용 한도 절약).
import { filePages } from './answerkey.js';
import { callAiGrade } from './aigrade.js';

export const MAX_SCAN_PAGES = 3;

/** 끝 쪽부터 읽을 쪽 번호(0부터) 목록 */
export const scanOrder = (n) => Array.from({ length: Math.min(n, MAX_SCAN_PAGES) }, (_, i) => n - 1 - i);

/** file: File(PDF·그림). 돌려줌: { form: {found,title,signature,deadline,fields}, pages(읽은 쪽 수) } */
export async function scanForm(ctx, file, { onStep } = {}) {
  onStep?.('쪽을 그림으로 바꾸는 중…');
  const { pages } = await filePages(file);
  let last = null;
  let tried = 0;
  for (const i of scanOrder(pages.length)) {
    onStep?.(`${i + 1}쪽에서 제출란을 찾는 중…`);
    tried += 1;
    const out = await callAiGrade(ctx, { task: 'form', page: pages[i].split(',')[1], mime: 'image/jpeg' });
    last = out.form;
    if (out.form?.found) return { form: out.form, pages: tried };
  }
  return { form: last || { found: false, title: '', signature: false, deadline: '', fields: [] }, pages: tried };
}
