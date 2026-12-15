// coach.js — «Вывод тренера» наверху «Результатов»: короткий вывод, три факта, одно действие, итоги (без DOM).
//
// Берёт готовые данные: профиль, историю партий, очередь повторов. Уровни навыков и тренд даёт skills.js,
// действие по умолчанию — next_step.js (без пункта про слабую тему: её решает уровень навыка). Выводы касаются качества решений (шанс ставки выше порога),
// а не исхода партий, и не делаются по малой выборке.

import { skillCards, winTrend, SERIES_TAG, MIN_DECISIONS, TREND_MIN_WINDOW } from './skills.js';
import { summarize } from './stats_summary.js';
import { nextStep } from './next_step.js';
import { plural } from './config_summary.js';
import { skillNote } from './skill_notes.js';

export const COACH_TITLE = 'Вывод тренера';
const NBSP = ' ';

/** Целое число с неразрывными пробелами между тысячами: 1 240 → «1 240». */
export function fmtInt(n) {
  return String(Math.trunc(Number.isFinite(n) ? n : 0)).replace(/\B(?=(\d{3})+(?!\d))/g, NBSP);
}
/** Доля 0…1 как «68 %» (целый процент, неразрывный пробел). */
export const pctText = (x) => `${Math.round(x * 100)}${NBSP}%`;

const decisionsWord = (n) => plural(n, ['решение', 'решения', 'решений']);
const gamesWord = (n) => plural(n, ['партия', 'партии', 'партий']);
const isCount = (v) => Number.isInteger(v) && v >= 0;

const LEVEL_NOTE = { mastered: 'освоено', good: 'получается', shaky: 'есть над чем поработать', weak: 'слабое место' };
const factNote = (c) => `${pctText(c.share)} из ${fmtInt(c.n)} ${decisionsWord(c.n)} · ${LEVEL_NOTE[c.level]}${c.prelim ? ' · предварительно' : ''}`;

/** Как идёт тренажёр в целом: слово по доле верных решений. */
function overallWord(share) {
  if (share >= 0.8) return 'очень уверенно';
  if (share >= 0.65) return 'уверенно';
  if (share >= 0.5) return 'неровно';
  return 'пока неуверенно';
}

/**
 * @param {{stats?: object, games?: object[], queue?: unknown[]}} src
 * @returns {{lead: string, facts: {label: string, value: string, note: string}[],
 *            action: {label: string, train?: string, tab?: string}, totals: string,
 *            notes: {kind: string, label: string, text: string}[], strongest: object|null, attention: object|null}}
 */
export function coachSummary(src) {
  const { stats, games, queue } = src !== null && typeof src === 'object' ? src : {};
  const sum = summarize({ stats, games, queue });
  const n = isCount(stats?.n) ? stats.n : 0;
  const good = isCount(stats?.good) ? Math.min(stats.good, n) : 0;
  const cards = skillCards(stats).filter((c) => c.tag !== SERIES_TAG);
  const rated = cards.filter((c) => c.level !== 'few');
  const strongest = rated.filter((c) => c.level === 'mastered' || c.level === 'good')
    .sort((a, b) => b.share - a.share || b.n - a.n)[0] ?? null;
  const worse = (list) => list.sort((a, b) => a.share - b.share || b.n - a.n)[0] ?? null;
  const attention = worse(rated.filter((c) => c.level === 'weak')) ?? worse(rated.filter((c) => c.level === 'shaky'));

  // --- вывод ---
  let lead;
  if (n < MIN_DECISIONS) {
    lead = n === 0
      ? 'В Тренажёре пока нет решений.'
      : `Пока рано делать выводы: в Тренажёре ${n} ${decisionsWord(n)}. Для вывода по теме нужно хотя бы ${MIN_DECISIONS} решений в ней.`;
  } else {
    lead = `В Тренажёре вы решаете ${overallWord(good / n)}: ${pctText(good / n)} верных из ${fmtInt(n)}.`;
  }
  if (attention) lead += ` Больше всего внимания требует «${attention.label}».${attention.mode ? ' Потренируйте её.' : ''}`;
  else if (n >= MIN_DECISIONS && rated.length) lead += ' Слабых мест не видно.';
  else if (n === 0) lead += ' Решите несколько ситуаций, и здесь появятся выводы.';

  // --- три факта ---
  const trend = winTrend(games);
  const TREND_WORD = { up: 'Победы растут', down: 'Победы падают', same: 'Стабильно' };
  const trendFact = trend
    ? { value: TREND_WORD[trend.trend], note: `${pctText(trend.last)} в последних ${trend.window} партиях, раньше ${pctText(trend.prev)}` }
    : { value: 'Пока не считается', note: `нужно ${2 * TREND_MIN_WINDOW} партий` };
  const facts = [
    { label: 'Сильнее всего', ...(strongest ? { value: strongest.label, note: factNote(strongest) } : { value: 'Пока не определено', note: 'мало данных' }) },
    {
      label: 'Требует внимания',
      ...(attention ? { value: attention.label, note: factNote(attention) }
        : rated.length ? { value: 'Слабых мест нет', note: 'все оценённые темы получаются' }
          : { value: 'Пока не определено', note: 'мало данных' }),
    },
    { label: 'Тренд', ...trendFact },
  ];

  // --- действие: тема, требующая внимания, иначе рекомендация next_step ---
  const fallback = nextStep({ stats, games, queue }, { weak: false }).action;
  const action = attention?.mode ? { label: `Тренировать: ${attention.label}`, train: attention.mode } : fallback;

  // --- итоги мелкой строкой ---
  const g = sum.games;
  const parts = [
    n ? `${fmtInt(n)} ${decisionsWord(n)} в Тренажёре${sum.trainer.enough ? `, ${pctText(sum.trainer.rate)} верных` : ''}` : 'решений в Тренажёре нет',
    g.total ? `${fmtInt(g.total)} ${gamesWord(g.total)}${g.enough ? `, побед ${pctText(g.rate)}` : ''}` : 'партий нет',
    sum.queue ? `в очереди повторов ${fmtInt(sum.queue)} ${plural(sum.queue, ['ситуация', 'ситуации', 'ситуаций'])}` : 'очередь повторов пуста',
  ];
  // --- что получается и что нет, на языке умений ---
  const notes = [];
  if (strongest) notes.push({ kind: 'strong', label: 'Получается', text: skillNote(strongest.tag, strongest.level) });
  if (attention) notes.push({ kind: 'attention', label: 'Над чем поработать', text: skillNote(attention.tag, attention.level) });
  return { lead, facts, notes: notes.filter((x) => x.text), action, totals: parts.join(' · '), strongest, attention };
}
