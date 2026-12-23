// situation_text.test.js — тексты ситуации: типы строк, запрещённые формулировки, ссылки на измерения, режим «Игра».
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import { describeSituation } from '../src/situation.js';
import {
  situationLines, planLines, explainAction, beforeMoveLines, canExplain, BANNED, EVIDENCE, LINE_TYPES, OBS_MIN, GAP_NEAR,
} from '../src/situation_text.js';
import { AssistMode } from '../src/assist.js';
import { seededRng } from '../src/read_sim.js';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const sandbox = { self: {} };
vm.createContext(sandbox);
vm.runInContext(fs.readFileSync(path.join(root, 'src/core.js'), 'utf8'), sandbox);
const P = sandbox.self.Perudo || sandbox.Perudo;

const pl = (id, dice) => ({ id, dice, alive: dice > 0, style: 'smart' });
function sit({ dice = [5, 5, 5, 5], hand = [1, 2, 2, 4, 6], log = [], palifico = false, settings } = {}) {
  const players = dice.map((d, i) => pl(i === 0 ? 'human' : `b${i}`, d));
  return describeSituation({
    publicState: { players, bid: log.length ? { ...log.at(-1) } : null, palifico },
    myHand: hand.slice(0, dice[0]), bidLog: log, meSeat: 0, rules: { startDice: 5 }, settings,
    probBid: P.probBid, probBidRead: P.probBidRead,
  });
}
const bids = (...xs) => xs.map(([playerId, q, f]) => ({ playerId, q, f }));
/** Ситуация, собранная вручную, для проверки отдельных шаблонов. */
const fake = (over = {}) => ({
  phase: 'mid',
  balance: { total: 9, startTotal: 20, myDice: 3, players: [{ seat: 0, id: 'human', dice: 3, isMe: true, style: null }], leaders: [], lastDice: [], next: 1 },
  facts: [], observations: { count: 0, players: [] }, options: [], turnAfter: 1, ...over,
});

describe('строки: форма', () => {
  it('у каждой строки есть id, тип и текст; id не повторяются', () => {
    for (const depth of ['short', 'detailed']) {
      const lines = situationLines(sit({ log: bids(['b1', 2, 3], ['b2', 5, 3]) }), { depth });
      assert.ok(lines.length > 0);
      const ids = lines.map((l) => l.id);
      assert.equal(new Set(ids).size, ids.length);
      for (const l of lines) {
        assert.ok(LINE_TYPES.includes(l.type), l.id);
        assert.ok(typeof l.text === 'string' && l.text.length > 5, l.id);
      }
    }
  });
  it('краткий вариант — часть подробного', () => {
    const s = sit({ log: bids(['b1', 2, 3], ['b2', 5, 3]) });
    const detailed = new Set(situationLines(s, { depth: 'detailed' }).map((l) => l.id));
    for (const l of situationLines(s, { depth: 'short' })) assert.ok(detailed.has(l.id), l.id);
    assert.ok(detailed.size > situationLines(s, { depth: 'short' }).length);
  });
  it('неизвестная подробность — краткий вариант', () => {
    const s = sit({ log: bids(['b1', 2, 3]) });
    assert.deepEqual(situationLines(s, { depth: 'вау' }), situationLines(s, { depth: 'short' }));
  });
  it('имена подставляются, без имён видны id', () => {
    const s = sit({ log: bids(['b1', 2, 3]) });
    assert.ok(situationLines(s, { depth: 'detailed', names: { b1: 'Мария' } }).some((l) => l.text.includes('Мария')));
    assert.ok(situationLines(s, { depth: 'detailed' }).some((l) => l.text.includes('b1')));
  });
  it('стили ботов в текстах не появляются', () => {
    const s = sit({ log: bids(['b1', 2, 3], ['b2', 4, 3]), settings: { hideStyles: false } });
    const all = situationLines(s, { depth: 'detailed' }).map((l) => l.text).join(' ');
    for (const w of ['careful', 'bluffer', 'smart', 'aggressor', 'Осторожный', 'Блефующий', 'Агрессор', 'Скептик']) assert.ok(!all.includes(w), w);
  });
});

describe('шаблоны', () => {
  it('склонение: кубик, кубика, кубиков', () => {
    const t = (n) => situationLines(fake({ balance: { ...fake().balance, total: n } }))[0].text;
    assert.match(t(21), /21 кубик\./);
    assert.match(t(2), /2 кубика\./);
    assert.match(t(5), /5 кубиков\./);
    assert.match(t(11), /11 кубиков\./);
    assert.match(t(22), /22 кубика\./);
  });
  it('фазы', () => {
    const t = (phase) => situationLines(fake({ phase }))[0].text;
    assert.match(t('start'), /^Начало партии/);
    assert.match(t('mid'), /^Середина партии/);
    assert.match(t('endgame'), /^Эндшпиль/);
    assert.match(t('palifico'), /^Палифико/);
  });
  it('разрыв с ожиданием: ниже, около, выше среднего', () => {
    const make = (gap) => fake({ facts: [{ kind: 'expectation', face: 3, q: 5, own: 1, hidden: 12, p: 1 / 3, expected: 4, need: 4, gap }] });
    const g = (gap) => situationLines(make(gap)).find((l) => l.id === 'gap');
    assert.match(g(-3).text, /ниже среднего/);
    assert.match(g(GAP_NEAR).text, /около среднего/);
    assert.match(g(-GAP_NEAR).text, /около среднего/);
    assert.match(g(2).text, /выше среднего/);
    assert.equal(g(2).type, 'estimate');
    const e = situationLines(make(2)).find((l) => l.id === 'expectation');
    assert.equal(e.type, 'fact');
    assert.match(e.text, /1\/3/);
    assert.match(e.text, /4,0/);
  });
  it('Палифико и единицы: шанс 1/6', () => {
    const f = situationLines(fake({ facts: [{ kind: 'expectation', face: 1, q: 3, own: 1, hidden: 12, p: 1 / 6, expected: 2, need: 2, gap: 0 }] })).find((l) => l.id === 'expectation');
    assert.match(f.text, /1\/6/);
  });
  it('последний кубик у соперника называется, у вас — нет', () => {
    const b = { ...fake().balance, players: [{ seat: 0, id: 'human', dice: 1, isMe: true, style: null }, { seat: 1, id: 'b1', dice: 1, isMe: false, style: null }], lastDice: [0, 1] };
    const l = situationLines(fake({ balance: b }), { names: { b1: 'Олег' } }).find((x) => x.id === 'last_dice');
    assert.match(l.text, /Олег/);
    assert.ok(!/human|Вы\b/.test(l.text));
  });
  it('последствия вариантов', () => {
    const s = sit({ log: bids(['b3', 6, 4]) });
    const lines = situationLines(s, { names: { b1: 'Мария' } });
    assert.match(lines.find((l) => l.id === 'after_dudo').text, /завершит раунд/);
    assert.match(lines.find((l) => l.id === 'after_raise').text, /передаст решение игроку Мария/);
  });
});

describe('гипотезы: число наблюдений и «мало данных»', () => {
  it('каждая гипотеза несёт n; при выборке меньше порога есть «мало данных», иначе нет', () => {
    for (const n of [1, 2, OBS_MIN, OBS_MIN + 2]) {
      const log = Array.from({ length: n }, (_, i) => ({ playerId: 'b1', q: i + 1, f: 4 }));
      const lines = situationLines(sit({ log }));
      const h = lines.find((l) => l.id === 'obs:b1');
      assert.equal(h.type, 'hypothesis');
      assert.equal(h.n, n);
      assert.equal(h.fewData, n < OBS_MIN);
      assert.ok(h.text.includes(`наблюдений: ${n}`));
      assert.equal(h.text.includes('мало данных'), n < OBS_MIN);
      assert.match(h.text, /предположение/);
    }
  });
  it('молчащий соперник — факт, только в подробном виде', () => {
    const s = sit({ log: bids(['b1', 2, 3]) });
    assert.ok(!situationLines(s, { depth: 'short' }).some((l) => l.id.startsWith('silent:')));
    const l = situationLines(s, { depth: 'detailed' }).find((x) => x.id === 'silent:b2');
    assert.equal(l.type, 'fact');
  });
});

describe('измерения: числа есть в документе', () => {
  const doc = fs.readFileSync(path.join(root, 'docs/dev/strategy-evidence.md'), 'utf8');
  /** Строки таблицы раздела N: «| название | число | процент |» → { название: процент }. */
  function sectionRows(n) {
    const start = doc.indexOf(`## ${n}. `);
    assert.ok(start >= 0, `нет раздела ${n}`);
    const next = doc.indexOf('\n## ', start + 3);
    const body = doc.slice(start, next < 0 ? undefined : next);
    const rows = {};
    for (const line of body.split('\n')) {
      const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
      const m = cells.length >= 3 && /^(\d+) %$/.exec(cells[cells.length - 1]);
      if (m) rows[cells[0]] = Number(m[1]);
    }
    return rows;
  }
  it('реестр EVIDENCE совпадает с таблицами docs/dev/strategy-evidence.md', () => {
    for (const [id, ev] of Object.entries(EVIDENCE)) {
      const rows = sectionRows(ev.section);
      for (const [name, value] of Object.entries(ev.rows)) {
        assert.equal(rows[name], value, `${id}: «${name}» в документе ${rows[name]} %, в реестре ${value} %`);
      }
    }
  });
  it('строка с измерением ссылается на запись реестра и называет число из него', () => {
    const lines = situationLines(sit({ log: bids(['b1', 2, 3], ['b2', 5, 3]) }), { depth: 'detailed' });
    const ev = lines.find((l) => l.id === 'jump_evidence');
    assert.ok(ev, 'после прыжка нужна строка с измерением');
    assert.equal(ev.type, 'estimate');
    assert.ok(EVIDENCE[ev.evidence]);
    assert.ok(ev.text.includes(`${EVIDENCE.jump.rows['+2 и больше']} %`));
    assert.ok(ev.text.includes(`${EVIDENCE.jump.rows['+1']} %`));
    assert.match(ev.text, /наших ботов/);
    assert.match(ev.text, /Люди могут ходить иначе/);
  });
  it('без прыжка строки с измерением нет; в кратком виде её нет никогда', () => {
    const calm = situationLines(sit({ log: bids(['b1', 2, 3], ['b2', 3, 3]) }), { depth: 'detailed' });
    assert.ok(!calm.some((l) => l.id === 'jump_evidence'));
    const jump = situationLines(sit({ log: bids(['b1', 2, 3], ['b2', 5, 3]) }), { depth: 'short' });
    assert.ok(!jump.some((l) => l.id === 'jump_evidence'));
  });
  it('любой процент в тексте — либо расчёт (table_read), либо измерение со ссылкой на реестр', () => {
    let seed = 5;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 200; i++) {
      const q = Math.floor(rnd() * 3) + 1;
      const log = bids(['b1', q, 3], ['b2', q + Math.floor(rnd() * 4) + 1, 3 + Math.floor(rnd() * 3)]);
      for (const l of situationLines(sit({ log }), { depth: 'detailed' })) {
        if (!l.text.includes('%')) continue;
        assert.ok(l.id === 'table_read' || (l.evidence && EVIDENCE[l.evidence]), `${l.id}: процент без источника`);
      }
    }
  });
});

describe('запрещённые формулировки', () => {
  it('проверка самого списка: ловит то, что должен', () => {
    for (const bad of ['Он точно блефует', 'всегда ставит', 'это гарантированно так', 'Обязательно проверяйте', 'Вам надо поставить 5×3',
      'Лучше сказать «Не верю»', 'никогда не блефует', 'Верьте ему', 'это наверняка блеф']) {
      assert.ok(BANNED.some((re) => re.test(bad)), bad);
    }
    for (const ok of ['Возможно, эта цифра есть у него', 'не хватает ещё 2', 'Проверка завершит раунд сейчас']) {
      assert.ok(!BANNED.some((re) => re.test(ok)), ok);
    }
  });
  it('в 400 случайных ситуациях ни одна строка не содержит запрещённого', () => {
    let seed = 11;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    const int = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    for (let i = 0; i < 400; i++) {
      const n = int(2, 5);
      const dice = Array.from({ length: n }, () => int(1, 5));
      const hand = Array.from({ length: dice[0] }, () => int(1, 6));
      const log = [];
      let q = 0;
      for (let k = int(0, 5); k > 0; k--) { q += int(0, 3) + (log.length ? 0 : 1); log.push({ playerId: `b${int(1, n - 1)}`, q: Math.max(q, 1), f: int(1, 6) }); }
      const total = dice.reduce((a, b) => a + b, 0);
      if (log.some((b, k) => k && (b.q < log[k - 1].q)) || q > total) continue;
      const s = describeSituation({
        publicState: { players: dice.map((d, k) => pl(k === 0 ? 'human' : `b${k}`, d)), bid: log.at(-1) ?? null, palifico: rnd() < 0.2 },
        myHand: hand, bidLog: log, meSeat: 0, rules: { startDice: 5 }, probBid: P.probBid, probBidRead: P.probBidRead,
      });
      for (const depth of ['short', 'detailed']) {
        for (const l of situationLines(s, { depth })) {
          for (const re of BANNED) assert.ok(!re.test(l.text), `${l.id}: «${l.text}» совпало с ${re}`);
        }
      }
    }
  });
});

describe('режим «Игра»', () => {
  const s = sit({ log: bids(['b1', 2, 3]) });
  it('до конца партии строк нет', () => {
    assert.equal(beforeMoveLines(s, { mode: AssistMode.GAME }), null);
    assert.equal(beforeMoveLines(s, { mode: AssistMode.GAME, finished: false }), null);
    assert.equal(canExplain({ mode: AssistMode.GAME }), false);
  });
  it('после партии строки есть; «Новичок» и «Тренировка» — всегда', () => {
    assert.ok(Array.isArray(beforeMoveLines(s, { mode: AssistMode.GAME, finished: true })));
    for (const mode of [AssistMode.NOVICE, AssistMode.TRAINING]) assert.ok(Array.isArray(beforeMoveLines(s, { mode })));
    assert.equal(canExplain({ mode: AssistMode.GAME, finished: 'да' }), false);
  });
  it('глубина передаётся', () => {
    const short = beforeMoveLines(s, { mode: AssistMode.TRAINING, depth: 'short' });
    const det = beforeMoveLines(s, { mode: AssistMode.TRAINING, depth: 'detailed' });
    assert.ok(det.length > short.length);
  });
});

describe('«Подсказка плана»', () => {
  it('проверка: шансы, вывод по порогу и оговорка', () => {
    const lines = planLines(sit({ log: bids(['b3', 12, 4]) }));
    const ids = lines.map((l) => l.id);
    assert.ok(ids.includes('plan_dudo') && ids.includes('plan_min') && ids.includes('plan_verdict') && ids.includes('plan_note'));
    assert.match(lines.find((l) => l.id === 'plan_dudo').text, /Проверка: ставка соперника верна с шансом \d+ %, проверка сработает с шансом \d+ %/);
    assert.match(lines.find((l) => l.id === 'plan_verdict').text, /проверка срабатывает чаще/);
    assert.match(lines.find((l) => l.id === 'plan_note').text, /чужие кубики/);
    assert.equal(lines.find((l) => l.id === 'plan_note').type, 'fact');
  });
  it('правдоподобная ставка: проверка срабатывает реже', () => {
    const lines = planLines(sit({ log: bids(['b3', 2, 2]) }));
    assert.match(lines.find((l) => l.id === 'plan_verdict').text, /проверка срабатывает реже/);
  });
  it('первый ход: «проверки» нет, есть повышения', () => {
    const lines = planLines(sit());
    assert.ok(!lines.some((l) => l.id === 'plan_dudo'));
    assert.ok(lines.some((l) => l.id === 'plan_min'));
  });
  it('порог из настроек попадает в текст', () => {
    const t = planLines(sit({ log: bids(['b3', 8, 4]) }), { threshold: 0.3 }).find((l) => l.id === 'plan_verdict').text;
    assert.match(t, /30 %/);
  });
  it('нет вариантов — нет строк', () => {
    assert.deepEqual(planLines({ options: [] }), []);
  });
  const opt = { type: 'minRaise', q: 2, f: 3, p: 0.6, success: 0.6, meetsThreshold: true };
  it('есть ставка с запасом — называем самую высокую из них, а не «самую сильную у порога»', () => {
    const lines = planLines(fake({ options: [opt], reserve: { q: 4, f: 3, p: 0.83 }, likely: { q: 3, f: 2, p: 0.9 } }));
    const t = lines.find((l) => l.id === 'plan_safe').text;
    assert.match(t, /Ставка с запасом \(шанс от 80 %\): самая высокая — 4×3 \(83 %\)\./);
    assert.ok(!/Самая сильная/.test(lines.map((l) => l.text).join(' ')));
  });
  it('запаса нет — самая вероятная ставка; если она и есть минимальное повышение, отдельной цифры нет', () => {
    const a = planLines(fake({ options: [opt], reserve: null, likely: { q: 3, f: 2, p: 0.7 } })).find((l) => l.id === 'plan_safe').text;
    assert.match(a, /Ставок с запасом \(шанс от 80 %\) нет\. Самая вероятная — 3×2 \(70 %\)\./);
    const b = planLines(fake({ options: [opt], reserve: null, likely: { q: 2, f: 3, p: 0.6 } })).find((l) => l.id === 'plan_safe').text;
    assert.match(b, /Ставок с запасом \(шанс от 80 %\) нет\.$/);
  });
  it('нет повышений вовсе — строки про запас нет', () => {
    assert.ok(!planLines(fake({ options: [{ type: 'dudo', p: 0.4, success: 0.6, meetsThreshold: true }], reserve: null, likely: null })).some((l) => l.id === 'plan_safe'));
  });
  it('ситуация из движка несёт reserve и likely: запас не ниже 80 %, самая вероятная не хуже любого варианта', () => {
    for (const log of [[], bids(['b3', 3, 4]), bids(['b3', 8, 5])]) {
      const s = sit({ log });
      assert.ok('reserve' in s && 'likely' in s);
      if (s.reserve) assert.ok(s.reserve.p >= 0.8);
      if (s.likely) for (const o of s.options.filter((x) => x.type !== 'dudo')) assert.ok(s.likely.p >= o.p - 1e-9);
    }
  });
  it('в плане нет запрещённых формулировок и приказов', () => {
    let seed = 3;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 200; i++) {
      const q = 1 + Math.floor(rnd() * 12);
      const f = 1 + Math.floor(rnd() * 6);
      for (const l of planLines(sit({ log: bids(['b2', q, f]) }), { threshold: [0.3, 0.5, 0.7][i % 3] })) {
        for (const re of BANNED) assert.ok(!re.test(l.text), `${l.id}: «${l.text}» совпало с ${re}`);
        assert.ok(LINE_TYPES.includes(l.type));
      }
    }
  });
});

describe('комментарий к ходу (explainAction)', () => {
  const after = () => sit({ log: bids(['b2', 6, 2]) });         // у вас [1,2,2,4,6]: двоек с джокером три
  const texts = (l) => l.map((x) => x.text).join(' ');

  it('повышение с поддержкой руки', () => {
    const t = texts(explainAction(after(), { type: 'raise', q: 7, f: 2 }, { p: 0.4 }));
    assert.match(t, /Вы поставили 7×2: в вашей руке подходит 3, ещё нужно найти 4/);
    assert.match(t, /шанс 40 %/);
    assert.match(t, /проверка в этот момент срабатывала бы с шансом/);
  });
  it('повышение без поддержки', () => {
    const noWild = sit({ hand: [2, 2, 4, 4, 6], log: bids(['b2', 6, 2]) });         // единиц нет: джокеров нет
    const t = texts(explainAction(noWild, { type: 'raise', q: 7, f: 5 }, { p: 0.2 }));
    assert.match(t, /подходящих кубиков нет/);
    assert.match(t, /нужно 7/);
  });
  it('единицы и Палифико: джокеры не считаются', () => {
    const pal = sit({ dice: [2, 2, 2, 2], hand: [1, 2], palifico: true, log: bids(['b1', 2, 3]) });
    assert.match(texts(explainAction(pal, { type: 'raise', q: 3, f: 2 })), /подходит 1, ещё нужно найти 2/);
    const ones = sit({ hand: [1, 1, 3, 4, 6], log: bids(['b1', 2, 3]) });
    assert.match(texts(explainAction(ones, { type: 'raise', q: 4, f: 1 })), /подходит 2/);
  });
  it('проверка: чего не хватало и шансы, без слов про блеф', () => {
    const l = explainAction(after(), { type: 'dudo' }, { p: 0.35 });
    const t = texts(l);
    assert.match(t, /Вы не поверили 6×2: по вашим кубикам не хватало ещё 3/);
    assert.match(t, /Ставка верна с шансом \d+ %, проверка сработает с шансом \d+ %/);
    assert.ok(!/блеф|обман|лж/i.test(t));
  });
  it('подробный вид добавляет альтернативу и среднее', () => {
    const short = explainAction(after(), { type: 'dudo' });
    const det = explainAction(after(), { type: 'dudo' }, { depth: 'detailed' });
    assert.ok(det.length > short.length);
    assert.ok(det.some((l) => l.id === 'act_alt'));
    const r = explainAction(after(), { type: 'raise', q: 7, f: 2 }, { depth: 'detailed', p: 0.4 });
    assert.ok(r.some((l) => l.id === 'act_expect'));
  });
  it('Calza: шанс точного совпадения и пояснение, что это узкое событие', () => {
    const t = texts(explainAction(after(), { type: 'calza' }, { p: 0.12 }));
    assert.match(t, /Calza на 6×2/);
    assert.match(t, /12 %/);
    assert.match(t, /узкое событие/);
  });
  it('мусор — пустой список', () => {
    for (const bad of [null, undefined, {}, { type: 'шаг' }, { type: 'raise' }, { type: 'raise', q: 'x', f: 2 }]) {
      assert.deepEqual(explainAction(after(), bad), []);
    }
    assert.deepEqual(explainAction(null, { type: 'dudo' }), []);
  });
  it('без запрещённого и без утверждений об итоге на сотнях позиций', () => {
    let seed = 21;
    const rnd = () => (seed = (seed * 1103515245 + 12345) % 2147483648) / 2147483648;
    for (let i = 0; i < 300; i++) {
      const q = 1 + Math.floor(rnd() * 10);
      const f = 1 + Math.floor(rnd() * 6);
      const s = sit({ log: bids(['b1', q, f]), palifico: rnd() < 0.2, dice: [5, 5, 5, 5] });
      for (const a of [{ type: 'raise', q: q + 1, f }, { type: 'dudo' }, { type: 'calza' }]) {
        for (const depth of ['short', 'detailed']) {
          for (const l of explainAction(s, a, { p: rnd(), depth })) {
            assert.ok(LINE_TYPES.includes(l.type));
            for (const re of BANNED) assert.ok(!re.test(l.text), `${l.id}: «${l.text}» ~ ${re}`);
            assert.ok(!/блеф|обман|ложн|верна оказалась|потерял/i.test(l.text), l.text);
          }
        }
      }
    }
  });
});

describe('тексты не содержат служебных значений', () => {
  const JUNK = /undefined|NaN|\bnull\b|\[object|Infinity/;
  it('в строках ситуации, плана и разбора хода на случайных столах нет undefined, NaN и подобного', () => {
    const rnd = seededRng(2026);
    const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    let checked = 0;
    for (let t = 0; t < 300; t++) {
      const n = ri(2, 5);
      const dice = Array.from({ length: n }, () => ri(1, 5));
      const hand = Array.from({ length: dice[0] }, () => ri(1, 6));
      const log = [];
      const nb = ri(0, 5);
      for (let i = 0; i < nb; i++) log.push(['b' + ri(1, n - 1), i + 1 + ri(0, 2), ri(1, 6)]);
      const s = sit({ dice, hand, log: bids(...log), palifico: rnd() < 0.2 });
      const all = [];
      for (const depth of ['short', 'detailed']) {
        all.push(...situationLines(s, { depth }));
        all.push(...planLines(s));
        for (const a of [{ type: 'raise', q: ri(1, 8), f: ri(1, 6) }, { type: 'dudo' }, { type: 'calza' }]) {
          all.push(...explainAction(s, a, { p: rnd(), depth }));
        }
      }
      for (const l of all) {
        assert.ok(!JUNK.test(l.text), `стол ${t}, строка ${l.id}: ${l.text}`);
        checked++;
      }
    }
    assert.ok(checked > 1000, `проверено строк: ${checked}`);
  });
  it('строка про ставку называет цифру', () => {
    const lines = situationLines(sit({ log: bids(['b1', 2, 3]) }), { depth: 'short' });
    const l = lines.find((x) => x.id === 'expectation');
    assert.match(l.text, /^Ставка 2×3: у вас подходит/);
  });
});
