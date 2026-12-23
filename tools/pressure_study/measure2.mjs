import { makeSituation, probBid, legalRaises, comfort, T } from './lib.mjs';
const N = Number(process.argv[2] || 600), GAP = Number(process.env.GAP || 0.08);
let sits = 0, withSafe = 0, same = 0, triples = 0; const h = { highQ: 0, highPme: 0, safeHighQ: 0, lowestQ: 0 };
const span = [], cA = [], cMin = [], cStrong = [];
for (let seed = 1; sits < N && seed < N * 6; seed++) {
  const s = makeSituation(seed); if (!s) continue; sits++;
  const raises = legalRaises(s.bid, s.n, s.rules).map((r) => ({ ...r, pme: probBid(r.q, r.f, s.n, s.hand, s.wild) }));
  const safe = raises.filter((r) => r.pme >= T); if (!safe.length) continue; withSafe++;
  for (const r of safe) r.c = comfort(s, r);
  const A = safe.reduce((a, b) => (b.c < a.c ? b : a));
  const strongest = safe.reduce((a, b) => (b.q > a.q || (b.q === a.q && b.pme > a.pme) ? b : a));
  const lowest = safe.reduce((a, b) => (b.q < a.q || (b.q === a.q && b.f < a.f) ? b : a));
  cA.push(A.c); cMin.push(lowest.c); cStrong.push(strongest.c); span.push(Math.max(...safe.map(r=>r.c)) - A.c);
  if (A.q === strongest.q && A.f === strongest.f) same++;
  const B = safe.filter((r) => r.c >= A.c + GAP).sort((a, b) => b.pme - a.pme)[0];
  const unsafe = raises.filter((r) => r.pme < T && r.pme >= 0.2); for (const r of unsafe) r.c = comfort(s, r);
  const C = unsafe.filter((r) => r.c <= A.c).sort((a, b) => b.pme - a.pme)[0];
  if (B && C) { triples++; const o = [A, B, C];
    const hq = o.reduce((a, b) => (b.q > a.q ? b : a)); const hp = o.reduce((a, b) => (b.pme > a.pme ? b : a));
    const sh = o.filter((x) => x.pme >= T).reduce((a, b) => (b.q > a.q ? b : a)); const lq = o.reduce((a, b) => (b.q < a.q ? b : a));
    if (hq === A) h.highQ++; if (hp === A) h.highPme++; if (sh === A) h.safeHighQ++; if (lq === A) h.lowestQ++; }
}
const f = (x) => (x * 100).toFixed(0) + '%'; const m = (a) => a.reduce((x, y) => x + y, 0) / (a.length || 1);
console.log(`ситуаций ${sits}, с безопасным повышением ${f(withSafe / sits)}`);
console.log(`«удобство» соперника: лучшее из безопасных ${f(m(cA))}, самое сильное по количеству ${f(m(cStrong))}, наименьшее безопасное ${f(m(cMin))}; разброс между вариантами в среднем ${f(m(span))}`);
console.log(`лучшее по давлению совпадает с «самым сильным безопасным»: ${f(same / withSafe)}`);
console.log(`тройки (GAP ${GAP}): ${triples} из ${sits} (${f(triples / sits)}); простые правила: самая высокая ${f(h.highQ / triples)}, мой шанс выше всех ${f(h.highPme / triples)}, высокая из безопасных ${f(h.safeHighQ / triples)}, самая низкая ${f(h.lowestQ / triples)}`);
