// 인터넷이 끊기면 화면 아래에 알린다. Firestore는 끊긴 동안 저장을 기다리기만 하고 오류를 내지 않아, 알리지 않으면 저장된 줄 안다.
import { h } from './ui.js';

export function installNetBar() {
  const bar = h('div', { id: 'netbar', role: 'status', hidden: true });
  document.body.append(bar);
  let timer = null;
  const show = (text, ok = false) => { clearTimeout(timer); bar.textContent = text; bar.classList.toggle('ok', ok); bar.hidden = false; };
  const off = () => show('인터넷 연결이 끊겼습니다. 저장·제출이 아직 안 됐을 수 있으니 이 화면을 닫지 말고 연결을 확인해 주세요.');
  window.addEventListener('offline', off);
  window.addEventListener('online', () => { show('다시 연결되었습니다. 방금 저장한 내용이 맞는지 한 번 확인해 주세요.', true); timer = setTimeout(() => { bar.hidden = true; }, 6000); });
  if (!navigator.onLine) off();
}
