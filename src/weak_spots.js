// weak_spots.js — «Навыки»: выбор слабых тем по счётчикам решений (byTag).
//
// Чистый модуль: получает объект профиля вида { метка: { n, good } } и возвращает данные для показа.
// «Слабое место» — по шансу ставки в текущей модели, а не оценка выигрыша; решает число решений:
// тема с малой выборкой отдельно помечается «пока мало данных» и в слабые не попадает.

import { MOMENT_TAGS, TAG_LABELS } from './moments.js';
import { QUIZ_LABELS, QUIZ_BASELINE } from './quiz_stats.js';
import { HAND_TAG } from './read_drill.js';

/** Тема «чтение ставок»: копится из упражнения «Читай вскрытие», в метки решений партии не входит. */
export const READ_TAG = 'read';
/** Тема «чтение рук по ставкам»: копится только из упражнения «Читай вскрытие» (вопрос «0–1 или 2 и больше»). */
export { HAND_TAG };
/**
 * Лучшая постоянная догадка в «Читай вскрытие» с вопросом «0–1 или 2 и больше»: один и тот же ответ на всё верен
 * примерно в половине случаев. Считается по учебным раундам; tests/read_drill.test.js пересчитывает константу.
 */
export const HAND_BASELINE = 0.53;
/**
 * Лучшая постоянная догадка в «Читай вскрытие»: ответ «Да» на каждый вопрос верен примерно в 87 % случаев
 * (у игрока 2–5 кубиков, «хотя бы один нужный» почти всегда есть). Константа считается по учебным раундам;
 * tests/read_drill.test.js пересчитывает её и следит, чтобы она не разошлась с реальностью.
 */
export const READ_BASELINE = 0.87;
/** Тема «торги с несколькими соперниками»: копится из режима «Лестница ставок», в метки решений партии не входит. */
export const LADDER_TAG = 'ladder';
const QUIZ_TAG_LIST = Object.keys(QUIZ_LABELS);
export const WEAK_TAGS = [...MOMENT_TAGS, READ_TAG, HAND_TAG, LADDER_TAG, ...QUIZ_TAG_LIST];
export const WEAK_LABELS = { ...TAG_LABELS, [READ_TAG]: 'догадки «есть ли цифра» по ставке', [HAND_TAG]: 'чтение рук по ставкам', [LADDER_TAG]: 'торги с несколькими соперниками', ...QUIZ_LABELS };

/**
 * Режимы Тренажёра, чьи решения идут в навык: у режима и у навыка одно правило верного ответа («ход проходит порог шанса»),
 * а кнопка «Тренировать» в навыке ведёт именно в этот режим. «Лестница» и «Читай» сюда не входят: они уже пишут свою тему
 * в byTag сами, повторный счёт удвоил бы их. «Классика» не соответствует ни одной теме.
 */
export const TRAINER_MODE_TAG = Object.freeze({ endgame: 'endgame', solo: 'lastDie', nowild: 'palifico', big: 'bigTable' });

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const okCount = (c) => isObj(c) && Number.isInteger(c.n) && Number.isInteger(c.good) && c.n >= 0 && c.good >= 0 && c.good <= c.n;

/**
 * Счётчики тем для навыков: решения в партиях (byTag) плюс решения в Тренажёре по соответствующим режимам (byMode).
 * Профиль не меняется и в хранилище ничего не дописывается: сумма считается при показе, поэтому уже накопленные
 * решения Тренажёра сразу учитываются. Некорректные счётчики пропускаются.
 * @param {{byTag?: object, byMode?: object}} stats профиль
 * @returns {Record<string, {n: number, good: number}>}
 */
export function skillCounters(stats) {
  const out = {};
  const tags = isObj(stats?.byTag) ? stats.byTag : {};
  for (const [tag, c] of Object.entries(tags)) out[tag] = okCount(c) ? { n: c.n, good: c.good } : c;
  const modes = isObj(stats?.byMode) ? stats.byMode : {};
  for (const [mode, tag] of Object.entries(TRAINER_MODE_TAG)) {
    const m = modes[mode];
    if (!okCount(m) || m.n === 0) continue;
    const base = okCount(out[tag]) ? out[tag] : { n: 0, good: 0 };
    out[tag] = { n: base.n + m.n, good: base.good + m.good };
  }
  return out;
}

/** Минимум решений по теме, чтобы делать вывод. */
export const MIN_DECISIONS = 8;
/** Сколько слабых тем показывать. */
export const MAX_WEAK = 3;

/** Режим тренажёра, в котором можно потренировать тему. У остальных тем кнопки нет. */
export const TRAIN_MODE = {
  endgame: 'endgame',
  lastDie: 'solo',
  palifico: 'nowild',
  bigTable: 'big',
  [HAND_TAG]: 'read',   // не режим тренажёра, а упражнение «Читай вскрытие»
  [LADDER_TAG]: 'ladder',
  ...Object.fromEntries(QUIZ_TAG_LIST.map((t) => [t, 'quiz'])),   // тоже упражнение: викторина «Читай стол»
};

const isCount = (v) => Number.isInteger(v) && v >= 0;

/**
 * @param {object} byTag счётчики по меткам; мусор и неизвестные метки пропускаются
 * @returns {{weak: object[], pending: object[]}}
 *   weak — до limit тем с самой низкой долей верных (только те, где есть ошибки):
 *     {tag, label, n, good, share, mode|null}, от слабых к менее слабым;
 *   pending — темы с числом решений меньше minN: {tag, label, n}
 */
export function weakSpots(byTag, { minN = MIN_DECISIONS, limit = MAX_WEAK } = {}) {
  const weak = [];
  const pending = [];
  const src = byTag && typeof byTag === 'object' && !Array.isArray(byTag) ? byTag : {};
  for (const tag of WEAK_TAGS) {
    const s = src[tag];
    if (!s || !isCount(s.n) || !isCount(s.good) || s.good > s.n || s.n === 0) continue;
    const label = WEAK_LABELS[tag];
    if (s.n < minN) { pending.push({ tag, label, n: s.n }); continue; }
    const baseline = QUIZ_BASELINE[tag];
    // темы викторины слабые, только если вы отвечаете хуже лучшей постоянной догадки; остальные — при любой ошибке
    if (baseline !== undefined ? s.good / s.n >= baseline : s.good === s.n) continue;
    weak.push({ tag, label, n: s.n, good: s.good, share: s.good / s.n, mode: TRAIN_MODE[tag] || null, ...(baseline !== undefined ? { baseline } : {}) });
  }
  weak.sort((a, b) => a.share - b.share || b.n - a.n);
  return { weak: weak.slice(0, Math.max(0, limit)), pending };
}
