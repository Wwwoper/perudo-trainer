// src/stepper.js — шаг значения для полей «− число +» (без DOM).
// Пустое или нечисловое поле — не якорь: любое нажатие ставит минимум, а не «подсказывает» ответ.
// Дроби считаются в целых долях, поэтому 0.1 + 0.2 не даёт 0.30000000000000004.

const clean = (v) => String(v ?? '').trim().replace(',', '.');

/**
 * Следующее значение поля после нажатия «−» (dir < 0) или «+» (dir > 0).
 * Значение вне сетки шага притягивается к ближайшему узлу сетки в сторону нажатия: 5.3 + шаг 0.5 → 5.5, 5.3 − шаг 0.5 → 5.
 * @param {string|number|null} raw текущий текст поля
 * @param {number} dir направление: отрицательное — меньше, остальное — больше
 * @param {{min?:number, max?:number, step?:number, decimals?:number}} [opt]
 * @returns {string} новое значение: точка как разделитель, без хвостовых нулей
 */
export function stepValue(raw, dir, opt = {}) {
  const decimals = Math.max(0, Math.min(6, Math.trunc(opt.decimals) || 0));
  const scale = 10 ** decimals;
  const min = Number.isFinite(opt.min) ? opt.min : 0;
  const max = Number.isFinite(opt.max) ? Math.max(opt.max, min) : Infinity;
  const stepRaw = Number.isFinite(opt.step) && opt.step > 0 ? opt.step : 1 / scale;
  const s = Math.max(1, Math.round(stepRaw * scale));
  const lo = Math.round(min * scale);
  const hi = Number.isFinite(max) ? Math.round(max * scale) : Infinity;
  const fmt = (n) => String(Number((n / scale).toFixed(decimals)));

  const text = clean(raw);
  if (!/^\d+(\.\d+)?$/.test(text)) return fmt(lo);
  const v = Math.round(Number(text) * scale);
  const next = dir < 0 ? Math.ceil(v / s) * s - s : Math.floor(v / s) * s + s;
  return fmt(Math.min(hi, Math.max(lo, next)));
}
