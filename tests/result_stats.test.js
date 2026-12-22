import { test } from 'node:test';
import assert from 'node:assert/strict';
import { accuracyOf, resultStatsHtml } from '../src/result_stats.js';

const f = (x) => `${(x * 100).toFixed(1)}%`;

test('точность: спорные считаются за половину, без решений — null', () => {
  assert.equal(accuracyOf({ good: 20, meh: 3, bad: 1 }), (20 + 1.5) / 24);
  assert.equal(accuracyOf({ good: 0, meh: 0, bad: 0 }), null);
  assert.equal(accuracyOf(), null);
});

test('сводка одной строкой: точность, число решений со склонением и ✓ ~ ✗', () => {
  const h = resultStatsHtml({ good: 20, meh: 3, bad: 1 }, f);
  assert.match(h, /Точность по модели <b>89\.6%<\/b>/);
  assert.match(h, /24 решения: /);
  assert.match(h, /✓ 20/); assert.match(h, /~ 3/); assert.match(h, /✗ 1/);
  assert.ok(!h.includes('<table'), 'таблицы нет');
  assert.ok(!/Победил|победа|поражение/.test(h), 'победитель назван в баннере, не здесь');
  for (const [n, w] of [[1, 'решение'], [2, 'решения'], [5, 'решений'], [11, 'решений'], [21, 'решение']]) {
    assert.match(resultStatsHtml({ good: n, meh: 0, bad: 0 }, f), new RegExp(`${n} ${w}:`), String(n));
  }
});

test('пояснение скрыто и открывается кнопкой ⓘ', () => {
  const h = resultStatsHtml({ good: 1, meh: 0, bad: 0 }, f);
  assert.match(h, /<p class="muted result-note" hidden>/);
  assert.match(h, /data-result-info aria-expanded="false" aria-label="Как считается точность">ⓘ/);
  assert.match(h, /не оценка выигрыша/);
});

test('без решений — короткая строка без точности и без кнопки ⓘ; мусор не ломает', () => {
  for (const c of [{ good: 0, meh: 0, bad: 0 }, null, undefined, { good: -3, meh: NaN, bad: 'x' }]) {
    const h = resultStatsHtml(c, f);
    assert.match(h, /Решений за партию не записано/);
    assert.ok(!h.includes('data-result-info'));
  }
});
