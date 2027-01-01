// 엑셀(.xlsx) 첫 시트를 2차원 배열로 읽는 작은 도구. 외부 라이브러리 없이 브라우저의 DecompressionStream만 쓴다.
// .xlsx는 zip 안의 XML 묶음이다. 수식은 계산된 값(<v>)만 읽는다. 예전 .xls는 읽지 못한다.

const td = new TextDecoder('utf-8');

/** zip 파일 → { 이름: Uint8Array } (압축 안 함·deflate만 지원) */
export async function unzip(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 22 - 65535); i--) {
    if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('엑셀(.xlsx) 파일이 아닙니다.');
  const count = dv.getUint16(eocd + 10, true);
  let p = dv.getUint32(eocd + 16, true);
  const out = {};
  for (let n = 0; n < count; n++) {
    if (dv.getUint32(p, true) !== 0x02014b50) throw new Error('엑셀 파일이 깨졌습니다.');
    const method = dv.getUint16(p + 10, true);
    const csize = dv.getUint32(p + 20, true);
    const nameLen = dv.getUint16(p + 28, true);
    const extraLen = dv.getUint16(p + 30, true);
    const commentLen = dv.getUint16(p + 32, true);
    const local = dv.getUint32(p + 42, true);
    const name = td.decode(u8.subarray(p + 46, p + 46 + nameLen));
    p += 46 + nameLen + extraLen + commentLen;
    if (!/^xl\/(workbook\.xml|_rels\/workbook\.xml\.rels|sharedStrings\.xml|worksheets\/[^/]+\.xml)$/.test(name)) continue;   // 필요한 것만 푼다
    const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
    const raw = u8.subarray(start, start + csize);
    if (method === 0) out[name] = raw;
    else if (method === 8) out[name] = new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).arrayBuffer());
    else throw new Error('지원하지 않는 압축 방식입니다.');
  }
  return out;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
export const unxml = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (_, e) => {
  if (e[0] === '#') return String.fromCodePoint(e[1].toLowerCase() === 'x' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10));
  return ENT[e.toLowerCase()];
});

/** <si>…</si> 목록 → 글 배열(글자 조각 <t>를 이어 붙이고 발음 표시 <rPh>는 뺀다) */
export function parseSharedStrings(xml) {
  const out = [];
  for (const m of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)) {
    const body = (m[1] || '').replace(/<rPh\b[\s\S]*?<\/rPh>/g, '');
    out.push([...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unxml(t[1])).join(''));
  }
  return out;
}

/** 'AB12' → 열 번호(0부터) */
export const colIndex = (ref) => [...ref.replace(/[^A-Z]/gi, '').toUpperCase()].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;

/** 시트 XML → 2차원 배열(빈 칸은 ''). 숫자는 number, 나머지는 글 */
export function parseSheet(xml, shared = []) {
  const rows = [];
  for (const rm of xml.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
    const rn = /\br="(\d+)"/.exec(rm[1]);
    const r = rn ? Number(rn[1]) - 1 : rows.length;
    const row = rows[r] || (rows[r] = []);
    let next = 0;
    for (const cm of (rm[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
      const ref = /\br="([A-Z]+\d+)"/.exec(cm[1]);
      const c = ref ? colIndex(ref[1]) : next;
      next = c + 1;
      const type = /\bt="(\w+)"/.exec(cm[1])?.[1] || 'n';
      const body = cm[2] || '';
      const v = /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1];
      let val = '';
      if (type === 's') val = v == null ? '' : (shared[Number(v)] ?? '');
      else if (type === 'inlineStr') val = [...body.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/g)].map((t) => unxml(t[1])).join('');
      else if (type === 'str' || type === 'e') val = v == null ? '' : unxml(v);
      else if (type === 'b') val = v === '1' ? 1 : 0;
      else if (v != null && v !== '') { const n = Number(v); val = Number.isFinite(n) ? n : unxml(v); }
      row[c] = val;
    }
  }
  const width = Math.max(0, ...rows.map((r) => (r ? r.length : 0)));
  return Array.from({ length: rows.length }, (_, i) => Array.from({ length: width }, (_, c) => rows[i]?.[c] ?? ''));
}

/** .xlsx 파일 내용 → 첫 시트 { name, rows } */
export async function readXlsx(buf) {
  const files = await unzip(buf);
  const text = (n) => (files[n] ? td.decode(files[n]) : '');
  const wb = text('xl/workbook.xml');
  const first = /<sheet\b[^>]*>/.exec(wb)?.[0] || '';
  const rid = /\br:id="([^"]+)"/.exec(first)?.[1];
  const rels = text('xl/_rels/workbook.xml.rels');
  let target = '';
  for (const m of rels.matchAll(/<Relationship\b[^>]*>/g)) if (rid && new RegExp(`\\bId="${rid}"`).test(m[0])) target = /\bTarget="([^"]+)"/.exec(m[0])?.[1] || '';
  let path = target ? (target.startsWith('/') ? target.slice(1) : `xl/${target}`) : '';
  if (!files[path]) path = Object.keys(files).filter((k) => k.startsWith('xl/worksheets/')).sort()[0] || '';
  if (!path) throw new Error('엑셀 파일에서 시트를 찾지 못했습니다.');
  return { name: unxml(/\bname="([^"]*)"/.exec(first)?.[1] || ''), rows: parseSheet(td.decode(files[path]), parseSharedStrings(text('xl/sharedStrings.xml'))) };
}
