// verdict.js — общий формат вердикта в упражнениях: отметка, слово («Верно», «Неверно», «Угадано») и пояснение.
import { verdictMark } from './quiz_text.js';

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/**
 * Строка вердикта. `title` — слово (экранируется), `text` — готовая разметка пояснения (вставляется как есть).
 * Цвет получают отметка и слово, пояснение остаётся основным цветом текста; смысл не держится на цвете одном.
 */
export function verdictHtml({ ok, title, text = '', cls = '' }) {
  const tone = ok ? 'ok' : 'bad';
  const extra = cls ? ` ${cls}` : '';
  return `<p class="exercise-verdict is-${tone}${extra}"><span class="quiz-mark">${verdictMark(tone)}</span> ` +
    `<b>${esc(title)}</b>${text ? `: ${text}` : ''}</p>`;
}
