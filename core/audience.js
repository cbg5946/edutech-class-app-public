// 학생·학부모 전용 주소(/class, class.html)로 열었는지. 이 주소에는 선생님 로그인이 없고, 선생님으로 로그인된 기기에서도 교사 화면을 열지 않는다.
// 화면을 나누는 것일 뿐 권한은 firestore.rules가 지킨다(교사 권한은 서버에 등록된 Google 계정에만 있다).
export const FAMILY = typeof document !== 'undefined' && document.querySelector('meta[name="app-audience"]')?.content === 'family';
/** 학생·학부모에게 나눠 줄 주소(카드·안내에 적는 글) */
export const FAMILY_PATH = '/class';
export const familyAddress = () => `${location.host}${FAMILY_PATH}`;
/** 이 주소에서 쓸 역할. 전용 주소에서는 학생·학부모만 그대로 두고 나머지는 권한 없음(null)으로 본다 */
export const roleFor = (role, family = FAMILY) => (family && !['student', 'parent'].includes(role) ? null : role || null);
