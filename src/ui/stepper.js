// src/ui/stepper.js — поля «− число +»: кнопки по бокам, стрелки ↑/↓ в поле, автоповтор при удержании.
// Разметка: <div data-stepper data-min data-max data-step data-decimals> <button data-step-dir="-1"> <input> <button data-step-dir="1"> </div>.
// Само поле остаётся обычным: число можно вписать с клавиатуры.

import { stepValue } from '../stepper.js';

const HOLD_DELAY = 400;   // мс до начала автоповтора
const HOLD_EVERY = 110;   // мс между шагами при удержании

const num = (v) => (v === undefined || v === '' ? undefined : Number(v));

/** Подключает все степперы внутри root; повторный вызов не дублирует обработчики. */
export function setupSteppers(root = document) {
  root.querySelectorAll('[data-stepper]').forEach((box) => {
    if (box.dataset.stepperReady) return;
    const input = box.querySelector('input');
    if (!input) return;
    box.dataset.stepperReady = '1';
    const opt = () => ({
      min: num(box.dataset.min), max: num(box.dataset.max),
      step: num(box.dataset.step), decimals: num(box.dataset.decimals),
    });
    const apply = (dir) => {
      input.value = stepValue(input.value, dir, opt());
      input.dispatchEvent(new Event('input', { bubbles: true }));
    };

    let delay = null;
    let timer = null;
    const stop = () => { clearTimeout(delay); clearInterval(timer); delay = null; timer = null; };

    box.querySelectorAll('[data-step-dir]').forEach((btn) => {
      const dir = Number(btn.dataset.stepDir) < 0 ? -1 : 1;
      btn.addEventListener('pointerdown', (e) => {
        if (e.button > 0) return;
        apply(dir);
        stop();
        delay = setTimeout(() => { timer = setInterval(() => apply(dir), HOLD_EVERY); }, HOLD_DELAY);
      });
      ['pointerup', 'pointercancel', 'pointerleave', 'blur'].forEach((ev) => btn.addEventListener(ev, stop));
      // Клавиатура (Enter/пробел) даёт click без указателя; клик мышью и пальцем уже учтён в pointerdown.
      btn.addEventListener('click', (e) => { if (e.detail === 0) apply(dir); });
      btn.addEventListener('contextmenu', (e) => e.preventDefault());   // долгое нажатие пальцем — не меню
    });

    input.addEventListener('keydown', (e) => {
      if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
      e.preventDefault();
      apply(e.key === 'ArrowUp' ? 1 : -1);
    });
  });
}
