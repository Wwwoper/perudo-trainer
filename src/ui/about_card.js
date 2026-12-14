// src/ui/about_card.js — «Профиль → Данные → О приложении»: версия сборки, текст для поддержки, проверка обновления.
// Логика (форматы, сравнение, запрос) — в ../app_info.js; здесь только страница.

import { BUILD } from '../build_info.js';
import { formatBuild, supportText, fetchLatest, compareBuild } from '../app_info.js';
import { $ } from './common.js';

function envNow() {
  const w = globalThis.window;
  return {
    userAgent: globalThis.navigator?.userAgent || '',
    width: w?.innerWidth, height: w?.innerHeight, ratio: w?.devicePixelRatio,
  };
}

/** Копирует текст в буфер; false, если браузер не дал. */
async function copyText(text) {
  try {
    await globalThis.navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/** Заполняет карточку «О приложении» и подключает кнопки. Без карточки на странице ничего не делает. */
export function setupAbout() {
  const root = $('#aboutApp');
  if (!root) return;
  const line = $('#aboutVersion');
  const msg = $('#aboutMsg');
  const check = $('#aboutCheck');
  const reload = $('#aboutReload');
  const area = $('#aboutText');
  if (line) line.textContent = formatBuild(BUILD);

  const say = (text, cls = 'muted') => {
    if (!msg) return;
    msg.className = cls;
    msg.textContent = text;
  };

  const copy = $('#aboutCopy');
  if (copy) {
    copy.onclick = async () => {
      const text = supportText(BUILD, envNow());
      if (area) area.hidden = true;
      if (await copyText(text)) {
        say('Скопировано. Вставьте текст в сообщение о проблеме.', 'text-ok');
        return;
      }
      say('Не удалось скопировать сами. Выделите текст ниже и скопируйте его вручную.', 'text-bad');
      if (area) {
        area.value = text;
        area.hidden = false;
        area.focus();
        area.select();
      }
    };
  }

  if (check) {
    check.onclick = async () => {
      check.disabled = true;
      if (reload) reload.hidden = true;
      say('Проверяю…');
      const latest = BUILD.commit ? await fetchLatest(globalThis.fetch.bind(globalThis)) : null;
      const r = compareBuild(BUILD, latest);
      say(r.text, r.state === 'same' ? 'text-ok' : (r.state === 'newer' ? 'about-new' : 'muted'));
      if (reload) reload.hidden = r.state !== 'newer';
      check.disabled = false;
    };
  }
  if (reload) reload.onclick = () => globalThis.location.reload();
}
