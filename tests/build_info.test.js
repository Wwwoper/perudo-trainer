// build_info.test.js — номер сборки: заглушка в репозитории, запись при публикации, workflow.
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { BUILD } from '../src/build_info.js';
import { makeBuild, renderModule, stamp } from '../tools/stamp_build.js';

const root = new URL('../', import.meta.url);
const pkg = JSON.parse(readFileSync(new URL('package.json', root), 'utf8'));
const SHA = '0123456789abcdef0123456789abcdef01234567';

describe('заглушка src/build_info.js', () => {
  it('в репозитории нет коммита («локальная копия»), версия равна версии package.json', () => {
    assert.equal(BUILD.commit, '');
    assert.equal(BUILD.short, '');
    assert.equal(BUILD.date, '');
    assert.equal(BUILD.version, pkg.version);
  });
  it('объект заморожен', () => {
    assert.ok(Object.isFrozen(BUILD));
  });
});

describe('makeBuild', () => {
  it('короткий хеш — 7 символов, дата — ISO в UTC', () => {
    const b = makeBuild({ version: '2.21.0', sha: SHA, date: '2026-12-14T15:30:00+03:00' });
    assert.deepEqual(b, { version: '2.21.0', commit: SHA, short: '0123456', date: '2026-12-14T12:30:00.000Z' });
  });
  it('неверные входы не принимаются: версия, хеш, дата', () => {
    assert.throws(() => makeBuild({ version: '2.21', sha: SHA, date: new Date() }), /версия/);
    assert.throws(() => makeBuild({ version: '2.21.0', sha: 'abc', date: new Date() }), /хеш/);
    assert.throws(() => makeBuild({ version: '2.21.0', sha: SHA.toUpperCase(), date: new Date() }), /хеш/);
    assert.throws(() => makeBuild({ version: '2.21.0', sha: '', date: new Date() }), /хеш/);
    assert.throws(() => makeBuild({ version: '2.21.0', sha: SHA, date: 'вчера' }), /дата/);
  });
});

describe('renderModule и stamp', () => {
  it('созданный модуль загружается и отдаёт те же данные, замороженными', async () => {
    const b = makeBuild({ version: '2.21.0', sha: SHA, date: '2026-12-14T12:30:00Z' });
    const m = await import(`data:text/javascript;base64,${Buffer.from(renderModule(b)).toString('base64')}`);
    assert.deepEqual({ ...m.BUILD }, b);
    assert.ok(Object.isFrozen(m.BUILD));
  });
  it('stamp пишет src/build_info.js и build-info.json в указанную папку; хеш берётся из BUILD_SHA (регистр не важен)', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perudo-stamp-'));
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '3.4.5' }));
    const b = stamp({ root: pathToFileURL(`${dir}/`), env: { BUILD_SHA: SHA.toUpperCase() }, commitDate: () => '2026-12-14T12:30:00Z' });
    assert.equal(b.version, '3.4.5');
    assert.equal(b.short, '0123456');
    assert.deepEqual(JSON.parse(readFileSync(join(dir, 'build-info.json'), 'utf8')), b);
    assert.match(readFileSync(join(dir, 'src/build_info.js'), 'utf8'), /"commit": "0123456789abcdef/);
  });
  it('без BUILD_SHA публикация падает, а не выкладывает безымянную сборку', () => {
    const dir = mkdtempSync(join(tmpdir(), 'perudo-stamp-'));
    mkdirSync(join(dir, 'src'));
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ version: '3.4.5' }));
    assert.throws(() => stamp({ root: pathToFileURL(`${dir}/`), env: {}, commitDate: () => '2026-12-14' }), /хеш/);
  });
});

describe('workflow pages.yml и .gitignore', () => {
  const yml = readFileSync(new URL('.github/workflows/pages.yml', root), 'utf8');
  it('сначала запись номера сборки с github.sha, потом выкладка', () => {
    const iStamp = yml.indexOf('node tools/stamp_build.js');
    const iUpload = yml.indexOf('upload-pages-artifact');
    const iDeploy = yml.indexOf('deploy-pages');
    assert.ok(iStamp > 0 && iStamp < iUpload && iUpload < iDeploy);
    assert.match(yml, /BUILD_SHA: \$\{\{ github\.sha \}\}/);
  });
  it('права для Pages и запуск по push в main', () => {
    assert.match(yml, /pages: write/);
    assert.match(yml, /id-token: write/);
    assert.match(yml, /branches: \[main\]/);
  });
  it('build-info.json не хранится в git', () => {
    assert.match(readFileSync(new URL('.gitignore', root), 'utf8'), /^\/build-info\.json$/m);
  });
});
