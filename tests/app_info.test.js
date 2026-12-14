// app_info.test.js — «О приложении»: версия, текст для поддержки, проверка обновления, поле app в копии.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { formatBuild, formatBuildDate, supportText, parseLatest, fetchLatest, compareBuild, appStamp, sanitizeApp } from '../src/app_info.js';
import { buildBackup, parseBackup, serializeBackup } from '../src/backup.js';

const SHA = '0123456789abcdef0123456789abcdef01234567';
const SHA2 = 'fedcba9876543210fedcba9876543210fedcba98';
const build = (o = {}) => ({ version: '2.21.0', commit: SHA, short: SHA.slice(0, 7), date: '2026-12-14T12:30:00.000Z', ...o });
const LOCAL = { version: '2.21.0', commit: '', short: '', date: '' };

describe('formatBuild', () => {
  it('сборка: версия, короткий хеш, дата в часовом поясе устройства', () => {
    assert.equal(formatBuild(build(), 'UTC'), 'Версия 2.21.0 · сборка 0123456 · 14.12.2026, 12:30');
    assert.equal(formatBuild(build(), 'Europe/Moscow'), 'Версия 2.21.0 · сборка 0123456 · 14.12.2026, 15:30');
  });
  it('локальная копия — без хеша и даты', () => {
    assert.equal(formatBuild(LOCAL), 'Версия 2.21.0 · локальная копия');
  });
  it('битая дата не ломает строку', () => {
    assert.equal(formatBuild(build({ date: 'вчера' }), 'UTC'), 'Версия 2.21.0 · сборка 0123456');
    assert.equal(formatBuildDate('', 'UTC'), '');
  });
});

describe('supportText', () => {
  it('версия, сборка в UTC, браузер и экран', () => {
    const t = supportText(build(), { userAgent: 'UA/1.0', width: 390, height: 800, ratio: 2 });
    assert.equal(t, 'Перудо 2.21.0, сборка 0123456 (2026-12-14 12:30 UTC)\nБраузер: UA/1.0\nЭкран: 390×800, масштаб 2');
  });
  it('без сведений об окружении — одна строка; локальная копия названа так', () => {
    assert.equal(supportText(build()), 'Перудо 2.21.0, сборка 0123456 (2026-12-14 12:30 UTC)');
    assert.equal(supportText(LOCAL, {}), 'Перудо 2.21.0, локальная копия');
  });
});

describe('parseLatest', () => {
  it('принимает только полный набор полей, согласованных между собой', () => {
    assert.deepEqual(parseLatest(build()), build());
    for (const bad of [null, 5, 'x', [], {}, build({ version: '2.21' }), build({ commit: 'abc' }), build({ commit: SHA.toUpperCase(), short: SHA.slice(0, 7) }),
      build({ short: 'zzzzzzz' }), build({ date: 'вчера' }), build({ date: 5 })]) assert.equal(parseLatest(bad), null, JSON.stringify(bad));
  });
});

describe('fetchLatest', () => {
  const ok = (body) => async () => ({ ok: true, json: async () => body });
  it('запрос без кэша к build-info.json с меткой времени', async () => {
    let seen;
    const r = await fetchLatest(async (url, opt) => { seen = { url, opt }; return { ok: true, json: async () => build() }; }, { now: 123 });
    assert.deepEqual(r, build());
    assert.equal(seen.url, 'build-info.json?t=123');
    assert.equal(seen.opt.cache, 'no-store');
  });
  it('любая неудача — null: сеть, статус, не тот JSON, исключение при разборе', async () => {
    assert.equal(await fetchLatest(async () => { throw new Error('offline'); }), null);
    assert.equal(await fetchLatest(async () => ({ ok: false, json: async () => build() })), null);
    assert.equal(await fetchLatest(ok({ version: 1 })), null);
    assert.equal(await fetchLatest(async () => ({ ok: true, json: async () => { throw new SyntaxError('html'); } })), null);
    assert.equal(await fetchLatest(async () => null), null);
  });
  it('зависший запрос обрывается по таймауту', async () => {
    const r = await fetchLatest((url, opt) => new Promise((_, rej) => opt.signal.addEventListener('abort', () => rej(new Error('aborted')))), { timeoutMs: 20 });
    assert.equal(r, null);
  });
});

describe('compareBuild', () => {
  it('локальная копия — проверять нечего, сеть не нужна', () => {
    assert.equal(compareBuild(LOCAL, null).state, 'local');
    assert.equal(compareBuild(LOCAL, build()).state, 'local');
  });
  it('не удалось проверить', () => {
    assert.match(compareBuild(build(), null).text, /Не удалось проверить/);
    assert.equal(compareBuild(build(), null).state, 'unknown');
  });
  it('тот же коммит — последняя версия', () => {
    assert.deepEqual(compareBuild(build(), build()), { state: 'same', text: 'У вас последняя версия.' });
  });
  it('на сайте новее — называет её и просит обновить страницу', () => {
    const r = compareBuild(build(), build({ commit: SHA2, short: SHA2.slice(0, 7), date: '2026-12-15T09:00:00.000Z' }), 'UTC');
    assert.equal(r.state, 'newer');
    assert.equal(r.text, 'Вышла новая версия: 2.21.0 · сборка fedcba9 · 15.12.2026, 09:00. Обновите страницу.');
  });
  it('на сайте старее запущенной — не просим обновляться', () => {
    const r = compareBuild(build(), build({ commit: SHA2, short: SHA2.slice(0, 7), date: '2026-12-01T09:00:00.000Z' }));
    assert.equal(r.state, 'ahead');
  });
});

describe('app в резервной копии', () => {
  const read = (k) => (k === 'perudo.userProfile' ? null : null);
  it('копия содержит версию и короткий хеш; по умолчанию — из src/build_info.js', () => {
    const b = buildBackup(read, 1);
    assert.match(b.app.version, /^\d+\.\d+\.\d+$/);
    assert.equal(b.app.commit, '');
    assert.deepEqual(buildBackup(read, 1, appStamp(build())).app, { version: '2.21.0', commit: '0123456' });
  });
  it('поле app читается при разборе; в старых файлах и при мусоре — null, копия при этом читается', () => {
    const base = { format: 'perudo-backup', version: 2, exportedAt: 5, data: { 'perudo.settings': {} } };
    const withApp = parseBackup(JSON.stringify({ ...base, app: { version: '2.21.0', commit: '0123456' } }));
    assert.deepEqual(withApp.app, { version: '2.21.0', commit: '0123456' });
    assert.equal(parseBackup(JSON.stringify(base)).app, null);
    assert.equal(parseBackup(JSON.stringify({ ...base, app: 'x' })).app, null);
    assert.equal(parseBackup(JSON.stringify({ ...base, app: { version: '<b>', commit: 1 } })).app, null);
    assert.deepEqual(sanitizeApp({ version: '2.21.0', commit: '<script>' }), { version: '2.21.0', commit: '' });
  });
  it('копия с полем app записывается и читается заново без потерь данных', () => {
    const b = buildBackup((k) => (k === 'perudo.settings' ? { dice: 4 } : null), 7, appStamp(build()));
    const r = parseBackup(serializeBackup(b));
    assert.equal(r.ok, true);
    assert.deepEqual(r.app, { version: '2.21.0', commit: '0123456' });
    assert.equal(r.exportedAt, 7);
  });
});
