// src/app_info.js — «О приложении»: строка версии, текст для поддержки, сравнение с последней опубликованной сборкой.
// Модуль чистый (сеть и время приходят параметрами), проверяется в Node: tests/app_info.test.js.

const SHA = /^[0-9a-f]{40}$/;
const VER = /^\d+\.\d+\.\d+$/;

/** Дата сборки для человека, в часовом поясе устройства (timeZone нужен тестам): «14.12.2026, 15:30». */
export function formatBuildDate(iso, timeZone) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  return d.toLocaleString('ru', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', timeZone });
}

/** Строка версии: «Версия 2.21.0 · сборка a1b2c3d · 14.12.2026, 15:30» или «Версия 2.21.0 · локальная копия». */
export function formatBuild(build, timeZone) {
  const head = `Версия ${build.version}`;
  if (!build.commit) return `${head} · локальная копия`;
  const when = formatBuildDate(build.date, timeZone);
  return `${head} · сборка ${build.short}${when ? ` · ${when}` : ''}`;
}

/**
 * Текст, который пользователь вставляет в жалобу: версия, сборка, браузер, экран.
 * @param {{version: string, commit: string, short: string, date: string}} build
 * @param {{userAgent?: string, width?: number, height?: number, ratio?: number}} [env]
 */
export function supportText(build, env = {}) {
  const lines = [build.commit
    ? `Перудо ${build.version}, сборка ${build.short} (${build.date.replace('T', ' ').slice(0, 16)} UTC)`
    : `Перудо ${build.version}, локальная копия`];
  if (env.userAgent) lines.push(`Браузер: ${env.userAgent}`);
  if (env.width && env.height) lines.push(`Экран: ${env.width}×${env.height}${env.ratio ? `, масштаб ${env.ratio}` : ''}`);
  return lines.join('\n');
}

/** Проверяет ответ build-info.json; чужое или повреждённое — null. */
export function parseLatest(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const { version, commit, short, date } = raw;
  if (typeof version !== 'string' || !VER.test(version)) return null;
  if (typeof commit !== 'string' || !SHA.test(commit)) return null;
  if (short !== commit.slice(0, 7)) return null;
  if (typeof date !== 'string' || Number.isNaN(new Date(date).getTime())) return null;
  return { version, commit, short, date };
}

/**
 * Запрашивает build-info.json без кэша. Любая неудача (нет сети, не 200, не тот JSON, таймаут) — null.
 * @param {typeof fetch} fetchFn
 * @param {{timeoutMs?: number, now?: number}} [o]
 */
export async function fetchLatest(fetchFn, { timeoutMs = 8000, now = Date.now() } = {}) {
  const ctl = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = ctl ? setTimeout(() => ctl.abort(), timeoutMs) : null;
  try {
    const res = await fetchFn(`build-info.json?t=${now}`, { cache: 'no-store', ...(ctl ? { signal: ctl.signal } : {}) });
    if (!res || !res.ok) return null;
    return parseLatest(await res.json());
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

/**
 * Сравнение запущенной сборки с последней опубликованной.
 * state: local — локальная копия; unknown — проверить не удалось; same — последняя; newer — на сайте новее; ahead — запущенная новее сайта.
 * @returns {{state: 'local'|'unknown'|'same'|'newer'|'ahead', text: string}}
 */
export function compareBuild(running, latest, timeZone) {
  if (!running.commit) return { state: 'local', text: 'Это локальная копия без номера сборки: проверять нечего.' };
  if (!latest) return { state: 'unknown', text: 'Не удалось проверить обновление. Проверьте интернет и повторите.' };
  if (latest.commit === running.commit) return { state: 'same', text: 'У вас последняя версия.' };
  if (new Date(latest.date) < new Date(running.date)) {
    return { state: 'ahead', text: 'Ваша сборка новее опубликованной: сайт, возможно, ещё обновляется. Проверьте позже.' };
  }
  return { state: 'newer', text: `Вышла новая версия: ${formatBuild(latest, timeZone).replace('Версия ', '')}. Обновите страницу.` };
}

/** Сведения о версии для файла копии: только версия и короткий хеш (в локальной копии хеш пустой). */
export function appStamp(build) {
  return { version: build.version, commit: build.short };
}

/** Читает поле app из копии; всё, что не похоже на версию и хеш, отбрасывает. */
export function sanitizeApp(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (typeof raw.version !== 'string' || !VER.test(raw.version)) return null;
  const commit = typeof raw.commit === 'string' && /^[0-9a-f]{0,40}$/.test(raw.commit) ? raw.commit : '';
  return { version: raw.version, commit };
}
