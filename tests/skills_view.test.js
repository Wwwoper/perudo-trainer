// skills_view.test.js — блок «Навыки»: карточки по группам.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { skillsHtml, skillCardHtml, groupHint } from '../src/ui/skills_view.js';
import { skillCards } from '../src/skills.js';

const N = ' ';
const one = (byTag, tag) => skillCardHtml(skillCards({ byTag }).find((c) => c.tag === tag));

describe('skillsHtml', () => {
  it('нет данных — заголовок, пояснение и подсказка, групп нет', () => {
    const h = skillsHtml({});
    assert.match(h, /Навыки/);
    assert.match(h, /после нескольких партий/);
    assert.equal(h.includes('skill-group'), false);
  });

  it('группы идут по порядку, пустые скрыты, освоенное — в «Получается»', () => {
    const h = skillsHtml({ byTag: { dudo: { n: 60, good: 55 }, endgame: { n: 10, good: 6 }, palifico: { n: 10, good: 3 }, calza: { n: 3, good: 1 } } });
    const groups = [...h.matchAll(/data-group="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(groups, ['good', 'shaky', 'weak', 'few']);
    assert.equal(skillsHtml({ byTag: { endgame: { n: 10, good: 3 } } }).includes('data-group="good"'), false);
  });

  it('слабая тема: процент целым, число решений, кнопка только у темы с режимом', () => {
    const h = skillsHtml({ byTag: { endgame: { n: 10, good: 4 }, dudo: { n: 10, good: 3 } } });
    assert.match(h, new RegExp(`40${N}%`));
    assert.match(h, /10 решений/);
    assert.equal((h.match(/data-train="/g) || []).length, 1);
    assert.match(h, /data-train="endgame"/);
  });

  it('освоенное и устойчивое тренировать не предлагается', () => {
    const h = skillsHtml({ byTag: { endgame: { n: 60, good: 55 }, lastDie: { n: 20, good: 14 } } });
    assert.equal(h.includes('data-train'), false);
    assert.match(h, /· освоено/);
    assert.match(h, /Получается/);
  });

  it('мало данных: прочерк вместо процента, число решений и кнопка, если есть режим', () => {
    const h = one({ lastDie: { n: 3, good: 1 } }, 'lastDie');
    assert.match(h, /skill-pct">—</);
    assert.match(h, /3 решения/);
    assert.match(h, /хотя бы 8 решений, сейчас 3/);
    assert.match(h, /data-train="solo"/);
    assert.doesNotMatch(h, /skill-meter|--share/);
  });

  it('чтение ставок и викторина: «ответы», догадка, кнопка в упражнение', () => {
    const read = one({ readHand: { n: 10, good: 3 } }, 'readHand');
    assert.match(read, new RegExp(`30${N}%`));
    assert.match(read, /10 ответов/);
    assert.match(read, /data-train="read"/);
    const quiz = one({ quizWeak: { n: 10, good: 2 } }, 'quizWeak');
    assert.match(quiz, new RegExp(`20${N}%`));
    assert.match(quiz, new RegExp(`всегда одно и то же: 40${N}%`));
    assert.match(quiz, /data-train="quiz"/);
  });

  it('торги с несколькими соперниками ведут в режим «ladder»', () => {
    const h = one({ ladder: { n: 10, good: 4 } }, 'ladder');
    assert.match(h, /Торги с несколькими соперниками/);
    assert.match(h, /data-train="ladder"/);
  });

  it('предварительный результат помечен в строке под названием; полосы прогресса и названия уровня в карточке нет', () => {
    const h = one({ endgame: { n: 10, good: 6 } }, 'endgame');
    assert.match(h, /skill-meta">10 решений · предварительно</);
    assert.doesNotMatch(h, /skill-meter|--share|skill-level|Есть над чем поработать/);
    assert.doesNotMatch(h, /Результат предварительный/);
    assert.match(h, /is-shaky/);
  });

  it('динамика серии «Читай стол» показана в карточке', () => {
    const h = skillsHtml({ quizLast: { correct: 14, total: 20, points: 0, max: 0, guess: 0 }, quizPrev: { correct: 9, total: 20, points: 0, max: 0, guess: 0 } });
    assert.match(h, /Лучше прошлой серии: было 9 из 20/);
    assert.match(h, /20 ответов/);
  });

  it('текст экранируется', () => {
    const h = skillsHtml({ byTag: { endgame: { n: 10, good: 1 } } });
    assert.equal(h.includes('<script'), false);
  });
});

describe('groupHint: подписи диапазонов групп', () => {
  const card = (baseline) => ({ baseline });
  it('у обычных тем — только диапазон', () => {
    assert.equal(groupHint({ group: 'shaky', cards: [card(null)] }), '50–64 %');
    assert.equal(groupHint({ group: 'weak', cards: [card(null)] }), 'ниже 50 %');
  });
  it('если в группе есть тема викторины, сказано, что её граница — сравнение с догадкой', () => {
    assert.match(groupHint({ group: 'shaky', cards: [card(null), card(0.55)] }), /^50–64 %; викторина и чтение вскрытия — по сравнению с догадкой$/);
    assert.match(groupHint({ group: 'good', cards: [card(0.4)] }), /по сравнению с догадкой/);
  });
  it('у группы «мало данных» подпись не меняется', () => {
    assert.doesNotMatch(groupHint({ group: 'few', cards: [card(0.55)] }), /догадк/);
  });
  it('в разметке группы подпись появляется только при теме викторины', () => {
    const h = skillsHtml({ byTag: { quizWeak: { n: 20, good: 12 } } });
    assert.match(h, /по сравнению с догадкой/);
    assert.doesNotMatch(skillsHtml({ byTag: { endgame: { n: 20, good: 12 } } }), /по сравнению с догадкой/);
  });
  it('названия групп не обещают анализ колебаний', () => {
    assert.doesNotMatch(skillsHtml({ byTag: { endgame: { n: 20, good: 11 } } }), /[Нн]естабильн|скачет/);
  });
});

describe('главный навык', () => {
  const stats = { byTag: { endgame: { n: 20, good: 5 }, lastDie: { n: 20, good: 8 }, ones: { n: 30, good: 20 }, palifico: { n: 20, good: 11 } } };
  it('выделена ровно одна карточка — самая слабая; у неё бейдж и главная кнопка', () => {
    const h = skillsHtml(stats);
    assert.equal((h.match(/is-main/g) || []).length, 1);
    assert.equal((h.match(/Главное сейчас/g) || []).length, 1);
    const card = h.match(/<article class="skill-card is-weak is-main">.*?<\/article>/s)[0];
    assert.match(card, /Эндшпиль/);
    assert.match(card, /skill-train btn-primary/);
  });
  it('у остальных слабых нет бейджа и главной кнопки, но тренировка доступна', () => {
    const h = skillsHtml(stats);
    const other = h.match(/<article class="skill-card is-weak">.*?<\/article>/s)[0];
    assert.match(other, /Игра на последнем кубике/);
    assert.doesNotMatch(other, /Главное сейчас|btn-primary/);
    assert.match(other, /data-train="solo"/);
  });
  it('если слабых нет, главным становится самый слабый из «есть над чем поработать»', () => {
    const h = skillsHtml({ byTag: { endgame: { n: 20, good: 12 }, lastDie: { n: 20, good: 11 }, ones: { n: 30, good: 28 } } });
    assert.match(h.match(/<article class="skill-card is-shaky is-main">.*?<\/article>/s)[0], /последнем кубике/);
  });
  it('если слабых и средних нет, главного нет', () => {
    assert.doesNotMatch(skillsHtml({ byTag: { ones: { n: 30, good: 28 } } }), /is-main|Главное сейчас/);
  });
  it('серия викторины и «мало данных» главными не бывают', () => {
    assert.doesNotMatch(skillsHtml({ byTag: { endgame: { n: 5, good: 0 } }, quizLast: { correct: 3, total: 20 } }), /is-main/);
  });
});
