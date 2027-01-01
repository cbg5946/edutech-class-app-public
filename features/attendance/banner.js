// 교사 홈의 작은 출결 표시: "오늘 출결: 특이사항 N명". 확정·경고 없이 숫자만. 수업 없는 날·학기 설정이 없으면 숨긴다.
import { h } from '../../core/ui.js';
import { ymd } from '../../core/schedule.js';
import { getSettings, watchRecords, watchDays, watchClosed } from './data.js';
import { makeCalendar } from './model.js';

export function attendanceBanner(ctx) {
  const slot = h('div', { id: 'att-banner' });
  const today = ymd(new Date());
  let offs = []; let gone = false;
  let records = []; let days = []; let closed = []; let ready = 0; let settings = null;
  const draw = () => {
    if (ready < 3 || !settings) return;
    const cal = makeCalendar({ terms: settings.terms, closed, extra: days.some((d) => d.id === today && d.extra) ? [today] : [] });
    if (!cal.configured || !cal.isSchoolDay(today)) return slot.replaceChildren();
    const n = records.length;
    slot.replaceChildren(h('a', { class: 'survey-banner att-banner', href: '#/attendance', id: 'att-banner-link' }, `오늘 출결: 특이사항 ${n}명 (나머지는 자동 출석)`));
  };
  getSettings(ctx).then((s) => {
    if (gone) return;
    settings = s;
    offs = [
      watchRecords(ctx, today, today, (r) => { records = r; ready |= 1; draw(); }),
      watchDays(ctx, today, today, (d) => { days = d; ready |= 2; draw(); }),
      watchClosed(ctx, today, today, (c) => { closed = c; ready |= 4; draw(); }),
    ];
  }).catch(() => {});
  return { el: slot, off: () => { gone = true; offs.forEach((o) => o()); } };
}
