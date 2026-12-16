// src/ui/skills_view.js — блок «Навыки» во вкладке «Профиль»: карточки навыков по группам.

import { skillCards, groupCards, focusCard, MIN_DECISIONS } from '../skills.js';
import { fmtInt, pctText } from '../coach.js';
import { plural } from '../config_summary.js';
import { escapeHtml } from '../table.js';
import { $ } from './common.js';

const GROUP_HINT = {
  good: 'от 65 %, освоено — от 80 %',
  shaky: '50–64 %',
  weak: 'ниже 50 %',
  few: `меньше ${MIN_DECISIONS} решений — вывода нет`,
};
const QUIZ_HINT = 'викторина и чтение вскрытия — по сравнению с догадкой';

/** Подпись группы: диапазон процентов; у тем викторины границы другие (сравнение с догадкой), и это сказано прямо. */
export function groupHint(g) {
  const quiz = g.group !== 'few' && g.cards.some((c) => c.baseline !== null);
  return quiz ? `${GROUP_HINT[g.group]}; ${QUIZ_HINT}` : GROUP_HINT[g.group];
}
const NOTE = 'Доля решений, где шанс ставки был выше порога, по темам (в партиях и в режимах Тренажёра: Эндшпиль, Последний кубик, Без джокеров, Большой стол); для чтения ставок и викторины «Читай стол» — ' +
  'доля верных ответов в упражнении (у них сравнение с простой догадкой: «всегда одно и то же» или «Да» на всё).';
const EMPTY = 'Здесь появятся навыки после нескольких партий: тренажёр и игра покажут, что получается, а что нет.';
const TRAIN_LEVELS = new Set(['shaky', 'weak', 'few']);   // освоенное и устойчивое тренировать не предлагаем

const countText = (c) => `${fmtInt(c.n)} ${c.unit === 'answers' ? plural(c.n, ['ответ', 'ответа', 'ответов']) : plural(c.n, ['решение', 'решения', 'решений'])}`;

/** Карточка одного навыка. */
export function skillCardHtml(c, main = false) {
  const share = c.level === 'few' || c.share === null ? null : Math.round(c.share * 100);
  const prelim = (c.level === 'mastered' ? ' · освоено' : '') + (c.prelim ? ' · предварительно' : '');
  const guessWord = c.tag === 'read' ? '«Да» на всё' : 'всегда одно и то же';
  const guess = c.baseline !== null && c.level !== 'few' ? ` · ${guessWord}: ${pctText(c.baseline)}` : '';
  return `<article class="skill-card is-${c.level}${main ? ' is-main' : ''}">` +
    (main ? '<span class="skill-focus">Главное сейчас</span>' : '') +
    `<div class="skill-head"><h5 class="skill-name">${escapeHtml(c.label)}</h5>` +
    `<b class="skill-pct">${share === null ? '—' : pctText(c.share)}</b></div>` +
    `<div class="skill-meta">${countText(c)}${guess}${prelim}</div>` +
    `<p class="skill-verdict">${escapeHtml(c.verdict)}</p>` +
    (c.trend ? `<p class="skill-trend">${escapeHtml(c.trend)}</p>` : '') +
    (c.mode && TRAIN_LEVELS.has(c.level) ? `<button type="button" class="skill-train${main ? ' btn-primary' : ''}" data-train="${escapeHtml(c.mode)}">Тренировать</button>` : '') +
    '</article>';
}

/** HTML блока по профилю: заголовок, пояснение, группы карточек; пустые группы скрыты. */
export function skillsHtml(stats) {
  const cards = skillCards(stats);
  const main = focusCard(cards);
  const groups = groupCards(cards);
  let h = '<h3 class="skills-title">Навыки</h3>' + `<p class="muted skills-note">${NOTE}</p>`;
  if (!groups.length) return h + `<div class="card"><p class="skills-empty">${EMPTY}</p></div>`;
  for (const g of groups) {
    h += `<section class="card skill-group" data-group="${g.group}"><div class="skill-group-head">` +
      `<h4 class="skill-group-title">${escapeHtml(g.label)}</h4><span class="muted">${escapeHtml(groupHint(g))}</span></div>` +
      `<div class="skill-grid">${g.cards.map((c) => skillCardHtml(c, c === main)).join('')}</div></section>`;
  }
  return h;
}

export function renderSkills(stats) {
  const el = $('#stSkills');
  if (el) el.innerHTML = skillsHtml(stats);
}

/** onTrain(mode) — открывает режим тренажёра или упражнение. */
export function setupSkills(onTrain) {
  $('#stSkills')?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-train]');
    if (btn) onTrain?.(btn.dataset.train);
  });
}
