import { legal } from '../../src/rules.js';
import { botDecide, BOT_STYLES } from '../../src/bots.js';
import { seededRng } from '../../src/read_sim.js';
import { probBid, comfort, T, legalRaises } from './lib2.mjs';
const STYLES = ['careful', 'bluffer', 'smart', 'aggressor', 'skeptic'];

/** Выбор повышения по стратегии из безопасных; null — безопасных нет. */
function pickRaise(strategy, sit, hand, rng) {
  const raises = legalRaises(sit.bid, sit.n, sit.rules).map((r) => ({ ...r, pme: probBid(r.q, r.f, sit.n, hand, sit.wild) }));
  const safe = raises.filter((r) => r.pme >= T);
  if (!safe.length) return { safe: null, raises };
  let ch;
  const m = /^press(\d+)$/.exec(strategy);
  if (m) {                       // давление среди ставок с запасом: pme ≥ X
    const x = Number(m[1]) / 100; const pool = safe.filter((r) => r.pme >= x);
    if (pool.length) { for (const r of pool) r.c = comfort(sit, r); ch = pool.reduce((a, b) => (b.c < a.c ? b : a)); }
    else ch = safe.reduce((a, b) => (b.pme > a.pme ? b : a));
  }
  else if (/^near\d+$/.test(strategy)) {
    const x = Number(strategy.slice(4)) / 100;
    ch = safe.reduce((a, b) => (Math.abs(b.pme - x) < Math.abs(a.pme - x) ? b : a));
  }
  else if (/^rq\d+$/.test(strategy) && strategy !== 'rq80') {
    const x = Number(strategy.slice(2)) / 100; const pool = safe.filter((r) => r.pme >= x);
    ch = pool.length ? pool.reduce((a, b) => (b.q > a.q || (b.q === a.q && b.f > a.f) ? b : a)) : safe.reduce((a, b) => (b.pme > a.pme ? b : a));
  }
  else if (strategy === 'rq80' || strategy === 'r1_80' || strategy === 'rf80' || strategy === 'rlow80') {
    const pool = safe.filter((r) => r.pme >= 0.8);
    if (!pool.length) ch = safe.reduce((a, b) => (b.pme > a.pme ? b : a));
    else if (strategy === 'rq80') ch = pool.reduce((a, b) => (b.q > a.q || (b.q === a.q && b.f > a.f) ? b : a));
    else if (strategy === 'r1_80') { const o = pool.filter((r) => r.f === 1); const base = pool.reduce((a, b) => (b.q > a.q || (b.q === a.q && b.f > a.f) ? b : a)); ch = o.length ? o.reduce((a, b) => (b.q > a.q ? b : a)) : base; }
    else if (strategy === 'rf80') ch = pool.reduce((a, b) => (b.f > a.f || (b.f === a.f && b.q < a.q) ? b : a));
    else ch = pool.reduce((a, b) => (b.q < a.q || (b.q === a.q && b.f < a.f) ? b : a));
  }
  else if (strategy === 'press') { for (const r of safe) r.c = comfort(sit, r); ch = safe.reduce((a, b) => (b.c < a.c ? b : a)); }
  else if (strategy === 'strong') ch = safe.reduce((a, b) => (b.q > a.q || (b.q === a.q && b.f > a.f) ? b : a));
  else if (strategy === 'min') ch = safe.reduce((a, b) => (b.q < a.q || (b.q === a.q && b.f < a.f) ? b : a));
  else if (strategy === 'prob') ch = safe.reduce((a, b) => (b.pme > a.pme ? b : a));
  else if (strategy === 'ones') { const ones = safe.filter((r) => r.f === 1); ch = ones.length ? ones.reduce((a, b) => (b.q > a.q ? b : a)) : safe.reduce((a, b) => (b.q < a.q || (b.q === a.q && b.f < a.f) ? b : a)); }
  else ch = safe[Math.floor(rng() * safe.length)];   // random
  return { safe: ch, raises };
}

function focalMove(strategy, sit, hand, rng) {
  const { bid } = sit;
  if (bid && probBid(bid.q, bid.f, sit.n, hand, sit.wild) < T) return { type: 'dudo' };
  const { safe, raises } = pickRaise(strategy, sit, hand, rng);
  if (safe) return { type: 'raise', q: safe.q, f: safe.f };
  // безопасных нет: лучший из «не верю» и самого вероятного повышения
  const best = raises.reduce((a, b) => (!a || b.pme > a.pme ? b : a), null);
  const dudoS = bid ? 1 - probBid(bid.q, bid.f, sit.n, hand, sit.wild) : -1;
  if (bid && (!best || dudoS >= best.pme)) return { type: 'dudo' };
  return best ? { type: 'raise', q: best.q, f: best.f } : { type: 'dudo' };
}

export function playGame(seed, strategy, players = 4, startDice = 5) {
  const rng = seededRng(seed);
  const styles = Array.from({ length: players }, () => STYLES[Math.floor(rng() * STYLES.length)]);
  const dice = Array(players).fill(startDice);
  const rules = { wild: true };
  let starter = Math.floor(rng() * players), rounds = 0;
  while (dice.filter((d) => d > 0).length > 1 && rounds++ < 200) {
    const hands = dice.map((k) => Array.from({ length: k }, () => 1 + Math.floor(rng() * 6)));
    const total = dice.reduce((a, b) => a + b, 0);
    const nextAlive = (i) => { let j = (i + 1) % players; while (dice[j] === 0) j = (j + 1) % players; return j; };
    let cur = starter; while (dice[cur] === 0) cur = (cur + 1) % players;
    let bid = null, bidder = -1;
    for (let step = 0; step < 80; step++) {
      let move;
      if (cur === 0 && strategy !== 'bot') {
        const nx = nextAlive(0);
        move = focalMove(strategy, { n: total, wild: true, bid, rules, k: dice[nx] }, hands[0], rng);
        if (move.type === 'raise' && !legal(move.q, move.f, bid, rules)) move = { type: 'dudo' };
      } else {
        let d = null;
        try {
          d = botDecide({ hand: hands[cur], publicState: { totalDice: total }, bid: bid ? { q: bid.q, f: bid.f } : null, rules,
            style: BOT_STYLES[styles[cur]], opps: dice.map((k, i) => ({ k, i })).filter((o) => o.i !== cur && o.k > 0).map(({ k }) => ({ k, faces: [] })), canCalza: false, rng });
        } catch { d = null; }
        move = d && d.type === 'raise' && Number.isInteger(d.q) && d.q <= total && legal(d.q, d.f, bid, rules) ? d : (d && d.type === 'dudo' ? d : null);
        if (!move) { let m = null; for (let q = 1; q <= total && !m; q++) for (let f = 1; f <= 6; f++) if (legal(q, f, bid, rules)) { m = { type: 'raise', q, f }; break; } move = m || { type: 'dudo' }; }
        if (move.type === 'calza') move = { type: 'dudo' };
      }
      if (move.type === 'dudo' && !bid) { move = { type: 'raise', q: 1, f: 2 }; }
      if (move.type === 'dudo') {
        const actual = hands.flat().filter((d) => d === bid.f || (bid.f !== 1 && d === 1)).length;
        const loser = actual >= bid.q ? cur : bidder;
        dice[loser]--; starter = dice[loser] > 0 ? loser : nextAlive(loser); break;
      }
      bid = { q: move.q, f: move.f }; bidder = cur; cur = nextAlive(cur);
    }
  }
  const alive = dice.map((d, i) => (d > 0 ? i : -1)).filter((i) => i >= 0);
  return alive.length === 1 ? alive[0] === 0 : null;
}
