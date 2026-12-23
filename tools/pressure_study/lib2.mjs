import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { legal } from '../../src/rules.js';
export { makeSituation, oppHands, legalRaises, comfort as comfortSlow, T } from './lib.mjs';
import { oppHands } from './lib.mjs';
const sb = { self: {} }; vm.createContext(sb);
vm.runInContext(readFileSync(new URL('../../src/core.js', import.meta.url), 'utf8'), sb);
const P = sb.self.Perudo;
const cache = new Map();
export function atLeast(need, unk, p) {
  const key = need * 1000 + unk * 10 + (p > 0.2 ? 1 : 0);
  let v = cache.get(key); if (v === undefined) { v = P.atLeast(need, unk, p); cache.set(key, v); } return v;
}
const own = (hand, f, wild) => { let c = 0; for (const d of hand) if (d === f || (wild && d === 1 && f !== 1)) c++; return c; };
const pf = (f, wild) => (f === 1 || !wild) ? 1 / 6 : 1 / 3;
export const probBid = (q, f, n, hand, wild) => atLeast(q - own(hand, f, wild), n - hand.length, pf(f, wild));
/** Минимальный допустимый q для каждой цифры над ставкой R (null — нет). */
export function minQs(R, n, rules) {
  const out = [];
  for (let f = 1; f <= 6; f++) { let m = null; for (let q = 1; q <= n; q++) if (legal(q, f, R, rules)) { m = q; break; } out.push(m); }
  return out;
}
/** Быстрое «удобство» соперника с k кубиками: среднее по его рукам лучшего из «не верю» и повышений. */
export function comfort(sit, R) {
  const { n, wild, k, rules } = sit;
  const mq = minQs(R, n, rules);
  let s = 0;
  for (const { hand, w } of oppHands(k)) {
    let best = 1 - probBid(R.q, R.f, n, hand, wild);
    for (let f = 1; f <= 6; f++) if (mq[f - 1] != null) { const p = probBid(mq[f - 1], f, n, hand, wild); if (p > best) best = p; }
    s += w * best;
  }
  return s;
}
