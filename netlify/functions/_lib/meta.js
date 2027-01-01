// 링크 미리보기 계산(순수 함수). 서버 함수 link-preview와 tests/unit.test.mjs가 함께 쓴다.

/** 사설·내부 주소인지(서버가 학교·클라우드 내부망을 대신 열지 않도록 막는다) */
export function isPrivateIp(ip) {
  const s = String(ip).toLowerCase();
  if (s.includes(':')) {
    const v4 = s.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
    if (v4) return isPrivateIp(v4[1]);
    return s === '::' || s === '::1' || /^f[cd]/.test(s) || /^fe[89ab]/.test(s) || s.startsWith('ff');
  }
  const p = s.split('.').map(Number);
  if (p.length !== 4 || p.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return true;
  const [a, b] = p;
  return a === 0 || a === 10 || a === 127 || a >= 224
    || (a === 100 && b >= 64 && b <= 127)
    || (a === 169 && b === 254)
    || (a === 172 && b >= 16 && b <= 31)
    || (a === 192 && b === 168)
    || (a === 198 && (b === 18 || b === 19));
}

const decode = (s) => s
  .replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&#x27;/g, "'")
  .replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(Number(n)))
  .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)));

function metaContent(html, names) {
  for (const tag of html.match(/<meta\b[^>]*>/gi) || []) {
    const key = (tag.match(/\b(?:property|name)\s*=\s*["']([^"']+)["']/i) || [])[1]?.toLowerCase();
    if (!key || !names.includes(key)) continue;
    const val = (tag.match(/\bcontent\s*=\s*"([^"]*)"/i) || tag.match(/\bcontent\s*=\s*'([^']*)'/i) || [])[1];
    if (val && val.trim()) return decode(val.trim());
  }
  return '';
}

/** HTML에서 제목과 대표 이미지(og:image 등)를 찾는다. 이미지는 base 기준 절대 주소, http/https만. */
export function parseMeta(html, base) {
  const head = String(html).slice(0, 300_000);
  let title = metaContent(head, ['og:title', 'twitter:title']);
  if (!title) title = decode(((head.match(/<title[^>]*>([^<]*)<\/title>/i) || [])[1] || '').trim());
  let image = metaContent(head, ['og:image', 'og:image:secure_url', 'og:image:url', 'twitter:image', 'twitter:image:src']);
  if (image) {
    try {
      const u = new URL(image, base);
      image = u.protocol === 'https:' || u.protocol === 'http:' ? u.href : '';
    } catch { image = ''; }
  }
  return { title: title.replace(/\s+/g, ' ').slice(0, 60), image };
}
