// 일정 탭(#/schedule): 월 달력 전체 기능(일정 추가·고치기·가져오기)
import { h, setTitle } from './ui.js';
import { scheduleSection } from './schedule.js';

export function schedulePage(el, _p, ctx) {
  setTitle('일정');
  const sec = scheduleSection(ctx);
  el.append(sec.el);
  return () => sec.stop();
}
