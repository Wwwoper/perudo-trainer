// result_stats.js — сводка решений в карточке итога партии одной строкой.
// Чистый модуль: без DOM. Победитель и раунд названы в баннере итога, здесь их не повторяем.

import { plural } from './config_summary.js';

const NOTE =
  'Точность считается по шансу ставки с учётом ваших кубиков: «верно» — целое очко, «спорно» — половина, ' +
  '«ошибка» — ноль. Это сравнение по вероятности, а не оценка выигрыша.';

/**
 * Точность по модели: верные решения целиком, спорные наполовину. Без решений — null.
 * @param {{good:number, meh:number, bad:number}} c
 */
export function accuracyOf({ good = 0, meh = 0, bad = 0 } = {}) {
  const n = good + meh + bad;
  return n ? (good + 0.5 * meh) / n : null;
}

/**
 * HTML сводки: «Решения партии» и одна строка «точность · N решений · ✓ · ~ · ✗»; пояснение — под кнопкой ⓘ.
 * @param {{good:number, meh:number, bad:number}} c
 * @param {(x:number)=>string} fmtPct форматирование доли
 */
export function resultStatsHtml(c, fmtPct) {
  const good = Math.max(0, c?.good | 0);
  const meh = Math.max(0, c?.meh | 0);
  const bad = Math.max(0, c?.bad | 0);
  const n = good + meh + bad;
  if (!n) return '<b class="result-title">Решения партии</b><p class="result-stats muted">Решений за партию не записано.</p>';
  const acc = accuracyOf({ good, meh, bad });
  return '<b class="result-title">Решения партии</b>' +
    '<p class="result-stats">' +
    `<span>Точность по модели <b>${fmtPct(acc)}</b></span>` +
    `<span>${n} ${plural(n, ['решение', 'решения', 'решений'])}: ` +
    `<span class="ok">✓ ${good}</span> · <span class="meh">~ ${meh}</span> · <span class="bad">✗ ${bad}</span></span>` +
    '<button type="button" class="info-btn" data-result-info aria-expanded="false" aria-label="Как считается точность">ⓘ</button>' +
    '</p>' +
    `<p class="muted result-note" hidden>${NOTE}</p>`;
}

/** Кнопка ⓘ раскрывает и прячет пояснение (делегирование на карточку). */
export function setupResultStats(card) {
  card?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-result-info]');
    if (!btn) return;
    const note = card.querySelector('.result-note');
    if (!note) return;
    note.hidden = !note.hidden;
    btn.setAttribute('aria-expanded', String(!note.hidden));
  });
}
