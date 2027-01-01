// 옛 엑셀(.xls, BIFF8) 첫 시트를 2차원 배열로 읽는 작은 도구. 외부 라이브러리 없이 글·숫자 칸만 읽는다(서식·수식 계산은 하지 않고 저장된 값만).
// .xls는 "복합 문서(OLE2)" 안에 Workbook 흐름이 들어 있고, 그 안이 기록(record)의 연속이다.

const u16 = (d, o) => d[o] | (d[o + 1] << 8);
const u32 = (d, o) => (d[o] | (d[o + 1] << 8) | (d[o + 2] << 16) | (d[o + 3] << 24)) >>> 0;
const i32 = (d, o) => u32(d, o) | 0;
const f64 = (d, o) => new DataView(d.buffer, d.byteOffset + o, 8).getFloat64(0, true);
const END = 0xfffffffe;

/** 복합 문서에서 이름이 name인 흐름을 꺼낸다 */
export function readStream(u8, names) {
  if (u8.length < 512 || u32(u8, 0) !== 0xe011cfd0 || u32(u8, 4) !== 0xe11ab1a1) throw new Error('엑셀 파일이 아닙니다.');
  const ss = 1 << u16(u8, 30); const mss = 1 << u16(u8, 32);
  const sect = (n) => u8.subarray(512 + n * ss, 512 + (n + 1) * ss);
  const nsect = Math.floor((u8.length - 512) / ss);
  // FAT: 헤더의 DIFAT 109칸 + 이어지는 DIFAT 구역
  const difat = [];
  for (let i = 0; i < 109; i++) { const v = u32(u8, 76 + i * 4); if (v < 0xfffffffa) difat.push(v); }
  let dn = u32(u8, 68);
  for (let k = 0; k < u32(u8, 72) && dn < nsect; k++) { const s = sect(dn); for (let i = 0; i < ss / 4 - 1; i++) { const v = u32(s, i * 4); if (v < 0xfffffffa) difat.push(v); } dn = u32(s, ss - 4); }
  const fat = [];
  for (const d of difat) { if (d >= nsect) continue; const s = sect(d); for (let i = 0; i < ss / 4; i++) fat.push(u32(s, i * 4)); }
  const chain = (start, table, limit) => { const out = []; let n = start; while (n < 0xfffffffa && out.length <= limit) { out.push(n); n = table[n]; if (n === undefined) break; } return out; };
  const concat = (parts) => { const out = new Uint8Array(parts.reduce((s, p) => s + p.length, 0)); let o = 0; for (const p of parts) { out.set(p, o); o += p.length; } return out; };
  const readChain = (start) => concat(chain(start, fat, nsect).filter((n) => n < nsect).map(sect));
  const dir = readChain(u32(u8, 48));
  const entries = [];
  for (let o = 0; o + 128 <= dir.length; o += 128) {
    const len = Math.max(0, u16(dir, o + 64) - 2);
    let name = ''; for (let i = 0; i < len; i += 2) name += String.fromCharCode(u16(dir, o + i));
    entries.push({ name, type: dir[o + 66], start: u32(dir, o + 116), size: u32(dir, o + 120) });
  }
  const want = entries.find((e) => e.type === 2 && names.includes(e.name));
  if (!want) throw new Error('엑셀 파일에서 시트를 찾지 못했습니다.');
  const cutoff = u32(u8, 56);
  if (want.size >= cutoff) return readChain(want.start).subarray(0, want.size);
  const root = entries.find((e) => e.type === 5);
  const mini = readChain(root.start);
  const miniFat = []; const mf = readChain(u32(u8, 60));
  for (let i = 0; i + 4 <= mf.length; i += 4) miniFat.push(u32(mf, i));
  const parts = chain(want.start, miniFat, miniFat.length).map((n) => mini.subarray(n * mss, (n + 1) * mss));
  return concat(parts).subarray(0, want.size);
}

/** 기록 조각 목록 → 문자열 하나를 읽는 커서(CONTINUE에 걸쳐도 이어 읽는다) */
function cursor(pieces) {
  let p = 0; let o = 0;
  const left = () => { let n = pieces[p].length - o; for (let i = p + 1; i < pieces.length; i++) n += pieces[i].length; return n; };
  const nextPiece = () => { p++; o = 0; };
  const byte = () => { if (o >= pieces[p].length) nextPiece(); return pieces[p][o++]; };
  const u16c = () => byte() | (byte() << 8);
  const u32c = () => (u16c() | (u16c() << 16)) >>> 0;
  const skip = (n) => { while (n > 0) { if (o >= pieces[p].length) nextPiece(); const t = Math.min(n, pieces[p].length - o); o += t; n -= t; } };
  const chars = (n, wide) => {
    let s = '';
    while (n > 0) {
      if (o >= pieces[p].length) { nextPiece(); wide = (byte() & 1) === 1; continue; }   // 조각이 바뀌면 글자 폭 표시를 다시 읽는다
      if (wide) { if (pieces[p].length - o < 2) { o = pieces[p].length; continue; } s += String.fromCharCode(pieces[p][o] | (pieces[p][o + 1] << 8)); o += 2; } else { s += String.fromCharCode(pieces[p][o]); o += 1; }
      n--;
    }
    return s;
  };
  return { left, byte, u16c, u32c, skip, chars };
}

/** 글자 수·표시·글자 순서로 된 문자열(SST 한 칸) */
function xlString(c) {
  const n = c.u16c(); const flag = c.byte();
  const runs = flag & 8 ? c.u16c() : 0; const phon = flag & 4 ? c.u32c() : 0;
  const s = c.chars(n, !!(flag & 1));
  c.skip(runs * 4 + phon);
  return s;
}

const rk = (v) => {
  let n;
  if (v & 2) n = v >> 2; else { const b = new DataView(new ArrayBuffer(8)); b.setUint32(4, (v & 0xfffffffc) >>> 0, true); n = b.getFloat64(0, true); }
  return v & 1 ? n / 100 : n;
};

/** .xls 파일 내용 → 첫 시트 { name, rows } */
export function readXls(buf) {
  const u8 = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const wb = readStream(u8, ['Workbook', 'Book']);
  // 기록 목록
  const recs = [];
  for (let o = 0; o + 4 <= wb.length;) { const id = u16(wb, o); const len = u16(wb, o + 2); recs.push({ id, off: o + 4, data: wb.subarray(o + 4, o + 4 + len) }); o += 4 + len; }
  if (recs[0]?.id !== 0x809 || u16(recs[0].data, 0) !== 0x600) throw new Error('너무 오래된 엑셀 형식입니다. 엑셀에서 .xlsx로 다시 저장해 올려 주세요.');
  const sst = []; let sheet = null;
  for (let i = 0; i < recs.length; i++) {
    const r = recs[i];
    if (r.id === 0x2f) throw new Error('암호가 걸린 엑셀 파일은 읽을 수 없습니다. 암호를 풀고 다시 저장해 주세요.');
    if (r.id === 0x85 && !sheet && r.data[5] === 0) {
      const n = r.data[6]; const wide = r.data[7] & 1;
      let name = ''; for (let k = 0; k < n; k++) name += wide ? String.fromCharCode(u16(r.data, 8 + k * 2)) : String.fromCharCode(r.data[8 + k]);
      sheet = { offset: u32(r.data, 0), name };
    }
    if (r.id === 0xfc) {
      const pieces = [r.data.subarray(8)]; let j = i + 1;
      while (recs[j]?.id === 0x3c) { pieces.push(recs[j].data); j++; }
      const unique = u32(r.data, 4); const c = cursor(pieces);
      for (let k = 0; k < unique && c.left() >= 3; k++) sst.push(xlString(c));
    }
  }
  if (!sheet) throw new Error('엑셀 파일에서 시트를 찾지 못했습니다.');
  const cells = new Map(); let maxR = -1; let maxC = -1;
  const put = (r, c, v) => { cells.set(r * 65536 + c, v); if (r > maxR) maxR = r; if (c > maxC) maxC = c; };
  const start = recs.findIndex((r) => r.off - 4 === sheet.offset);
  let lastFormula = null;
  for (let i = start + 1; i < recs.length && recs[i].id !== 0x0a; i++) {
    const { id, data: d } = recs[i];
    if (id === 0xfd) put(u16(d, 0), u16(d, 2), sst[u32(d, 6)] ?? '');
    else if (id === 0x203) put(u16(d, 0), u16(d, 2), f64(d, 6));
    else if (id === 0x27e) put(u16(d, 0), u16(d, 2), rk(u32(d, 6)));
    else if (id === 0xbd) { const r = u16(d, 0); const c0 = u16(d, 2); const n = (d.length - 6) / 6; for (let k = 0; k < n; k++) put(r, c0 + k, rk(u32(d, 4 + k * 6 + 2))); }
    else if (id === 0x204) put(u16(d, 0), u16(d, 2), cursor([d.subarray(6)]).chars(u16(d, 6), (d[8] & 1) === 1) || '');
    else if (id === 0x06) {
      const r = u16(d, 0); const c = u16(d, 2);
      if (u16(d, 12) === 0xffff) { if (d[6] === 0) lastFormula = [r, c]; else if (d[6] === 1) put(r, c, d[8] ? 1 : 0); } else put(r, c, f64(d, 6));
    } else if (id === 0x207 && lastFormula) { put(lastFormula[0], lastFormula[1], xlString(cursor([d]))); lastFormula = null; }
  }
  const rows = Array.from({ length: maxR + 1 }, (_, r) => Array.from({ length: maxC + 1 }, (_, c) => cells.get(r * 65536 + c) ?? ''));
  return { name: sheet.name, rows };
}
