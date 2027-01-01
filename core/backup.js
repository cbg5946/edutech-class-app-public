// CSV 내보내기. 엑셀에서 한글이 깨지지 않도록 UTF-8 BOM을 붙인다.

const BOM = '﻿';

const cell = (v) => {
  const s = v == null ? '' : String(v);
  // 엑셀이 수식으로 실행하지 않도록 =,+,-,@로 시작하면 앞에 '를 붙인다
  const safe = /^[=+\-@]/.test(s) ? `'${s}` : s;
  return /[",\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
};

/** rows: 2차원 배열(첫 줄은 머리글) → CSV 글 */
export function toCsv(rows, { bom = true } = {}) {
  return (bom ? BOM : '') + rows.map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
}

export function rosterRows(students) {
  return [['번호', '성별', '상태'], ...students.map((s) => [s.number, s.gender || '', s.active === false ? '비활성' : '활성'])];
}

/** 파일 이름은 영문·숫자만 쓴다(한글 이름은 일부 브라우저에서 "download"로 바뀌어 저장됨). 예: roster_20261209.csv */
export function csvFileName(kind, date = new Date()) {
  const ymd = `${date.getFullYear()}${String(date.getMonth() + 1).padStart(2, '0')}${String(date.getDate()).padStart(2, '0')}`;
  return `${String(kind).replace(/[^\w-]+/g, '_')}_${ymd}.csv`;
}

export function download(fileName, text) {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: fileName });
  document.body.append(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
