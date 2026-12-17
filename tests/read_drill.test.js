import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_NAMES } from '../src/bots.js';
import { addReadResult, canRead, seatLabel, seatNames, priorHas, priorMany, MANY, pickReadRound, buildReadTask, checkReadAnswers, addSeries, seriesSummary, feedRows, priorHint, MAX_QUESTIONS, bidSignals, OVER_BY } from '../src/read_drill.js';
import { sanitizeRound } from '../src/rounds.js';
import { BANNED } from '../src/situation_text.js';

// Вы — место 0 (рука [2,3,5]), место 1 — [5,5,1], место 2 — [4,6,2]; единицы — джокеры.
const mk = (over = {}) => sanitizeRound({
  id: 'r1', ts: 1, round: 3, wild: true, me: 0,
  dice: [3, 3, 3], styles: [null, null, null],
  hands: [[2, 3, 5], [5, 5, 1], [4, 6, 2]],
  bids: [{ s: 2, q: 1, f: 4 }, { s: 0, q: 2, f: 4 }, { s: 1, q: 3, f: 5 }],
  end: { kind: 'dudo', by: 0, bidder: 1, actual: 4, ok: true },
  ...over,
});
const seq = (...v) => { let i = 0; return () => v[i++ % v.length]; };

describe('canRead', () => {
  test('нужна ваша позиция и чужая ставка автора минимум с двумя кубиками', () => {
    assert.equal(canRead(mk()), true);
    assert.equal(canRead(null), false);
    assert.equal(canRead({ me: -1, dice: [3, 3], bids: [{ s: 1 }] }), false);
    assert.equal(canRead({ me: 0, dice: [3, 3], bids: [{ s: 0 }] }), false);
  });
  test('у автора один кубик — вопрос «2 и больше» невозможен, раунд не годится', () => {
    assert.equal(canRead({ me: 0, dice: [3, 1], bids: [{ s: 1 }] }), false);
    assert.equal(canRead({ me: 0, dice: [3, 1, 2], bids: [{ s: 1 }, { s: 2 }] }), true);
  });
});

describe('priorHas', () => {
  test('шанс хотя бы одного кубика нужной грани', () => {
    assert.ok(Math.abs(priorHas(1, 5, true) - 1 / 3) < 1e-9);
    assert.ok(Math.abs(priorHas(1, 5, false) - 1 / 6) < 1e-9);
    assert.ok(Math.abs(priorHas(1, 1, true) - 1 / 6) < 1e-9);
    assert.ok(Math.abs(priorHas(2, 5, true) - (1 - (2 / 3) ** 2)) < 1e-9);
    assert.equal(priorHas(0, 5, true), 0);
  });
});

describe('priorMany', () => {
  test('шанс двух и больше нужных кубиков: 1 − P(0) − P(1)', () => {
    assert.equal(MANY, 2);
    assert.ok(Math.abs(priorMany(2, 5, true) - 1 / 9) < 1e-9);          // оба кубика нужные: (1/3)²
    assert.ok(Math.abs(priorMany(3, 5, true) - (3 * (1 / 9) * (2 / 3) + 1 / 27)) < 1e-9);
    assert.ok(Math.abs(priorMany(2, 5, false) - 1 / 36) < 1e-9);       // без джокеров p = 1/6
    assert.equal(priorMany(1, 5, true), 0);
    assert.equal(priorMany(0, 5, true), 0);
  });
  test('растёт с числом кубиков и уже не «почти всегда»: при 2–5 кубиках от 11 до 79 %', () => {
    const v = [2, 3, 4, 5].map((n) => priorMany(n, 4, true));
    for (let i = 1; i < v.length; i++) assert.ok(v[i] > v[i - 1]);
    assert.ok(v[0] < 0.2 && v[3] > 0.4 && v[3] < 0.8, v.join(' '));
    assert.ok(priorMany(5, 4, true) < priorHas(5, 4, true), '«два и больше» заметно реже, чем «хотя бы один»');
  });
});

describe('pickReadRound', () => {
  const a = mk({ id: 'a' }); const b = mk({ id: 'b' });
  const bad = mk({ id: 'c', me: -1 });
  test('мусор и подходящие', () => {
    assert.equal(pickReadRound([], new Set()), null);
    assert.equal(pickReadRound(null), null);
    assert.equal(pickReadRound([bad]), null);
  });
  test('сначала ещё не показанные', () => {
    for (const r of [0, 0.4, 0.99]) assert.equal(pickReadRound([a, b], new Set(['a']), () => r).id, 'b');
  });
  test('все показаны — берётся любой подходящий', () => {
    assert.equal(pickReadRound([a, b], new Set(['a', 'b']), () => 0).id, 'a');
    assert.equal(pickReadRound([a, b], new Set(['a', 'b']), () => 0.99).id, 'b');
  });
});

describe('buildReadTask', () => {
  test('вопросы по чужим ставкам, ваши не спрашиваются', () => {
    const t = buildReadTask(mk(), { rnd: () => 0 });
    assert.deepEqual(t.questions.map((q) => q.n), [1, 3]);
    assert.deepEqual(t.hand, [2, 3, 5]);
    assert.equal(t.bids.length, 3);
    assert.equal(t.bids[1].isMe, true);
  });
  test('задание не содержит чужих рук и итога раунда', () => {
    const t = buildReadTask(mk(), { rnd: () => 0 });
    const s = JSON.stringify(t);
    assert.ok(!('hands' in t) && !('end' in t));
    assert.ok(!s.includes('"actual"') && !s.includes('"ok"'));
  });
  test('повтор «автор + цифра» спрашивается один раз — по последней ставке', () => {
    const r = mk({ bids: [{ s: 1, q: 1, f: 5 }, { s: 2, q: 2, f: 5 }, { s: 1, q: 3, f: 5 }], end: { kind: 'dudo', by: 0, bidder: 1, actual: 4, ok: true } });
    const t = buildReadTask(r, { rnd: () => 0 });
    assert.deepEqual(t.questions.map((q) => `${q.seat}:${q.f}`), ['2:5', '1:5']);
    assert.deepEqual(t.questions.map((q) => q.n), [2, 3]);
  });
  test('не больше MAX_QUESTIONS, порядок по ставкам', () => {
    const faces = [2, 3, 4, 2, 3, 5];
    const bids = faces.map((f, i) => ({ s: 1 + (i % 2), q: i + 1, f }));
    const r2 = sanitizeRound({
      id: 'r6', ts: 1, round: 1, wild: true, me: 0, dice: [3, 3, 3], styles: [null, null, null],
      hands: [[2, 3, 4], [4, 4, 2], [3, 3, 4]], bids,
      end: { kind: 'dudo', by: 0, bidder: bids[5].s, actual: 0, ok: false },
    });
    assert.ok(r2, 'раунд для проверки собран');
    const t = buildReadTask(r2, { rnd: seq(0.9, 0.1, 0.5, 0.3) });
    assert.equal(t.questions.length, MAX_QUESTIONS);
    const ns = t.questions.map((q) => q.n);
    assert.deepEqual(ns, [...ns].sort((a, b) => a - b));
  });
  test('автор с одним кубиком не спрашивается', () => {
    const r = mk({ dice: [3, 1, 3], hands: [[2, 3, 5], [5], [4, 6, 2]], end: { kind: 'dudo', by: 0, bidder: 1, actual: 2, ok: false } });
    const t = buildReadTask(r, { rnd: () => 0 });
    assert.deepEqual(t.questions.map((q) => q.seat), [2]);
  });
  test('нет подходящего раунда — null', () => {
    assert.equal(buildReadTask(mk({ me: -1 })), null);
    assert.equal(buildReadTask(null), null);
  });
  test('вопрос несёт размер руки и априорный шанс', () => {
    const q = buildReadTask(mk(), { rnd: () => 0 }).questions[0];
    assert.equal(q.size, 3);
    assert.ok(Math.abs(q.prior - priorMany(3, 4, true)) < 1e-9);
  });
});

describe('checkReadAnswers', () => {
  const round = mk();
  const task = buildReadTask(round, { rnd: () => 0 });
  test('верные и неверные ответы по рукам', () => {
    // ставка 1: место 2, цифра 4 — в руке [4,6,2] один подходящий → «0–1»; ставка 3: место 1, цифра 5 — [5,5,1] три → «2 и больше»
    const res = checkReadAnswers(round, task, { 1: 'few', 3: 'few' });
    assert.equal(res.total, 2);
    assert.equal(res.good, 1);
    assert.equal(res.manyCount, 1);
    assert.deepEqual(res.items.map((i) => [i.n, i.truth, i.ok]), [[1, 'few', true], [3, 'many', false]]);
    assert.equal(res.items[1].matches, 3);
    assert.equal(res.items[0].fact, 'В руке 1 подходящий кубик из 3.');
    assert.equal(res.items[1].fact, 'В руке 3 подходящих кубика из 3.');
    assert.deepEqual(res.items[0].notes, []);
    assert.deepEqual(res.items[1].notes, [`По числу кубиков шанс «2 и больше» был около ${Math.round(res.items[1].prior * 100)} %.`]);
  });
  test('фраза «В руке N подходящих кубиков из M» склоняется по числу', () => {
    const fact = (hand) => {
      const hands = [[2, 3, 5], hand, [4, 6, 2]];
      const actual = hands.flat().filter((d) => d === 5 || d === 1).length;   // ставка 3×5, единицы — джокеры
      const r = sanitizeRound({ ...mk(), dice: [3, 5, 3], hands, end: { kind: 'dudo', by: 0, bidder: 1, actual, ok: actual >= 3 } });
      const t = buildReadTask(r, { rnd: () => 0 });
      const ans = Object.fromEntries(t.questions.map((q) => [q.n, 'many']));
      return checkReadAnswers(r, t, ans).items.find((i) => i.seat === 1).fact;
    };
    assert.equal(fact([5, 2, 3, 4, 6]), 'В руке 1 подходящий кубик из 5.');
    assert.equal(fact([5, 5, 3, 4, 6]), 'В руке 2 подходящих кубика из 5.');
    assert.equal(fact([5, 5, 5, 4, 6]), 'В руке 3 подходящих кубика из 5.');
    assert.equal(fact([5, 5, 5, 5, 1]), 'В руке 5 подходящих кубиков из 5.');
    assert.equal(fact([2, 3, 4, 4, 6]), 'В руке нет подходящих кубиков.');
  });
  test('джокеры считаются как у вскрытия', () => {
    const r = sanitizeRound({ ...mk(), hands: [[2, 3, 5], [1, 1, 6], [4, 6, 2]], end: { kind: 'dudo', by: 0, bidder: 1, actual: 3, ok: true } });
    const res = checkReadAnswers(r, buildReadTask(r, { rnd: () => 0 }), { 1: 'few', 3: 'many' });
    assert.equal(res.items[1].matches, 2);
    assert.equal(res.items[1].truth, 'many', 'два джокера — это два нужных кубика');
    assert.equal(res.good, 2);
  });
  test('нет цифры в руке: «0–1» верно и добавляется оговорка «это ещё не блеф»', () => {
    const r = sanitizeRound({ ...mk(), hands: [[2, 3, 5], [6, 6, 3], [6, 6, 2]], end: { kind: 'dudo', by: 0, bidder: 1, actual: 1, ok: false } });
    const res = checkReadAnswers(r, buildReadTask(r, { rnd: () => 0 }), { 1: 'few', 3: 'few' });
    assert.equal(res.good, 2);
    for (const it of res.items) {
      assert.equal(it.fact, 'В руке нет подходящих кубиков.');
      assert.deepEqual(it.notes, ['Это ещё не блеф: ставка могла опираться на кубики других игроков.']);
    }
  });
  test('догадка по числу кубиков: «2 и больше», если шанс такого числа кубиков не ниже половины', () => {
    const res = checkReadAnswers(round, task, { 1: 'many', 3: 'many' });
    for (const it of res.items) assert.equal(it.guess, it.prior >= 0.5 ? 'many' : 'few');
    assert.equal(res.guessGood, res.items.filter((i) => i.guessOk).length);
  });
  test('неполные и неверные ответы, чужое задание — null', () => {
    assert.equal(checkReadAnswers(round, task, { 1: 'few' }), null);
    assert.equal(checkReadAnswers(round, task, { 1: 'few', 3: 'maybe' }), null);
    assert.equal(checkReadAnswers(round, task, { 1: 'yes', 3: 'no' }), null, 'старые «Да/Нет» больше не принимаются');
    assert.equal(checkReadAnswers(round, task, { 1: 80, 3: 20 }), null);
    assert.equal(checkReadAnswers(round, task, null), null);
    assert.equal(checkReadAnswers(round, { ...task, id: 'other' }, { 1: 'few', 3: 'few' }), null);
    assert.equal(checkReadAnswers(null, task, {}), null);
  });
  test('тексты без запрещённых формулировок', () => {
    const res = checkReadAnswers(round, task, { 1: 'many', 3: 'few' });
    const texts = res.items.flatMap((it) => [it.fact, ...it.notes]);
    for (const l of texts) for (const re of BANNED) assert.ok(!re.test(l), `${re}: ${l}`);
    assert.ok(!/обманщик|врёт/i.test(texts.join(' ')));
  });
});

describe('серия за сеанс', () => {
  test('накопление: ответы, догадки по числу кубиков и «2 и больше» складываются, исходный объект не меняется', () => {
    const a = addSeries(null, { good: 2, guessGood: 1, manyCount: 3, total: 3 });
    assert.deepEqual(a, { n: 3, good: 2, guess: 1, many: 3 });
    const b = addSeries(a, { good: 1, guessGood: 2, manyCount: 1, total: 3 });
    assert.deepEqual(b, { n: 6, good: 3, guess: 3, many: 4 });
    assert.deepEqual(a, { n: 3, good: 2, guess: 1, many: 3 });
  });
  test('мусор не ломает серию; серия без поля many читается как 0', () => {
    assert.deepEqual(addSeries('x', { good: 1, guessGood: 1, manyCount: 1, total: 1 }), { n: 1, good: 1, guess: 1, many: 1 });
    assert.deepEqual(addSeries({ n: 2, good: 1, guess: 1 }, null), { n: 2, good: 1, guess: 1, many: 0 });
    assert.deepEqual(addSeries(null, { total: 0 }), { n: 0, good: 0, guess: 0, many: 0 });
    assert.deepEqual(addSeries({ n: 2, good: 1, guess: 1 }, { good: 1, guessGood: 1, total: 1 }), { n: 3, good: 2, guess: 2, many: 0 });
  });
  test('checkReadAnswers отдаёт manyCount: ответ «0–1» на всё верен ровно там, где «2 и больше» нет', () => {
    const r = mk();
    const task = buildReadTask(r, { max: 9 });
    const res = checkReadAnswers(r, task, Object.fromEntries(task.questions.map((q) => [q.n, 'few'])));
    assert.equal(res.manyCount, res.items.filter((i) => i.many).length);
    assert.equal(res.good, res.total - res.manyCount);
  });
  test('итог: пустая серия — null, короткая — осторожный вывод с числом ответов', () => {
    assert.equal(seriesSummary(null), null);
    assert.equal(seriesSummary({ n: 0, good: 0, guess: 0 }), null);
    const s = seriesSummary({ n: 4, good: 3, guess: 2, many: 3 });
    assert.deepEqual([s.n, s.good, s.guess, s.same, s.best], [4, 3, 2, 3, 3]);
    assert.equal(s.verdict, 'Пока мало данных: выводы после 10 ответов (сейчас 4).');
  });
  test('«один ответ на всё» — лучший из «0–1» и «2 и больше»', () => {
    assert.equal(seriesSummary({ n: 10, good: 5, guess: 4, many: 7 }).same, 7);
    assert.equal(seriesSummary({ n: 10, good: 5, guess: 4, many: 2 }).same, 8);
  });
  test('после 10 ответов сравнение идёт с лучшей из двух простых догадок', () => {
    assert.match(seriesSummary({ n: 10, good: 9, guess: 6, many: 5 }).verdict, /лучше, чем один ответ на всё и счёт кубиков: на 3 ответа больше/);
    assert.match(seriesSummary({ n: 10, good: 10, guess: 4, many: 5 }).verdict, /на 5 ответов больше/);
    assert.match(seriesSummary({ n: 12, good: 8, guess: 7, many: 5 }).verdict, /мала — сыграйте ещё/);
    assert.match(seriesSummary({ n: 10, good: 4, guess: 7, many: 5 }).verdict, /простые правила точнее/);
  });
  test('если один ответ почти на всё верен, 9 из 10 не выглядит чтением', () => {
    const s = seriesSummary({ n: 10, good: 9, guess: 5, many: 9 });
    assert.equal(s.best, 9);
    assert.match(s.verdict, /мала — сыграйте ещё/);
    assert.match(seriesSummary({ n: 10, good: 6, guess: 5, many: 9 }).verdict, /простые правила точнее/);
  });
  test('в выводе серии нет слов «начальный шанс» и «автор», нет запрещённых формулировок', () => {
    for (const g of [10, 8, 7, 5, 4, 3]) {
      const v = seriesSummary({ n: 10, good: g, guess: 5, many: 6 }).verdict;
      assert.ok(!/начальн|автор/i.test(v), v);
      for (const re of BANNED) assert.ok(!re.test(v), `${re}: ${v}`);
    }
  });
});

describe('HAND_BASELINE: один ответ на всё', () => {
  test('константа совпадает с пересчётом по учебным раундам (±0,02): лучший из «0–1» и «2 и больше»', async () => {
    const { HAND_BASELINE } = await import('../src/weak_spots.js');
    const { simulateRound } = await import('../src/read_sim.js');
    let s = 20261217;
    const rnd = () => { s = (s * 48271) % 2147483647; return s / 2147483647; };
    let n = 0; let many = 0;
    for (let seed = 1; seed <= 3000; seed++) {
      const r = simulateRound(seed);
      const t = r && buildReadTask(r, { rnd });
      if (!t) continue;
      const res = checkReadAnswers(r, t, Object.fromEntries(t.questions.map((q) => [q.n, 'many'])));
      n += res.total; many += res.manyCount;
    }
    const best = Math.max(many / n, 1 - many / n);
    assert.ok(Math.abs(best - HAND_BASELINE) <= 0.02, `лучший постоянный ответ: ${best.toFixed(3)}`);
    assert.ok(many / n > 0.3 && many / n < 0.7, `«2 и больше» верно в ${(many / n).toFixed(2)} случаев: вопрос сбалансирован`);
  });
});

describe('seatLabel и итог раунда', () => {
  test('«Вы» для вашего места, имена из списка ботов для остальных', () => {
    const r = mk();
    assert.equal(seatLabel(r, 0), 'Вы');
    assert.ok(BOT_NAMES.includes(seatLabel(r, 2)));
    assert.ok(!/^Игрок \d/.test(seatLabel(r, 2)));
  });
  test('имена в одном раунде разные и не меняются при повторном вызове', () => {
    const r = mk();
    const a = seatNames(r);
    assert.deepEqual(a, seatNames(r));
    assert.equal(new Set(a).size, a.length);
    assert.equal(a[r.me], 'Вы');
  });
  test('разные раунды получают разные наборы имён (чаще всего)', () => {
    const sets = new Set();
    for (let i = 0; i < 20; i++) sets.add(seatNames({ ...mk(), id: `r${i}` }).join('|'));
    assert.ok(sets.size > 10);
  });
  test('сохранённые имена берутся из раунда, запасные не повторяют их', () => {
    const r = { ...mk(), names: [null, 'Мария', null] };
    const a = seatNames(r);
    assert.equal(a[1], 'Мария');
    assert.equal(a[0], 'Вы');
    assert.ok(a[2] !== 'Мария' && BOT_NAMES.includes(a[2]));
  });
  test('нестандартный раунд не роняет: без мест — пусто, место вне раунда — запасная подпись', () => {
    assert.deepEqual(seatNames({ id: 'x', me: 0 }), []);
    assert.equal(seatLabel({ id: 'x', me: 0, dice: [1, 1] }, 5), 'Игрок 6');
  });
});

describe('addReadResult', () => {
  test('добавляет ответы к теме readHand, остальные темы не трогает и не меняет исходный объект', () => {
    const src = { dudo: { n: 5, good: 3 }, read: { n: 9, good: 9 } };
    const out = addReadResult(src, { good: 2, total: 3 });
    assert.deepEqual(out, { dudo: { n: 5, good: 3 }, read: { n: 9, good: 9 }, readHand: { n: 3, good: 2 } });
    assert.deepEqual(src, { dudo: { n: 5, good: 3 }, read: { n: 9, good: 9 } });
    assert.deepEqual(addReadResult(out, { good: 1, total: 3 }).readHand, { n: 6, good: 3 });
  });
  test('тему можно назвать: догадки в партии идут в read, упражнение их не смешивает', () => {
    assert.deepEqual(addReadResult({}, { good: 1, total: 1 }, 'read'), { read: { n: 1, good: 1 } });
  });
  test('мусор: пустой результат и испорченные счётчики', () => {
    assert.deepEqual(addReadResult(null, { good: 1, total: 0 }), {});
    assert.deepEqual(addReadResult([], null), {});
    assert.deepEqual(addReadResult({ readHand: { n: 'x' } }, { good: 1, total: 2 }).readHand, { n: 2, good: 1 });
    assert.deepEqual(addReadResult({}, { good: 9, total: 2 }).readHand, { n: 2, good: 2 });
    assert.deepEqual(addReadResult({}, { good: -4, total: 2 }).readHand, { n: 2, good: 0 });
  });
});

describe('feedRows', () => {
  const round = mk();
  const task = buildReadTask(round, { rnd: () => 0 });
  test('все ставки по порядку, подпись действия: первая ставка и повышения', () => {
    const rows = feedRows(task);
    assert.equal(rows.length, round.bids.length);
    assert.deepEqual(rows.map((r) => r.action), ['Первая ставка', 'Повышение', 'Повышение']);
    assert.deepEqual(rows.map((r) => r.n), [1, 2, 3]);
  });
  test('оцениваемые ставки помечены, ваша ставка не спрашивается', () => {
    const rows = feedRows(task);
    assert.deepEqual(rows.filter((r) => r.asked).map((r) => r.n), task.questions.map((q) => q.n));
    assert.equal(rows.find((r) => r.isMe).asked, false);
  });
  test('подписи без родовых окончаний, мусор не ломает', () => {
    for (const r of feedRows(task)) assert.ok(!/(л|ла)$/.test(r.action));
    assert.deepEqual(feedRows(null), []);
    assert.deepEqual(feedRows({}), []);
    assert.equal(feedRows({ bids: [{ n: 1, seat: 1, q: 1, f: 2 }] })[0].asked, false);
  });
});

describe('priorHint', () => {
  test('с джокерами на цифру кроме единицы: 1 из 3, главное число выделено', () => {
    const t = priorHint({ f: 4, size: 3, prior: 0.2593 }, true);
    assert.match(t, /хотя бы на двух из 3 кубиков игрока — около <b>26 %<\/b>/);
    assert.match(t, /1 из 3 \(цифра или единица-джокер\)/);
    assert.match(t, /торги могут и поднять, и опустить/);
    assert.ok(!/Начальный шанс/.test(t));
  });
  test('без джокеров и для единиц: 1 из 6', () => {
    const a = priorHint({ f: 4, size: 2, prior: 0.31 }, false);
    assert.match(a, /1 из 6/);
    assert.ok(!/джокер/.test(a));
    assert.match(priorHint({ f: 1, size: 2, prior: 0.31 }, true), /1 из 6/);
  });
  test('мусор не ломает, тексты без запрещённых формулировок', () => {
    assert.match(priorHint({ f: 2, size: 2, prior: NaN }, true), /около <b>0 %<\/b>/);
    for (const re of BANNED) assert.ok(!re.test(priorHint({ f: 4, size: 3, prior: 0.7 }, true)), String(re));
  });
});

describe('признаки ставки по торгам', () => {
  const rep = () => mk({ bids: [{ s: 1, q: 1, f: 5 }, { s: 2, q: 2, f: 5 }, { s: 1, q: 3, f: 5 }], end: { kind: 'dudo', by: 0, bidder: 1, actual: 4, ok: true } });
  test('повтор виден только по последней ставке; ожидание учитывает ваши кубики', () => {
    const r = rep();
    assert.equal(bidSignals(r, 1).repeat, false);
    assert.equal(bidSignals(r, 3).repeat, true);
    // ваша рука [2,3,5]: одна пятёрка + 6 чужих кубиков по 1/3 → ожидание 3
    assert.ok(Math.abs(bidSignals(r, 3).expected - 3) < 1e-9);
    assert.equal(bidSignals(r, 3).over, false);
  });
  test('мусорные входные данные дают null', () => {
    assert.equal(bidSignals(null, 1), null);
    assert.equal(bidSignals(rep(), 0), null);
    assert.equal(bidSignals(rep(), 9), null);
    assert.equal(bidSignals(rep(), 'x'), null);
  });
  test('разбор называет признаки, если они были, и молчит, если нет', () => {
    const r = rep();
    const t = buildReadTask(r, { rnd: () => 0 });
    const res = checkReadAnswers(r, t, Object.fromEntries(t.questions.map((q) => [q.n, 'many'])));
    const byN = Object.fromEntries(res.items.map((i) => [i.n, i]));
    assert.match(byN[3].notes.join(' '), /Что было видно по торгам: автор уже называл эту цифру раньше/);
    assert.deepEqual(byN[2].signals, []);
    assert.ok(!byN[2].notes.join(' ').includes('Что было видно'));
  });
  test('ставка заметно выше ожидания получает признак «выше ожидания»', () => {
    const r = mk({ bids: [{ s: 1, q: 1, f: 4 }, { s: 2, q: 5, f: 4 }], end: { kind: 'dudo', by: 0, bidder: 2, actual: 2, ok: false } });
    assert.ok(r, 'раунд собран');
    const sg = bidSignals(r, 2);
    assert.ok(sg.excess >= OVER_BY && sg.over);
    const t = buildReadTask(r, { rnd: () => 0 });
    const res = checkReadAnswers(r, t, Object.fromEntries(t.questions.map((q) => [q.n, 'few'])));
    assert.match(res.items.find((i) => i.n === 2).notes.join(' '), /выше ожидания примерно на \d/);
  });
  test('признаки действительно что-то говорят: в симуляции после повтора и при высокой ставке «2 и больше» заметно чаще', async () => {
    const { simulateRound } = await import('../src/read_sim.js');
    const st = { rep: [0, 0], nrep: [0, 0], over: [0, 0], low: [0, 0] };
    for (let seed = 1; seed <= 3000; seed++) {
      const r = simulateRound(seed);
      const t = r && buildReadTask(r, { rnd: () => 0, max: 99 });
      if (!t) continue;
      const res = checkReadAnswers(r, t, Object.fromEntries(t.questions.map((q) => [q.n, 'many'])));
      for (const it of res.items) {
        const sg = bidSignals(r, it.n);
        const a = sg.repeat ? st.rep : st.nrep; a[0]++; a[1] += it.many ? 1 : 0;
        const b = sg.over ? st.over : st.low; b[0]++; b[1] += it.many ? 1 : 0;
      }
    }
    const rate = (a) => a[1] / a[0];
    assert.ok(st.rep[0] > 100 && st.over[0] > 100, 'выборка достаточна');
    assert.ok(rate(st.rep) - rate(st.nrep) > 0.1, `повтор: ${rate(st.rep).toFixed(2)} против ${rate(st.nrep).toFixed(2)}`);
    assert.ok(rate(st.over) - rate(st.low) > 0.1, `выше ожидания: ${rate(st.over).toFixed(2)} против ${rate(st.low).toFixed(2)}`);
  });
});
