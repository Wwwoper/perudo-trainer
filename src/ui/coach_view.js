// src/ui/coach_view.js — блок «Вывод тренера» наверху «Результатов».

import { coachSummary, COACH_TITLE } from '../coach.js';
import { escapeHtml } from '../table.js';
import { $ } from './common.js';

/** HTML блока: вывод, три факта, одна кнопка действия, итоги мелкой строкой. */
export function coachHtml(src) {
  const c = coachSummary(src);
  const a = c.action;
  const attr = a.train ? `data-coach-train="${escapeHtml(a.train)}"` : `data-coach-tab="${escapeHtml(a.tab)}"`;
  return `<h3 class="coach-title">${COACH_TITLE}</h3>` +
    `<p class="coach-lead">${escapeHtml(c.lead)}</p>` +
    '<div class="coach-facts">' + c.facts.map((f) =>
      `<div class="coach-fact"><span class="coach-fact-label">${escapeHtml(f.label)}</span>` +
      `<b class="coach-fact-value">${escapeHtml(f.value)}</b><span class="coach-fact-note">${escapeHtml(f.note)}</span></div>`).join('') + '</div>' +
    (c.notes.length ? '<ul class="coach-notes">' + c.notes.map((x) =>
      `<li class="is-${x.kind}"><b>${escapeHtml(x.label)}.</b> ${escapeHtml(x.text)}</li>`).join('') + '</ul>' : '') +
    `<button type="button" class="coach-act btn-primary" ${attr}>${escapeHtml(a.label)}</button>` +
    `<p class="coach-totals muted">${escapeHtml(c.totals)}</p>`;
}

export function renderCoach(src) {
  const el = $('#stCoach');
  if (el) el.innerHTML = coachHtml(src);
}

/** onTrain(mode) — как у «Навыки»; вкладку открывает по data-coach-tab. */
export function setupCoach(onTrain) {
  $('#stCoach')?.addEventListener('click', (e) => {
    const train = e.target.closest('[data-coach-train]')?.dataset.coachTrain;
    if (train) { onTrain?.(train); return; }
    const tab = e.target.closest('[data-coach-tab]')?.dataset.coachTab;
    if (tab) $(`.tab-btn[data-t="${tab}"]`)?.click();
  });
}
