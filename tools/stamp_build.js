// tools/stamp_build.js — записывает сведения о сборке перед публикацией на GitHub Pages.
// Запуск: BUILD_SHA=<полный хеш коммита> node tools/stamp_build.js (в workflow pages.yml; хеш — github.sha).
// Пишет src/build_info.js (версию запущенного кода читает интерфейс) и build-info.json в корне
// (его интерфейс запрашивает без кэша, чтобы узнать, какая версия на сайте последняя).
// Локальный запуск меняет отслеживаемый src/build_info.js: вернуть можно командой git checkout src/build_info.js.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = new URL('../', import.meta.url);

/**
 * Сведения о сборке из хеша коммита, даты и версии.
 * @param {{version: string, sha: string, date: string|Date}} o
 * @returns {{version: string, commit: string, short: string, date: string}} дата — ISO в UTC
 */
export function makeBuild({ version, sha, date }) {
  if (!/^\d+\.\d+\.\d+$/.test(String(version))) throw new Error(`версия не вида X.Y.Z: ${version}`);
  if (!/^[0-9a-f]{40}$/.test(String(sha))) throw new Error(`хеш коммита должен быть 40 шестнадцатеричных символов: ${sha}`);
  const d = new Date(date);
  if (Number.isNaN(d.getTime())) throw new Error(`дата не распознана: ${date}`);
  return { version: String(version), commit: sha, short: sha.slice(0, 7), date: d.toISOString() };
}

/** Текст модуля src/build_info.js для этой сборки. */
export function renderModule(build) {
  return `// src/build_info.js — создан tools/stamp_build.js при публикации; в репозитории хранится заглушка.

export const BUILD = Object.freeze(${JSON.stringify(build, null, 2)});
`;
}

/**
 * Записать src/build_info.js и build-info.json в папку root.
 * @param {{root: URL, env: Record<string, string|undefined>, commitDate?: (sha: string) => string}} o
 */
export function stamp({ root = ROOT, env = process.env, commitDate = gitCommitDate } = {}) {
  const version = JSON.parse(readFileSync(new URL('package.json', root), 'utf8')).version;
  const sha = String(env.BUILD_SHA || '').toLowerCase();
  const build = makeBuild({ version, sha, date: commitDate(sha) });
  writeFileSync(new URL('src/build_info.js', root), renderModule(build));
  writeFileSync(new URL('build-info.json', root), `${JSON.stringify(build)}\n`);
  return build;
}

function gitCommitDate(sha) {
  try {
    return execFileSync('git', ['show', '-s', '--format=%cI', sha], { encoding: 'utf8', cwd: fileURLToPath(ROOT) }).trim();
  } catch {
    return new Date().toISOString();   // коммита нет в клоне: время публикации
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const b = stamp();
    console.log(`Сборка ${b.version} · ${b.short} · ${b.date}`);
  } catch (e) {
    console.error(String(e.message || e));
    process.exit(1);
  }
}
