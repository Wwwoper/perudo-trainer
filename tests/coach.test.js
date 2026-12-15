// coach.test.js — «Вывод тренера»: текст, факты, действие, итоги.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { coachSummary, fmtInt, pctText, COACH_TITLE } from '../src/coach.js';

const N = ' ';
const rep = (v, n) => Array(n).fill(v);
const games = (flags) => flags.map((won, i) => ({ ts: i, won, players: 3, startDice: 5, rounds: 5, decisions: 5, calza: false, palifico: false }));

const medium = {
  n: 1240, good: 843, totalGames: 37, totalWins: 14,
  byTag: {
    dudo: { n: 412, good: 338 }, raise: { n: 371, good: 263 }, endgame: { n: 74, good: 42 },
    palifico: { n: 63, good: 30 }, lastDie: { n: 52, good: 21 }, calza: { n: 5, good: 3 },
  },
};

describe('форматирование', () => {
  it('fmtInt: тысячи неразрывным пробелом, мусор — ноль', () => {
    assert.equal(fmtInt(1240), `1${N}240`);
    assert.equal(fmtInt(503324), `503${N}324`);
    assert.equal(fmtInt(999), '999');
    assert.equal(fmtInt(1000000), `1${N}000${N}000`);
    assert.equal(fmtInt(NaN), '0');
    assert.equal(fmtInt(12.9), '12');
  });
  it('pctText: целый процент', () => {
    assert.equal(pctText(0.684), `68${N}%`);
    assert.equal(pctText(1), `100${N}%`);
  });
});

describe('coachSummary', () => {
  it('новичок без решений: приглашение, три факта «пока не определено», действие — из next_step', () => {
    const c = coachSummary({ stats: {}, games: [], queue: [] });
    assert.match(c.lead, /нет решений/);
    assert.deepEqual(c.facts.map((f) => f.label), ['Сильнее всего', 'Требует внимания', 'Тренд']);
    assert.equal(c.facts[0].value, 'Пока не определено');
    assert.equal(c.facts[1].value, 'Пока не определено');
    assert.equal(c.facts[2].note, 'нужно 20 партий');
    assert.ok(c.action.label && (c.action.tab || c.action.train));
    assert.match(c.totals, /решений в Тренажёре нет · партий нет · очередь повторов пуста/);
  });

  it('мало решений: вывода нет, число решений названо верно', () => {
    const c = coachSummary({ stats: { n: 5, good: 4 }, games: [], queue: [] });
    assert.match(c.lead, /Пока рано делать выводы: в Тренажёре 5 решений/);
    assert.match(coachSummary({ stats: { n: 1, good: 1 } }).lead, /в Тренажёре 1 решение\./);
    assert.match(coachSummary({ stats: { n: 3, good: 1 } }).lead, /3 решения/);
    assert.equal(/верных/.test(c.lead), false);
  });

  it('в Тренажёре решений нет, но по партиям тема уже слабая: она названа в выводе', () => {
    const c = coachSummary({ stats: { n: 0, good: 0, byTag: { endgame: { n: 10, good: 2 } } } });
    assert.match(c.lead, /^В Тренажёре пока нет решений\./);
    assert.doesNotMatch(c.lead, /внимания требует/);
    assert.equal(c.attention.label, 'Эндшпиль');
    assert.equal(c.action.train, 'endgame');
  });

  it('средний игрок: вывод по тренажёру, сильнее всего — проверки, внимание — последний кубик', () => {
    const c = coachSummary({ stats: medium, games: games([...rep(false, 10), ...rep(true, 10), ...rep(false, 17)]), queue: rep({}, 6) });
    assert.match(c.lead, new RegExp(`^В Тренажёре вы решаете уверенно: 68${N}% верных из 1${N}240\\.`));
    assert.doesNotMatch(c.lead, /внимания требует|Потренируйте/, 'тема названа в плитке и на кнопке, не во вводной фразе');
    assert.equal(c.facts[1].value, 'Игра на последнем кубике');
    assert.equal(c.facts[0].value, 'Проверки ставок');
    assert.equal(c.facts[0].note, `82${N}% из 412 решений · освоено`);
    assert.equal(c.facts[1].value, 'Игра на последнем кубике');
    assert.equal(c.facts[1].note, `40${N}% из 52 решения · слабое место`.replace('52 решения', '52 решения'));
    assert.deepEqual(c.action, { label: 'Тренировать: Игра на последнем кубике', train: 'solo' });
    assert.match(c.totals, new RegExp(`1${N}240 решений в Тренажёре, 68${N}% верных · 37 партий, побед 38${N}% · в очереди повторов 6 ситуаций`));
  });

  it('«нужно поработать» важнее «нестабильно»; среди равных — худшая', () => {
    const c = coachSummary({ stats: { n: 100, good: 60, byTag: { endgame: { n: 20, good: 11 }, palifico: { n: 20, good: 8 }, bigTable: { n: 20, good: 5 } } } });
    assert.equal(c.attention.tag, 'bigTable');
    const d = coachSummary({ stats: { n: 100, good: 60, byTag: { endgame: { n: 20, good: 11 }, bigTable: { n: 20, good: 12 } } } });
    assert.equal(d.attention.tag, 'endgame');
  });

  it('нет слабых тем: «слабых мест не видно», действие — из next_step', () => {
    const stats = { n: 100, good: 90, totalGames: 3, byTag: { dudo: { n: 60, good: 55 } } };
    const c = coachSummary({ stats, games: games([true, false, true]), queue: [] });
    assert.match(c.lead, /очень уверенно: 90.%/);
    assert.match(c.lead, /Слабых мест не видно\./);
    assert.equal(c.facts[1].value, 'Слабых мест нет');
    assert.equal(c.attention, null);
    assert.equal(c.action.tab, 'game');   // мало партий — next_step зовёт играть
  });

  it('слабая тема без режима тренировки: в тексте нет «Потренируйте», действие — запасное', () => {
    const c = coachSummary({ stats: { n: 50, good: 30, byTag: { calza: { n: 20, good: 4 } } }, games: [], queue: [] });
    assert.equal(c.attention.tag, 'calza');
    assert.doesNotMatch(c.lead, /Потренируйте/);
    assert.equal(c.action.train, undefined);
    assert.equal(c.action.tab, 'game');
  });

  it('слово по общей доле: очень уверенно, уверенно, неровно, пока неуверенно', () => {
    const word = (g) => coachSummary({ stats: { n: 100, good: g } }).lead.match(/решаете ([^:]+):/)[1];
    assert.equal(word(80), 'очень уверенно');
    assert.equal(word(65), 'уверенно');
    assert.equal(word(50), 'неровно');
    assert.equal(word(49), 'пока неуверенно');
  });

  it('тренд побед: растут, падают, стабильно; окно и проценты в примечании', () => {
    const up = coachSummary({ stats: medium, games: games([...rep(false, 10), ...rep(true, 10)]) }).facts[2];
    assert.equal(up.value, 'Победы растут');
    assert.equal(up.note, `100${N}% в последних 10 партиях, раньше 0${N}%`);
    assert.equal(coachSummary({ stats: medium, games: games([...rep(true, 10), ...rep(false, 10)]) }).facts[2].value, 'Победы падают');
    assert.equal(coachSummary({ stats: medium, games: games([...rep(true, 5), ...rep(false, 5), ...rep(true, 5), ...rep(false, 5)]) }).facts[2].value, 'Стабильно');
  });

  it('мусорные данные не ломают вывод', () => {
    for (const bad of [undefined, null, 5, 'x', [], { stats: 5, games: 'x', queue: 7 }, { stats: { n: -1, good: 'a', byTag: 3 } }]) {
      const c = coachSummary(bad);
      assert.equal(typeof c.lead, 'string');
      assert.equal(c.facts.length, 3);
      assert.ok(c.action.label);
    }
  });

  it('исходные данные не меняются', () => {
    const s = JSON.stringify(medium);
    coachSummary({ stats: medium, games: [], queue: [] });
    assert.equal(JSON.stringify(medium), s);
  });

  it('заголовок блока', () => assert.equal(COACH_TITLE, 'Вывод тренера'));
});

describe('coachSummary: пояснение к навыку внутри плитки', () => {
  const stats = { n: 60, good: 40, byTag: { endgame: { n: 20, good: 5 }, ones: { n: 20, good: 19 } } };
  it('у плиток «Сильнее всего» и «Требует внимания» есть текст из словаря, у «Тренда» нет', () => {
    const c = coachSummary({ stats, games: [], queue: [] });
    assert.match(c.facts[0].text, /единиц/);
    assert.match(c.facts[1].text, /эндшпиле/);
    assert.equal(c.facts[2].text, undefined);
    assert.equal(c.notes, undefined);
  });
  it('без данных текста в плитках нет', () => {
    const c = coachSummary({ stats: {}, games: [], queue: [] });
    assert.ok(c.facts.every((f) => !f.text));
  });
  it('в разметке текст лежит в плитке между названием и числами; отдельного списка нет', async () => {
    const { coachHtml } = await import('../src/ui/coach_view.js');
    const h = coachHtml({ stats, games: [], queue: [] });
    assert.match(h, /coach-fact-value">Эндшпиль<\/b><span class="coach-fact-text">В эндшпиле.*?<\/span><span class="coach-fact-note">/);
    assert.doesNotMatch(h, /coach-notes/);
    assert.doesNotMatch(coachHtml({ stats: {}, games: [], queue: [] }), /coach-fact-text/);
  });
});
