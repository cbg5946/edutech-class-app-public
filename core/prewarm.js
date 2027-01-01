// 첫 화면이 뜬 뒤, 놀고 있을 때 이 역할이 쓰는 탭의 화면 파일을 미리 받아 둔다.
// modulepreload는 파일만 받아 두고 실행하지 않는다(부작용 없음). 나중에 탭을 열면 import()가 받아 둔 것을 그대로 쓴다.
// 코드 파일은 no-cache라서 탭을 처음 누를 때 파일마다 서버 확인이 생기는데, 그 기다림을 미리 치러 두는 것이다.

// 경로는 이 파일(core/) 기준. 새 탭을 main.js에 더하면 여기에도 한 줄(없어도 동작은 같고 첫 진입만 느리다).
const TABS = {
  teacher: [
    './schedulepage.js', '../features/assessment/list.js', '../features/worksheet/list.js', '../features/notes/quick.js',
    '../features/diary/edit.js', '../features/attendance/day.js', '../features/survey/list.js', './notices.js',
    '../features/photos/view.js', '../features/budget/view.js', './linkstab.js', './settings.js', './meal.js',
    '../features/assessment/criteria.js', './launcher.js', './reportpage.js',
  ],
  student: ['../features/worksheet/list.js', '../features/diary/view.js', '../features/assessment/list.js', '../features/survey/answer.js', './linkstab.js', './classschedule.js', './meal.js', './prefs.js'],
  parent: ['./parent.js', './classschedule.js', './meal.js', './prefs.js', './noticeparent.js'],
};

const supported = () => document.createElement('link').relList?.supports?.('modulepreload');
const saving = () => { const c = navigator.connection; return !!c && (c.saveData || /(^|-)2g$/.test(c.effectiveType || '')); };

const seen = new Set();
const pre = (url) => {
  const l = document.createElement('link');
  l.rel = 'modulepreload';
  l.href = url;
  document.head.append(l);
};
// 브라우저는 modulepreload로 받은 파일이 불러오는 파일까지는 안 받아 줄 때가 있어, 파일 안의 정적 import를 따라가며 직접 받아 둔다.
async function warm(url) {
  if (seen.has(url)) return;
  seen.add(url);
  pre(url);
  let src = '';
  try { src = await (await fetch(url)).text(); } catch { return; }
  const deps = [...src.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'";]*?from\s*['"](\.[^'"]+)['"]|(?:^|\n)\s*import\s*['"](\.[^'"]+)['"]/g)].map((m) => new URL(m[1] || m[2], url).href);
  await Promise.all(deps.map((d) => warm(d)));   // 한 탭 안의 파일은 함께
}

/** 역할에 맞는 탭 파일을 한 번만 미리 받는다. 데이터 절약 중이거나 지원 안 하는 브라우저에서는 아무것도 안 한다. */
export async function prewarmTabs(role) {
  const list = TABS[role];
  if (!list || !supported() || saving()) return;
  const idle = window.requestIdleCallback || ((f) => setTimeout(f, 300));
  await new Promise((r) => idle(r, { timeout: 4000 }));
  for (const f of list) {   // 탭은 하나씩, 여유 있을 때
    await warm(new URL(f, import.meta.url).href).catch(() => {});
    await new Promise((r) => idle(r, { timeout: 2000 }));
  }
}
