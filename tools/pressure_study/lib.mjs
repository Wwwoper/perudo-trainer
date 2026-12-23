import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { legal } from '../../src/rules.js';
import { botDecide, BOT_STYLES } from '../../src/bots.js';
import { seededRng } from '../../src/read_sim.js';
const sb = { self: {} }; vm.createContext(sb);
vm.runInContext(readFileSync(new URL('../../src/core.js', import.meta.url), 'utf8'), sb);
export const probBid = sb.self.Perudo.probBid;
export const T = 0.5;
const STYLES = ['careful', 'bluffer', 'smart', 'aggressor', 'skeptic'];
const fact = [1, 1, 2, 6, 24, 120];

/** Ситуация: я (место 0) должен ходить, ставка соперника уже есть. */
export function makeSituation(seed) {
  const rng = seededRng(seed);
  const n = 3 + Math.floor(rng() * 4);
  const wild = rng() >= 0.15;
  const dice = Array.from({ length: n }, () => 1 + Math.floor(rng() * 5));
  const hands = dice.map((k) => Array.from({ length: k }, () => 1 + Math.floor(rng() * 6)));
  const styles = dice.map(() => STYLES[Math.floor(rng() * STYLES.length)]);
  const total = dice.reduce((a, b) => a + b, 0);
  const rules = { wild };
  let cur = 1 + Math.floor(rng() * (n - 1)); // не я: первым ходит соперник
  let bid = null;
  for (let step = 0; step < 40; step++) {
    if (cur === 0 && bid) return { n: total, wild, hand: hands[0], dice, bid: { q: bid.q, f: bid.f }, k: dice[1], rules };
    let d = null;
    try {
      d = botDecide({ hand: hands[cur], publicState: { totalDice: total }, bid: bid ? { q: bid.q, f: bid.f } : null, rules,
        style: BOT_STYLES[styles[cur]], opps: dice.map((k, i) => ({ k, i })).filter((o) => o.i !== cur).map(({ k }) => ({ k, faces: [] })),
        canCalza: false, rng });
    } catch { d = null; }
    if (bid && d && (d.type === 'dudo' || d.type === 'calza')) return null;
    let next = null;
    if (d && d.type === 'raise' && Number.isInteger(d.q) && d.q <= total && legal(d.q, d.f, bid, rules)) next = { q: d.q, f: d.f };
    else { // минимальное повышение
      for (let q = 1; q <= total && !next; q++) for (let f = 1; f <= 6; f++) if (legal(q, f, bid, rules)) { next = { q, f }; break; }
    }
    if (!next) return null;
    bid = next; cur = (cur + 1) % n;
  }
  return null;
}

/** Все руки из k кубиков с весами (перебор по числу кубиков каждой цифры, веса — полиномиальные). */
const handCache = new Map();
export function oppHands(k) {
  if (handCache.has(k)) return handCache.get(k);
  const out = [];
  const rec = (face, left, counts) => {
    if (face === 6) { counts.push(left); const arr = []; counts.forEach((c, i) => { for (let j = 0; j < c; j++) arr.push(i + 1); });
      let w = fact[k]; counts.forEach((c) => { w /= fact[c]; }); out.push({ hand: arr, w: w / 6 ** k }); counts.pop(); return; }
    for (let c = 0; c <= left; c++) { counts.push(c); rec(face + 1, left - c, counts); counts.pop(); }
  };
  rec(1, k, []);
  handCache.set(k, out);
  return out;
}

export function legalRaises(bid, total, rules) {
  const r = [];
  for (let q = 1; q <= total; q++) for (let f = 1; f <= 6; f++) if (legal(q, f, bid, rules)) r.push({ q, f });
  return r;
}

/** Шанс, что у следующего соперника нет безопасного ответа на ставку R. */
export function pressure(sit, R) {
  const { n, wild, k, rules } = sit;
  let none = 0;
  const raises = legalRaises(R, n, rules);
  for (const { hand, w } of oppHands(k)) {
    if (probBid(R.q, R.f, n, hand, wild) < T) continue;          // «не верю» ему подходит
    let ok = false;
    for (const r of raises) if (probBid(r.q, r.f, n, hand, wild) >= T) { ok = true; break; }
    if (!ok) none += w;
  }
  return none;
}

/** Насколько удобно следующему сопернику: средний (по его рукам) лучший шанс из «не верю» и повышений. Меньше — тяжелее ему. */
export function comfort(sit, R) {
  const { n, wild, k, rules } = sit;
  const raises = legalRaises(R, n, rules);
  let s = 0;
  for (const { hand, w } of oppHands(k)) {
    let best = 1 - probBid(R.q, R.f, n, hand, wild);
    for (const r of raises) { const p = probBid(r.q, r.f, n, hand, wild); if (p > best) best = p; }
    s += w * best;
  }
  return s;
}
