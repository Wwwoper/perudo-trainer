// src/ui/settings_help.js — пояснения к настройкам партии для новичка.

import { $ } from './common.js';
import { effectiveExplain } from '../assist.js';
import { BOT_DELAYS } from '../bot_pace.js';
import { plural } from '../config_summary.js';

/** Что делает каждый режим помощи (совпадает с createAssistConfig в assist.js). Название режима не повторяется: оно уже в списке. */
export const ASSIST_HELP = {
  novice: 'Видны шансы и совет, как сходить. Лучше всего для знакомства с игрой.',
  training: 'Видны шансы по вашим кубикам, решения вы принимаете сами.',
  game: 'Как за настоящим столом: без шансов и подсказок во время партии.',
};

/** Что значит каждое значение «Объяснений». */
export const EXPLAIN_HELP = {
  off: 'Разбора ходов не будет: остаются только шансы и подсказки режима помощи.',
  after: 'После вашего хода: что вы выбрали, чем это закончилось и что стоило заметить.',
  full: 'Перед ходом: факты о ситуации за столом. После хода: разбор.',
};

/** Что значит «По режиму» для каждого режима помощи (совпадает с effectiveExplain). */
export const AUTO_EXPLAIN_NAMES = { off: 'выключены', after: 'после хода', full: 'до и после хода' };

/** Текст пункта «По режиму — …» в списке «Объяснения ходов». */
export function autoExplainLabel(assist) {
  return `По режиму — ${AUTO_EXPLAIN_NAMES[effectiveExplain(assist, 'auto')]}`;
}

/** Почему «Подробность объяснений» недоступна, когда объяснений не будет. */
export const DEPTH_OFF_NOTE = 'Недоступно: объяснения выключены.';

/** Названия темпа ходов ботов. */
export const PACE_NAMES = { step: 'Пошагово', slow: 'Медленно', normal: 'Средне', fast: 'Быстро' };

/** Значок скорости на кнопке темпа: шевроны по числу «передач», у «Шага» — треугольник «вперёд по кнопке». */
export const PACE_ICONS = { step: '▸', slow: '›', normal: '››', fast: '›››' };

/** Слово на кнопке темпа: «Шаг», «Медленно», «Средне», «Быстро» (названия как в сводке партии, «Пошагово» сокращено до «Шаг»). */
export function paceButtonText(speed) {
  if (speed === 'step') return 'Шаг';
  return Object.hasOwn(PACE_NAMES, speed) ? PACE_NAMES[speed] : PACE_NAMES.normal;
}

/** Целые секунды словами: «около 3 секунд»; меньше полусекунды — «почти без паузы». Без дробной части. */
function paceHow(key) {
  if (key === 'step') return 'каждый ход бота по вашей кнопке';
  const ms = BOT_DELAYS[key] ?? BOT_DELAYS.normal;
  if (ms < 500) return 'почти без паузы между ходами';
  const sec = Math.round(ms / 1000);
  return `пауза около ${sec} ${plural(sec, ['секунды', 'секунд', 'секунд'])} между ходами`;
}

/** Подпись выбранного темпа: «Средне — пауза около 1 секунды между ходами». */
export function paceCaption(speed) {
  const key = Object.hasOwn(PACE_NAMES, speed) ? speed : 'normal';
  return `${PACE_NAMES[key]} — ${paceHow(key)}`;
}

/** Подробность объяснений. */
export const DEPTH_HELP = {
  short: 'Главные факты о ситуации и ходе.',
  detailed: 'Ещё сравнение с другими ходами и ход ставок за раунд.',
};

/** Короткая подпись под «Боты запоминают мою игру»; forgot — сразу после сброса. */
export function memoryHelpText(on, forgot = false) {
  if (forgot) return 'Готово: боты забыли ваши ставки.';
  return on
    ? 'Боты подстраиваются под то, как вы блефуете.'
    : 'Выключено: боты ваши ставки не запоминают, накопленное сохраняется.';
}

/** «Подробнее о памяти»: сколько ставок проверено и какая доля ложных; старые наблюдения теряют вес. */
export function memoryDetailsText(stats) {
  if (!stats.challenged) return 'Пока ни одна ваша ставка не проверена. Старые наблюдения со временем теряют вес.';
  const part = stats.challenged < 3 ? 'данных пока мало' : `ложных ≈ ${stats.bluffPct}%`;
  return `Проверено ставок: ${stats.challenged}, ${part}. Старые наблюдения теряют вес.`;
}

/** Подсказка к «Показывать стили ботов». */
export function stylesHelpText(shown) {
  return shown
    ? 'Включено: рядом с аватаром виден значок стиля бота.'
    : 'Выключено: значка стиля нет. Стили раскроются в конце партии.';
}

/** Как в режиме «Игра» объяснения работают независимо от выбора. */
export const EXPLAIN_GAME_NOTE = 'В режиме «Игра» объяснения появятся только после окончания партии.';

/** Текст под списком «Объяснения»: для «Как у режима помощи» показывается то, что получится на самом деле. */
export function explainHelpText(assist, explain) {
  const eff = effectiveExplain(assist, explain);
  return `${EXPLAIN_HELP[eff]}${assist === 'game' && eff !== 'off' ? ` ${EXPLAIN_GAME_NOTE}` : ''}`;
}

/** Подпись под списком «Режим помощи» обновляется при выборе. */
export function setupSettingsHelp() {
  const sel = $('#gAssist');
  const help = $('#gAssistHelp');
  if (!sel || !help) return;
  const update = () => { help.textContent = ASSIST_HELP[sel.value] || ''; };
  sel.addEventListener('change', update);
  update();

  const depth = $('#gExplainDepth');
  const depthHelp = $('#gDepthHelp');
  if (depth && depthHelp) {
    const updateDepth = () => {
      const off = effectiveExplain(sel.value, $('#gExplain')?.value) === 'off';
      depth.disabled = off;
      depthHelp.textContent = off ? DEPTH_OFF_NOTE : (DEPTH_HELP[depth.value] || '');
    };
    depth.addEventListener('change', updateDepth);
    sel.addEventListener('change', updateDepth);
    $('#gExplain')?.addEventListener('change', updateDepth);
    updateDepth();
  }

  const ex = $('#gExplain');
  const exHelp = $('#gExplainHelp');
  if (!ex || !exHelp) return;
  const auto = ex.querySelector('option[value="auto"]');
  const updateExplain = () => {
    exHelp.textContent = explainHelpText(sel.value, ex.value);
    if (auto) auto.textContent = autoExplainLabel(sel.value);
  };
  sel.addEventListener('change', updateExplain);
  ex.addEventListener('change', updateExplain);
  updateExplain();
}

/** Подсказка к «Показывать стили ботов» меняется вместе с переключателем. */
export function setupStylesHelp() {
  const box = $('#gShowStylesOpt');
  const info = $('#gShowStylesInfo');
  if (!box || !info) return;
  const icon = $('#gStyleSampleIcon');
  const update = () => {
    info.textContent = stylesHelpText(box.checked);
    if (icon) icon.hidden = !box.checked;   // образец: значок стиля виден только когда стили показаны
  };
  box.addEventListener('change', update);
  update();
}
