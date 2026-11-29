// tests/stats_tabs.test.js — подвкладки «Профиля»: нормализация значения и клавиатурное движение.
import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { STATS_TABS, DEFAULT_STATS_TAB, normalizeStatsTab, moveStatsTab } from '../src/stats_tabs.js';

describe('подвкладки профиля', () => {
  test('порядок вкладок и вкладка по умолчанию: главное — результаты', () => {
    assert.deepEqual(STATS_TABS, ['player', 'results', 'data']);
    assert.equal(DEFAULT_STATS_TAB, 'results');
  });

  test('normalizeStatsTab: известные значения остаются, мусор даёт «Результаты»', () => {
    for (const t of STATS_TABS) assert.equal(normalizeStatsTab(t), t);
    for (const bad of [null, undefined, '', 'Data', 'x', 0, {}, []]) assert.equal(normalizeStatsTab(bad), 'results');
  });

  test('moveStatsTab: стрелки идут по кругу', () => {
    assert.equal(moveStatsTab('player', 'ArrowRight'), 'results');
    assert.equal(moveStatsTab('results', 'ArrowRight'), 'data');
    assert.equal(moveStatsTab('data', 'ArrowRight'), 'player');
    assert.equal(moveStatsTab('player', 'ArrowLeft'), 'data');
    assert.equal(moveStatsTab('results', 'ArrowLeft'), 'player');
    assert.equal(moveStatsTab('data', 'ArrowLeft'), 'results');
  });

  test('moveStatsTab: Home и End — к краям', () => {
    assert.equal(moveStatsTab('results', 'Home'), 'player');
    assert.equal(moveStatsTab('results', 'End'), 'data');
  });

  test('moveStatsTab: чужие клавиши не обрабатываются, неизвестная текущая вкладка считается «Результатами»', () => {
    for (const k of ['Enter', ' ', 'a', 'ArrowUp', 'Tab']) assert.equal(moveStatsTab('data', k), null);
    assert.equal(moveStatsTab('???', 'ArrowRight'), 'data');
  });

  test('кнопки в index.html идут в том же порядке, что и STATS_TABS', () => {
    const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
    const ids = [...html.matchAll(/class="stats-tab"[^>]*data-st="(\w+)"/g)].map((m) => m[1]);
    assert.deepEqual(ids, STATS_TABS);
  });
});
