// verdict.test.js — общий формат вердикта в упражнениях.
import { describe, it } from 'node:test';
import assert from 'node:assert';
import { verdictHtml } from '../src/verdict.js';

describe('verdictHtml', () => {
  it('верный ответ: отметка ✓, слово и пояснение', () => {
    assert.equal(verdictHtml({ ok: true, title: 'Верно', text: 'ставка 6.' }),
      '<p class="exercise-verdict is-ok"><span class="quiz-mark">✓</span> <b>Верно</b>: ставка 6.</p>');
  });

  it('неверный ответ: отметка ✗ и класс is-bad', () => {
    const html = verdictHtml({ ok: false, title: 'Неверно', text: 'нужно 7.' });
    assert.match(html, /exercise-verdict is-bad/);
    assert.match(html, /✗/);
  });

  it('без пояснения двоеточия нет, дополнительный класс добавляется', () => {
    const html = verdictHtml({ ok: true, title: 'Угадано', cls: 'read-q-verdict' });
    assert.equal(html, '<p class="exercise-verdict is-ok read-q-verdict"><span class="quiz-mark">✓</span> <b>Угадано</b></p>');
  });

  it('слово экранируется, пояснение — готовая разметка', () => {
    const html = verdictHtml({ ok: true, title: '<i>x</i>', text: '<b>1</b>' });
    assert.match(html, /<b>&lt;i&gt;x&lt;\/i&gt;<\/b>: <b>1<\/b>/);
  });
});
