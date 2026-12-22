import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { autoOpensResult } from '../src/result.js';

test('окно итогов открывается само только после первой партии', () => {
  assert.equal(autoOpensResult(1), true);
  assert.equal(autoOpensResult(0), true);
  assert.equal(autoOpensResult(2), false);
  assert.equal(autoOpensResult(57), false);
});

test('мусор в счётчике не прячет окно навсегда и не ломает проверку', () => {
  for (const v of [undefined, null, 'x', NaN]) assert.equal(autoOpensResult(v), true, String(v));
  assert.equal(autoOpensResult('3'), false);
});

test('кнопка «Итоги» в баннере по-прежнему открывает окно вручную, планировщик сверяется со счётчиком партий', () => {
  const src = readFileSync(new URL('../src/ui/result_dialog.js', import.meta.url), 'utf8');
  assert.match(src, /closest\('\[data-result-details\]'\)\) showResultDialog/);
  assert.match(src, /autoOpensResult\(getStats\(\)\.totalGames/);
});
