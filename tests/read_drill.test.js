import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { BOT_NAMES } from '../src/bots.js';
import { addReadResult, canRead, seatLabel, seatNames, priorHas, pickReadRound, buildReadTask, checkReadAnswers, endSummary, addSeries, seriesSummary, matchCounts, feedRows, knownFacts, priorHint, MAX_QUESTIONS } from '../src/read_drill.js';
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
  test('нужна ваша позиция и чужая ставка', () => {
    assert.equal(canRead(mk()), true);
    assert.equal(canRead(null), false);
    assert.equal(canRead({ me: -1, bids: [{ s: 1 }] }), false);
    assert.equal(canRead({ me: 0, bids: [{ s: 0 }] }), false);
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
  test('повтор «автор + цифра» не спрашивается дважды', () => {
    const r = mk({ bids: [{ s: 1, q: 1, f: 5 }, { s: 2, q: 2, f: 5 }, { s: 1, q: 3, f: 5 }], end: { kind: 'dudo', by: 0, bidder: 1, actual: 4, ok: true } });
    const t = buildReadTask(r, { rnd: () => 0 });
    assert.deepEqual(t.questions.map((q) => `${q.seat}:${q.f}`), ['1:5', '2:5']);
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
  test('нет подходящего раунда — null', () => {
    assert.equal(buildReadTask(mk({ me: -1 })), null);
    assert.equal(buildReadTask(null), null);
  });
  test('вопрос несёт размер руки и априорный шанс', () => {
    const q = buildReadTask(mk(), { rnd: () => 0 }).questions[0];
    assert.equal(q.size, 3);
    assert.ok(Math.abs(q.prior - priorHas(3, 4, true)) < 1e-9);
  });
});

describe('checkReadAnswers', () => {
  const round = mk();
  const task = buildReadTask(round, { rnd: () => 0 });
  test('верные и неверные ответы по рукам', () => {
    // ставка 1: место 2, цифра 4 — в руке [4,6,2] есть 4 → has; ставка 3: место 1, цифра 5 — [5,5,1] есть → has
    const res = checkReadAnswers(round, task, { 1: 'yes', 3: 'no' });
    assert.equal(res.total, 2);
    assert.equal(res.good, 1);
    assert.deepEqual(res.items.map((i) => [i.n, i.truth, i.ok]), [[1, 'has', true], [3, 'has', false]]);
    assert.equal(res.items[1].matches, 3);
    assert.equal(res.items[0].fact, 'В руке 1 подходящий кубик из 3.');
    assert.equal(res.items[1].fact, 'В руке 3 подходящих кубика из 3.');
    assert.deepEqual(res.items[0].notes, []);
    assert.deepEqual(res.items[1].notes, [`По числу кубиков шанс «Да» был около ${Math.round(res.items[1].prior * 100)} %.`]);
  });
  test('фраза «В руке N подходящих кубиков из M» склоняется по числу', () => {
    const fact = (hand) => {
      const hands = [[2, 3, 5], hand, [4, 6, 2]];
      const actual = hands.flat().filter((d) => d === 5 || d === 1).length;   // ставка 3×5, единицы — джокеры
      const r = sanitizeRound({ ...mk(), dice: [3, 5, 3], hands, end: { kind: 'dudo', by: 0, bidder: 1, actual, ok: actual >= 3 } });
      const t = buildReadTask(r, { rnd: () => 0 });
      const ans = Object.fromEntries(t.questions.map((q) => [q.n, 'yes']));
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
    const res = checkReadAnswers(r, buildReadTask(r, { rnd: () => 0 }), { 1: 'yes', 3: 'yes' });
    assert.equal(res.items[1].matches, 2);
    assert.equal(res.good, 2);
  });
  test('нет цифры в руке: «Нет» верно и добавляется оговорка «это ещё не блеф»', () => {
    const r = sanitizeRound({ ...mk(), hands: [[2, 3, 5], [6, 6, 3], [6, 6, 2]], end: { kind: 'dudo', by: 0, bidder: 1, actual: 1, ok: false } });
    const res = checkReadAnswers(r, buildReadTask(r, { rnd: () => 0 }), { 1: 'no', 3: 'no' });
    assert.equal(res.good, 2);
    for (const it of res.items) {
      assert.equal(it.fact, 'В руке нет подходящих кубиков.');
      assert.deepEqual(it.notes, ['Это ещё не блеф: ставка могла опираться на кубики других игроков.']);
    }
  });
  test('догадка по начальному шансу: «да», если шанс цифры у такого числа кубиков не ниже половины', () => {
    const res = checkReadAnswers(round, task, { 1: 'yes', 3: 'yes' });
    for (const it of res.items) assert.equal(it.guess, it.prior >= 0.5 ? 'yes' : 'no');
    assert.equal(res.guessGood, res.items.filter((i) => i.guessOk).length);
  });
  test('неполные и неверные ответы, чужое задание — null', () => {
    assert.equal(checkReadAnswers(round, task, { 1: 'yes' }), null);
    assert.equal(checkReadAnswers(round, task, { 1: 'yes', 3: 'maybe' }), null);
    assert.equal(checkReadAnswers(round, task, { 1: 80, 3: 20 }), null);
    assert.equal(checkReadAnswers(round, task, null), null);
    assert.equal(checkReadAnswers(round, { ...task, id: 'other' }, { 1: 'yes', 3: 'yes' }), null);
    assert.equal(checkReadAnswers(null, task, {}), null);
  });
  test('тексты без запрещённых формулировок', () => {
    const res = checkReadAnswers(round, task, { 1: 'yes', 3: 'no' });
    const texts = res.items.flatMap((it) => [it.fact, ...it.notes]);
    for (const l of texts) for (const re of BANNED) assert.ok(!re.test(l), `${re}: ${l}`);
    assert.ok(!/обманщик|врёт/i.test(texts.join(' ')));
  });
});

describe('серия за сеанс', () => {
  test('накопление: ответы и догадки по начальному шансу складываются, исходный объект не меняется', () => {
    const a = addSeries(null, { good: 2, guessGood: 1, total: 3 });
    assert.deepEqual(a, { n: 3, good: 2, guess: 1 });
    const b = addSeries(a, { good: 1, guessGood: 2, total: 3 });
    assert.deepEqual(b, { n: 6, good: 3, guess: 3 });
    assert.deepEqual(a, { n: 3, good: 2, guess: 1 });
  });
  test('мусор не ломает серию', () => {
    assert.deepEqual(addSeries('x', { good: 1, guessGood: 1, total: 1 }), { n: 1, good: 1, guess: 1 });
    assert.deepEqual(addSeries({ n: 2, good: 1, guess: 1 }, null), { n: 2, good: 1, guess: 1 });
    assert.deepEqual(addSeries(null, { total: 0 }), { n: 0, good: 0, guess: 0 });
  });
  test('итог: пустая серия — null, короткая — осторожный вывод с числом ответов', () => {
    assert.equal(seriesSummary(null), null);
    assert.equal(seriesSummary({ n: 0, good: 0, guess: 0 }), null);
    const s = seriesSummary({ n: 4, good: 3, guess: 2 });
    assert.deepEqual([s.n, s.good, s.guess], [4, 3, 2]);
    assert.equal(s.verdict, 'Пока мало данных: выводы после 10 ответов (сейчас 4).');
  });
  test('после 10 ответов: лучше, мало для вывода, хуже простого счёта', () => {
    assert.equal(seriesSummary({ n: 10, good: 8, guess: 5 }).verdict, 'Вы читаете ставки лучше, чем простой счёт кубиков: на 3 ответа больше.');
    assert.match(seriesSummary({ n: 10, good: 10, guess: 4 }).verdict, /на 6 ответов больше/);
    assert.match(seriesSummary({ n: 12, good: 9, guess: 8 }).verdict, /мала — сыграйте ещё/);
    assert.match(seriesSummary({ n: 10, good: 5, guess: 5 }).verdict, /мала — сыграйте ещё/);
    assert.match(seriesSummary({ n: 10, good: 4, guess: 7 }).verdict, /простой счёт кубиков точнее/);
  });
  test('в выводе серии нет слов «начальный шанс» и «автор», нет запрещённых формулировок', () => {
    for (const g of [8, 7, 5, 4, 3]) {
      const v = seriesSummary({ n: 10, good: g, guess: 5 }).verdict;
      assert.ok(!/начальн|автор/i.test(v), v);
      for (const re of BANNED) assert.ok(!re.test(v), `${re}: ${v}`);
    }
  });
});

describe('matchCounts', () => {
  test('подходящие к последней ставке кубики по игрокам; сумма равна кубикам на столе', () => {
    const r = mk();   // последняя ставка 3×5, единицы — джокеры; руки [2,3,5], [5,5,1], [4,6,2]
    const m = matchCounts(r);
    assert.deepEqual(m.counts, [1, 3, 0]);
    assert.equal(m.total, 4);
    assert.equal(m.total, r.end.actual);
    assert.equal(m.label, 'пятёрки и единицы-джокеры');
    assert.equal(m.face, 5);
  });
  test('Палифико и ставка на единицы: джокеров в подписи нет', () => {
    const p = sanitizeRound({ ...mk(), wild: false, hands: [[2, 3, 5], [5, 5, 1], [4, 6, 2]], end: { kind: 'dudo', by: 0, bidder: 1, actual: 3, ok: true } });
    const mp = matchCounts(p);
    assert.deepEqual(mp.counts, [1, 2, 0]);
    assert.equal(mp.label, 'пятёрки');
  });
  test('нет ставок — null', () => {
    assert.equal(matchCounts({ hands: [[1]], bids: [] }), null);
    assert.equal(matchCounts(null), null);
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
  test('итог: проверка ставки и Calza', () => {
    const r = mk();
    const t = buildReadTask(r, { rnd: () => 0 });
    const ans = { 1: 'yes', 3: 'yes' };
    assert.equal(checkReadAnswers(r, t, ans).outcome, 'Проверка ставки 3×5: на столе 4, ставка верна.');
    const c = sanitizeRound({ ...r, bids: [{ s: 2, q: 1, f: 4 }, { s: 0, q: 2, f: 4 }, { s: 1, q: 4, f: 5 }], end: { kind: 'calza', by: 0, bidder: 1, actual: 4, ok: true } });
    assert.equal(checkReadAnswers(c, buildReadTask(c, { rnd: () => 0 }), ans).outcome, 'Calza на 4×5: на столе 4, точно.');
    const m = sanitizeRound({ ...c, end: { kind: 'calza', by: 0, bidder: 1, actual: 4, ok: false }, bids: [{ s: 2, q: 1, f: 4 }, { s: 0, q: 2, f: 4 }, { s: 1, q: 3, f: 5 }] });
    assert.equal(checkReadAnswers(m, buildReadTask(m, { rnd: () => 0 }), ans).outcome, 'Calza на 3×5: на столе 4, мимо.');
  });
});

describe('endSummary', () => {
  const base = mk();
  test('проверка ставки: ложна — «на столе N из Q», верна — «на столе N, нужно было Q»', () => {
    const lie = { ...base, end: { kind: 'dudo', by: 0, bidder: 1, actual: 2, ok: false } };
    assert.deepEqual(endSummary(lie), { kind: 'dudo', q: 3, f: 5, ok: false, actual: 2, lead: 'Вскрытие: ставка', verdict: 'ложна', detail: 'на столе 2 из 3' });
    assert.equal(endSummary(base).verdict, 'верна');
    assert.equal(endSummary(base).detail, 'на столе 4, нужно было 3');
  });
  test('Calza: точно — «ровно N», мимо — «N вместо Q»', () => {
    const hit = endSummary({ ...base, end: { kind: 'calza', by: 0, bidder: 1, actual: 3, ok: true } });
    assert.equal(hit.lead, 'Calza на');
    assert.equal(hit.verdict, 'точно');
    assert.equal(hit.detail, 'на столе ровно 3');
    const miss = endSummary({ ...base, end: { kind: 'calza', by: 0, bidder: 1, actual: 4, ok: false } });
    assert.equal(miss.verdict, 'мимо');
    assert.equal(miss.detail, 'на столе 4 вместо 3');
  });
  test('нет ставок или конца раунда — null; результат проверки несёт end', () => {
    assert.equal(endSummary(null), null);
    assert.equal(endSummary({ bids: [], end: { kind: 'dudo' } }), null);
    assert.equal(endSummary({ bids: [{ s: 0, q: 1, f: 2 }] }), null);
    const r = mk();
    const t = buildReadTask(r, { rnd: () => 0 });
    assert.equal(checkReadAnswers(r, t, { 1: 'yes', 3: 'yes' }).end.verdict, 'верна');
  });
});

describe('addReadResult', () => {
  test('добавляет ответы к теме read, остальные темы не трогает и не меняет исходный объект', () => {
    const src = { dudo: { n: 5, good: 3 } };
    const out = addReadResult(src, { good: 2, total: 3 });
    assert.deepEqual(out, { dudo: { n: 5, good: 3 }, read: { n: 3, good: 2 } });
    assert.deepEqual(src, { dudo: { n: 5, good: 3 } });
    assert.deepEqual(addReadResult(out, { good: 1, total: 3 }).read, { n: 6, good: 3 });
  });
  test('мусор: пустой результат и испорченные счётчики', () => {
    assert.deepEqual(addReadResult(null, { good: 1, total: 0 }), {});
    assert.deepEqual(addReadResult([], null), {});
    assert.deepEqual(addReadResult({ read: { n: 'x' } }, { good: 1, total: 2 }).read, { n: 2, good: 1 });
    assert.deepEqual(addReadResult({}, { good: 9, total: 2 }).read, { n: 2, good: 2 });
    assert.deepEqual(addReadResult({}, { good: -4, total: 2 }).read, { n: 2, good: 0 });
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

describe('knownFacts', () => {
  // ваша рука [2,3,5]; у мест 1 и 2 по 3 кубика; всего 9
  const round = mk();
  const task = buildReadTask(round, { rnd: () => 0 });
  const q = (n) => task.questions.find((x) => x.n === n);
  test('числа: кубиков у автора, всего, скрыто, ваших подходящих, сколько ещё нужно', () => {
    const k = knownFacts(task, q(3));   // ставка 3×5, ваша тройка пятёрок: [5] → 1 подходящий
    assert.equal(k.size, 3);
    assert.equal(k.total, 9);
    assert.equal(k.hidden, 6);
    assert.equal(k.mine, 1);
    assert.equal(k.need, 2);
    assert.deepEqual(k.mineDice, [{ v: 2, match: false }, { v: 3, match: false }, { v: 5, match: true }]);
  });
  test('единица в вашей руке — джокер, кроме Палифико и ставок на единицы', () => {
    const r = sanitizeRound({ ...mk(), hands: [[1, 3, 5], [5, 5, 1], [4, 6, 2]], end: { kind: 'dudo', by: 0, bidder: 1, actual: 5, ok: true } });
    const t = buildReadTask(r, { rnd: () => 0 });
    assert.equal(knownFacts(t, t.questions.find((x) => x.n === 3)).mine, 2);   // 5 и джокер
    const p = sanitizeRound({ ...mk(), wild: false, hands: [[1, 3, 5], [5, 5, 1], [4, 6, 2]],
      bids: [{ s: 2, q: 1, f: 4 }, { s: 0, q: 2, f: 4 }, { s: 1, q: 3, f: 5 }],
      end: { kind: 'dudo', by: 0, bidder: 1, actual: 3, ok: true } });
    const tp = buildReadTask(p, { rnd: () => 0 });
    assert.equal(knownFacts(tp, tp.questions.find((x) => x.n === 3)).mine, 1);   // без джокеров только пятёрка
  });
  test('ставка уже закрыта вашими кубиками — нужно 0, не отрицательное', () => {
    assert.equal(knownFacts({ hand: [4, 4, 4], dice: [3, 3], wild: true }, { q: 2, f: 4, size: 3 }).need, 0);
  });
  test('в данных нет чужих рук, исходные данные не меняются', () => {
    const before = JSON.stringify(task);
    const k = knownFacts(task, q(1));
    assert.equal(JSON.stringify(task), before);
    assert.ok(!('hands' in k));
  });
  test('мусор не ломает', () => {
    const k = knownFacts(null, { q: 2, f: 3, size: 2 });
    assert.equal(k.total, 0);
    assert.equal(k.hidden, 0);
    assert.equal(k.need, 2);
  });
});

describe('priorHint', () => {
  test('с джокерами на цифру кроме единицы: 1 из 3; шанс по руке берётся из вопроса', () => {
    const t = priorHint({ f: 4, size: 3, prior: 0.7037 }, true);
    assert.match(t, /1 из 3 \(около 33 %\), потому что единицы — джокеры/);
    assert.match(t, /из 3 кубиков игрока: около 70 %/);
  });
  test('без джокеров и для единиц: 1 из 6', () => {
    assert.match(priorHint({ f: 4, size: 2, prior: 0.31 }, false), /1 из 6 \(около 17 %\)\./);
    assert.match(priorHint({ f: 1, size: 2, prior: 0.31 }, true), /1 из 6/);
  });
  test('мусор не ломает, тексты без запрещённых формулировок', () => {
    assert.match(priorHint({ f: 2, size: 1, prior: NaN }, true), /около 0 %/);
    for (const re of BANNED) assert.ok(!re.test(priorHint({ f: 4, size: 3, prior: 0.7 }, true)), String(re));
  });
});
