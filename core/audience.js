// 어느 주소로 열었는지: 선생님(기본 주소 /), 학생(/student), 학부모(/parent).
// 각 html의 <meta name="app-audience">가 정한다(없으면 선생님). 주소마다 로그인 창에는 그 신분의 로그인만 나오고,
// 다른 신분으로 로그인된 기기에서도 그 신분의 화면은 열리지 않는다(안내만 보임).
// 화면을 나누는 것일 뿐 권한은 firestore.rules가 지킨다(교사 권한은 서버에 등록된 Google 계정에만 있다).
const AUDIENCES = ['teacher', 'student', 'parent'];
const fromMeta = typeof document !== 'undefined' ? document.querySelector('meta[name="app-audience"]')?.content : '';
export const AUDIENCE = AUDIENCES.includes(fromMeta) ? fromMeta : 'teacher';
export const APP_PATH = { teacher: '/', student: '/student', parent: '/parent' };
export const APP_NAME = { teacher: '선생님', student: '학생', parent: '학부모' };
/** 주소 뒤에 붙는 이름(카드·안내에 적는 글) */
export const appAddress = (who) => `${location.host}${APP_PATH[who] === '/' ? '' : APP_PATH[who]}`;
/** 이 주소에서 쓸 역할. 그 주소의 신분만 그대로 두고 나머지는 권한 없음(null)으로 본다 */
export const roleFor = (role, aud = AUDIENCE) => (role && role === aud ? role : null);
/** 로그인된 신분의 앱 주소(다른 주소에서 열었을 때 안내·이동에 쓴다). 교사·없음은 null */
export const appPathFor = (role) => (role === 'student' || role === 'parent' ? APP_PATH[role] : role === 'teacher' ? '/' : null);
