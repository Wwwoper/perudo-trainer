import { makeSituation, legalRaises, comfort, probBid, T } from './lib2.mjs';
const POOL = 0.8; let sits = 0, usable = 0;
const argmin = { ones: 0, six: 0, maxQ: 0, minQ: 0, maxP: 0, n: 0 };
const H = { random: [0, 0], maxQ: [0, 0], ones: [0, 0], highFace: [0, 0], minQ: [0, 0], maxP: [0, 0] };
for (let seed = 1; sits < 1500 && seed < 12000; seed++) {
  const s = makeSituation(seed); if (!s) continue; sits++;
  const pool = legalRaises(s.bid, s.n, s.rules).map((r) => ({ ...r, pme: probBid(r.q, r.f, s.n, s.hand, s.wild) })).filter((r) => r.pme >= POOL);
  if (pool.length < 2) continue; usable++;
  for (const r of pool) r.c = comfort(s, r);
  const min = pool.reduce((a, b) => (b.c < a.c ? b : a)); const maxQ = Math.max(...pool.map((r) => r.q)); const minQ = Math.min(...pool.map((r) => r.q));
  argmin.n++; if (min.f === 1) argmin.ones++; if (min.f === 6) argmin.six++; if (min.q === maxQ) argmin.maxQ++; if (min.q === minQ) argmin.minQ++; if (min.pme === Math.max(...pool.map((r) => r.pme))) argmin.maxP++;
  const rec = (k, ch) => { H[k][0] += ch.c - min.c; if (ch.c - min.c <= 0.02) H[k][1]++; };
  rec('random', { c: pool.reduce((a, r) => a + r.c, 0) / pool.length });
  rec('maxQ', pool.reduce((a, b) => (b.q > a.q || (b.q === a.q && b.f > a.f) ? b : a)));
  const o = pool.filter((r) => r.f === 1); rec('ones', o.length ? o.reduce((a, b) => (b.q > a.q ? b : a)) : pool.reduce((a, b) => (b.q > a.q || (b.q === a.q && b.f > a.f) ? b : a)));
  rec('highFace', pool.reduce((a, b) => (b.f > a.f || (b.f === a.f && b.q < a.q) ? b : a)));
  rec('minQ', pool.reduce((a, b) => (b.q < a.q || (b.q === a.q && b.f < a.f) ? b : a)));
  rec('maxP', pool.reduce((a, b) => (b.pme > a.pme ? b : a)));
}
const f = (x) => (x * 100).toFixed(0) + '%';
console.log(`ситуаций ${sits}, с ≥2 ставками не ниже ${POOL * 100}% : ${usable}`);
console.log(`у самой давящей: цифра «единицы» ${f(argmin.ones / argmin.n)}, цифра 6 ${f(argmin.six / argmin.n)}, наибольшее количество ${f(argmin.maxQ / argmin.n)}, наименьшее количество ${f(argmin.minQ / argmin.n)}, самая вероятная ${f(argmin.maxP / argmin.n)}`);
for (const [k, v] of Object.entries(H)) console.log(`правило ${k}: средняя потеря удобства ${(v[0] / argmin.n * 100).toFixed(1)} п. п., попадание (≤2 п. п.) ${f(v[1] / argmin.n)}`);
