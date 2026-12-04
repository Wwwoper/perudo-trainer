import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { stepValue } from '../src/stepper.js';

describe('stepValue', () => {
  test('целые: плюс и минус на единицу', () => {
    assert.equal(stepValue('5', 1, { min: 0, max: 60 }), '6');
    assert.equal(stepValue('5', -1, { min: 0, max: 60 }), '4');
  });
  test('пустое поле и мусор: нажатие ставит минимум в любую сторону', () => {
    for (const raw of ['', '  ', null, undefined, 'abc', '-3', '5.']) {
      assert.equal(stepValue(raw, 1, { min: 1 }), '1', String(raw));
      assert.equal(stepValue(raw, -1, { min: 1 }), '1', String(raw));
    }
    assert.equal(stepValue('', 1, { min: 0 }), '0');
    assert.equal(stepValue('', 1), '0');
  });
  test('границы: ниже минимума и выше максимума не уходит', () => {
    assert.equal(stepValue('1', -1, { min: 1, max: 9 }), '1');
    assert.equal(stepValue('9', 1, { min: 1, max: 9 }), '9');
    assert.equal(stepValue('0', -1, { min: 0 }), '0');
    assert.equal(stepValue('100', 1, { min: 0, max: 60 }), '60');
  });
  test('дробный шаг 0.5: без хвостовых нулей и ошибок округления', () => {
    const o = { min: 0, max: 99, step: 0.5, decimals: 1 };
    assert.equal(stepValue('5', 1, o), '5.5');
    assert.equal(stepValue('5.5', 1, o), '6');
    assert.equal(stepValue('6', -1, o), '5.5');
    assert.equal(stepValue('0', -1, o), '0');
  });
  test('значение вне сетки шага притягивается к узлу в сторону нажатия', () => {
    const o = { min: 0, step: 0.5, decimals: 1 };
    assert.equal(stepValue('5.3', 1, o), '5.5');
    assert.equal(stepValue('5.3', -1, o), '5');
    assert.equal(stepValue('5.7', 1, o), '6');
    assert.equal(stepValue('5.7', -1, o), '5.5');
  });
  test('запятая как разделитель; шаг 0.1 не накапливает ошибку', () => {
    assert.equal(stepValue('5,5', -1, { step: 0.5, decimals: 1 }), '5');
    assert.equal(stepValue('5,3', 1, { step: 1, decimals: 1 }), '6');
    let v = '0';
    for (let i = 0; i < 3; i += 1) v = stepValue(v, 1, { step: 0.1, decimals: 1 });
    assert.equal(v, '0.3');
  });
  test('кривые настройки не ломают: шаг ≤ 0, NaN, max < min', () => {
    assert.equal(stepValue('5', 1, { step: 0 }), '6');
    assert.equal(stepValue('5', 1, { step: NaN, min: NaN, max: NaN }), '6');
    assert.equal(stepValue('5', 1, { min: 3, max: 2 }), '3');
    assert.equal(stepValue(7, 1, {}), '8');
  });
});
