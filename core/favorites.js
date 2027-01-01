// 키트 즐겨찾기: 순서 계산(순수 함수), 저장(userPrefs/{교사 uid} + localStorage 사본), 끌어서 배치.

export const MAX_FAVORITES = 24;

/** list에서 from 위치 항목을 to 위치로 옮긴 새 배열 */
export function move(list, from, to) {
  const out = [...list];
  if (from < 0 || from >= out.length) return out;
  const t = Math.max(0, Math.min(out.length - 1, to));
  const [item] = out.splice(from, 1);
  out.splice(t, 0, item);
  return out;
}

/** 있으면 빼고 없으면 끝에 더한다. 상한을 넘으면 { list, full: true } */
export function toggle(list, id, max = MAX_FAVORITES) {
  if (list.includes(id)) return { list: list.filter((x) => x !== id), full: false };
  if (list.length >= max) return { list: [...list], full: true };
  return { list: [...list, id], full: false };
}

/** 저장된 목록에서 지금 없는 키트는 화면에만 건너뛴다(데이터는 그대로). 중복도 한 번만. */
export function visible(list, knownIds) {
  const known = new Set(knownIds);
  return [...new Set(list)].filter((id) => known.has(id));
}

// ----- 저장 -----
const localKey = (uid) => `kitFavorites:${uid}`;

export function readLocal(uid) {
  try { return JSON.parse(localStorage.getItem(localKey(uid)) || '[]'); } catch { return []; }
}

/** localStorage 사본을 먼저 돌려주고(onUpdate 즉시 호출), Firestore 값이 오면 다시 onUpdate. */
export async function loadFavorites(ctx, onUpdate) {
  const uid = ctx.user.uid;
  onUpdate(readLocal(uid));
  const snap = await ctx.F.getDoc(ctx.F.doc(ctx.db, 'userPrefs', uid));
  const list = Array.isArray(snap.data()?.favorites) ? snap.data().favorites : [];
  localStorage.setItem(localKey(uid), JSON.stringify(list));
  onUpdate(list);
  return list;
}

export async function saveFavorites(ctx, list) {
  const uid = ctx.user.uid;
  const clean = [...new Set(list)].slice(0, MAX_FAVORITES);
  localStorage.setItem(localKey(uid), JSON.stringify(clean));
  await ctx.F.setDoc(ctx.F.doc(ctx.db, 'userPrefs', uid), { favorites: clean, updatedAt: ctx.F.serverTimestamp() }, { merge: true });
  return clean;
}

// ----- 끌어서 배치 (Pointer Events: 마우스·터치·펜 공통) -----
/**
 * container 안의 [data-id] 항목을 끌어서 순서를 바꾼다. 놓을 때 onChange(새 id 순서).
 * 마우스·펜은 바로 끌리고, 터치는 길게 눌러야(LONG_PRESS_MS) 그 항목만 떠올라 끌린다. 길게 누르기 전의 짧은 터치·쓸어 넘기기는 평소처럼 스크롤된다.
 * handle(선택자)을 주면 그 손잡이를 잡았을 때만 끌린다(입력칸이 있는 항목용). 돌려주는 함수를 부르면 해제된다.
 */
export const LONG_PRESS_MS = 350;
export function enableDrag(container, onChange, handle = null) {
  let dragEl = null;
  let active = false;   // 끌기 시작됨(터치는 길게 누른 뒤)
  let timer = null;
  let startX = 0;
  let startY = 0;
  let moved = false;

  const down = (e) => {
    const item = e.target.closest('[data-id]');
    if (!item || e.target.closest('button') || e.button > 0) return;
    if (handle && !e.target.closest(handle)) return;
    dragEl = item;
    startX = e.clientX;
    startY = e.clientY;
    moved = false;
    if (e.pointerType !== 'touch' || handle) { active = true; item.setPointerCapture(e.pointerId); return; }
    active = false;
    const pid = e.pointerId;
    timer = setTimeout(() => {
      if (!dragEl) return;
      active = true;
      dragEl.classList.add('lifted');
      try { dragEl.setPointerCapture(pid); } catch { /* 이미 끝난 터치 */ }
      navigator.vibrate?.(15);
    }, LONG_PRESS_MS);
  };
  const moveH = (e) => {
    if (!dragEl) return;
    if (!active) {   // 길게 누르기 전에 움직이면 스크롤로 보고 취소
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 8) { clearTimeout(timer); dragEl = null; }
      return;
    }
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    if (!moved && Math.hypot(dx, dy) < 6) return;
    moved = true;
    dragEl.classList.add('dragging');
    dragEl.style.transform = `translate(${dx}px, ${dy}px)`;
    // 끌고 있는 항목 아래에 있는 다른 항목 찾기
    dragEl.style.pointerEvents = 'none';
    const under = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-id]');
    dragEl.style.pointerEvents = '';
    if (under && under !== dragEl && under.parentElement === container) {
      const items = [...container.querySelectorAll(':scope > [data-id]')];
      const before = items.indexOf(under) < items.indexOf(dragEl);
      const oldRect = dragEl.getBoundingClientRect();
      // 끌고 있는 항목은 그대로 두고 상대 항목을 옮긴다(끌던 항목을 옮기면 포인터 캡처가 풀린다)
      container.insertBefore(under, before ? dragEl.nextSibling : dragEl);
      // 자리를 옮긴 만큼 시작점을 보정해 손가락 아래에 계속 붙어 있게 한다
      const newRect = dragEl.getBoundingClientRect();
      startX += newRect.left - oldRect.left;
      startY += newRect.top - oldRect.top;
      dragEl.style.transform = `translate(${e.clientX - startX}px, ${e.clientY - startY}px)`;
    }
  };
  const up = () => {
    clearTimeout(timer);
    if (!dragEl) return;
    active = false;
    dragEl.classList.remove('dragging', 'lifted');
    dragEl.style.transform = '';
    const wasMoved = moved;
    dragEl = null;
    if (wasMoved) onChange([...container.querySelectorAll(':scope > [data-id]')].map((x) => x.dataset.id));
  };

  // 끌고 있는 동안에는 화면이 같이 스크롤되지 않게, 길게 누를 때 메뉴·글자 선택이 뜨지 않게 막는다
  const noScroll = (e) => { if (active) e.preventDefault(); };
  const noMenu = (e) => { if (e.target.closest('[data-id]')) e.preventDefault(); };
  container.addEventListener('touchmove', noScroll, { passive: false });
  container.addEventListener('contextmenu', noMenu);
  container.addEventListener('pointerdown', down);
  container.addEventListener('pointermove', moveH);
  container.addEventListener('pointerup', up);
  container.addEventListener('pointercancel', up);
  return () => {
    clearTimeout(timer);
    container.removeEventListener('touchmove', noScroll);
    container.removeEventListener('contextmenu', noMenu);
    container.removeEventListener('pointerdown', down);
    container.removeEventListener('pointermove', moveH);
    container.removeEventListener('pointerup', up);
    container.removeEventListener('pointercancel', up);
  };
}
