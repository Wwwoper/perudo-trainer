// tests/e2e/table.spec.js
// Запуск: npm run test:e2e  (Playwright Test, а не `node --test`).
import { test, expect } from './fixtures.js';
import { openTab as goTab, openStatsTab, openAvatarPicker } from './helpers.js';
import * as yandex from './yandex_stub.js';

/** Открывает вкладку панели (на телефоне — через кнопку в HUD / шторку). */
async function openTab(page, tabId) {
  const hudBtn = page.locator(`.hud-tab-btn[data-open-tab="${tabId}"]`);
  // На узком экране панель — шторка, её открывает кнопка в HUD;
  // на широком кнопки в HUD нет, вкладки видны всегда.
  if (await hudBtn.isVisible()) await hudBtn.click();
  else await page.locator('#' + tabId).click();
}

/** Итог партии лежит в начале вкладки «Разбор»: на телефоне сначала открываем шторку, затем выбираем вкладку. */
async function openReview(page) {
  await openTab(page, 'tabLog');
  await page.locator('#tabReview').click();
}

async function openSettings(page) {
  // До старта партии настройки уже открыты сами (на телефоне — шторкой, которая закрывает кнопки HUD).
  if (!(await page.locator('#panSettings').isVisible())) await openTab(page, 'tabSettings');
  await expect(page.locator('#panSettings')).toBeVisible();
}

/** Выставляет количество: на телефоне поле readonly, поэтому жмём «+»/«−». */
async function setQuantity(page, n) {
  const q = page.locator('#gQ');
  for (let i = 0; i < 40; i++) {
    const cur = Number(await q.inputValue());
    if (cur === n) return;
    await page.locator(cur < n ? '#gPlus' : '#gMinus').click();
  }
  throw new Error('Не удалось выставить количество ' + n);
}

/**
 * Задаёт настройки и начинает новую партию через панель настроек.
 * Вскрытие кубиков по умолчанию выключаем: модальное окно блокирует клики
 * и ставит ботов на паузу (его проверяет отдельный тест).
 */
async function startGame(page, { bots, dice, assist, calza, reveal = false, styles, randomStyles = false, level, memory, showStyles, explain, explainDepth, speed } = {}) {
  await openSettings(page);
  if (bots !== undefined) await page.locator('#gBots').fill(String(bots));
  // Стили ботов: массив id по порядку ботов ('skeptic', 'random' …). Без `styles` ставим прежний порядок
  // «осторожный, блефующий, умный», чтобы партии с заданными руками оставались предсказуемыми;
  // `randomStyles: true` оставляет настоящее значение по умолчанию («Случайный»).
  if (!styles && !randomStyles) {
    const cycle = ['careful', 'bluffer', 'smart'];
    const n = await page.locator('#gBotStyles select').count();
    for (let i = 0; i < n; i++) await page.selectOption(`#gBotStyle${i}`, cycle[i % cycle.length]);
  }
  if (styles) {
    for (let i = 0; i < styles.length; i++) await page.selectOption(`#gBotStyle${i}`, styles[i]);
  }
  if (dice !== undefined) await page.locator('#gDice').fill(String(dice));
  if (assist) await page.selectOption('#gAssist', assist);
  if (level) await page.selectOption('#gBotLevel', level);
  if (memory !== undefined) await page.locator('#gMemoryOpt').setChecked(memory);
  if (showStyles !== undefined) await page.locator('#gShowStylesOpt').setChecked(showStyles);
  if (explain) await page.selectOption('#gExplain', explain);
  if (speed) await page.selectOption('#gSpeed', speed);
  if (explainDepth) await page.selectOption('#gExplainDepth', explainDepth);
  if (calza !== undefined) await page.locator('#gCalzaOpt').setChecked(calza);
  await page.locator('#gRevealOpt').setChecked(reveal);
  // Партия создана и стол отрисован — дальше тесты работают уже с готовым столом.
  // Если клик не сработал, он повторяется (настройки при этом не сбрасываются).
  await expect(async () => {
    await page.locator('#panSettings .side-start[data-action="new-game"]').click();
    await expect(page.locator('#gameTable .seat').first()).toBeVisible({ timeout: 1_500 });
  }).toPass({ timeout: 10_000 });
}

async function waitMyTurn(page) {
  await page.waitForFunction(
    () => document.querySelector('#gStatus')?.textContent?.includes('Ваш ход'),
    null, { timeout: 10_000 });
}

/** Ждём, пока ход вернулся к нам и на столе лежит чужая ставка. */
async function waitBotBid(page) {
  await page.waitForFunction(() => {
    const g = window.__perudo_v2?.game;
    const s = document.querySelector('#gStatus')?.textContent || '';
    return s.includes('Ваш ход') && g?.bid && g.bid.playerId !== 'human';
  }, null, { timeout: 10_000 });
}

/** Боты получают руки, при которых они гарантированно повышают ставку. */
async function rigBots(page, hand) {
  await page.evaluate((h) => {
    const g = window.__perudo_v2?.game;
    for (let i = 1; i < g.players.length; i++) g.players[i].hand = [...h];
  }, hand);
}

test.describe('Покерный стол в партии', () => {
  test.beforeEach(async ({ page }) => {
    page.on('pageerror', (err) => console.error('[pageerror]', err.message));
    page.on('requestfailed', (r) => console.error('[requestfailed]', r.url(), r.failure()?.errorText));
    await page.goto('/');
    // ES-модули выполняются после загрузки страницы: пока app_v2.js не отработал,
    // на вкладках нет обработчиков, и ранний клик тихо пропадает.
    await page.waitForFunction(() => Boolean(window.__perudo_v2));
    // Клик повторяется, пока вкладка не переключится: на медленной машине
    // и при параллельных воркерах первый клик иногда теряется.
    await expect(async () => {
      await goTab(page, 'game');
      await expect(page.locator('#game')).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    // До старта на странице экран подготовки с настройками.
    await expect(page.locator('#gSetup')).toBeVisible();
  });

  const isNarrow = (page) => page.viewportSize().width < 1101;
  const closeSheet = async (page) => { if (isNarrow(page)) await page.keyboard.press('Escape'); };

  test('до старта: экран подготовки вместо стола и панели, настройки на нём; кнопка запускает партию', async ({ page }) => {
    await expect(page.locator('#gSetup')).toBeVisible();
    await expect(page.locator('#gSetup #panSettings')).toBeVisible();
    await expect(page.locator('#gSide')).toBeHidden();
    await expect(page.locator('#gameTable .seat')).toHaveCount(0);
    await expect(page.locator('#gDock')).toBeHidden();
    expect(await page.evaluate(() => window.__perudo_v2.game)).toBeNull();
    const start = page.locator('#panSettings .side-start');
    await expect(start).toHaveText('Начать партию');

    await start.click();
    await expect(page.locator('#gameTable .seat')).toHaveCount(4);            // настройки по умолчанию: 3 бота
    await expect(page.locator('#gSetup')).toBeHidden();
    await expect(page.locator('#gSide #panSettings')).toHaveCount(1);         // настройки вернулись во вкладку панели
    await expect(page.locator('#gDock')).toBeVisible();
    await expect(start).toHaveText('Начать новую партию');
    expect(await page.evaluate(() => window.__perudo_v2.game !== null)).toBe(true);
    await expect(page.locator('#tabCalc, #tabLog')).not.toHaveCount(0);
  });

  test('«Начать партию» берёт настройки с экрана подготовки', async ({ page }) => {
    await page.locator('#gBots').fill('2');
    await page.locator('#gSetup .side-start').click();
    await expect(page.locator('#gameTable .seat')).toHaveCount(3);            // 2 бота и вы
  });

  // ----- Настройки последней партии запоминаются -----
  const reloadToSetup = async (page) => {
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__perudo_v2));
    await expect(async () => {
      await goTab(page, 'game');
      await expect(page.locator('#gSetup')).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
  };
  const lastGame = (page) => page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('perudo.settings'))?.lastGame ?? null; } catch { return null; }
  });

  test('настройки сыгранной партии возвращаются после перезагрузки страницы', async ({ page }) => {
    await page.locator('#gDice').fill('4');
    await page.locator('#gBots').fill('2');
    await page.locator('#gBotStyle0').selectOption('smart');
    await page.locator('#gBotStyle1').selectOption('random');
    await page.locator('#gBotLevel').selectOption('hard');
    await page.locator('#gMemoryOpt').uncheck();
    await page.locator('#gAssist').selectOption('game');
    await page.locator('#gSpeed').selectOption('fast');
    await page.locator('#gCalzaOpt').check();
    await page.locator('#gPalificoOpt').check();
    await page.locator('#gRevealOpt').uncheck();
    await page.locator('#gSetup .side-start').click();
    await expect(page.locator('#gameTable .seat')).toHaveCount(3);

    await reloadToSetup(page);
    await expect(page.locator('#gDice')).toHaveValue('4');
    await expect(page.locator('#gBots')).toHaveValue('2');
    await expect(page.locator('#gBotStyles select')).toHaveCount(2);
    await expect(page.locator('#gBotStyle0')).toHaveValue('smart');
    await expect(page.locator('#gBotStyle1')).toHaveValue('random');
    await expect(page.locator('#gBotLevel')).toHaveValue('hard');
    await expect(page.locator('#gMemoryOpt')).not.toBeChecked();
    await expect(page.locator('#gAssist')).toHaveValue('game');
    await expect(page.locator('#gSpeed')).toHaveValue('fast');
    await expect(page.locator('#gCalzaOpt')).toBeChecked();
    await expect(page.locator('#gPalificoOpt')).toBeChecked();
    await expect(page.locator('#gRevealOpt')).not.toBeChecked();
    await expect(page.locator('#gConfigSummary')).toContainText('Кратко (не все параметры): 4 кубика · 2 бота · Игра · Быстро · Calza и Палифико');       // сводка под «Начать партию» тоже обновилась
    await expect(page.locator('#gAssistHelp')).toContainText('без шансов');   // пояснение к режиму помощи тоже

    await page.locator('#gSetup .side-start').click();                         // и партия действительно идёт по ним
    await expect(page.locator('#gameTable .seat')).toHaveCount(3);
    expect(await page.evaluate(() => window.__perudo_v2.game.players[0].dice)).toBe(4);
  });

  test('имена за столом не повторяются, имя игрока ботам не достаётся', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('perudo.player', JSON.stringify({ name: 'Сергей', avatar: null })));
    await page.locator('#gBots').fill('5');
    await page.locator('#gSetup .side-start').click();
    await expect(page.locator('#gameTable .seat')).toHaveCount(6);
    for (let i = 0; i < 15; i++) {
      const names = await page.evaluate(() => {
        window.__perudo_v2.startNewGame();
        return window.__perudo_v2.game.players.map((p) => p.name);
      });
      expect(names.length).toBe(6);
      expect(new Set(names.map((n) => n.toLowerCase())).size, `повтор имён: ${names}`).toBe(6);
      expect(names[0]).toBe('Сергей');
    }
  });

  // ----- Продолжение партии после перезагрузки -----
  const activeSaved = (page) => page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('perudo.activeGame')); } catch { return null; }
  });
  const humanTurn = (page) => page.waitForFunction(() => {
    const g = window.__perudo_v2.game;
    return g && g.state === 'active' && g.currentPlayer === 0;
  }, null, { timeout: 15_000 });
  const stateOf = (page) => page.evaluate(() => {
    const g = window.__perudo_v2.game;
    return {
      id: g.id, round: g.round, current: g.currentPlayer, bid: g.bid && { q: g.bid.q, f: g.bid.f, by: g.bid.playerId },
      players: g.players.map((p) => ({ name: p.name, dice: p.dice, hand: p.hand, alive: p.alive, style: p.style })),
    };
  });
  const startFastGame = async (page, bots = 3) => {
    await page.locator('#gBots').fill(String(bots));
    await page.locator('#gSpeed').selectOption('fast');
    await page.locator('#gSetup .side-start').click();
    await expect(page.locator('#gameTable .seat')).toHaveCount(bots + 1);
    await humanTurn(page);
  };

  test('партия после перезагрузки: карточка «Продолжить» возвращает ту же партию', async ({ page }) => {
    await startFastGame(page);
    // Делаем ход, дожидаемся ответов ботов и снова своего хода: в снимке есть ставки, журнал и «Разбор».
    await page.evaluate(() => document.querySelector('#gRaise').click());
    await humanTurn(page);
    const before = await stateOf(page);
    const logRows = await page.locator('#gHistory .log-row').count();
    expect((await activeSaved(page)).game.round).toBe(before.round);

    await reloadToSetup(page);
    const card = page.locator('#gResume');
    await expect(card).toBeVisible();
    await expect(page.locator('#gResumeInfo')).toContainText(`Раунд ${before.round}`);
    await page.locator('#gResumeBtn').click();

    await expect(page.locator('#gSetup')).toBeHidden();
    await expect(page.locator('#gameTable .seat')).toHaveCount(4);
    const after = await stateOf(page);
    expect(after.round).toBe(before.round);
    expect(after.current).toBe(0);
    expect(after.bid).toEqual(before.bid);
    expect(after.players.map((p) => [p.dice, p.hand, p.alive, p.style]))
      .toEqual(before.players.map((p) => [p.dice, p.hand, p.alive, p.style]));
    expect(after.players.slice(1).map((p) => p.name)).toEqual(before.players.slice(1).map((p) => p.name));
    await expect(page.locator('#gHistory .log-row')).toHaveCount(logRows + 1);       // + «Партия продолжена…»
    await expect(page.locator('#gHistory')).toContainText('продолжена после перезагрузки');
    await expect(page.locator('#gDock')).toBeVisible();
    await expect(page.locator('#gResume')).toBeHidden();

    // Партия живая: ход принимается, боты отвечают.
    await page.locator('#gRaise').click();
    await expect(async () => {
      expect((await stateOf(page)).bid).not.toEqual(before.bid);
    }).toPass({ timeout: 10_000 });
  });

  test('после перезагрузки в ход бота партия идёт дальше сама', async ({ page }) => {
    await startFastGame(page, 2);
    await page.evaluate(() => document.querySelector('#gRaise').click());
    // сохраняем момент, когда ходит бот
    await page.waitForFunction(() => {
      const g = window.__perudo_v2.game;
      return g && g.state === 'active' && g.currentPlayer !== 0;
    });
    await reloadToSetup(page);
    await page.locator('#gSpeed').selectOption('fast');
    const snapRound = (await activeSaved(page)).game.round;
    await page.locator('#gResumeBtn').click();
    await expect(async () => {
      const g = await stateOf(page);
      expect(g.current === 0 || g.round > snapRound).toBe(true);                     // боты доиграли до вашего хода
    }).toPass({ timeout: 15_000 });
  });

  test('«Отбросить партию» спрашивает подтверждение, потом стирает снимок; «Начать партию» тоже заменяет его', async ({ page }) => {
    await startFastGame(page);
    const firstId = (await activeSaved(page)).game.id;
    await reloadToSetup(page);
    await expect(page.locator('#gResume')).toBeVisible();
    await expect(page.locator('#gResumeNote')).toContainText('будет заменена');

    // отказ в окне подтверждения: партия остаётся
    let asked = '';
    page.once('dialog', (d) => { asked = d.message(); d.dismiss(); });
    await page.locator('#gResumeDrop').click();
    expect(asked).toContain('история ходов');
    await expect(page.locator('#gResume')).toBeVisible();
    expect((await activeSaved(page)).game.id).toBe(firstId);

    // согласие: снимок стёрт
    page.once('dialog', (d) => d.accept());
    await page.locator('#gResumeDrop').click();
    await expect(page.locator('#gResume')).toBeHidden();
    expect(await activeSaved(page)).toBeNull();
    await reloadToSetup(page);
    await expect(page.locator('#gResume')).toBeHidden();

    // обычный старт новой партии поверх незавершённой
    await startFastGame(page);
    await reloadToSetup(page);
    await expect(page.locator('#gResume')).toBeVisible();
    await page.locator('#gSetup .side-start').click();
    await expect(page.locator('#gameTable .seat')).toHaveCount(4);
    const second = await activeSaved(page);
    expect(second.game.id).not.toBe(firstId);
  });

  test('законченная партия не предлагается к продолжению', async ({ page }) => {
    await page.locator('#gDice').fill('1');
    await page.locator('#gBots').fill('1');
    await page.locator('#gRevealOpt').setChecked(false);
    await page.locator('#gSpeed').selectOption('fast');
    await page.locator('#gSetup .side-start').click();
    await expect(page.locator('#gameTable .seat')).toHaveCount(2);
    // доигрываем: игрок каждый раз поднимает/проверяет, пока кто-то не выбудет
    await expect(async () => {
      const done = await page.evaluate(() => window.__perudo_v2.game.state === 'finished');
      if (!done) {
        await page.evaluate(() => {
          const g = window.__perudo_v2.game;
          if (g.state === 'active' && g.currentPlayer === 0) {
            const dudo = document.querySelector('#gDudo');
            if (g.bid && dudo && !dudo.disabled) dudo.click(); else document.querySelector('#gRaise')?.click();
          }
        });
      }
      expect(done).toBe(true);
    }).toPass({ timeout: 60_000, intervals: [200] });
    expect(await activeSaved(page)).toBeNull();
    await reloadToSetup(page);
    await expect(page.locator('#gResume')).toBeHidden();
  });

  test('повреждённый снимок игнорируется, страница работает', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    for (const bad of ['{не json', JSON.stringify({ v: 1, savedAt: Date.now(), game: { state: 'active' } }), JSON.stringify([1, 2])]) {
      await page.evaluate((v) => localStorage.setItem('perudo.activeGame', v), bad);
      await reloadToSetup(page);
      await expect(page.locator('#gResume')).toBeHidden();
    }
    await page.locator('#gSetup .side-start').click();
    await expect(page.locator('#gameTable .seat')).toHaveCount(4);
    expect(errors).toEqual([]);
  });

  test('изменённые, но не начатые настройки не запоминаются', async ({ page }) => {
    await page.locator('#gBots').fill('5');
    await page.locator('#gDice').fill('2');
    await reloadToSetup(page);
    await expect(page.locator('#gBots')).toHaveValue('3');
    await expect(page.locator('#gDice')).toHaveValue('5');
    expect(await lastGame(page)).toBeNull();
  });

  test('«Сбросить к стандартным» прячется при стандартных настройках, возвращает значения и забывает сохранённое', async ({ page }) => {
    const reset = page.locator('#gSettingsReset');
    await expect(reset).toBeHidden();
    await page.locator('#gBots').fill('2');
    await page.locator('#gCalzaOpt').check();
    await expect(reset).toBeVisible();
    await page.locator('#gSetup .side-start').click();
    await reloadToSetup(page);
    await expect(reset).toBeVisible();
    await reset.click();
    await expect(page.locator('#gBots')).toHaveValue('3');
    await expect(page.locator('#gCalzaOpt')).not.toBeChecked();
    await expect(reset).toBeHidden();
    expect(await lastGame(page)).toBeNull();
    await reloadToSetup(page);
    await expect(page.locator('#gBots')).toHaveValue('3');
  });

  test('«Первая учебная партия» одним нажатием выставляет настройки новичка, но не начинает партию', async ({ page }) => {
    await page.locator('#gBots').fill('4');
    await page.locator('#gCalzaOpt').check();
    await page.locator('#gFirstPreset').click();
    await expect(page.locator('#gBots')).toHaveValue('1');
    await expect(page.locator('#gBotStyles select').first()).toHaveValue('careful');
    await expect(page.locator('#gAssist')).toHaveValue('novice');
    await expect(page.locator('#gSpeed')).toHaveValue('slow');
    await expect(page.locator('#gCalzaOpt')).not.toBeChecked();
    await expect(page.locator('#gPalificoOpt')).not.toBeChecked();
    await expect(page.locator('#gShowStylesOpt')).toBeChecked();
    await expect(page.locator('#gSetup')).toBeVisible();
    expect(await lastGame(page)).toBeNull();
    await page.locator('#gSetup .side-start').click();
    expect(await lastGame(page)).toMatchObject({
      bots: 1, botStyles: ['careful'], assist: 'novice', speed: 'slow', calza: false, palifico: false, hideStyles: false,
    });
  });

  test('«Первая учебная партия»: когда настройки уже выставлены, кнопка это показывает, а после сыгранной партии строка исчезает', async ({ page }) => {
    await page.locator('#gBots').fill('4');
    await expect(page.locator('#gFirstPreset')).toHaveAttribute('aria-pressed', 'false');
    await page.locator('#gFirstPreset').click();
    await expect(page.locator('#gFirstPreset')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('#gFirstPresetHint')).toContainText('Осталось нажать «Начать партию»');
    await page.locator('#gFirstPreset').click();   // повторное нажатие ничего не ломает
    await expect(page.locator('#gFirstPreset')).toHaveAttribute('aria-pressed', 'true');
    await page.locator('#gBots').fill('3');
    await expect(page.locator('#gFirstPreset')).toHaveAttribute('aria-pressed', 'false');
    await expect(page.locator('#gFirstPresetHint')).toContainText('Один бот «Осторожный»');
    // после первой сыгранной партии пресет «первой» не предлагается
    await page.evaluate(() => localStorage.setItem('perudo.userProfile', JSON.stringify({
      n: 0, good: 0, totalGames: 1, totalWins: 0, byMode: {}, drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } },
    })));
    await reloadToSetup(page);
    await expect(page.locator('#gFirstPreset')).toBeHidden();
  });

  test('«Объяснения»: выбор запоминается после партии и перезагрузки, пояснение меняется с режимом помощи', async ({ page }) => {
    await expect(page.locator('#gExplain')).toHaveValue('auto');
    await expect(page.locator('#gExplainDepth')).toHaveValue('short');
    await expect(page.locator('#gExplainHelp')).toContainText('После вашего хода');   // Тренировка по умолчанию
    await page.locator('#gAssist').selectOption('novice');
    await expect(page.locator('#gExplainHelp')).toContainText('Перед ходом');
    await page.locator('#gAssist').selectOption('game');
    await expect(page.locator('#gExplainHelp')).toContainText('Разбора ходов не будет');
    await page.locator('#gExplain').selectOption('full');
    await expect(page.locator('#gExplainHelp')).toContainText('после окончания партии');
    await page.locator('#gExplainDepth').selectOption('detailed');
    await expect(page.locator('#gSettingsReset')).toBeVisible();
    await page.locator('#gSetup .side-start').click();
    const saved = await lastGame(page);
    expect(saved).toMatchObject({ assist: 'game', explain: 'full', explainDepth: 'detailed', hideStyles: true });
    await reloadToSetup(page);
    await expect(page.locator('#gExplain')).toHaveValue('full');
    await expect(page.locator('#gExplainDepth')).toHaveValue('detailed');
    await page.locator('#gSettingsReset').click();
    await expect(page.locator('#gExplain')).toHaveValue('auto');
    await expect(page.locator('#gExplainDepth')).toHaveValue('short');
  });

  test('«Подробность объяснений» недоступна, пока объяснений не будет, и говорит почему; «По режиму» следует за режимом', async ({ page }) => {
    const depth = page.locator('#gExplainDepth');
    const auto = page.locator('#gExplain option[value="auto"]');
    await expect(auto).toHaveText('По режиму — после хода');
    await expect(depth).toBeEnabled();
    await page.locator('#gAssist').selectOption('novice');
    await expect(auto).toHaveText('По режиму — до и после хода');
    await page.locator('#gAssist').selectOption('game');
    await expect(auto).toHaveText('По режиму — выключены');
    await expect(depth).toBeDisabled();
    await expect(page.locator('#gDepthHelp')).toHaveText('Недоступно: объяснения выключены.');
    await page.locator('#gExplain').selectOption('after');
    await expect(depth).toBeEnabled();
    await expect(page.locator('#gDepthHelp')).not.toContainText('Недоступно');
    await page.locator('#gExplain').selectOption('off');
    await expect(depth).toBeDisabled();
    await page.locator('#gAssist').selectOption('training');
    await expect(depth).toBeDisabled();            // явное «Выключены» сильнее режима
    await page.locator('#gExplain').selectOption('auto');
    await expect(depth).toBeEnabled();
  });

  test('повреждённые сохранённые настройки не ломают страницу: берутся стандартные', async ({ page }) => {
    const errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    await page.evaluate(() => localStorage.setItem('perudo.settings', JSON.stringify({
      lastGame: { dice: 999, bots: 'много', botStyles: ['nope', 5], assist: 'cheat', speed: 7, calza: 'да' },
    })));
    await reloadToSetup(page);
    await expect(page.locator('#gDice')).toHaveValue('10');                    // зажато в допустимый предел
    await expect(page.locator('#gBots')).toHaveValue('3');
    await expect(page.locator('#gAssist')).toHaveValue('training');
    await expect(page.locator('#gSpeed')).toHaveValue('normal');
    await expect(page.locator('#gCalzaOpt')).not.toBeChecked();
    expect(errors).toEqual([]);
  });

  test('после смены вкладки экран подготовки остаётся, настройки не сбрасываются', async ({ page }) => {
    await page.locator('#gBots').fill('2');
    await goTab(page, 'stats');
    await goTab(page, 'game');
    await expect(page.locator('#gSetup')).toBeVisible();
    await expect(page.locator('#gBots')).toHaveValue('2');
    await expect(page.locator('#gSide')).toBeHidden();
  });

  test('новая партия рисует стол, места игроков и центральную ставку', async ({ page }) => {
    await startGame(page, { bots: 3, dice: 3 });

    await expect(page.locator('#gameTable .seat')).toHaveCount(4);
    // Центр стола: только ставка или «Ставок ещё нет»; раунд и число кубиков — в HUD.
    await expect(page.locator('#gameTable .table-center')).toBeVisible();
    await expect(page.locator('#gMeta')).toContainText('Раунд');
    await expect(page.locator('#gMeta')).toContainText('12'); // 4 × 3
    await expect(page.locator('#gameTable .seat.active')).toHaveCount(1);
  });

  test('игрок может поставить, стол обновляет ставку', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 2 });
    await waitMyTurn(page);
    await rigBots(page, [2, 2]);

    await expect(page.locator('#gRaise')).toBeEnabled();
    await expect(page.locator('#gPick button')).toHaveCount(6);

    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(2).click(); // грань 3
    await page.locator('#gRaise').click();

    await expect(page.locator('#gameTable .table-bid')).toBeVisible();
    await expect(page.locator('#gameTable .table-bid')).toContainText('1');
    await expect(page.locator('#gHistory')).not.toBeEmpty();
  });

  test('запись «Разбора» хранит размер руки, подходящие кубики и шанс с учётом стола', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 3 });
    await waitMyTurn(page);
    await rigBots(page, [2, 2, 2]);

    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(2).click(); // грань 3
    await page.locator('#gRaise').click();

    const e = await page.evaluate(() => window.__perudo_v2.reviews[0]);
    expect(e.kind).toBe('raise');
    expect(e.handSize).toBe(3);
    expect(Number.isInteger(e.ownMatch)).toBe(true);
    // первая ставка раунда: ставок за столом ещё нет, обе вероятности совпадают
    expect(e.probRead).toBeCloseTo(e.prob, 10);
    expect(e.trust).toBe(0.2);

    // на экране: запись есть, второго числа нет (до вас никто не ставил), подпись описывает оба числа
    await openTab(page, 'tabLog');   // на телефоне «Разбор» открывается из шторки, где уже видны вкладки
    await page.locator('#tabReview').click();
    await expect(page.locator('#gReview .review-row')).toHaveCount(1);
    await expect(page.locator('#gReview')).not.toContainText('с учётом ставок за столом');
    await expect(page.locator('#gReviewNote')).toContainText('с учётом ставок за столом');
  });

  test('журнал: потеря последнего кубика — запись о выбывании', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 1 });
    await waitMyTurn(page);
    await rigBots(page, [2]);

    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click(); // грань 2
    await page.locator('#gRaise').click();
    await waitBotBid(page);
    await page.locator('#gDudo').click();

    await openTab(page, 'tabLog');
    await expect(page.locator('#gHistory .log-elim')).toHaveCount(1);
    await expect(page.locator('#gHistory .log-elim')).toContainText(/выбыва/);
    await expect(page.locator('#gHistory .log-elim')).toContainText('без кубиков');
  });

  test('кнопка «Не верю» завершает раунд и обновляет стол', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2 });
    await waitMyTurn(page);
    await rigBots(page, [2, 2]);

    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click(); // грань 2
    await page.locator('#gRaise').click();

    await waitBotBid(page);
    await page.locator('#gDudo').click();

    // Журнал находится во вкладке «Журнал» — открываем её.
    await openTab(page, 'tabLog');
    await expect(page.locator('#gHistory')).toContainText(/НЕ ВЕРЮ/i);
    await expect(page.locator('#gHistory')).toContainText(/Проверка/i);
  });

  test('журнал: имя, чип и пометка в колонках; «Не верю!» одной строкой с полосой, итог отдельной строкой', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2 });
    await waitMyTurn(page);
    await rigBots(page, [2, 2]);
    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
    await waitBotBid(page);
    await page.locator('#gDudo').click();
    await openTab(page, 'tabLog');
    const rows = page.locator('#gHistory .log-row:has(> .log-name)');
    await expect.poll(() => rows.count()).toBeGreaterThanOrEqual(3);
    const boxes = await rows.evaluateAll((els) => els.map((e) => {
      const n = e.querySelector('.log-name').getBoundingClientRect();
      const c = e.querySelector('.log-chip .chip').getBoundingClientRect();
      return { nx: Math.round(n.x), cx: Math.round(c.x), cw: Math.round(c.width) };
    }));
    for (const b of boxes) {                                                          // колонки не «пляшут»
      expect(b.cx).toBe(boxes[0].cx);
      expect(b.cw).toBe(boxes[0].cw);
      expect(b.nx).toBe(boxes[0].nx);
    }
    const dudo = page.locator('#gHistory .log-row.dudo').first();
    await expect(dudo.locator('.log-note')).toHaveText('Не верю!');
    expect(await dudo.evaluate((e) => getComputedStyle(e).borderLeftStyle)).toBe('solid');
    expect(await dudo.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');  // без розового блока
    expect(await dudo.innerText()).not.toMatch(/[()]/);                                // без скобок вокруг чипа
    await expect(page.locator('#gHistory .log-row.log-result').first()).toContainText('Проверка: на столе');
  });

  test('журнал: заголовок раунда обычным регистром и без украшающих тире', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2 });
    await waitMyTurn(page);
    await rigBots(page, [2, 2]);
    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
    await waitBotBid(page);
    await page.locator('#gDudo').click();
    await openTab(page, 'tabLog');
    const head = page.locator('#gHistory .round-head').first();
    await expect(head).toContainText(/Раунд \d/);
    expect(await head.evaluate((e) => getComputedStyle(e).textTransform)).toBe('none');
    expect(await head.innerText()).not.toContain('—');
  });

  test('вскрытие кубиков: окно показывается после «Не верю» и закрывается', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2, reveal: true });
    await waitMyTurn(page);
    await rigBots(page, [2, 2]);

    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
    await waitBotBid(page);
    await page.locator('#gDudo').click();

    const dlg = page.locator('#gReveal');
    await expect(dlg).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dlg).toBeHidden();
  });

  /** Вскрытие после вашего «Не верю»: у бота [2,2], вы ставите 1×2, он отвечает, вы проверяете. */
  async function revealAfterDudo(page, opts) {
    await startGame(page, { bots: 1, dice: 2, reveal: true, ...opts });
    await waitMyTurn(page);
    await rigBots(page, [2, 2]);
    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
    await waitBotBid(page);
    await page.locator('#gDudo').click();
    await expect(page.locator('#gReveal')).toBeVisible();
  }

  test('после старта партии открыта вкладка «Журнал»; на вашем ходу в «Новичке» на «Расчёте» точка с подсказкой', async ({ page }) => {
    await startGame(page, { bots: 1, assist: 'novice' });
    await expect(page.locator('#tabLog')).toHaveAttribute('aria-selected', 'true');
    await waitMyTurn(page);
    await expect(page.locator('#tabCalc')).toHaveClass(/has-hint/);
    await expect(page.locator('#tabCalc')).toHaveAttribute('aria-label', 'Расчёт: есть подсказка');
    const dot = await page.locator('#tabCalc').evaluate((el) => getComputedStyle(el, '::after').content);
    expect(dot).not.toBe('none');
    await openTab(page, 'tabCalc');                                                  // на телефоне вкладки в шторке
    await expect(page.locator('#tabCalc')).toHaveAttribute('aria-selected', 'true');
    expect(await page.locator('#tabCalc').evaluate((el) => getComputedStyle(el, '::after').content)).toBe('none');
  });

  test('в режиме «Игра» подсказок нет: журнал открыт и точки на «Расчёте» нет', async ({ page }) => {
    await startGame(page, { bots: 1, assist: 'game' });
    await expect(page.locator('#tabLog')).toHaveAttribute('aria-selected', 'true');
    await waitMyTurn(page);
    await expect(page.locator('#tabCalc')).not.toHaveClass(/has-hint/);
    await expect(page.locator('#tabCalc')).toHaveAttribute('aria-label', 'Расчёт');
  });

  test('вскрытие: раскрывающиеся блоки выглядят как кнопки — пояснение, «Показать ▾» и «Скрыть ▴»', async ({ page }) => {
    await revealAfterDudo(page, { assist: 'novice' });
    for (const id of ['#gRevealSaid', '#gRevealDecision']) {
      const sum = page.locator(`${id} summary`);
      await expect(sum.locator('.dc-title')).toBeVisible();
      await expect(sum.locator('.dc-sub')).toBeVisible();
      const after = (el) => getComputedStyle(el, '::after').content;
      expect(await sum.evaluate(after)).toContain('Показать');
      await sum.click();
      expect(await sum.evaluate(after)).toContain('Скрыть');
      const marker = await sum.evaluate((el) => getComputedStyle(el).listStyleType);
      expect(marker).toBe('none');                                                   // стандартный треугольник заменён своим значком
    }
  });

  test('вскрытие: «Кто что называл» и «Решение и результат» свёрнуты, раскрываются и останавливают таймер', async ({ page }) => {
    await revealAfterDudo(page, { assist: 'novice' });
    const said = page.locator('#gRevealSaid');
    const decision = page.locator('#gRevealDecision');
    await expect(said).toBeVisible();
    await expect(decision).toBeVisible();
    expect(await said.evaluate((d) => d.open)).toBe(false);
    await said.locator('summary').click();
    expect(await page.locator('#gRevealSaidList li').count()).toBeGreaterThanOrEqual(2);
    await expect(page.locator('#gRevealSaidList')).toContainText('в руке');
    await expect(page.locator('#gRevealSaidNote')).toContainText('ещё не блеф');
    await decision.locator('summary').click();
    await expect(page.locator('#gRevealDecisionBody')).toContainText('Вы проверили ставку');
    await expect(page.locator('#gRevealDecisionBody')).toContainText('На столе оказалось');
    // окно не закрывается само, пока читаешь разбор
    await expect(page.locator('#gRevealBar')).not.toHaveClass(/run/);
    await page.waitForTimeout(400);
    await expect(page.locator('#gReveal')).toBeVisible();
    expect(await page.locator('#gReveal').textContent()).not.toMatch(/обманщик|врёт/i);
  });

  /** Ставка бота на столе, ваш ход: у бота [2,2]; возвращает, есть ли нужная цифра у автора ставки. */
  async function botHasDigit(page) {
    return page.evaluate(() => {
      const g = window.__perudo_v2.game;
      const bot = g.players[1];
      return bot.hand.some((d) => d === g.bid.f || (!g.palifico && d === 1 && g.bid.f !== 1));
    });
  }
  const readTag = (page) => page.evaluate(() => (JSON.parse(localStorage.getItem('perudo.userProfile') || 'null')?.byTag || {}).read || null);

  test('догадка: кнопки на ходу, ответ меняется, после вскрытия — строка и запись в статистику', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2, reveal: true, assist: 'novice' });
    await waitMyTurn(page);
    await rigBots(page, [2, 2]);
    // первая ставка раунда: догадывать не о чем
    await expect(page.locator('#gSituation .sit-guess')).toHaveCount(0);
    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
    await waitBotBid(page);
    await openTab(page, 'tabCalc');                              // на телефоне карточка лежит в шторке
    const guess = page.locator('#gSituation .sit-guess');
    await expect(guess).toBeVisible();
    await expect(guess).toContainText('необязательно');
    const has = await botHasDigit(page);
    const btnHas = guess.locator('[data-guess="has"]');
    const btnNone = guess.locator('[data-guess="none"]');
    await expect(btnHas).toHaveAttribute('aria-pressed', 'false');
    await btnNone.click();
    await expect(btnNone).toHaveAttribute('aria-pressed', 'true');
    await btnHas.click();                                         // можно передумать
    await expect(btnHas).toHaveAttribute('aria-pressed', 'true');
    await expect(btnNone).toHaveAttribute('aria-pressed', 'false');
    for (const b of [btnHas, btnNone]) expect((await b.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const close = page.locator('.sheet-close');
    if (await close.isVisible()) await close.click();
    await page.locator('#gDudo').click();
    await expect(page.locator('#gReveal')).toBeVisible();
    await page.locator('#gRevealDecision summary').click();
    const body = page.locator('#gRevealDecisionBody');
    await expect(body).toContainText(`Ваша догадка: ${has ? 'верно' : 'неверно'}.`);
    await expect(body).toContainText('Догадок в этой партии: ' + (has ? '1' : '0') + ' из 1.');
    expect(await body.textContent()).not.toMatch(/обманщик|врёт|блеф|undefined|NaN/i);
    expect(await readTag(page)).toEqual({ n: 1, good: has ? 1 : 0 });
  });

  test('догадка: без ответа в окне вскрытия строки нет и статистика не меняется', async ({ page }) => {
    await revealAfterDudo(page, { assist: 'novice' });
    await expect(page.locator('#gRevealDecisionBody')).not.toContainText('Ваша догадка');
    expect(await readTag(page)).toBeNull();
  });

  test('догадка: в «Тренировке» (объяснения после хода) и в «Игре» кнопок нет', async ({ page }) => {
    for (const assist of ['training', 'game']) {
      await startGame(page, { bots: 1, dice: 2, reveal: false, assist });
      await waitMyTurn(page);
      await rigBots(page, [2, 2]);
      await setQuantity(page, 1);
      await page.locator('#gPick button').nth(1).click();
      await page.locator('#gRaise').click();
      await waitBotBid(page);
      await expect(page.locator('#gSituation .sit-guess')).toHaveCount(0);
    }
  });

  // ---- Темп «Пошагово»: боты ходят только по кнопке «Ход бота →» ----
  const gstate = (page) => page.evaluate(() => {
    const g = window.__perudo_v2.game;
    return { round: g.round, cur: g.currentPlayer, hist: g.bidHistory.length, state: g.state };
  });

  async function myFirstBid(page) {
    await waitMyTurn(page);
    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
  }

  test('«Пошагово»: после вашего хода бот ждёт кнопку, остальные кнопки действий скрыты', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 3, speed: 'step', assist: 'training' });
    await myFirstBid(page);
    const step = page.locator('#gStepBot');
    await expect(step).toBeVisible();
    await expect(step).toContainText('Ход бота');
    await expect(page.locator('#gStepWho')).not.toBeEmpty();
    for (const id of ['#gDudo', '#gRaise']) await expect(page.locator(id)).toBeHidden();
    expect((await step.boundingBox()).height).toBeGreaterThanOrEqual(44);
    const before = await gstate(page);
    await page.waitForTimeout(2200);                       // дольше любой автозадержки «Средне»
    expect(await gstate(page)).toEqual(before);            // бот не ходил сам
    await step.click();
    await expect.poll(async () => (await gstate(page)).hist + (await gstate(page)).round * 100).toBeGreaterThan(before.hist + before.round * 100);
  });

  test('«Пошагово»: по кнопке бот ходит ровно один раз, к вам возвращаются кнопки действий', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 3, speed: 'step', assist: 'training' });
    await myFirstBid(page);
    await expect(page.locator('#gStepBot')).toBeVisible();
    await page.locator('#gStepBot').click();
    await waitMyTurn(page);
    await expect(page.locator('#gStepBot')).toBeHidden();
    await expect(page.locator('#gRaise')).toBeVisible();
    await expect(page.locator('#gStepWho')).toBeHidden();
  });

  test('«Пошагово»: двойной щелчок не пропускает ход следующего бота', async ({ page }) => {
    await startGame(page, { bots: 3, dice: 5, speed: 'step', assist: 'training' });
    await myFirstBid(page);
    const before = await gstate(page);
    await page.locator('#gStepBot').dblclick();
    await page.waitForTimeout(500);
    const after = await gstate(page);
    if (after.round === before.round) expect(after.hist - before.hist).toBeLessThanOrEqual(1);
  });

  test('«Пошагово»: смена темпа посреди ожидания запускает ход бота сама', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 3, speed: 'step', assist: 'training' });
    await myFirstBid(page);
    await expect(page.locator('#gStepBot')).toBeVisible();
    await openSettings(page);
    await page.selectOption('#gSpeed', 'fast');
    await waitMyTurn(page);                                // бот сходил без кнопки
    await expect(page.locator('#gStepBot')).toBeHidden();
  });

  test('другие темпы: кнопки «Ход бота» нет, бот ходит сам', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 3, speed: 'fast', assist: 'training' });
    await myFirstBid(page);
    await expect(page.locator('#gStepBot')).toBeHidden();
    await waitMyTurn(page);
  });

  test('«Пошагово»: через клавиатуру — Enter на кнопке делает ход', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 3, speed: 'step', assist: 'training' });
    await myFirstBid(page);
    await expect(page.locator('#gStepBot')).toBeFocused();   // фокус не потерян вместе с кнопками действий
    await page.keyboard.press('Enter');
    await waitMyTurn(page);
  });

  test('вскрытие: в «Игре» и при выключенных объяснениях блоков разбора нет', async ({ page }) => {
    await revealAfterDudo(page, { assist: 'game', explain: 'full' });
    await expect(page.locator('#gRevealSaid')).toBeHidden();
    await expect(page.locator('#gRevealDecision')).toBeHidden();
  });

  test('вскрытие: объяснения «Выключены» убирают блоки разбора', async ({ page }) => {
    await revealAfterDudo(page, { assist: 'novice', explain: 'off' });
    await expect(page.locator('#gRevealSaid')).toBeHidden();
    await expect(page.locator('#gRevealDecision')).toBeHidden();
  });

  /** Вкладка «Стол»: на телефоне шторку открывает любая кнопка HUD, дальше вкладка выбирается внутри неё. */
  async function openOpp(page) {
    await openTab(page, 'tabLog');
    await page.locator('#tabOpp').click();
    await expect(page.locator('#panOpp')).toBeVisible();
  }

  test('вкладка «Стол»: до вскрытия пусто, после вскрытия — профиль соперника без стиля', async ({ page }) => {
    await revealAfterDudo(page, { assist: 'novice' });
    await page.locator('#gRevealNext').click();
    await expect(page.locator('#gReveal')).toBeHidden();
    expect(await page.locator('#tabOpp').evaluate((e) => e.hidden)).toBe(false);   // на телефоне вкладка внутри закрытой шторки
    await openOpp(page);
    const text = await page.locator('#panOpp').textContent();
    await expect(page.locator('#gOpp .opp-row:not(.opp-me) .opp-name b')).toHaveCount(1);
    await expect(page.locator('#gOpp .opp-me')).toContainText('Как читают вас');
    await expect(page.locator('#gOpp .opp-me')).toContainText(/Ваших вскрытых ставок: \d/);
    expect(text).toMatch(/Раундов вместе: 1\. Вскрыто ставок: \d/);
    expect(text).toMatch(/Пока мало данных/);
    expect(text).toContain('ещё не блеф');
    expect(text).not.toMatch(/Осторожный|Блефующий|Умный|Агрессор|Скептик/);   // стили скрыты до конца партии
    expect(text).not.toMatch(/обманщик|врёт|undefined|NaN/i);
  });

  test('вкладка «Стол»: со включённым показом стилей виден стиль соперника', async ({ page }) => {
    await revealAfterDudo(page, { assist: 'novice', showStyles: true });
    await page.locator('#gRevealNext').click();
    await openOpp(page);
    await expect(page.locator('#gOpp .opp-style')).toHaveCount(1);
  });

  test('вкладка «Стол»: в «Игре» и при выключенных объяснениях её нет', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2, assist: 'game', explain: 'full' });
    await waitMyTurn(page);
    await expect(page.locator('#tabOpp')).toBeHidden();
    await startGame(page, { bots: 1, dice: 2, assist: 'novice', explain: 'off' });
    await waitMyTurn(page);
    await expect(page.locator('#tabOpp')).toBeHidden();
    await startGame(page, { bots: 1, dice: 2, assist: 'novice', explain: 'auto' });
    await waitMyTurn(page);
    await expect(page.locator('#tabOpp')).toBeVisible();
  });

  test('вкладка «Стол»: до первого вскрытия подсказка вместо профиля', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2, assist: 'novice' });
    await waitMyTurn(page);
    await openOpp(page);
    await expect(page.locator('#gOpp')).toContainText('появится после первого вскрытия');
    await expect(page.locator('#gOpp .opp-row')).toHaveCount(0);
  });

  /** Партия из одного кубика у каждого: вы ставите, бот отвечает, вы проверяете, партия заканчивается. */
  async function finishQuickGame(page, opts) {
    await startGame(page, { bots: 1, dice: 1, reveal: false, ...opts });
    await waitMyTurn(page);
    await rigBots(page, [2]);
    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
    await waitBotBid(page);
    await page.locator('#gDudo').click();
    // на телефоне карточка лежит в закрытой шторке: ждём, пока партия её заполнит
    await page.waitForFunction(() => document.querySelector('#gResultCard') && !document.querySelector('#gResultCard').hidden, null, { timeout: 10_000 });
  }

  test('онбординг: после первой партии с приветствия итог ведёт к задачам Тренажёра', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('perudo.device', JSON.stringify({
      account: 'guest', firstRunHidden: true, onboarding: { step: 'game', tasks: 0, done: false, skipped: false },
    })));
    await page.reload();
    await page.waitForFunction(() => Boolean(window.__perudo_v2));
    await expect(async () => {
      await goTab(page, 'game');
      await expect(page.locator('#game')).toBeVisible({ timeout: 1_000 });
    }).toPass({ timeout: 10_000 });
    await finishQuickGame(page, { assist: 'novice' });
    expect(JSON.parse(await page.evaluate(() => localStorage.getItem('perudo.device'))).onboarding).toMatchObject({ step: 'tasks', tasks: 0, done: false });
    const cta = page.locator('#gSummary [data-action="onboarding-tasks"]');
    await expect(cta).toHaveCount(1);
    await expect(cta).toHaveText('Перейти к задачам');
    await cta.evaluate((b) => b.click());                       // на телефоне баннер закреплён под шторкой итога: клик идёт напрямую
    await expect(page.locator('#train')).toBeVisible();
    await expect(page.locator('#obTasks')).toContainText('Задач выполнено: 0 из 4');
  });

  test('обычная партия без онбординга: кнопки «К задачам» нет', async ({ page }) => {
    await finishQuickGame(page, { assist: 'novice' });
    await expect(page.locator('#gSummary [data-action="onboarding-tasks"]')).toHaveCount(0);
    await expect(page.locator('#gSummary [data-action="new-game"]')).toHaveCount(1);
  });

  test('итог партии: «Картина партии» с графиком, фактами и раскрытием стилей', async ({ page }) => {
    await finishQuickGame(page, { assist: 'novice' });
    const pic = page.locator('#gResultCard .game-picture');
    await expect(pic).toHaveCount(1);
    expect(await pic.evaluate((d) => d.open)).toBe(false);                       // свёрнуто: итог остаётся компактным
    await expect(pic.locator('summary')).toHaveText('Картина партии');
    await expect(pic.locator('svg.dice-chart')).toHaveCount(1);
    await expect(pic.locator('svg.dice-chart polyline')).toHaveCount(2);        // вы и один бот
    await expect(pic.locator('svg.dice-chart .chart-name')).toHaveCount(2);
    await expect(pic.locator('.picture-lines li').first()).toContainText('Вскрытий в партии: 1');
    const text = await page.locator('#gResultCard').textContent();
    expect(text).not.toMatch(/undefined|NaN|обманщик|врёт/i);
    // ваш ответ (проверка) на ставку бота учтён в разборе по стилю
    const mu = pic.locator('.style-matchup');
    await expect(mu).toHaveCount(1);
    await expect(mu).toContainText('Как вы отвечали разным стилям');
    await expect(mu.locator('.opp-row')).toHaveCount(1);
    await expect(mu).toContainText('проверок: 1');
    // стили были скрыты — в итоге раскрыты
    await expect(page.locator('#gResultCard .styles-reveal li')).toHaveCount(1);
    expect(text).toMatch(/Стили ботов в этой партии/);
  });

  test('итог партии: если стили показывались всё время, раскрытия нет', async ({ page }) => {
    await finishQuickGame(page, { assist: 'novice', showStyles: true });
    await expect(page.locator('#gResultCard .game-picture')).toHaveCount(1);
    await expect(page.locator('#gResultCard .dice-chart')).toHaveCount(1);
    await expect(page.locator('#gResultCard .styles-reveal')).toHaveCount(0);
  });

  test('итог партии: объяснения «Выключены» убирают картину, но стили раскрываются', async ({ page }) => {
    await finishQuickGame(page, { assist: 'novice', explain: 'off' });
    await expect(page.locator('#gResultCard .game-picture')).toHaveCount(1);
    await expect(page.locator('#gResultCard .game-picture summary')).toHaveText('Стили ботов в этой партии');
    await expect(page.locator('#gResultCard .styles-reveal b')).toHaveCount(0);   // заголовок уже в summary, без повтора
    await expect(page.locator('#gResultCard .dice-chart')).toHaveCount(0);
    await expect(page.locator('#gResultCard .styles-reveal li')).toHaveCount(1);
  });

  test('итог партии: «Игра» без объяснений не показывает картину, стили раскрываются', async ({ page }) => {
    await finishQuickGame(page, { assist: 'game' });
    await expect(page.locator('#gResultCard .dice-chart')).toHaveCount(0);
    await expect(page.locator('#gResultCard .styles-reveal li')).toHaveCount(1);
  });

  test('режим «Игра» не показывает проценты на столе', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 2, assist: 'game' });
    await waitMyTurn(page);

    expect((await page.locator('#gPrev').textContent()) || '').not.toMatch(/%/);
    expect((await page.locator('#gameTable').textContent()) || '').not.toMatch(/%|шанс/i);
  });

  test('режим «Новичок» показывает прямую рекомендацию', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 3, assist: 'novice' });
    await waitMyTurn(page);
    await rigBots(page, [2, 3, 4]);

    // Подсказка «Расчёт» видна на вкладке «Расчёт».
    await openTab(page, 'tabCalc');
    await expect(page.locator('#gPractical')).toBeVisible();
    await expect(page.locator('#gPractical')).toContainText(/Быстрый расчёт|Безопасная ставка/);
    await page.keyboard.press('Escape'); // на телефоне закрывает шторку

    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
    await waitBotBid(page);

    const advice = page.locator('#gAdvice');
    await expect(advice).toBeVisible();
    await expect(advice).toContainText(/Лучше сказать «Не верю»|Ставка вероятна/);
  });

  test('карточка «Картина стола»: есть в «Новичке», свёрнута, план только по кнопке', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 3, assist: 'novice' });
    await waitMyTurn(page);
    await expect(page.locator('#gSitCard')).toHaveCount(1);
    expect(await page.evaluate(() => document.querySelector('#gSitCard').open)).toBe(false);
    const text = await page.locator('#gSitCard').textContent();
    expect(text).toContain('Картина стола');
    expect(text).toMatch(/Факт/);
    expect(text).toMatch(/Начало партии|Середина партии|Эндшпиль|Палифико/);
    await expect(page.locator('#gPlanBody')).toHaveCount(0);        // текста плана нет, пока кнопка не нажата
    expect(text).not.toMatch(/Проверка:|Минимальное повышение/);
    await page.evaluate(() => document.querySelector('#gPlanBtn').click());
    await expect(page.locator('#gPlanBody')).toHaveCount(1);
    await expect(page.locator('#gPlanBody')).toContainText(/Минимальное повышение|Проверка/);
    await page.evaluate(() => document.querySelector('#gPlanBtn').click());
    await expect(page.locator('#gPlanBody')).toHaveCount(0);
  });

  test('карточка «Картина стола»: строка о ставке называет цифру, служебных значений в тексте нет', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2, assist: 'novice', explain: 'full' });
    await waitMyTurn(page);
    await rigBots(page, [2, 2]);
    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
    await waitBotBid(page);
    await waitMyTurn(page);
    const text = await page.locator('#gSitCard').textContent();
    expect(text).toMatch(/Ставка \d+×[1-6]: у вас подходит/);
    expect(text).not.toMatch(/undefined|NaN|\bnull\b|\[object/);
  });

  test('карточка «Картина стола»: раскрытие переживает перерисовку, а новая партия сворачивает её', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 3, assist: 'novice' });
    await waitMyTurn(page);
    await page.evaluate(() => { document.querySelector('.sit-summary').click(); });
    expect(await page.evaluate(() => document.querySelector('#gSitCard').open)).toBe(true);
    await page.evaluate(() => window.__perudo_v2.renderGame());
    expect(await page.evaluate(() => document.querySelector('#gSitCard').open)).toBe(true);
  });

  for (const c of [
    { assist: 'training', explain: undefined, want: 0 },
    { assist: 'training', explain: 'after', want: 0 },
    { assist: 'training', explain: 'full', want: 1 },
    { assist: 'novice', explain: 'off', want: 0 },
    { assist: 'game', explain: 'full', want: 0 },
  ]) {
    test(`карточка «Картина стола»: ${c.assist} + «${c.explain ?? 'авто'}» → ${c.want ? 'есть' : 'нет'}`, async ({ page }) => {
      await startGame(page, { bots: 2, dice: 3, assist: c.assist, explain: c.explain });
      await waitMyTurn(page);
      await expect(page.locator('#gSitCard')).toHaveCount(c.want);
    });
  }

  for (const c of [
    { assist: 'training', explain: undefined, want: 1, name: 'Тренировка, авто (после хода)' },
    { assist: 'novice', explain: undefined, want: 1, name: 'Новичок, авто' },
    { assist: 'novice', explain: 'off', want: 0, name: 'Новичок, объяснения выключены' },
    { assist: 'game', explain: 'full', want: 0, name: 'Игра, даже при «до и после»' },
  ]) {
    test(`комментарий к ходу в «Разборе»: ${c.name} → ${c.want ? 'есть' : 'нет'}`, async ({ page }) => {
      await startGame(page, { bots: 2, dice: 3, assist: c.assist, explain: c.explain });
      await waitMyTurn(page);
      await page.evaluate(() => document.querySelector('#gRaise').click());
      await expect(page.locator('#gReview .review-row')).toHaveCount(1);
      await expect(page.locator('#gReview .review-note')).toHaveCount(c.want);
      if (c.want) {
        const text = await page.locator('#gReview .review-note').textContent();
        expect(text).toMatch(/Вы поставили \d+×\d/);
        expect(text).not.toMatch(/блеф|обман/i);
      }
    });
  }

  test('комментарий к ходу сохраняется вместе с партией и возвращается после перезагрузки', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 3, assist: 'novice', explainDepth: 'detailed' });
    await waitMyTurn(page);
    await page.evaluate(() => document.querySelector('#gRaise').click());
    await expect(page.locator('#gReview .review-note')).toHaveCount(1);
    const note = await page.locator('#gReview .review-note').textContent();
    await expect.poll(async () => (await activeSaved(page))?.reviews?.[0]?.note ?? '').toBe(note);
    await reloadToSetup(page);
    await page.locator('#gResumeBtn').click();
    await expect(page.locator('#gReview .review-note')).toHaveText(note);
  });

  test('карточка «Картина стола» не зависит от чужих кубиков', async ({ page }) => {
    await startGame(page, { bots: 3, dice: 4, assist: 'novice', explainDepth: 'detailed' });
    await waitMyTurn(page);
    await page.evaluate(() => document.querySelector('.sit-summary').click());
    const read = () => page.evaluate(() => document.querySelector('#gSituation').textContent.replace(/\s+/g, ' ').trim());
    const before = await read();
    await page.evaluate(() => {
      const g = window.__perudo_v2.game;
      for (const p of g.players.slice(1)) p.hand = p.hand.map(() => 6);
      window.__perudo_v2.renderGame();
    });
    expect(await read()).toBe(before);
    await page.evaluate(() => {
      const g = window.__perudo_v2.game;
      for (const p of g.players.slice(1)) p.hand = p.hand.map(() => 1);
      window.__perudo_v2.renderGame();
    });
    expect(await read()).toBe(before);
  });

  test('режим «Игра» не показывает прямые советы', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 2, assist: 'game' });
    await waitMyTurn(page);
    await expect(page.locator('#gAdvice')).toBeEmpty();
  });

  test('стиль каждого бота выбирается в настройках и виден за столом', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 3, styles: ['skeptic', 'aggressor'], showStyles: true });
    const styles = await page.evaluate(() => window.__perudo_v2.game.players.slice(1).map((p) => p.style));
    expect(styles).toEqual(['skeptic', 'aggressor']);
    await expect(page.locator('#gameTable .seat-style')).toHaveText(['🧐', '🔥']);
  });

  test('стили ботов скрыты по умолчанию: значков нет, настройка запомнена', async ({ page }) => {
    await expect(page.locator('#gShowStylesOpt')).not.toBeChecked();
    await startGame(page, { bots: 2, dice: 3, styles: ['skeptic', 'aggressor'] });
    await expect(page.locator('#gameTable .seat')).toHaveCount(3);
    await expect(page.locator('#gameTable .seat-style')).toHaveCount(0);
    expect(await page.locator('#gameTable').innerHTML()).not.toMatch(/🧐|🔥|🛡|🎭|🧠/u);
    expect((await lastGame(page)).hideStyles).toBe(true);
  });

  test('показ стилей включается переключателем, запоминается и возвращается после перезагрузки', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 3, styles: ['skeptic', 'aggressor'], showStyles: true });
    expect((await lastGame(page)).hideStyles).toBe(false);
    await reloadToSetup(page);
    await expect(page.locator('#gShowStylesOpt')).toBeChecked();
    await expect(page.locator('#gSettingsReset')).toBeVisible();
    await page.locator('#gSettingsReset').click();
    await expect(page.locator('#gShowStylesOpt')).not.toBeChecked();
  });

  test('переключатель посреди партии стили не раскрывает, а в конце партии они появляются', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 1, styles: ['skeptic'] });
    await waitMyTurn(page);
    await openSettings(page);
    await page.locator('#gShowStylesOpt').setChecked(true);
    await page.keyboard.press('Escape');   // на телефоне закрывает шторку настроек
    await page.evaluate(() => { const g = window.__perudo_v2.game; g.players[0].hand = [2]; g.players[1].hand = [2]; });
    await expect(page.locator('#gameTable .seat-style')).toHaveCount(0);
    await setQuantity(page, 2);
    await page.locator('#gPick button').nth(5).click();
    await page.locator('#gRaise').click();
    await expect.poll(() => page.evaluate(() => window.__perudo_v2.game.state), { timeout: 10_000 }).toBe('finished');
    await expect(page.locator('#gameTable .seat-style')).toHaveText(['🧐']);
  });

  test('по умолчанию у каждого бота «Случайный», в партию попадают известные стили', async ({ page }) => {
    await openSettings(page);
    await page.locator('#gBots').fill('5');
    for (let i = 0; i < 5; i++) await expect(page.locator(`#gBotStyle${i}`)).toHaveValue('random');
    await expect(page.locator('#gBotStyle0 option').first()).toHaveText('🎲 Случайный');
    await expect(page.locator('#gBotStyle0 option')).toHaveCount(6);      // «Случайный» и пять стилей, «по умолчанию» больше нет
    await startGame(page, { bots: 5, dice: 2, randomStyles: true });
    const styles = await page.evaluate(() => window.__perudo_v2.game.players.slice(1).map((p) => p.style));
    expect(styles).toHaveLength(5);
    for (const st of styles) expect(['careful', 'bluffer', 'smart', 'aggressor', 'skeptic']).toContain(st);
  });

  test('полей выбора стиля столько же, сколько ботов, выбор сохраняется при смене числа', async ({ page }) => {
    await openSettings(page);
    await page.locator('#gBots').fill('4');
    await expect(page.locator('#gBotStyles select')).toHaveCount(4);
    await page.selectOption('#gBotStyle0', 'skeptic');
    await page.locator('#gBots').fill('2');
    await expect(page.locator('#gBotStyles select')).toHaveCount(2);
    await expect(page.locator('#gBotStyle0')).toHaveValue('skeptic');
    await page.locator('#gBots').fill('5');
    await expect(page.locator('#gBotStyles select')).toHaveCount(5);
    await expect(page.locator('#gBotStyle0')).toHaveValue('skeptic');
    await expect(page.locator('#gBotStyle4')).toHaveValue('random');
  });

  test('«Случайный» стиль даёт одного из известных стилей', async ({ page }) => {
    await startGame(page, { bots: 2, dice: 3, styles: ['random', 'random'] });
    const styles = await page.evaluate(() => window.__perudo_v2.game.players.slice(1).map((p) => p.style));
    for (const s of styles) expect(['careful', 'bluffer', 'smart', 'aggressor', 'skeptic']).toContain(s);
  });

  // Заведомо ложная ставка человека: на столе всего 4 кубика, из них шестёрок нет.
  async function bluffAndGetChecked(page) {
    await waitMyTurn(page);
    await page.evaluate(() => {
      const g = window.__perudo_v2.game;
      g.players[0].hand = [2, 3];
      g.players[1].hand = [2, 2];
    });
    await setQuantity(page, 4);
    await page.locator('#gPick button').nth(5).click();        // грань 6
    await page.locator('#gRaise').click();
    await expect(page.locator('#gHistory')).toContainText(/НЕ ВЕРЮ/i, { timeout: 10_000 });
  }

  const readMemory = (page) => page.evaluate(() => {
    try { return JSON.parse(localStorage.getItem('perudo.botMemory')); } catch { return null; }
  });

  test('настройки уровня и памяти ботов: значения по умолчанию', async ({ page }) => {
    await openSettings(page);
    await expect(page.locator('#gBotLevel')).toHaveValue('normal');
    await expect(page.locator('#gBotLevel option')).toHaveCount(3);
    await expect(page.locator('#gMemoryOpt')).toBeChecked();
    await expect(page.locator('#gMemoryInfo')).toContainText('подстраиваются');
    await expect(page.locator('#gMemoryStats')).toContainText('ни одна ваша ставка не проверена');
  });

  test('бот запоминает, что проверил ложную ставку человека, и помнит это после перезагрузки', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2 });
    await bluffAndGetChecked(page);
    expect(await readMemory(page)).toMatchObject({ challenged: 1, bluffs: 1 });

    await page.reload();
    await page.waitForFunction(() => Boolean(window.__perudo_v2));
    await goTab(page, 'game');
    await openSettings(page);
    await page.locator('#gMemoryMore summary').click();
    await expect(page.locator('#gMemoryStats')).toContainText('Проверено ставок: 1');
  });

  test('«Сбросить память ботов о моих ставках» очищает память', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2 });
    await bluffAndGetChecked(page);
    expect(await readMemory(page)).toMatchObject({ challenged: 1 });

    await openSettings(page);
    await page.locator('#gMemoryReset').click();
    expect(await readMemory(page)).toMatchObject({ challenged: 0, bluffs: 0 });
    await expect(page.locator('#gMemoryInfo')).toContainText('забыли ваши ставки');
    await expect(page.locator('#gMemoryReset')).toBeDisabled();            // забывать больше нечего
  });

  test('при выключенной памяти боты ничего не запоминают', async ({ page }) => {
    await startGame(page, { bots: 1, dice: 2, memory: false });
    await bluffAndGetChecked(page);
    expect(await readMemory(page)).toBeNull();
  });

  test('уровень ботов «Сильный» и «Лёгкий» принимаются, партия идёт', async ({ page }) => {
    for (const level of ['hard', 'easy']) {
      await startGame(page, { bots: 2, dice: 3, level });
      await waitMyTurn(page);
      await expect(page.locator('#gRaise')).toBeEnabled();
    }
  });

  test('Calza: доступна при включённой опции, скрыта при выключенной', async ({ page }) => {
    await startGame(page, { calza: false });
    await expect(page.locator('#gCalza')).toHaveClass(/hide/);

    await startGame(page, { bots: 2, dice: 3, calza: true });
    await waitMyTurn(page);
    await expect(page.locator('#gCalza')).not.toHaveClass(/hide/);
    await expect(page.locator('#gCalza')).toBeDisabled();

    await rigBots(page, [2, 3, 4]);
    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(1).click();
    await page.locator('#gRaise').click();
    await expect(page.locator('#gPrev')).not.toContainText(/недопустима/i);

    await waitBotBid(page);
    await expect(page.locator('#gCalza')).toBeEnabled();
  });
  const readJson = (page, key) => page.evaluate((k) => {
    try { return JSON.parse(localStorage.getItem(k)); } catch { return null; }
  }, key);

  /** Ваш ход в начале партии, у обоих по одному кубику: ложная ставка 2×6 заведомо проигрывает. */
  async function loseWithBluff(page) {
    await startGame(page, { bots: 1, dice: 1 });
    await waitMyTurn(page);
    expect(await page.evaluate(() => window.__perudo_v2.game.bid), 'человек ходит первым, ставки нет').toBeNull();
    await page.evaluate(() => {
      const g = window.__perudo_v2.game;
      g.players[0].hand = [2];
      g.players[1].hand = [2];
    });
    await setQuantity(page, 2);
    await page.locator('#gPick button').nth(5).click();        // грань 6
    await page.locator('#gRaise').click();
    await expect(page.locator('#gHistory')).toContainText(/НЕ ВЕРЮ/i, { timeout: 10_000 });
  }

  test('решения записываются: счётчики по меткам и ключевой момент после проигрыша', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await loseWithBluff(page);
    await expect.poll(async () => (await readJson(page, 'perudo.reviews'))?.length ?? 0, { timeout: 10_000 }).toBe(1);

    const [m] = await readJson(page, 'perudo.reviews');
    expect(m).toMatchObject({ kind: 'raise', code: 'bad', lostDie: true, n: 2, myDice: 1, bid: null, played: { q: 2, f: 6 }, wild: true });
    expect(m.tags).toEqual(expect.arrayContaining(['raise', 'endgame', 'lastDie']));
    // контекст стола: вы и бот по одному кубику, ставок до вашего хода не было, стиль бота записан
    expect(m.ctx).toMatchObject({ me: 0, dice: [1, 1], bids: [] });
    expect(m.ctx.styles[0]).toBeNull();
    expect(m.ctx.styles[1]).toMatch(/^[a-z]+$/);

    // завершённый раунд сохранён целиком: руки, ставка, итог проверки
    const rounds = await readJson(page, 'perudo.rounds');
    expect(rounds).toHaveLength(1);
    expect(rounds[0]).toMatchObject({
      me: 0, wild: true, dice: [1, 1], hands: [[2], [2]], bids: [{ s: 0, q: 2, f: 6 }],
      end: { kind: 'dudo', by: 1, bidder: 0, actual: 0, ok: false },
    });

    const profile = await readJson(page, 'perudo.userProfile');
    expect(profile.byTag.raise).toEqual({ n: 1, good: 0 });
    expect(profile.byTag.endgame).toEqual({ n: 1, good: 0 });
  });

  test('окно итогов первой партии: главное действие — «Перейти к задачам», остальное второстепенно', async ({ page }) => {
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('perudo.device', JSON.stringify({ onboarding: { step: 'game', tasks: 0, done: false, skipped: false } }));
    });
    await loseWithBluff(page);
    const dlg = page.locator('#gResultDialog');
    await expect(dlg).toHaveJSProperty('open', true, { timeout: 10_000 });
    await expect(dlg).toHaveClass(/is-first/);
    await expect(page.locator('#gResultTasks')).toBeVisible();
    await expect(page.locator('#gResultTasks')).toBeFocused();
    const h = async (id) => (await page.locator(id).boundingBox()).height;
    expect(await h('#gResultTasks')).toBeGreaterThan(await h('#gResultAgain'));   // «Сыграть ещё» теперь не главная кнопка
    for (let i = 0; i < 6; i++) {                                                // Tab ходит по кругу внутри окна
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => !!document.activeElement.closest('#gResultDialog'))).toBe(true);
    }
    await page.locator('#gResultTasks').click();
    await expect(dlg).toHaveJSProperty('open', false);
    await expect(page.locator('#train')).toBeVisible();                          // открыт Тренажёр с первыми задачами
  });

  test('окно итогов: кольцо фокуса только при клавиатуре, строки счёта одного вида, ссылки первой партии в один ряд', async ({ page }) => {
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('perudo.device', JSON.stringify({ onboarding: { step: 'game', tasks: 0, done: false, skipped: false } }));
    });
    await loseWithBluff(page);
    const dlg = page.locator('#gResultDialog');
    await expect(dlg).toHaveJSProperty('open', true, { timeout: 10_000 });
    const ring = () => page.evaluate(() => getComputedStyle(document.activeElement).outlineStyle);
    await expect(page.locator('#gResultTasks')).toBeFocused();
    expect(await ring()).toBe('none');                                              // окно открылось само: двойной контур не показывается
    await page.keyboard.press('Tab');
    expect(await ring()).toBe('solid');                                             // клавиатура: кольцо видно
    const rows = await page.locator('#gResultStand li').evaluateAll((lis) => lis.map((li) => {
      const cs = getComputedStyle(li); const v = getComputedStyle(li.lastElementChild);
      return { border: cs.borderTopWidth, weight: v.fontWeight, align: v.textAlign };
    }));
    expect(rows.length).toBeGreaterThanOrEqual(2);
    for (const r of rows) expect(r).toEqual(rows[0]);                              // рамка, вес и выравнивание правой колонки у всех строк одинаковы
    const again = await page.locator('#gResultAgain').boundingBox();
    const view = await page.locator('#gResultView').boundingBox();
    expect(Math.abs(again.y - view.y)).toBeLessThan(2);                              // «Сыграть ещё» и «Посмотреть стол» в одном ряду
  });

  test('окно итогов обычной партии: «Перейти к задачам» нет, главная «Сыграть ещё»', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await loseWithBluff(page);
    await expect(page.locator('#gResultDialog')).toHaveJSProperty('open', true, { timeout: 10_000 });
    await expect(page.locator('#gResultDialog')).not.toHaveClass(/is-first/);
    await expect(page.locator('#gResultTasks')).toBeHidden();
    await expect(page.locator('#gResultAgain')).toBeFocused();
  });

  test('окно итогов: «Разобрать партию» закрывает окно и показывает вкладку «Разбор» с карточкой итога', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await loseWithBluff(page);
    await expect(page.locator('#gResultDialog')).toHaveJSProperty('open', true, { timeout: 10_000 });
    // Уходим на другую вкладку: кнопка должна вернуть именно «Разбор»
    await page.evaluate(() => { document.querySelector('#tabLog')?.click(); });
    await page.locator('#gResultCalc').click();
    await expect(page.locator('#gResultDialog')).toHaveJSProperty('open', false);
    await expect(page.locator('#tabReview')).toHaveAttribute('aria-selected', 'true');
    await expect(page.locator('#panReview')).toBeVisible();
    await expect(page.locator('#gResultCard')).toBeVisible();
    await expect(page.locator('#gResultCard')).toBeFocused();
  });

  test('карточка итога: сводка одной строкой без таблицы, пояснение под ⓘ, ключевые моменты выше «Картины партии»', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await loseByWrongDudo(page);
    await page.evaluate(() => { document.querySelector('#gResultDialog')?.close?.(); });
    await openReview(page);
    const card = page.locator('#gResultCard');
    await expect(card.locator('.result-title')).toHaveText('Решения партии');
    await expect(card.locator('.result-stats')).toContainText('Точность по модели');
    await expect(card.locator('.result-stats')).toContainText(/\d+ решени(е|я|й): ✓ \d+ · ~ \d+ · ✗ \d+/);
    await expect(card.locator('table')).toHaveCount(0);
    await expect(card).not.toContainText('Итог партии:');          // победитель и результат — в баннере
    const note = card.locator('.result-note');
    const btn = card.locator('[data-result-info]');
    await expect(note).toBeHidden();
    await expect(btn).toHaveAttribute('aria-expanded', 'false');
    await btn.click();
    await expect(note).toBeVisible();
    await expect(note).toContainText('не оценка выигрыша');
    await expect(btn).toHaveAttribute('aria-expanded', 'true');
    await btn.click();
    await expect(note).toBeHidden();
    const order = await card.evaluate((c) => {
      const y = (sel) => c.querySelector(sel)?.getBoundingClientRect().top ?? null;
      return { stats: y('.result-stats'), moments: y('.key-moments'), picture: y('.game-picture') };
    });
    expect(order.stats).toBeLessThan(order.moments);
    if (order.picture != null) expect(order.moments).toBeLessThan(order.picture);
  });

  test('окно итогов само открывается только после первой партии; дальше — баннер и кнопка «Итоги»', async ({ page }) => {
    await page.evaluate(() => {
      localStorage.clear();
      localStorage.setItem('perudo.userProfile', JSON.stringify({
        n: 0, good: 0, totalGames: 1, totalWins: 0, byMode: {}, drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } },
      }));
    });
    await loseByWrongDudo(page);                       // это уже вторая партия
    await expect(page.locator('#gSummary')).toContainText('Победил');
    await page.waitForTimeout(1500);                   // дольше задержки автооткрытия (0,7 с)
    await expect(page.locator('#gResultDialog')).toHaveJSProperty('open', false);
    await page.locator('#gSummary [data-result-details]').click();
    await expect(page.locator('#gResultDialog')).toHaveJSProperty('open', true);
  });

  test('«Сбросить всё» стирает записанные решения и счётчики по меткам', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await loseWithBluff(page);
    await expect.poll(async () => (await readJson(page, 'perudo.reviews'))?.length ?? 0, { timeout: 10_000 }).toBe(1);

    await page.evaluate(() => { document.querySelector('#gResultDialog')?.close?.(); });
    page.once('dialog', (d) => d.accept());
    await goTab(page, 'stats');
    await openStatsTab(page, 'data');
    await page.locator('#stClear').click();
    await expect.poll(async () => (await readJson(page, 'perudo.reviews'))?.length ?? 0).toBe(0);
    expect((await readJson(page, 'perudo.userProfile')).byTag).toEqual({});
  });

  test('верные решения не попадают в ключевые моменты, но считаются в счётчиках', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await startGame(page, { bots: 1, dice: 1 });
    await waitMyTurn(page);
    await page.evaluate(() => {
      const g = window.__perudo_v2.game;
      g.players[0].hand = [6];
      g.players[1].hand = [6];
    });
    await setQuantity(page, 1);
    await page.locator('#gPick button').nth(5).click();        // 1×6 при двух шестёрках на столе — надёжно
    await page.locator('#gRaise').click();
    await expect.poll(async () => (await readJson(page, 'perudo.userProfile'))?.byTag?.raise?.n ?? 0).toBe(1);
    const profile = await readJson(page, 'perudo.userProfile');
    expect(profile.byTag.raise.good).toBe(1);
    expect(await readJson(page, 'perudo.reviews')).toBeNull();    // партия ещё идёт, ключевых моментов нет
  });
  test('«Не верю» записывается как проверка с меткой «единицы» и считается верным решением', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await startGame(page, { bots: 1, dice: 1 });
    await waitMyTurn(page);
    // Чужая ставка 2×1 при руках без единиц: проверка заведомо верна.
    await page.evaluate(() => {
      const g = window.__perudo_v2.game;
      g.players[0].hand = [2];
      g.players[1].hand = [3];
      g.bid = { playerId: g.players[1].id, q: 2, f: 1 };
      window.__perudo_v2.renderGame();
    });
    await page.locator('#gDudo').click();
    await expect.poll(async () => (await readJson(page, 'perudo.userProfile'))?.byTag?.dudo?.n ?? 0).toBe(1);
    const tags = (await readJson(page, 'perudo.userProfile')).byTag;
    expect(tags.dudo).toEqual({ n: 1, good: 1 });
    expect(tags.ones).toEqual({ n: 1, good: 1 });
    expect(tags.endgame).toEqual({ n: 1, good: 1 });
  });

  /** Ставка бота 1×6 при вашей шестёрке: «Не верю» — ошибка, ситуацию можно разобрать. */
  async function loseByWrongDudo(page) {
    await startGame(page, { bots: 1, dice: 1 });
    await waitMyTurn(page);
    await page.evaluate(() => {
      const g = window.__perudo_v2.game;
      g.players[0].hand = [6];
      g.players[1].hand = [2];
      g.bid = { playerId: g.players[1].id, q: 1, f: 6 };
      window.__perudo_v2.renderGame();
    });
    await page.locator('#gDudo').click();
    await expect(page.locator('#gResultCard .key-moment')).toHaveCount(1, { timeout: 10_000 });
  }

  test('разбор в итоге: варианты в колонках «вариант | чип | вероятность», проценты выровнены вправо; фон карточки без кремового тона', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await loseByWrongDudo(page);
    await page.evaluate(() => { document.querySelector('#gResultDialog')?.close?.(); });
    await openReview(page);
    const card = page.locator('#gResultCard');
    await card.locator('.key-moments > summary').click();
    const rows = card.locator('.key-moment .trainer-option');
    await expect(rows.first()).toBeVisible();
    const cols = await rows.evaluateAll((els) => els.map((e) => {
      const c = e.querySelector('.trainer-option-chance').getBoundingClientRect();
      const n = e.querySelector('.trainer-option-name').getBoundingClientRect();
      const ch = e.querySelector('.trainer-option-chip').getBoundingClientRect();
      return { right: Math.round(c.right), nx: Math.round(n.x), chipx: Math.round(ch.x), align: getComputedStyle(e.querySelector('.trainer-option-chance')).textAlign };
    }));
    expect(cols.length).toBeGreaterThanOrEqual(2);
    for (const c of cols) {
      expect(c.right).toBe(cols[0].right);                                             // проценты в одной правой колонке
      expect(c.chipx).toBe(cols[0].chipx);                                             // чипы в одной колонке
      expect(c.nx).toBe(cols[0].nx);
      expect(c.align).toBe('right');
    }
    expect(await card.evaluate((e) => getComputedStyle(e).backgroundColor)).toBe('rgba(0, 0, 0, 0)');
  });

  test('итог партии: «Добавить в очередь повторов» только записывает ситуацию (без дублей), итог остаётся открытым', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await loseByWrongDudo(page);
    await page.evaluate(() => { document.querySelector('#gResultDialog')?.close?.(); });
    await openReview(page);                       // на телефоне открывает шторку с итогом
    const card = page.locator('#gResultCard');
    await expect(card).toContainText('Ключевые моменты');
    await expect(card.locator('.key-moment').first()).toBeHidden();       // свёрнуто, карточка компактна
    await card.locator('.key-moments > summary').click();
    await expect(card).toContainText(/Чаще всего ошибки в теме/);
    await expect(card.locator('.key-moment .trainer-option').first()).toBeVisible();

    const replay = card.locator('.key-moment-replay');
    await expect(replay).toHaveCount(1);
    await expect(replay).toHaveText('Добавить в очередь повторов');
    await replay.scrollIntoViewIfNeeded();
    await replay.click();
    const queue = () => readJson(page, 'perudo.trainingQueue');
    expect(await queue()).toHaveLength(1);

    // Тренажёр не открывается: остаёмся в итоге партии, остальные моменты не пропадают.
    await expect(page.locator('#train')).toBeHidden();
    await expect(card.locator('.key-moments')).toBeVisible();
    await expect(replay).toHaveText('В очереди повторов ✓');
    await expect(replay).toBeDisabled();

    // Повторное нажатие не создаёт дубль.
    await page.evaluate(() => document.querySelector('.key-moment-replay')?.click());
    expect(await queue()).toHaveLength(1);

    // В тренажёре ситуация ждёт в очереди повторов.
    await page.evaluate(() => { document.querySelector('#gResultDialog')?.close?.(); });
    await page.evaluate(() => document.querySelector('.tab-btn[data-t="train"]').click());   // шторка итога на телефоне перекрывает меню
    await expect(page.locator('#tStat')).toContainText('В очереди повторов1');
  });

  test('первый ход в раунде (без чужой ставки) в тренажёр не переносится', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await loseWithBluff(page);
    await expect(page.locator('#gResultCard .key-moment')).toHaveCount(1, { timeout: 10_000 });
    await expect(page.locator('#gResultCard .key-moment-replay')).toHaveCount(0);
  });

  const setPlayer = (page, player) => page.evaluate((v) => localStorage.setItem('perudo.player', JSON.stringify(v)), player);

  test('имя и аватар из профиля показываются у вашего места; без профиля — «Вы»', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await startGame(page, { bots: 2 });
    await expect(page.locator('.seat.human .seat-name')).toHaveText('Вы');
    await expect(page.locator('.seat.human .seat-avatar svg')).toHaveCount(1);

    await setPlayer(page, { name: 'Анна', avatar: { type: 'emoji', value: '🦊' } });
    await startGame(page, { bots: 2 });
    await expect(page.locator('.seat.human .seat-name')).toHaveText('Анна');
    await expect(page.locator('.seat.human .seat-emoji')).toHaveText('🦊');
    await expect(page.locator('.seat:not(.human) .seat-emoji')).toHaveCount(0);     // у ботов свои аватары
  });

  test('имя, заданное посреди партии, сразу появляется за столом', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await startGame(page, { bots: 1 });
    await goTab(page, 'stats');
    await openStatsTab(page, 'player');
    await page.locator('#plName').fill('Борис');
    await openAvatarPicker(page);
    await page.locator('#plEmojis [data-emoji="🐼"]').click();
    await goTab(page, 'game');
    await expect(page.locator('.seat.human .seat-name')).toHaveText('Борис');
    await expect(page.locator('.seat.human .seat-emoji')).toHaveText('🐼');
  });

  test('разметка в имени не выполняется: ни за столом, ни в журнале', async ({ page }) => {
    await page.evaluate(() => localStorage.clear());
    await setPlayer(page, { name: '<svg/onload=__xss=1>' });
    await startGame(page, { bots: 1, dice: 1 });
    await expect(page.locator('.seat.human .seat-name')).toHaveText('<svg/onload=__xss=1>');
    await waitMyTurn(page);
    await page.evaluate(() => {
      const g = window.__perudo_v2.game;
      g.players[0].hand = [2];
      g.players[1].hand = [2];
      g.currentPlayer = 0;
      window.__perudo_v2.renderGame();
    });
    await setQuantity(page, 2);
    await page.locator('#gPick button').nth(5).click();
    await page.locator('#gRaise').click();
    await expect(page.locator('#gHistory')).toContainText(/НЕ ВЕРЮ/i, { timeout: 10_000 });
    expect(await page.evaluate(() => window.__xss)).toBeUndefined();
    expect(await page.locator('.seat-name svg, #gHistory svg').count()).toBe(0);
  });

  test.describe('Напоминание о копии и постоянное хранилище', () => {
    const seedGames = (page, totalGames, device) => page.evaluate(([n, dev]) => {
      localStorage.clear();
      localStorage.setItem('perudo.userProfile', JSON.stringify({ n: 0, good: 0, totalGames: n, totalWins: 0, byMode: {},
        drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } } }));
      if (dev) localStorage.setItem('perudo.device', JSON.stringify({ account: 'guest', ...dev }));   // выбор «гость» сделан: окно выбора не мешает
    }, [totalGames, device]);
    const openResult = async (page) => {
      await page.evaluate(() => document.querySelector('#gResultDialog')?.close?.());
      await openReview(page);                       // на телефоне открывает шторку с итогом
    };
    const device = (page) => readJson(page, 'perudo.device');

    test('до пятой партии напоминания нет', async ({ page }) => {
      await seedGames(page, 3);
      await loseByWrongDudo(page);                         // четвёртая партия
      await openResult(page);
      await expect(page.locator('#gResultCard .backup-reminder')).toHaveCount(0);
    });

    test('после пятой партии: «Сохранить копию» скачивает файл и откладывает напоминание на 30 партий', async ({ page }) => {
      await seedGames(page, 4);
      await loseByWrongDudo(page);
      await openResult(page);
      const box = page.locator('#gResultCard .backup-reminder');
      await expect(box).toContainText('Вы сыграли партий: 5');
      const [download] = await Promise.all([page.waitForEvent('download'), box.locator('[data-backup-save]').click()]);
      expect(download.suggestedFilename()).toMatch(/^perudo-backup-\d{4}-\d{2}-\d{2}\.json$/);
      await expect(box).toContainText('Копия сохранена');
      expect((await device(page)).nextAt).toBe(35);
    });

    test('«Позже» убирает напоминание и откладывает на 20 партий', async ({ page }) => {
      await seedGames(page, 4);
      await loseByWrongDudo(page);
      await openResult(page);
      await page.locator('#gResultCard [data-backup-later]').click();
      await expect(page.locator('#gResultCard .backup-reminder')).toHaveCount(0);
      expect((await device(page)).nextAt).toBe(25);
    });

    test('экспорт из «Профиля» тоже откладывает напоминание', async ({ page }) => {
      await seedGames(page, 6, { nextAt: 5, persistTries: 2 });
      await page.reload();
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await Promise.all([page.waitForEvent('download'), page.locator('#stExport').click()]);
      expect((await device(page)).nextAt).toBe(36);
    });

    test('«Сбросить всё» начинает счёт заново', async ({ page }) => {
      await seedGames(page, 9, { nextAt: 39, persistTries: 2 });
      await page.reload();
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      page.once('dialog', (d) => d.accept());
      await page.locator('#stClear').click();
      expect(await device(page)).toEqual({ nextAt: 5, persistTries: 2, account: 'guest', firstRunHidden: false, onboarding: { step: 'welcome', tasks: 0, done: false, skipped: false } });
    });

    const stubStorage = (page, persisted) => page.addInitScript((p) => {
      window.__persistCalls = 0;
      const s = navigator.storage;
      s.persisted = async () => p.value;
      s.persist = async () => { window.__persistCalls++; p.value = true; return true; };
    }, { value: persisted });

    test('после первой партии просим постоянное хранилище; после второй уже нет', async ({ page }) => {
      await stubStorage(page, false);
      await seedGames(page, 0);
      await page.reload();
      await goTab(page, 'game');
      await loseByWrongDudo(page);
      await expect.poll(() => page.evaluate(() => window.__persistCalls)).toBe(1);
      expect((await device(page)).persistTries).toBe(1);
      await page.evaluate(() => document.querySelector('#gResultDialog')?.close?.());
      await loseByWrongDudo(page);                         // вторая партия
      expect(await page.evaluate(() => window.__persistCalls)).toBe(1);
    });

    test('второй запрос — после пятой партии, третьего нет', async ({ page }) => {
      await stubStorage(page, false);
      await seedGames(page, 4, { nextAt: 99, persistTries: 1 });
      await page.reload();
      await goTab(page, 'game');
      await loseByWrongDudo(page);
      await expect.poll(() => page.evaluate(() => window.__persistCalls)).toBe(1);
      expect((await device(page)).persistTries).toBe(2);
    });

    test('исчерпанные попытки: браузер больше не спрашиваем', async ({ page }) => {
      await stubStorage(page, false);
      await seedGames(page, 9, { nextAt: 99, persistTries: 2 });
      await page.reload();
      await goTab(page, 'game');
      await loseByWrongDudo(page);
      expect(await page.evaluate(() => window.__persistCalls)).toBe(0);
    });

    test('«Профиль» показывает, защищено ли хранилище', async ({ page }) => {
      await stubStorage(page, true);
      await page.reload();
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await expect(page.locator('#stPersist')).toContainText('защищено');
      await stubStorage(page, false);
      await page.reload();
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await expect(page.locator('#stPersist')).toContainText('Скачать резервную копию');
    });
  });

  test.describe('Копия в облаке (Яндекс Диск подменён заглушкой)', () => {
    const { TOKEN, OLD, cloudFile, progress, stubYandex, seed } = yandex;
    const cloudState = (page) => readJson(page, 'perudo.cloud');

    test('вход через Яндекс: токен сохраняется, адрес очищается, токена нет в файле копии', async ({ page }) => {
      const cloud = await stubYandex(page);
      await seed(page, { games: 2, signedIn: false });
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await page.locator('#clLogin').click();
      await expect(page.locator('#clSave')).toBeVisible();
      expect(cloud.logins).toBe(1);
      expect(page.url()).not.toContain('access_token');
      expect((await cloudState(page)).token).toBe(TOKEN);
      // данные уже были, а в облаке пусто: копия записана сразу
      await expect.poll(() => cloud.puts).toBe(1);
      expect(cloud.text).not.toContain(TOKEN);
      expect(JSON.parse(cloud.text).format).toBe('perudo-backup');
      await expect(page.locator('#clStatus')).toContainText('Копия в облаке:');
    });

    test('вход с чужим state отклоняется: токен не сохраняется', async ({ page }) => {
      await stubYandex(page);
      await seed(page, { signedIn: false });
      await page.evaluate(() => localStorage.setItem('perudo.oauthState', 'ожидаемое'));
      await page.goto(`/#access_token=${TOKEN}&expires_in=100000&state=подмена`);
      await page.reload();                                 // смена одного хэша страницу не перезагружает
      await page.waitForFunction(() => Boolean(window.__perudo_v2));
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await expect(page.locator('#clToast')).toContainText('Не удалось проверить ответ Яндекса');
      expect(await cloudState(page)).toBeNull();
      expect(page.url()).not.toContain('access_token');
    });

    test('отказ в доступе на странице Яндекса: понятное сообщение, вход не выполнен', async ({ page }) => {
      await seed(page, { signedIn: false });
      await page.goto('/#error=access_denied&state=x');
      await page.reload();
      await page.waitForFunction(() => Boolean(window.__perudo_v2));
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await expect(page.locator('#clToast')).toContainText('Вход через Яндекс отменён');
      await expect(page.locator('#clLogin')).toBeVisible();
    });

    test('после партии копия пишется в облако, напоминание про файл не показывается', async ({ page }) => {
      const cloud = await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(4) }) });
      await seed(page, { games: 4, synced: OLD });
      await goTab(page, 'game');
      await loseByWrongDudo(page);                         // пятая партия: без облака напомнили бы про файл
      await expect.poll(() => cloud.puts).toBe(1);
      expect(JSON.parse(cloud.text).exportedAt).toBeGreaterThan(OLD);
      expect(JSON.parse(cloud.text).data['perudo.userProfile'].totalGames).toBe(5);
      await page.evaluate(() => document.querySelector('#gResultDialog')?.close?.());
      await openReview(page);
      await expect(page.locator('#gResultCard .backup-reminder')).toHaveCount(0);
      expect((await cloudState(page)).syncedExportedAt).toBeGreaterThan(OLD);
    });

    test('устройство пустое, в облаке копия: окно предлагает восстановить', async ({ page }) => {
      await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(7), 'perudo.player': { name: 'Облако', avatar: null } }) });
      await seed(page, { games: 0 });
      await expect(page.locator('#clDialog')).toBeVisible();
      await expect(page.locator('#clDialogTitle')).toHaveText('Найдена копия данных');
      await page.locator('#clDialog [data-cl="restore"]').click();
      await page.waitForFunction(() => Boolean(window.__perudo_v2));
      await goTab(page, 'stats');
      await openStatsTab(page, 'player');
      await expect(page.locator('#plName')).toHaveValue('Облако');
      expect((await readJson(page, 'perudo.userProfile')).totalGames).toBe(7);
      expect((await cloudState(page)).token).toBe(TOKEN);                  // вход пережил восстановление
      expect((await cloudState(page)).syncedExportedAt).toBe(OLD);
      await expect(page.locator('#clDialog')).not.toBeVisible();
    });

    test('«Не сейчас»: окно закрыто, выбор остаётся в блоке «Игрок», запись заблокирована', async ({ page }) => {
      const cloud = await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(7) }) });
      await seed(page, { games: 0 });
      await page.locator('#clDialog [data-cl="later"]').click();
      await expect(page.locator('#clDialog')).not.toBeVisible();
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await expect(page.locator('#clPending')).toContainText('есть копия данных');
      await expect(page.locator('#clSave')).toBeDisabled();
      expect(cloud.puts).toBe(0);
    });

    test('данные есть и там и там: «Оставить это устройство» заменяет облако', async ({ page }) => {
      const cloud = await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(9) }) });
      await seed(page, { games: 3 });
      await expect(page.locator('#clDialogTitle')).toHaveText('Какие данные оставить?');
      await page.locator('#clDialog [data-cl="keep"]').click();
      await expect.poll(() => cloud.puts).toBe(1);
      expect(JSON.parse(cloud.text).data['perudo.userProfile'].totalGames).toBe(3);
      expect((await readJson(page, 'perudo.userProfile')).totalGames).toBe(3);
    });

    test('данные есть и там и там: «Взять из облака» заменяет данные устройства', async ({ page }) => {
      const cloud = await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(9) }) });
      await seed(page, { games: 3 });
      await page.locator('#clDialog [data-cl="restore"]').click();
      await page.waitForFunction(() => Boolean(window.__perudo_v2));
      expect((await readJson(page, 'perudo.userProfile')).totalGames).toBe(9);
      expect(cloud.puts).toBe(0);
    });

    test('токен недействителен (401): «Войти снова», данные на устройстве целы', async ({ page }) => {
      await stubYandex(page, { mode: 401 });
      await seed(page, { games: 3, synced: OLD });
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await expect(page.locator('#clStatus')).toContainText('устарел');
      await expect(page.locator('#clLogin')).toHaveText('Войти снова');
      expect((await readJson(page, 'perudo.userProfile')).totalGames).toBe(3);
      await expect(page.locator('#gResultCard .backup-reminder')).toHaveCount(0);
    });

    test('нет связи: партия играется, в блоке «Игрок» короткое сообщение, вход сохраняется', async ({ page }) => {
      await stubYandex(page, { mode: 'offline' });
      page.removeAllListeners('requestfailed');
      await seed(page, { games: 3, synced: OLD });
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await expect(page.locator('#clToast')).toContainText('Нет связи');
      await goTab(page, 'game');
      await loseByWrongDudo(page);
      expect((await readJson(page, 'perudo.userProfile')).totalGames).toBe(4);
      expect((await cloudState(page)).token).toBe(TOKEN);
    });

    test('«Сохранить сейчас» пишет копию; «Выйти» удаляет токен, файл на Диске остаётся', async ({ page }) => {
      const cloud = await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(3) }) });
      await seed(page, { games: 3, synced: OLD });
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await page.locator('#clSave').click();
      await expect(page.locator('#clMsg')).toContainText('Копия записана');
      expect(cloud.puts).toBe(1);
      page.once('dialog', (d) => d.accept());
      await page.locator('#clLogout').click();
      await expect(page.locator('#clLogin')).toBeVisible();
      expect((await cloudState(page)).token).toBe('');
      expect(cloud.text).not.toBeNull();
    });

    test('ошибка «чужая версия в облаке»: «Сохранить сейчас» не затирает копию с другого устройства', async ({ page }) => {
      // Так пропали данные при первой проверке: телефон записал копию, ноутбук заменил её кнопкой
      const cloud = await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(1), 'perudo.player': { name: 'Руслан', avatar: null } }, OLD + 5000) });
      await seed(page, { games: 3, synced: OLD });
      await page.locator('#clDialog [data-cl="later"]').click();
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await expect(page.locator('#clSave')).toBeDisabled();
      expect(cloud.puts).toBe(0);
      expect(JSON.parse(cloud.text).data['perudo.player'].name).toBe('Руслан');
    });

    test('копия в облаке изменилась после входа: «Сохранить сейчас» показывает выбор, а не пишет', async ({ page }) => {
      const cloud = await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(3) }) });
      await seed(page, { games: 3, synced: OLD });                      // при запуске версии совпали
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      cloud.text = cloudFile({ 'perudo.userProfile': progress(9), 'perudo.player': { name: 'Другое устройство', avatar: null } }, OLD + 9000);
      await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('perudo.userProfile')); p.totalGames = 4; localStorage.setItem('perudo.userProfile', JSON.stringify(p)); });
      await page.locator('#clSave').click();
      await expect(page.locator('#clDialog')).toBeVisible();
      expect(cloud.puts).toBe(0);
      await expect(page.locator('#clDialog')).toContainText('Другое устройство');
    });

    test('окно выбора показывает сводку обеих версий и умеет скачать файл этого устройства', async ({ page }) => {
      await stubYandex(page, { text: cloudFile({ 'perudo.userProfile': progress(9), 'perudo.player': { name: 'Облако', avatar: null } }) });
      await seed(page, { games: 3, extra: { 'perudo.player': { name: 'Телефон', avatar: null } } });
      const dlg = page.locator('#clDialog');
      await expect(dlg).toBeVisible();
      await expect(dlg).toContainText('Это устройство');
      await expect(dlg).toContainText('Телефон');
      await expect(dlg).toContainText('партий: 3');
      await expect(dlg).toContainText('Облако');
      await expect(dlg).toContainText('партий: 9');
      const [download] = await Promise.all([page.waitForEvent('download'), dlg.locator('[data-cl="download"]').click()]);
      expect(download.suggestedFilename()).toMatch(/^perudo-backup-\d{4}-\d{2}-\d{2}\.json$/);
      await expect(dlg).toBeVisible();                                    // окно остаётся: выбор ещё не сделан
    });

    test('устройство не менялось, на другом записана новая копия: данные подтягиваются без вопросов', async ({ page }) => {
      const cloud = await stubYandex(page);
      await seed(page, { games: 3, synced: null });
      await expect.poll(() => cloud.puts).toBe(1);                        // вход, облако пусто: копия записана
      // состояние входа записывается чуть позже самой отправки копии: ждём, а не читаем сразу
      await expect.poll(async () => (await cloudState(page)).syncedHash).toMatch(/^[0-9a-f]+$/);
      // «другое устройство» записало новую копию
      cloud.text = cloudFile({ 'perudo.userProfile': progress(8), 'perudo.player': { name: 'С ноутбука', avatar: null } }, Date.now() + 60_000);
      await page.reload();
      await page.waitForFunction(() => Boolean(window.__perudo_v2));
      await expect(page.locator('#clDialog')).not.toBeVisible();
      await expect(page.locator('#clToast')).toContainText('Данные обновлены из облака');
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await expect(page.locator('#plName')).toHaveValue('С ноутбука');
      expect((await readJson(page, 'perudo.userProfile')).totalGames).toBe(8);
      expect(cloud.puts).toBe(1);
    });

    test('устройство менялось после синхронизации, а в облаке новее: спрашиваем, а не подтягиваем', async ({ page }) => {
      const cloud = await stubYandex(page);
      await seed(page, { games: 3, synced: null });
      await expect.poll(() => cloud.puts).toBe(1);
      cloud.text = cloudFile({ 'perudo.userProfile': progress(8) }, Date.now() + 60_000);
      await page.evaluate(() => { const p = JSON.parse(localStorage.getItem('perudo.userProfile')); p.totalGames = 4; localStorage.setItem('perudo.userProfile', JSON.stringify(p)); });
      await page.reload();
      await page.waitForFunction(() => Boolean(window.__perudo_v2));
      await expect(page.locator('#clDialogTitle')).toHaveText('Какие данные оставить?');
      expect((await readJson(page, 'perudo.userProfile')).totalGames).toBe(4);
    });

    test('вход завершён: заметное уведомление на вкладке «Профиль»', async ({ page }) => {
      await stubYandex(page);
      await seed(page, { signedIn: false });
      await goTab(page, 'stats');
      await openStatsTab(page, 'data');
      await page.locator('#clLogin').click();
      await expect(page.locator('#clToast')).toContainText('Вход выполнен');
    });
  });
});
