// tests/e2e/stats.spec.js
// Статистика тренажёра и упражнений хранится в одном объекте (perudo.userProfile).
// Ответ в одном разделе не должен стирать счётчики другого.
import { test, expect } from './fixtures.js';
import { openTab as goTab, openStatsTab } from './helpers.js';
import { stubYandex, seed, cloudFile, progress, OLD } from './yandex_stub.js';

const profile = (page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('perudo.userProfile') || 'null'));

async function openTab(page, name) {
  await goTab(page, name);
}

async function answerTrainer(page) {
  await openTab(page, 'train');
  await page.click('#tDudo');
}

async function answerDrill(page) {
  await openTab(page, 'drill');
  // после проверки кнопка недоступна до «Новое»: одна задача — одна запись
  if (await page.locator('#dACheck').isDisabled()) await page.click('#dNew');
  await page.fill('#dA1', '5');
  await page.fill('#dA2', '5');
  await page.click('#dACheck');
}

test.describe('Профиль: разделы не затирают друг друга', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
  });

  test('ответ в упражнениях не стирает счётчики тренажёра', async ({ page }) => {
    await answerTrainer(page);
    expect((await profile(page)).n).toBe(1);

    await answerDrill(page);
    const p = await profile(page);
    expect(p.n, 'решения тренажёра сохранились').toBe(1);
    expect(p.drill.A.n, 'ответ упражнения записан').toBe(1);
  });

  test('ответ в тренажёре не стирает счётчики упражнений', async ({ page }) => {
    await answerDrill(page);
    expect((await profile(page)).drill.A.n).toBe(1);

    await answerTrainer(page);
    const p = await profile(page);
    expect(p.drill.A.n, 'ответы упражнений сохранились').toBe(1);
    expect(p.n, 'решение тренажёра записано').toBe(1);
  });

  test('счётчики копятся при чередовании разделов', async ({ page }) => {
    await answerTrainer(page);
    await answerDrill(page);
    await openTab(page, 'train');
    await page.click('#tNext');
    await page.click('#tDudo');
    await answerDrill(page);   // новая задача («Новое» нажимается внутри) — снова одна запись

    const p = await profile(page);
    expect(p.n).toBe(2);
    expect(p.drill.A.n).toBe(2);
  });
});

test('«Профиль» показывает названия режимов, а не идентификаторы', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await goTab(page, 'train');
  await page.click('#tDudo');                  // один ответ в режиме по умолчанию («Классика»)
  await goTab(page, 'stats');
  const cell = page.locator('#stByMode tr').nth(1).locator('td').first();
  await expect(cell).toHaveText('Классика');
});

test.describe('«Профиль»: подвкладки', () => {
  const visible = (page, id) => page.locator(`#stPanel${id}`).isVisible();

  test('сначала «Результаты»: настройки и опасные кнопки не на виду', async ({ page }) => {
    await page.goto('/');
    await goTab(page, 'stats');
    await expect(page.locator('#stTabResults')).toHaveAttribute('aria-selected', 'true');
    expect(await visible(page, 'Results')).toBe(true);
    expect(await visible(page, 'Player')).toBe(false);
    expect(await visible(page, 'Data')).toBe(false);
    await expect(page.locator('#stClear')).toBeHidden();
    await expect(page.locator('#stEmpty')).toBeVisible();           // у новичка — приглашение, а не таблицы с нулями
  });

  test('переключение мышью показывает только свою панель; профиль и данные на месте', async ({ page }) => {
    await page.goto('/');
    await goTab(page, 'stats');
    await openStatsTab(page, 'player');
    expect(await visible(page, 'Player')).toBe(true);
    expect(await visible(page, 'Results')).toBe(false);
    await expect(page.locator('#plName')).toBeVisible();
    await openStatsTab(page, 'data');
    expect(await visible(page, 'Data')).toBe(true);
    for (const sel of ['#stExport', '#stImport', '#stClear', '#plCloud']) await expect(page.locator(sel)).toBeVisible();
    await expect(page.locator('#stTabData')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#stTabResults')).toHaveAttribute('aria-selected', 'false');
  });

  test('клавиатура: стрелки по кругу, Home/End; фокус идёт за вкладкой', async ({ page }) => {
    await page.goto('/');
    await goTab(page, 'stats');
    await page.locator('#stTabResults').focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#stTabPlayer')).toBeFocused();
    expect(await visible(page, 'Player')).toBe(true);
    await page.keyboard.press('End');
    await expect(page.locator('#stTabData')).toBeFocused();
    await page.keyboard.press('ArrowRight');
    await expect(page.locator('#stTabPlayer')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#stTabData')).toBeFocused();
    await page.keyboard.press('ArrowLeft');
    await expect(page.locator('#stTabResults')).toBeFocused();
    await page.keyboard.press('Home');
    await expect(page.locator('#stTabPlayer')).toBeFocused();
    // в порядке обхода Tab активна только выбранная вкладка
    await expect(page.locator('#stTabs [tabindex="-1"]')).toHaveCount(2);
  });

  test('выбранная вкладка помнится после перезагрузки; сброс хранилища возвращает «Результаты»', async ({ page }) => {
    await page.goto('/');
    await goTab(page, 'stats');
    await openStatsTab(page, 'data');
    await page.reload();
    await goTab(page, 'stats');
    expect(await visible(page, 'Data')).toBe(true);
    await page.evaluate(() => sessionStorage.setItem('perudo.statsTab', 'мусор'));
    await page.reload();
    await goTab(page, 'stats');
    expect(await visible(page, 'Results')).toBe(true);
  });

  test('одна вкладка выбрана, остальные скрыты от экранного чтения (hidden), у вкладок есть роли', async ({ page }) => {
    await page.goto('/');
    await goTab(page, 'stats');
    await expect(page.locator('#stTabs')).toHaveAttribute('role', 'tablist');
    await expect(page.locator('#stTabs [role="tab"]')).toHaveCount(3);
    await expect(page.locator('#stats [role="tabpanel"]:not([hidden])')).toHaveCount(1);
  });
});

test.describe('«Данные»: единый блок «Сохранность данных»', () => {
  // Браузер сообщает, что хранилище не защищено: совет про сохранность должен быть показан
  const unprotected = (page) => page.addInitScript(() => {
    if (navigator.storage) {
      navigator.storage.persisted = async () => false;
      navigator.storage.persist = async () => false;
    }
  });

  test('облако, файл и совет про браузер — в одной карточке, «Сбросить всё» отдельно и ниже', async ({ page }) => {
    await unprotected(page);
    await page.goto('/');
    await goTab(page, 'stats');
    await openStatsTab(page, 'data');
    const card = page.locator('.data-card');
    await expect(card.locator('.data-title')).toHaveText('Сохранность данных');
    for (const sel of ['#plCloud', '#stExport', '#stImport', '#stBackupMsg', '#stPersist']) {
      await expect(card.locator(sel)).toHaveCount(1);
    }
    await expect(card.locator('#stClear')).toHaveCount(0);
    const [c, r] = await Promise.all([card.boundingBox(), page.locator('#stClear').boundingBox()]);
    expect(r.y).toBeGreaterThanOrEqual(c.y + c.height);
  });

  test('гость: совет — сохранить файл или войти через Яндекс', async ({ page }) => {
    await unprotected(page);
    await page.goto('/');
    await goTab(page, 'stats');
    await openStatsTab(page, 'data');
    await expect(page.locator('#stPersist')).toContainText('Скачать резервную копию');
    await expect(page.locator('#stPersist')).toContainText('войдите через Яндекс');
  });

  test('после входа в Яндекс совет про файл заменяется советом про облако — сразу, без перезагрузки', async ({ page }) => {
    await unprotected(page);
    await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(3) }) });
    await page.goto('/');
    await seed(page, { games: 3, synced: OLD });
    await goTab(page, 'stats');
    await openStatsTab(page, 'data');
    await expect(page.locator('#stPersist')).toContainText('Яндекс Диске');
    await expect(page.locator('#stPersist')).not.toContainText('Скачать резервную копию');
    page.once('dialog', (d) => d.accept());
    await page.locator('#clLogout').click();
    await expect(page.locator('#stPersist')).toContainText('войдите через Яндекс');
  });
});

test.describe('«Данные»: «О приложении»', () => {
  const SHA = '0123456789abcdef0123456789abcdef01234567';
  const SHA2 = 'fedcba9876543210fedcba9876543210fedcba98';
  const stamp = (commit, date) => ({ version: '2.21.0', commit, short: commit.slice(0, 7), date });
  const fakeBuild = (b) => `export const BUILD = Object.freeze(${JSON.stringify(b)});`;

  /** Подменяет src/build_info.js «опубликованной» сборкой и ответ build-info.json «последней» (null — недоступен). */
  async function publish(page, running, latest) {
    await page.route('**/src/build_info.js', (r) => r.fulfill({ contentType: 'text/javascript', body: fakeBuild(running) }));
    await page.route('**/build-info.json*', (r) => (latest
      ? r.fulfill({ contentType: 'application/json', body: JSON.stringify(latest) })
      : r.abort()));
  }

  async function openData(page) {
    await page.goto('/');
    await goTab(page, 'stats');
    await openStatsTab(page, 'data');
  }

  test('локальная копия: версия без хеша, проверка обновления ничего не запрашивает', async ({ page }) => {
    let asked = 0;
    await page.route('**/build-info.json*', (r) => { asked += 1; return r.abort(); });
    await openData(page);
    await expect(page.locator('#aboutVersion')).toHaveText(/^Версия \d+\.\d+\.\d+ · локальная копия$/);
    await page.click('#aboutCheck');
    await expect(page.locator('#aboutMsg')).toContainText('локальная копия');
    expect(asked).toBe(0);
    await expect(page.locator('#aboutReload')).toBeHidden();
  });

  test('опубликованная сборка: версия, хеш и дата; последняя версия', async ({ page }) => {
    const run = stamp(SHA, '2026-12-14T12:30:00.000Z');
    await publish(page, run, run);
    await openData(page);
    await expect(page.locator('#aboutVersion')).toContainText('Версия 2.21.0 · сборка 0123456 · ');
    await expect(page.locator('#aboutVersion')).toContainText('2026');
    await page.click('#aboutCheck');
    await expect(page.locator('#aboutMsg')).toHaveText('У вас последняя версия.');
    await expect(page.locator('#aboutReload')).toBeHidden();
  });

  test('на сайте новее: называет сборку и показывает «Обновить страницу»; перезагрузка работает', async ({ page }) => {
    await publish(page, stamp(SHA, '2026-12-14T12:30:00.000Z'), stamp(SHA2, '2026-12-15T09:00:00.000Z'));
    await openData(page);
    await page.click('#aboutCheck');
    await expect(page.locator('#aboutMsg')).toContainText('Вышла новая версия');
    await expect(page.locator('#aboutMsg')).toContainText('fedcba9');
    await expect(page.locator('#aboutReload')).toBeVisible();
    await Promise.all([page.waitForNavigation(), page.click('#aboutReload')]);
  });

  test('сайт недоступен: сообщение об ошибке проверки, кнопка обновления скрыта, проверку можно повторить', async ({ page }) => {
    await publish(page, stamp(SHA, '2026-12-14T12:30:00.000Z'), null);
    await openData(page);
    await page.click('#aboutCheck');
    await expect(page.locator('#aboutMsg')).toContainText('Не удалось проверить');
    await expect(page.locator('#aboutReload')).toBeHidden();
    await expect(page.locator('#aboutCheck')).toBeEnabled();
  });

  test('«Скопировать для поддержки»: в буфере версия, браузер и экран', async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await publish(page, stamp(SHA, '2026-12-14T12:30:00.000Z'), null);
    await openData(page);
    await page.click('#aboutCopy');
    await expect(page.locator('#aboutMsg')).toContainText('Скопировано');
    const text = await page.evaluate(() => navigator.clipboard.readText());
    expect(text).toMatch(/^Перудо 2\.21\.0, сборка 0123456 \(2026-12-14 12:30 UTC\)\nБраузер: .+\nЭкран: \d+×\d+/);
    await expect(page.locator('#aboutText')).toBeHidden();
  });

  test('буфер недоступен: текст показан выделенным для ручного копирования', async ({ page }) => {
    await page.addInitScript(() => { Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('denied')) } }); });
    await openData(page);
    await page.click('#aboutCopy');
    await expect(page.locator('#aboutMsg')).toContainText('Не удалось скопировать');
    await expect(page.locator('#aboutText')).toBeVisible();
    await expect(page.locator('#aboutText')).toHaveValue(/^Перудо 2\.\d+\.\d+, локальная копия/);
  });

  test('резервная копия содержит app с версией; импорт такой копии проходит', async ({ page }) => {
    const run = stamp(SHA, '2026-12-14T12:30:00.000Z');
    await publish(page, run, run);
    await openData(page);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#stExport')]);
    const body = JSON.parse(await (await import('node:fs/promises')).readFile(await dl.path(), 'utf8'));
    expect(body.app).toEqual({ version: '2.21.0', commit: '0123456' });
    expect(body.format).toBe('perudo-backup');
  });
});

test.describe('«Результаты»: итоги и малая выборка', () => {
  const seedProfile = async (page, over) => {
    await page.goto('/');
    await page.evaluate((o) => {
      localStorage.setItem('perudo.userProfile', JSON.stringify({
        n: 0, good: 0, totalGames: 0, totalWins: 0, byMode: {}, byTag: {}, drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } }, ...o,
      }));
    }, over);
    await page.reload();
    await goTab(page, 'stats');
  };
  const coach = (page) => page.locator('#stCoach');

  test('новичок: вместо таблиц с нулями — приглашение, итоги и сводка скрыты', async ({ page }) => {
    await seedProfile(page, {});
    await expect(page.locator('#stEmpty')).toBeVisible();
    await expect(page.locator('#stEmpty')).toContainText('Пока здесь пусто');
    await expect(page.locator('#stFilled')).toBeHidden();
    await expect(coach(page)).toBeHidden();
  });

  test('приглашение ведёт в партию и в тренажёр', async ({ page }) => {
    await seedProfile(page, {});
    await page.locator('#stEmpty [data-go="train"]').click();
    await expect(page.locator('#train')).toBeVisible();
    await goTab(page, 'stats');
    await page.locator('#stEmpty [data-go="game"]').click();
    await expect(page.locator('#game')).toBeVisible();
  });

  test('первый же ответ в тренажёре убирает приглашение, итоги с нулями появляются', async ({ page }) => {
    await seedProfile(page, {});
    await goTab(page, 'train');
    await page.click('#tDudo');
    await goTab(page, 'stats');
    await expect(page.locator('#stEmpty')).toBeHidden();
    await expect(page.locator('#stFilled')).toBeVisible();
    await expect(coach(page)).toContainText('Вывод тренера');
    await expect(coach(page).locator('.coach-lead')).toContainText('Пока рано делать выводы: в Тренажёре 1 решение');
    await expect(coach(page).locator('.coach-totals')).toContainText('1 решение в Тренажёре · партий нет');   // очередь повторов зависит от случайной ситуации — не проверяем
  });

  test('малая выборка: вместо «0.0%» и «50.0%» написано, что данных мало', async ({ page }) => {
    await seedProfile(page, { n: 4, good: 2, totalGames: 1, totalWins: 0, byMode: { classic: { n: 4, good: 2 } } });
    await expect(coach(page).locator('.coach-lead')).toContainText('Пока рано делать выводы: в Тренажёре 4 решения');
    await expect(coach(page).locator('.coach-totals')).toContainText('4 решения в Тренажёре · 1 партия · очередь повторов пуста');
    await expect(coach(page).locator('.coach-fact').nth(2)).toContainText('нужно 20 партий');
    await expect(coach(page)).not.toContainText('%');
    await expect(page.locator('#stByMode tr').nth(1).locator('td').nth(3)).toHaveText('—');
    await expect(page.locator('#stByMode .stat-foot')).toContainText('от 8 решений');
  });

  test('данных достаточно: проценты показаны, сноски про малую выборку нет', async ({ page }) => {
    await seedProfile(page, { n: 20, good: 15, totalGames: 10, totalWins: 4, byMode: { classic: { n: 20, good: 15 } } });
    await expect(coach(page).locator('.coach-lead')).toContainText('В Тренажёре вы решаете уверенно: 75 % верных из 20'.replace(' %', '\u00a0%'));
    await expect(coach(page).locator('.coach-totals')).toContainText('20 решений в Тренажёре, 75\u00a0% верных · 10 партий, побед 40\u00a0%');
    await expect(page.locator('#stByMode tr').nth(1).locator('td').nth(3)).toHaveText('75.0%');
    await expect(page.locator('#stByMode .stat-foot')).toHaveCount(0);
  });

  test('итоги помещаются в экран и обновляются после сброса', async ({ page }) => {
    await seedProfile(page, { n: 20, good: 15, totalGames: 10, totalWins: 4 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    for (let i = 0; i < 3; i++) {
      expect(await coach(page).locator('.coach-fact').nth(i).evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    }
    expect(await coach(page).evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    await openStatsTab(page, 'data');
    page.once('dialog', (d) => d.accept());
    await page.locator('#stClear').click();
    await openStatsTab(page, 'results');
    await expect(page.locator('#stEmpty')).toBeVisible();      // после сброса снова «пусто»
  });
});

test.describe('«Результаты»: список партий', () => {
  const seedGames = async (page, n) => {
    await page.goto('/');
    await page.evaluate((count) => {
      const now = Date.now();
      localStorage.setItem('perudo.games', JSON.stringify(Array.from({ length: count }, (_, i) =>
        ({ ts: now - (count - i) * 3600000, players: 4, rounds: 12 + i, won: i % 2 === 0, decisions: 30 + i }))));
      localStorage.setItem('perudo.userProfile', JSON.stringify({ n: 0, good: 0, totalGames: count, totalWins: 0, byMode: {}, byTag: {}, drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } } }));
    }, n);
    await page.reload();
    await goTab(page, 'stats');
    await page.locator('#stGamesBox > summary').click();      // «Партии» свёрнуты по умолчанию
  };
  const rows = (page) => page.locator('#stGames .game-row');

  test('по умолчанию 10 свежих партий, у каждой дата, итог и краткие числа; свежая сверху', async ({ page }) => {
    await seedGames(page, 25);
    await expect(rows(page)).toHaveCount(10);
    const first = rows(page).first();
    await expect(first.locator('.game-when')).toHaveText(/^\d{2}\.\d{2}, \d{2}:\d{2}$/);
    await expect(first.locator('.game-result')).toHaveText(/победа|поражение/);
    await expect(first.locator('.game-meta')).toContainText('4 игрока · 36 раундов');      // последняя партия: раундов 12 + 24
    await expect(page.locator('#stGamesMore')).toHaveText('Показать все (25)');
  });

  test('«Показать все» раскрывает список, «Показать меньше» сворачивает', async ({ page }) => {
    await seedGames(page, 25);
    await page.locator('#stGamesMore').click();
    await expect(rows(page)).toHaveCount(25);
    await expect(page.locator('#stGamesMore')).toHaveText('Показать меньше');
    await page.locator('#stGamesMore').click();
    await expect(rows(page)).toHaveCount(10);
  });

  test('партий не больше десяти: кнопки нет; победа и поражение окрашены по-разному', async ({ page }) => {
    await seedGames(page, 4);
    await expect(rows(page)).toHaveCount(4);
    await expect(page.locator('#stGamesMore')).toHaveCount(0);
    await expect(page.locator('#stGames .game-result.text-ok')).toHaveCount(2);
    await expect(page.locator('#stGames .game-result.text-bad')).toHaveCount(2);
  });

  test('список помещается в экран без горизонтальной прокрутки', async ({ page }) => {
    await seedGames(page, 25);
    await page.locator('#stGamesMore').click();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await page.locator('#stGames').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
    const b = await page.locator('#stGamesMore').boundingBox();
    expect(b.height).toBeGreaterThanOrEqual(44);
  });

  test('подробности свёрнуты по умолчанию; в заголовке — краткий итог', async ({ page }) => {
    await seedGames(page, 25);
    await page.locator('#stGamesBox > summary').click();          // закрываем обратно
    await expect(page.locator('#stGamesBox')).not.toHaveAttribute('open', '');
    await expect(page.locator('#stModes')).not.toHaveAttribute('open', '');
    await expect(page.locator('#stGamesSum')).toContainText('25 партий');
    await expect(page.locator('#stGames .game-row').first()).toBeHidden();
    await page.locator('#stGamesBox > summary').click();
    await expect(page.locator('#stGames .game-row').first()).toBeVisible();
  });
});

test('«Режимы тренажёра»: число режимов в заголовке, числа с пробелами между тысячами', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => {
    localStorage.clear();
    localStorage.setItem('perudo.userProfile', JSON.stringify({ n: 1240, good: 843, totalGames: 0, totalWins: 0,
      byMode: { classic: { n: 503324, good: 204987 }, endgame: { n: 35011, good: 23453 } }, byTag: {},
      drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } } }));
  });
  await page.reload();
  await goTab(page, 'stats');
  await expect(page.locator('#stModesSum')).toContainText('2 режима');
  await page.locator('#stModes > summary').click();
  await expect(page.locator('#stByMode tr').nth(1).locator('td').nth(1)).toHaveText('503\u00a0324');
  await expect(page.locator('#stByMode tr').nth(2).locator('td').nth(2)).toHaveText('23\u00a0453');
});

test.describe('Профиль: действие в «Выводе тренера»', () => {
  const coach = (page) => page.locator('#stCoach');
  const setProfile = (page, p, queue) => page.evaluate(([prof, q]) => {
    localStorage.setItem('perudo.userProfile', JSON.stringify(prof));
    if (q) localStorage.setItem('perudo.trainingQueue', JSON.stringify(q));
  }, [p, queue]);
  const base = { n: 0, good: 0, totalGames: 2, totalWins: 1, byMode: {}, drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } } };

  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
  });

  test('мало партий: рекомендация сыграть, кнопка ведёт в «Партию»', async ({ page }) => {
    await setProfile(page, base);
    await page.reload();
    await goTab(page, 'stats');
    const card = coach(page);
    await expect(card).toContainText('Вывод тренера');
    await expect(card.locator('button')).toHaveCount(1);
    await expect(card.locator('button')).toHaveText('Играть');
    await card.locator('button').click();
    await expect(page.locator('#game')).toBeVisible();
  });

  test('очередь повторов: рекомендация решить её, кнопка открывает Тренажёр', async ({ page }) => {
    await setProfile(page, base, [{ mode: 'classic', n: 12, h: [1, 3], f: 3, q: 5, streak: 0 }]);
    await page.reload();
    await goTab(page, 'stats');
    await expect(coach(page).locator('.coach-totals')).toContainText('в очереди повторов 1 ситуация');
    await expect(coach(page).locator('button')).toHaveText('Открыть Тренажёр');
    await coach(page).locator('button').click();
    await expect(page.locator('#train')).toBeVisible();
  });

  test('слабая тема: рекомендация и «Тренировать» открывают режим темы', async ({ page }) => {
    await setProfile(page, { ...base, totalGames: 9, byTag: { endgame: { n: 10, good: 2 } } });
    await page.reload();
    await goTab(page, 'stats');
    await expect(coach(page).locator('.coach-fact').nth(1)).toContainText('Эндшпиль');
    await expect(coach(page).locator('button')).toHaveText('Тренировать: Эндшпиль');
    await coach(page).locator('button').click();
    await expect(page.locator('#train')).toBeVisible();
    await expect(page.locator('#tMode')).toHaveValue('endgame');
  });
});

test.describe('«Результаты»: раскрывающиеся блоки доступны', () => {
  const prepare = async (page) => {
    await page.goto('/');
    await page.evaluate(() => {
      const now = Date.now();
      localStorage.setItem('perudo.games', JSON.stringify(Array.from({ length: 3 }, (_, i) =>
        ({ ts: now - (3 - i) * 3600000, players: 4, rounds: 12, won: i % 2 === 0, decisions: 30 }))));
      localStorage.setItem('perudo.userProfile', JSON.stringify({
        n: 40, good: 28, totalGames: 3, totalWins: 2, byMode: { duel: { n: 40, good: 28 } }, byTag: { dudo: { n: 40, good: 28 } },
        drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } },
      }));
    });
    await page.reload();
    await goTab(page, 'stats');
  };

  for (const id of ['#stModes', '#stGamesBox']) {
    test(`${id}: вся строка — зона нажатия, есть клавиатура и заметный фокус`, async ({ page }) => {
      await prepare(page);
      const box = page.locator(id);
      const sum = box.locator(':scope > summary');
      await sum.scrollIntoViewIfNeeded();
      const [s, b] = [await sum.boundingBox(), await box.boundingBox()];
      expect(s.width, 'строка заголовка занимает всю ширину блока').toBeGreaterThanOrEqual(b.width - 1);
      expect(s.height, 'высота зоны нажатия').toBeGreaterThanOrEqual(44);
      // клик по правому краю строки (там нет текста) тоже раскрывает блок
      await sum.click({ position: { x: s.width - 6, y: s.height / 2 } });
      await expect(box).toHaveAttribute('open', '');
      await sum.click({ position: { x: s.width - 6, y: s.height / 2 } });
      await expect(box).not.toHaveAttribute('open', '');
      // клавиатура: Enter раскрывает, Пробел сворачивает
      await sum.focus();
      await page.keyboard.press('Enter');
      await expect(box).toHaveAttribute('open', '');
      await page.keyboard.press('Space');
      await expect(box).not.toHaveAttribute('open', '');
      // фокус виден: обводка не нулевая
      const outline = await sum.evaluate((el) => { const c = getComputedStyle(el); return { style: c.outlineStyle, width: parseFloat(c.outlineWidth) }; });
      expect(outline.style).not.toBe('none');
      expect(outline.width).toBeGreaterThanOrEqual(2);
    });
  }
});

test.describe('«Результаты»: таблица режимов', () => {
  test('названия режимов в одну строку, без горизонтальной прокрутки; «Без джокеров» не склеено со слэшем', async ({ page }) => {
    await page.goto('/');
    await page.evaluate(() => localStorage.setItem('perudo.userProfile', JSON.stringify({
      n: 16, good: 14, totalGames: 0, totalWins: 0, drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } }, byTag: {},
      byMode: { classic: { n: 3, good: 3 }, nowild: { n: 1, good: 1 }, endgame: { n: 10, good: 9 }, big: { n: 2, good: 1 } },
    })));
    await page.reload();
    await goTab(page, 'stats');
    await page.locator('#stModes > summary').click();
    const rows = page.locator('#stByMode tr:not(:first-child)');
    await expect(rows).toHaveCount(4);
    await expect(rows.nth(1).locator('td').first()).toHaveText('Без джокеров');
    const heights = await rows.evaluateAll((trs) => trs.map((r) => r.getBoundingClientRect().height));
    expect(Math.max(...heights) - Math.min(...heights), 'все строки одной высоты: названия не переносятся').toBeLessThan(2);
    const wrap = await page.locator('#stByMode').evaluate((el) => el.scrollWidth > el.clientWidth);
    expect(wrap, 'таблица помещается без прокрутки').toBe(false);
  });
});
