import { playGame } from './game.mjs';
const [strategy, from, to, players] = [process.argv[2], +process.argv[3], +process.argv[4], +(process.argv[5] || 4)];
let w = 0, g = 0, un = 0; const t0 = Date.now();
for (let s = from; s < to; s++) { const r = playGame(s, strategy, players); if (r === null) un++; else { g++; if (r) w++; } }
console.log(JSON.stringify({ strategy, players, games: g, wins: w, unfinished: un, sec: (Date.now() - t0) / 1000 }));
