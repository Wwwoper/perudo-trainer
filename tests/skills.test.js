// skills.test.js — уровни навыков, выводы и динамика для «Результатов».
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  skillLevel, skillVerdict, skillCards, groupCards, quizTrend, quizTrendText, winTrend,
  MIN_DECISIONS, SERIES_TAG, LEVEL_LABELS, LEVELS,
} from '../src/skills.js';
import { QUIZ_BASELINE } from '../src/quiz_stats.js';

describe('skillLevel', () => {
  it('меньше минимума решений — «мало данных», доля известна, но вывода нет', () => {
    const r = skillLevel(6, MIN_DECISIONS - 1);
    assert.equal(r.level, 'few');
    assert.equal(r.prelim, false);
    assert.ok(Math.abs(r.share - 6 / 7) < 1e-9);
  });
  it('мусор вместо счётчиков — «мало данных» без доли', () => {
    for (const [g, n] of [[NaN, 10], [5, -1], [5.5, 10], [11, 10], ['3', '4'], [null, null]]) {
      assert.deepEqual(skillLevel(g, n), { level: 'few', share: null, prelim: false }, `${g}/${n}`);
    }
  });
  it('границы: 50 — нестабильно, 65 — получается, 80 — освоено (при 50+ решений)', () => {
    assert.equal(skillLevel(49, 100).level, 'weak');
    assert.equal(skillLevel(50, 100).level, 'shaky');
    assert.equal(skillLevel(64, 100).level, 'shaky');
    assert.equal(skillLevel(65, 100).level, 'good');
    assert.equal(skillLevel(79, 100).level, 'good');
    assert.equal(skillLevel(80, 100).level, 'mastered');
    assert.equal(skillLevel(100, 100).level, 'mastered');
  });
  it('«освоено» требует 50 решений: при меньшем числе — «получается»', () => {
    assert.equal(skillLevel(49, 49).level, 'good');
    assert.equal(skillLevel(50, 50).level, 'mastered');
  });
  it('«предварительно» при 8–19 решениях и не позже', () => {
    assert.equal(skillLevel(6, 8).prelim, true);
    assert.equal(skillLevel(15, 19).prelim, true);
    assert.equal(skillLevel(16, 20).prelim, false);
  });
  it('тема викторины: ниже догадки — слабо, дальше по доле пути до идеала', () => {
    const b = QUIZ_BASELINE.quizLast;   // 0.55
    assert.equal(skillLevel(Math.floor(b * 100) - 1, 100, { baseline: b }).level, 'weak');
    assert.equal(skillLevel(Math.ceil(b * 100), 100, { baseline: b }).level, 'shaky');
    assert.equal(skillLevel(75, 100, { baseline: b }).level, 'good');       // (0.75-0.55)/0.45 ≈ 0.44
    assert.equal(skillLevel(87, 100, { baseline: b }).level, 'mastered');   // ≈ 0.71
    assert.equal(skillLevel(35, 40, { baseline: b }).level, 'good');        // 87,5 %, но выборка мала для «освоено»
  });
});

describe('skillVerdict', () => {
  it('вывод не повторяет название уровня, которое карточка уже показывает; у каждого уровня есть текст; «мало данных» называет число; предварительный результат помечен', () => {
    for (const level of LEVELS) assert.ok(skillVerdict({ level, n: 3, prelim: false }).length > 10, level);
    for (const level of ['mastered', 'good', 'shaky', 'weak']) assert.doesNotMatch(skillVerdict({ level, n: 60 }), /^(Освоено|Получается|Есть над чем поработать|Слабые места)/);
    assert.match(skillVerdict({ level: 'few', n: 5 }), /хотя бы 8 решений, сейчас 5/);
    assert.doesNotMatch(skillVerdict({ level: 'good', n: 10, prelim: true }), /предварительн/, 'пометку показывает карточка');
    assert.match(skillVerdict({ level: 'weak', n: 30, quiz: true }), /постоянно|одно и то же/);
  });
});

describe('quizTrend', () => {
  const q = (correct, total) => ({ correct, total, points: 0, max: 0, guess: 0 });
  it('нет последней серии — null', () => {
    for (const s of [undefined, {}, { quizLast: q(3, 0) }, { quizLast: q(5, 4) }, { quizLast: 'x' }]) assert.equal(quizTrend(s), null);
  });
  it('одна серия: тренда нет', () => {
    const t = quizTrend({ quizLast: q(14, 20) });
    assert.equal(t.prev, null);
    assert.equal(t.trend, null);
    assert.equal(quizTrendText(t), '');
  });
  it('лучше, хуже и как раньше сравниваются по доле, а не по числу', () => {
    assert.equal(quizTrend({ quizLast: q(14, 20), quizPrev: q(9, 20) }).trend, 'up');
    assert.equal(quizTrend({ quizLast: q(9, 20), quizPrev: q(14, 20) }).trend, 'down');
    assert.equal(quizTrend({ quizLast: q(7, 10), quizPrev: q(14, 20) }).trend, 'same');
    assert.equal(quizTrendText(quizTrend({ quizLast: q(14, 20), quizPrev: q(9, 20) })), 'Лучше прошлой серии: было 9 из 20');
  });
  it('повреждённая прошлая серия игнорируется', () => {
    assert.equal(quizTrend({ quizLast: q(14, 20), quizPrev: q(30, 20) }).prev, null);
  });
});

describe('winTrend', () => {
  const games = (flags) => flags.map((won, i) => ({ ts: i, won }));
  const rep = (v, n) => Array(n).fill(v);
  it('меньше двух окон по 10 партий — нет тренда', () => {
    assert.equal(winTrend(games(rep(true, 19))), null);
    assert.equal(winTrend(undefined), null);
    assert.equal(winTrend([]), null);
  });
  it('20 партий: сравниваются две десятки', () => {
    const t = winTrend(games([...rep(false, 10), ...rep(true, 10)]));
    assert.deepEqual([t.window, t.last, t.prev, t.trend], [10, 1, 0, 'up']);
  });
  it('окно не больше 20: сравниваются последние 20 и предыдущие 20', () => {
    const t = winTrend(games([...rep(true, 50), ...rep(false, 20), ...rep(true, 20)]));
    assert.equal(t.window, 20);
    assert.equal(t.last, 1);
    assert.equal(t.prev, 0);
  });
  it('изменение меньше 5 пунктов — «как раньше», больше — вверх или вниз', () => {
    const same = winTrend(games([...rep(true, 4), ...rep(false, 6), ...rep(true, 4), ...rep(false, 6)]));
    assert.equal(same.trend, 'same');
    const down = winTrend(games([...rep(true, 10), ...rep(false, 10)]));
    assert.equal(down.trend, 'down');
  });
  it('ровно 5 пунктов — уже изменение (без ошибки дробей: 7 побед из 20 против 6 из 20)', () => {
    const up = winTrend(games([...rep(true, 6), ...rep(false, 14), ...rep(true, 7), ...rep(false, 13)]));
    assert.equal(up.trend, 'up');
    const down = winTrend(games([...rep(true, 7), ...rep(false, 13), ...rep(true, 6), ...rep(false, 14)]));
    assert.equal(down.trend, 'down');
  });
  it('записи без поля won пропускаются', () => {
    assert.equal(winTrend([...games(rep(true, 10)), { ts: 1 }, null, 5]), null);
  });
});

describe('skillCards', () => {
  const stats = {
    byTag: {
      dudo: { n: 412, good: 338 },      // 82 % освоено
      raise: { n: 371, good: 263 },     // 71 % получается
      endgame: { n: 74, good: 42 },     // 57 % нестабильно
      palifico: { n: 63, good: 30 },    // 48 % нужно поработать
      lastDie: { n: 52, good: 21 },     // 40 %
      calza: { n: 5, good: 3 },         // мало данных
      ladder: { n: 3, good: 1 },
      unknown: { n: 99, good: 99 },     // неизвестные метки пропускаются
      bigTable: { n: 10, good: 20 },    // повреждено
    },
    quizLast: { correct: 14, total: 20, points: 38, max: 60, guess: 6 },
    quizPrev: { correct: 9, total: 20, points: 21, max: 60, guess: 6 },
  };
  const cards = skillCards(stats);
  const by = (tag) => cards.find((c) => c.tag === tag);

  it('только известные и целые темы; серия викторины добавлена', () => {
    assert.deepEqual(cards.map((c) => c.tag).sort(), ['calza', 'dudo', 'endgame', 'ladder', 'lastDie', 'palifico', 'quizSeries', 'raise'].sort());
  });
  it('уровни и названия с заглавной буквы', () => {
    assert.equal(by('dudo').level, 'mastered');
    assert.equal(by('raise').level, 'good');
    assert.equal(by('endgame').level, 'shaky');
    assert.equal(by('palifico').level, 'weak');
    assert.equal(by('calza').level, 'few');
    assert.equal(by('dudo').label, 'Проверки ставок');
    assert.equal(by('lastDie').label, 'Игра на последнем кубике');
  });
  it('единица счёта: ответы у чтения и викторины, решения у остальных; догадка — только у викторины', () => {
    const q = skillCards({ byTag: { read: { n: 10, good: 5 }, quizHold: { n: 10, good: 5 }, endgame: { n: 10, good: 5 } } });
    const u = (t) => q.find((c) => c.tag === t);
    assert.equal(u('read').unit, 'answers');
    assert.equal(u('quizHold').unit, 'answers');
    assert.equal(u('endgame').unit, 'decisions');
    assert.equal(u('endgame').baseline, null);
    assert.equal(u('quizHold').baseline, QUIZ_BASELINE.quizHold);
    assert.equal(by('quizSeries').unit, 'answers');
  });
  it('режим тренировки есть у тем, где он определён', () => {
    assert.equal(by('lastDie').mode, 'solo');
    assert.equal(by('palifico').mode, 'nowild');
    assert.equal(by('dudo').mode, null);
  });
  it('серия викторины: уровень, вывод и динамика', () => {
    const s = by(SERIES_TAG);
    assert.equal(s.n, 20);
    assert.equal(s.good, 14);
    assert.equal(s.trend, 'Лучше прошлой серии: было 9 из 20');
    assert.equal(s.mode, 'quiz');
    assert.equal(s.prelim, false);
  });
  it('порядок: освоено, получается, нестабильно, слабо, мало данных; внутри — по доле', () => {
    const tags = cards.map((c) => c.tag);
    assert.ok(tags.indexOf('dudo') < tags.indexOf('raise'));
    assert.ok(tags.indexOf('raise') < tags.indexOf('endgame'));
    assert.ok(tags.indexOf('endgame') < tags.indexOf('palifico'));
    assert.ok(tags.indexOf('lastDie') < tags.indexOf('palifico'), 'слабые — от худших');
    assert.ok(tags.indexOf('palifico') < tags.indexOf('calza'));
    assert.ok(tags.indexOf('calza') < tags.indexOf('ladder'), '«мало данных» — от самых изученных');
  });
  it('пустой и мусорный профиль — пусто', () => {
    for (const v of [undefined, null, {}, [], 5, { byTag: [] }, { byTag: 5 }]) assert.deepEqual(skillCards(v), []);
  });
  it('исходный профиль не меняется', () => {
    const copy = JSON.stringify(stats);
    skillCards(stats);
    assert.equal(JSON.stringify(stats), copy);
  });
});

describe('groupCards', () => {
  it('освоено входит в «Получается», пустые группы скрыты, порядок групп фиксирован', () => {
    const mk = (tag, level) => ({ tag, level });
    const g = groupCards([mk('a', 'mastered'), mk('b', 'good'), mk('c', 'weak'), mk('d', 'few')]);
    assert.deepEqual(g.map((x) => x.group), ['good', 'weak', 'few']);
    assert.deepEqual(g[0].cards.map((c) => c.tag), ['a', 'b']);
    assert.equal(g[0].label, LEVEL_LABELS.good);
  });
  it('нет карточек — нет групп', () => {
    assert.deepEqual(groupCards([]), []);
  });
});

describe('skill_notes: пояснения на языке умений', () => {
  const TAGS = ['dudo', 'raise', 'calza', 'endgame', 'lastDie', 'palifico', 'ones', 'bigTable', 'read', 'readHand', 'ladder', 'quizLast', 'quizWeak', 'quizHold', 'quizCount'];
  it('у каждой темы есть три разных пояснения, и ни одно не повторяется у другой темы', async () => {
    const { SKILL_NOTES } = await import('../src/skill_notes.js');
    const all = [];
    for (const tag of TAGS) {
      for (const level of ['good', 'shaky', 'weak']) {
        const t = SKILL_NOTES[tag]?.[level];
        assert.ok(t && t.length > 20, `${tag}/${level}`);
        all.push(t);
      }
    }
    assert.equal(new Set(all).size, all.length, 'есть повторяющийся текст');
  });
  it('темы словаря совпадают с темами навыков', async () => {
    const { SKILL_NOTES } = await import('../src/skill_notes.js');
    const { WEAK_TAGS } = await import('../src/weak_spots.js');
    assert.deepEqual(Object.keys(SKILL_NOTES).sort(), [...WEAK_TAGS].sort());
  });
  it('нет слов про колебания и про то, чего мы не измеряем', async () => {
    const { SKILL_NOTES } = await import('../src/skill_notes.js');
    for (const lv of Object.values(SKILL_NOTES)) for (const t of Object.values(lv)) assert.doesNotMatch(t, /скач|нестабиль|Больше половины/);
  });
  it('skillNote: mastered как good; неизвестная тема и «мало данных» — пустая строка', async () => {
    const { skillNote } = await import('../src/skill_notes.js');
    assert.equal(skillNote('endgame', 'mastered'), skillNote('endgame', 'good'));
    assert.equal(skillNote('nope', 'weak'), '');
    assert.equal(skillNote('endgame', 'few'), '');
  });
  it('карточки разных слабых тем получают разные пояснения', () => {
    const cards = skillCards({ byTag: { endgame: { n: 20, good: 5 }, lastDie: { n: 20, good: 5 }, ones: { n: 20, good: 5 } } });
    const v = cards.map((c) => c.verdict);
    assert.equal(new Set(v).size, 3);
    assert.ok(v.every((x) => !/Больше половины/.test(x)));
  });
  it('предварительность в тексте вывода не повторяется; у «мало данных» вывод прежний', () => {
    assert.doesNotMatch(skillVerdict({ level: 'weak', n: 10, prelim: true, tag: 'endgame' }), /предварительн/);
    assert.match(skillVerdict({ level: 'few', n: 5, tag: 'endgame' }), /хотя бы 8/);
  });
});

describe('focusCard', () => {
  it('совпадает с темой «требует внимания» в выводе тренера', async () => {
    const { focusCard } = await import('../src/skills.js');
    const { coachSummary } = await import('../src/coach.js');
    const stats = { n: 80, good: 40, byTag: { endgame: { n: 20, good: 5 }, ones: { n: 30, good: 12 }, palifico: { n: 20, good: 11 } } };
    assert.equal(focusCard(skillCards(stats)).tag, coachSummary({ stats, games: [], queue: [] }).attention.tag);
  });
  it('равная доля — где больше решений; пустой список и мусор — null', async () => {
    const { focusCard } = await import('../src/skills.js');
    const stats = { byTag: { endgame: { n: 20, good: 6 }, ones: { n: 30, good: 9 } } };
    assert.equal(focusCard(skillCards(stats)).tag, 'ones');
    assert.equal(focusCard([]), null);
    assert.equal(focusCard(null), null);
  });
});

describe('skillCounters: решения партий + режимы Тренажёра', () => {
  it('пример из резервной копии: Эндшпиль 7 в партиях + 10 в Тренажёре = 17, и навык уже оценён', async () => {
    const { skillCounters } = await import('../src/weak_spots.js');
    const stats = { byTag: { endgame: { n: 7, good: 7 }, raise: { n: 11, good: 11 } }, byMode: { classic: { n: 3, good: 3 }, endgame: { n: 10, good: 9 }, big: { n: 2, good: 1 } } };
    const c = skillCounters(stats);
    assert.deepEqual(c.endgame, { n: 17, good: 16 });
    assert.deepEqual(c.raise, { n: 11, good: 11 });
    assert.deepEqual(c.bigTable, { n: 2, good: 1 });
    const card = skillCards(stats).find((x) => x.tag === 'endgame');
    assert.equal(card.n, 17);
    assert.notEqual(card.level, 'few');
  });
  it('все четыре режима попадают в свои темы; «Классика», «Лестница» и неизвестные режимы — нет', async () => {
    const { skillCounters, TRAINER_MODE_TAG } = await import('../src/weak_spots.js');
    assert.deepEqual(TRAINER_MODE_TAG, { endgame: 'endgame', solo: 'lastDie', nowild: 'palifico', big: 'bigTable' });
    const c = skillCounters({ byTag: { ladder: { n: 5, good: 4 } }, byMode: { solo: { n: 3, good: 2 }, nowild: { n: 4, good: 4 }, classic: { n: 9, good: 9 }, ladder: { n: 5, good: 4 }, x: { n: 1, good: 1 } } });
    assert.deepEqual(c, { ladder: { n: 5, good: 4 }, lastDie: { n: 3, good: 2 }, palifico: { n: 4, good: 4 } });
  });
  it('профиль не меняется; мусор и пустые данные не ломают подсчёт', async () => {
    const { skillCounters } = await import('../src/weak_spots.js');
    const stats = { byTag: { endgame: { n: 7, good: 7 } }, byMode: { endgame: { n: 10, good: 9 } } };
    const copy = JSON.stringify(stats);
    skillCounters(stats);
    assert.equal(JSON.stringify(stats), copy);
    assert.deepEqual(skillCounters(null), {});
    assert.deepEqual(skillCounters({ byTag: [], byMode: 'x' }), {});
    assert.deepEqual(skillCounters({ byMode: { endgame: { n: 3, good: 5 } } }), {}, 'good больше n — пропущено');
    assert.deepEqual(skillCounters({ byTag: { endgame: { n: 'a' } }, byMode: { endgame: { n: 2, good: 1 } } }).endgame, { n: 2, good: 1 });
  });
  it('следующий шаг тоже видит решения Тренажёра: слабый Эндшпиль только по режиму', async () => {
    const { nextStep } = await import('../src/next_step.js');
    const r = nextStep({ stats: { n: 20, good: 5, byTag: {}, byMode: { endgame: { n: 20, good: 5 } } }, games: [], queue: [] });
    assert.match(r.text, /Эндшпиль/i);
  });
});

describe('«Чтение ставок» оценивается относительно «Да» на всё', () => {
  it('100 % верных при 87 % у «Да» на всё — только хорошо, 80 % — уже слабое место (хуже догадки)', async () => {
    const { READ_BASELINE } = await import('../src/weak_spots.js');
    const { baselineOf } = await import('../src/skills.js');
    assert.equal(baselineOf('read'), READ_BASELINE);
    assert.equal(baselineOf('endgame'), undefined);
    const weak = skillCards({ byTag: { read: { n: 30, good: 24 } } })[0];
    assert.equal(weak.level, 'weak');
    assert.equal(weak.baseline, READ_BASELINE);
    assert.equal(weak.unit, 'answers');
    const hi = skillCards({ byTag: { read: { n: 30, good: 30 } } })[0];
    assert.notEqual(hi.level, 'weak');
  });
  it('карточка называет догадку «Да» на всё, а не «всегда одно и то же»; группа называет чтение вскрытия', async () => {
    const { skillsHtml } = await import('../src/ui/skills_view.js');
    const h = skillsHtml({ byTag: { read: { n: 30, good: 28 } } });
    assert.match(h, /«Да» на всё: 87\s?%/);
    assert.doesNotMatch(h, /всегда одно и то же: 87/);
    assert.match(h, /чтение вскрытия — по сравнению с догадкой/);
  });
});
