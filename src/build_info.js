// src/build_info.js — сведения о сборке: версия, коммит и дата.
// В репозитории — заглушка «локальная копия» (commit пустой). При публикации workflow pages.yml запускает
// tools/stamp_build.js, и в опубликованной копии здесь стоят настоящие хеш коммита и его дата.
// Версия в заглушке совпадает с package.json (следит тест build_info.test.js).

export const BUILD = Object.freeze({
  version: '2.20.0',
  commit: '',
  short: '',
  date: '',
});
