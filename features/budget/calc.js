// 수량 계산(화면·Firebase 없음). 잔액을 넘지 않으면서 남는 돈이 가장 적게, 수량은 고르게. STAGE24.md.
// items: [{ price, fixed? }]  fixed가 있으면 그 수량으로 고정하고 그 금액을 뺀 나머지만 계산한다.

export const MAX_WORK = 4e8;   // 계산량 상한(넘으면 알리고 멈춤)
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

/**
 * solve({ balance, items }) →
 *  { ok:true, qty:[…], spent, leftover }  또는
 *  { ok:false, reason:'input'|'short'|'big', message, short? }
 */
export function solve({ balance, items }) {
  if (!Number.isInteger(balance) || balance < 1) return { ok: false, reason: 'input', message: '잔액을 1원 이상의 숫자로 입력해 주세요.' };
  if (!items.length) return { ok: false, reason: 'input', message: '물품을 하나 이상 넣어 주세요.' };
  for (const it of items) {
    if (!Number.isInteger(it.price) || it.price < 1) return { ok: false, reason: 'input', message: '단가는 1원 이상의 숫자로 입력해 주세요.' };
    if (it.fixed != null && (!Number.isInteger(it.fixed) || it.fixed < 1)) return { ok: false, reason: 'input', message: '고정 수량은 1개 이상의 숫자로 입력해 주세요.' };
  }
  const free = items.map((it, i) => ({ ...it, i })).filter((it) => it.fixed == null);
  const fixedCost = items.reduce((s, it) => s + (it.fixed == null ? 0 : it.price * it.fixed), 0);
  const minCost = fixedCost + free.reduce((s, it) => s + it.price, 0);
  if (minCost > balance) return { ok: false, reason: 'short', short: minCost - balance, message: `모든 물품을 1개씩 담으려면 ${(minCost - balance).toLocaleString('ko-KR')}원이 부족합니다.` };

  const qty = items.map((it) => it.fixed ?? 1);
  if (free.length) {
    const room = balance - minCost;                       // 1개씩 담고도 남는 돈
    const base = (balance - fixedCost) / free.reduce((s, it) => s + it.price, 0);   // 기준값: 잔액 ÷ 단가 합계
    const g = free.reduce((a, it) => gcd(a, it.price), 0);
    const W = Math.floor(room / g);
    const w = free.map((it) => it.price / g);
    const work = w.reduce((s, x) => s + (W + 1) * (W / x + 1), 0);
    if (work > MAX_WORK) return { ok: false, reason: 'big', message: '금액이 너무 크고 단가가 너무 작아 계산할 수 없습니다. 물품 수를 줄이거나 단가를 올려 보세요.' };
    // dp[s] = 추가 금액 s(=s×g원)를 정확히 쓰는 조합의 (수량-기준값)² 합 최소. pick[i][s] = i번째 물품의 추가 개수
    const cost = (e) => (1 + e - base) ** 2;
    let dp = new Float64Array(W + 1).fill(Infinity); dp[0] = 0;
    const pick = [];
    for (let i = 0; i < free.length; i++) {
      const nx = new Float64Array(W + 1).fill(Infinity);
      const pk = new Int32Array(W + 1);
      for (let s = 0; s <= W; s++) {
        for (let e = 0; e * w[i] <= s; e++) {
          const prev = dp[s - e * w[i]];
          if (prev === Infinity) continue;
          const v = prev + cost(e);
          if (v < nx[s]) { nx[s] = v; pk[s] = e; }
        }
      }
      dp = nx; pick.push(pk);
    }
    let best = W;
    while (best > 0 && dp[best] === Infinity) best--;     // 쓸 수 있는 가장 큰 금액
    for (let i = free.length - 1, s = best; i >= 0; i--) { const e = pick[i][s]; qty[free[i].i] = 1 + e; s -= e * w[i]; }
  }
  const spent = items.reduce((s, it, i) => s + it.price * qty[i], 0);
  return { ok: true, qty, spent, leftover: balance - spent };
}
