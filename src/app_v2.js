// src/app_v2.js — точка входа Perudo Trainer v2
// ES-модуль. Работает и при прямом подключении, и после сборки build.py.

import { createGame, startGame, applyAction, canCalza as engineCanCalza }
  from './engine.js';
import { legal, minLegal } from './rules.js';
import { createAssistConfig, getClassification, effectiveExplain } from './assist.js';
import { readInfo, readNote } from './table_read.js';
import { describeRoundEvents, logRowHtml, checkText, roundHeadText } from './game_log.js';
import { getRounds, updateStats, addGame, migrateIfNeeded, get, set, getPlayer, getStats, getDeviceState, setDeviceState, getActiveGame, setActiveGame, clearActiveGame } from './storage.js';
import { describeSnapshot, DISCARD_CONFIRM } from './saved_game.js';
import { BOT_STYLES, generateCharacters, botDecide } from './bots.js';
import { visibleStyle, renderTable, renderDie, renderHand, renderBid, escapeHtml, renderPlayerAvatar } from './table.js';
import { buildGameResult, resultHeadline } from './result.js';
import { P, $, $$, pct, flash } from './ui/common.js';
import { setupTabs } from './ui/tabs.js';
import { setupWelcome } from './ui/welcome.js';
import { gameFinished, isTaskMode, TASKS_TEXT } from './onboarding.js';
import { setupCalculator } from './ui/calculator.js';
import { setupTrainer } from './ui/trainer.js';
import { setupDrill } from './ui/drill.js';
import { setupDuel, solveNow, startDuel, moveDuel, getDuelTree, getDuelState } from './ui/duel.js';
import { setupSim } from './ui/sim.js';
import { sideApi, setupSidePanel } from './ui/side_panel.js';
import { revealIsOpen, presentReveal, setupReveal, hideRevealUi } from './ui/reveal_dialog.js';
import { setupResultDialog, hideResultUi, scheduleResultDialog } from './ui/result_dialog.js';
import { recordDecision, markRoundOutcome, startDecisionLog, restoreDecisionLog, saveKeyMoments, currentDecisions } from './ui/decisions.js';
import { buildCtx } from './moments.js';
import { describeSituation } from './situation.js';
import { buildSaid, buildDecision } from './reveal.js';
import { botDelayMs, needsStepButton } from './bot_pace.js';
import { canGuess, makeGuess, guessMatchesBid, checkGuess, guessLine, addGuessToTally, tallyText, addGuessToStats } from './guess.js';
import { situationLines, planLines, explainAction } from './situation_text.js';
import { renderSituationCard, shouldShowCard, resetSituationCard } from './ui/situation_card.js';
import { startRoundsLog, snapRound, recordRound } from './ui/rounds_log.js';
import { opponentProfiles, myBidProfile, roundsOfGame } from './opponents.js';
import { gameRounds, diceByRound, pictureLines } from './game_picture.js';
import { styleMatchups, matchupLines, compareLine, MATCHUP_TITLE, MATCHUP_NOTE } from './style_matchup.js';
import { diceChartSvg } from './dice_chart.js';
import { profileLines, meLines, ME_TITLE, ME_NOTE, TABLE_EMPTY, TABLE_NOTE } from './opponents_text.js';
import { keyMomentsHtml, setupKeyMoments } from './ui/key_moments.js';
import { botCountSetting, setupBotStyles, chosenBotStyles } from './ui/bot_styles.js';
import { setupSettingsHelp, setupStylesHelp } from './ui/settings_help.js';
import { setupConfigSummary } from './config_summary.js';
import { setupCountPickers } from './ui/count_picker.js';
import { setupTheme, setupThemeControls, changeThemeMode } from './ui/theme.js';
import { setupDockInset } from './ui/dock_inset.js';
import { setupSound, setupSoundControls, playCue, resetSound, changeSoundMode } from './ui/sound.js';
import { setupGameSettings, rememberGameSettings, refreshFirstPreset } from './ui/game_settings_ui.js';
import { setupBotMind, clearBotMemoryState, applyBotMindSettings, botMindFor, observeReveal, getBotMind, setBotMind } from './ui/bot_mind.js';
import { renderStats, setupStats, downloadBackup } from './ui/stats.js';
import { backupReminderHtml, setupBackupReminder } from './ui/backup_reminder.js';
import { setupCloudCard, cloudConnected } from './ui/cloud_card.js';
import { shouldAskPersistence } from './backup_reminder.js';
import { requestPersistence } from './persistence.js';
import { playerDisplayName } from './player.js';

// ================= Инициализация =================

migrateIfNeeded();

let assistConfig = createAssistConfig('training');
let cloudApi = null;
let trainerApi = null;          // «Тренировать» в статистике и обновление очереди при заходе в тренажёр
let lastKeyMoments = [];        // ключевые моменты последней законченной партии (для кнопок в итоге)

// ================= Партия (движок + стол) =================

let game = null;
/** Необязательная догадка по текущей ставке и счёт догадок за партию (только в памяти). */
let guess = null;
let guessTally = { n: 0, good: 0 };
/** Стили ботов скрыты в текущей партии (запоминается при её начале). */
let stylesHidden = true;
let gameLogEntries = [];
let reviewEntries = [];
let selectedFace = 2;
let botTimer = null;
let lastBidKey = '';

let lastLoggedRound = 0;

/** Просьба к браузеру не удалять данные сайта: после первой и после пятой партии (см. shouldAskPersistence). */
function askPersistenceIfNeeded() {
  const dev = getDeviceState();
  const games = getStats().totalGames || 0;
  if (!shouldAskPersistence({ games, tries: dev.persistTries })) return;
  setDeviceState({ ...dev, persistTries: dev.persistTries + 1 });
  requestPersistence(globalThis.navigator?.storage).then(() => renderStats());
}

/** «Тренировать» в статистике: открыть тренажёр в нужном режиме (или упражнение «Читай вскрытие»). */
function trainInMode(mode) {
  if (mode === 'read') {   // тема «чтение ставок» тренируется в упражнении, а не в тренажёре
    $('.tab-btn[data-t="drill"]')?.click();
    $('.drill-tab[data-drill="C"]')?.click();
    return;
  }
  if (mode === 'quiz') {   // темы викторины тренируются в упражнении «Читай стол»
    $('.tab-btn[data-t="drill"]')?.click();
    $('.drill-tab[data-drill="E"]')?.click();
    return;
  }
  $('.tab-btn[data-t="train"]')?.click();
  trainerApi?.setMode(mode);
}

function setupGame() {
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-action="new-game"]')) startNewGame();
    if (e.target.closest('[data-action="onboarding-tasks"]')) $('.tab-btn[data-t="train"]')?.click();   // после первой партии — к задачам
  });
  if ($('#gDudo')) $('#gDudo').onclick = onPlayerDudo;
  if ($('#gStepBot')) $('#gStepBot').onclick = onStepBot;
  $('#gSpeed')?.addEventListener('change', () => {   // темп сменили посреди партии: ожидание не должно зависнуть
    if (!game) return;
    renderStepButton();
    if (!revealIsOpen() && game.state === 'active' && game.currentPlayer !== 0) scheduleBotTurn();
  });
  if ($('#gCalza')) $('#gCalza').onclick = onPlayerCalza;
  if ($('#gRaise')) $('#gRaise').onclick = onPlayerRaise;
  if ($('#gMinus')) $('#gMinus').onclick = () => {
    $('#gQ').value = Math.max(1, +$('#gQ').value - 1);
    renderPick();
  };
  if ($('#gPlus')) $('#gPlus').onclick = () => {
    const total = totalDice();
    $('#gQ').value = Math.min(total, +$('#gQ').value + 1);
    renderPick();
  };
  if ($('#gQ')) $('#gQ').oninput = () => { renderPick(); renderPractical(); };
  $('#gSituation')?.addEventListener('sit-plan-toggle', () => renderSituation());
  $('#gSituation')?.addEventListener('sit-guess', (e) => {
    const g = game && makeGuess({ round: game.round, bid: game.bid, answer: e.detail?.answer });
    if (!g) return;
    guess = g;
    renderSituation();
  });
  for (const id of ['#gExplain', '#gExplainDepth']) $(id)?.addEventListener('change', () => { if (game) renderSituation(); });
  // На телефоне количество меняется кнопками «−/+»: системная клавиатура
  // закрыла бы панель действий.
  if ($('#gQ') && window.matchMedia?.('(pointer: coarse)').matches) $('#gQ').readOnly = true;

  setupCountPickers();
  setupBotStyles();
  setupSettingsHelp();
  setupStylesHelp();
  setupConfigSummary();
  setupTheme();
  setupThemeControls();
  setupSound({ getSpeed: () => $('#gSpeed')?.value || 'normal' });
  setupSoundControls();
  setupDockInset();
  setupGameSettings();     // после списка стилей: возвращает настройки прошлой партии
  $('#gResumeBtn')?.addEventListener('click', resumeGame);
  $('#gResumeDrop')?.addEventListener('click', discardSavedGame);
  setupBotMind();
  setupResultDialog(() => game, {
    // Ключевые моменты и кнопки «Добавить в очередь повторов» лежат в карточке итога над вкладками боковой панели
    onOpenCalc() {
      sideApi.show('tabCalc');
      const card = $('#gResultCard');
      if (card && !card.hidden) { card.scrollIntoView({ block: 'start' }); card.focus({ preventScroll: true }); }
    },
  });
  setupKeyMoments(() => lastKeyMoments);
  setupBackupReminder(downloadBackup);
  setupReveal(() => {
    continueFlow();
    // Партия закончилась этим вскрытием: окно итога — после него, а не поверх.
    if (game && game.state === 'finished') scheduleResultDialog(() => game, 300);
  });
  renderPrestart();          // партия начинается кнопкой «Начать партию» после выбора настроек
}

// ----- Перед стартом: партии ещё нет, показываем заготовку стола и настройки -----

/** Перенос панели настроек: до старта она — экран подготовки партии, после — вкладка боковой панели. */
function moveSettings(toSetup) {
  const panel = $('#panSettings');
  const host = $('#gSetup');
  const body = $('#gSide .side-body');
  if (!panel || !host || !body) return;
  if (toSetup) {
    host.appendChild(panel);
    panel.hidden = false;
    host.hidden = false;
  } else {
    body.appendChild(panel);
    panel.hidden = true;           // вкладку покажет sideApi.pick()/select()
    host.hidden = true;
  }
}

/** Вид «партия не начата»: экран подготовки вместо стола и боковой панели, кнопка «Начать партию». */
function renderPrestart() {
  if (game) return;
  $('#game')?.classList.add('is-prestart');
  $$('.side-start').forEach((b) => { b.textContent = 'Начать партию'; });
  if ($('#gStatus')) $('#gStatus').textContent = 'Новая партия';
  if ($('#gMeta')) $('#gMeta').textContent = '';
  if ($('#gFeed')) $('#gFeed').textContent = '';
  if ($('#gameTable')) $('#gameTable').innerHTML = '';
  moveSettings(true);
  refreshFirstPreset();   // после первой сыгранной партии пресет «Первая учебная партия» уже не предлагается
  refreshResume();
}

// ----- Продолжение незавершённой партии после перезагрузки страницы -----

let savedGame = null;      // проверенный снимок, который сейчас предлагается на экране подготовки

/** Карточка «Незавершённая партия» на экране подготовки: есть ли что продолжать. */
function refreshResume() {
  const box = $('#gResume');
  if (!box) return;
  savedGame = game ? null : getActiveGame();
  box.hidden = !savedGame;
  if (savedGame && $('#gResumeInfo')) $('#gResumeInfo').textContent = describeSnapshot(savedGame);
}

/** Записывает партию на устройство после каждого изменения; закончившаяся партия стирается. */
let lastSavedKey = '';
function persistGame() {
  if (!game) return;
  if (game.state === 'finished') {
    if (lastSavedKey !== 'finished') { clearActiveGame(); lastSavedKey = 'finished'; }
    return;
  }
  // Ход игрока (выбор грани, переключение вкладок) вызывает renderGame тоже: пишем, только если что-то изменилось.
  const key = [game.id, game.round, game.currentPlayer, game.bidHistory.length,
    game.players.map((p) => p.dice).join(','), gameLogEntries.length, reviewEntries.length,
    reviewEntries.map((e) => e.outcome ? 1 : 0).join('')].join('|');
  if (key === lastSavedKey) return;
  lastSavedKey = key;
  setActiveGame({
    game, log: gameLogEntries, reviews: reviewEntries, moments: currentDecisions(), mind: getBotMind(),
  });
}

/** «Продолжить»: возвращает партию из снимка и запускает ход, если сейчас очередь бота. */
function resumeGame() {
  const snap = savedGame || getActiveGame();
  if (!snap) { refreshResume(); return; }
  clearTimeout(botTimer);
  setBotMind(snap.mind);
  assistConfig = createAssistConfig(snap.game.assistMode);
  moveSettings(false);
  sideApi.close();
  sideApi.pick();
  $('#game')?.classList.remove('is-prestart');
  $$('.side-start').forEach((b) => { b.textContent = 'Начать новую партию'; });
  if ($('#gResume')) $('#gResume').hidden = true;
  savedGame = null;

  game = snap.game;
  stylesHidden = !$('#gShowStylesOpt')?.checked;
  resetSituationCard();
  applyPlayerToGame();
  gameLogEntries = snap.log;
  reviewEntries = snap.reviews;
  lastBidKey = '';
  lastLoggedRound = game.round;
  hideRevealUi();
  hideResultUi();
  restoreDecisionLog(game.id, snap.moments);
  startRoundsLog(game.id);
  lastKeyMoments = [];
  lastSavedKey = '';
  resetSound();
  renderGameLog();
  addGameLog('info', 'Партия продолжена после перезагрузки страницы.');
  resetBidInput();
  renderGame();
  if (game.state === 'active' && game.currentPlayer !== 0) scheduleBotTurn();
}

/** «Отбросить партию»: после подтверждения сохранённая партия стирается, остаются обычные настройки. */
function discardSavedGame() {
  if (!window.confirm(DISCARD_CONFIRM)) return;
  clearActiveGame();
  savedGame = null;
  refreshResume();
}

/** Заход во вкладку «Партия» без начатой партии: экран подготовки. */
function showPrestart() {
  if (game) return;
  renderPrestart();
}

function totalDice() {
  if (!game) return 0;
  return game.players.reduce((s, p) => s + Math.max(0, p.dice || 0), 0);
}

function startNewGame() {
  clearTimeout(botTimer);
  if (!P) return;
  stylesHidden = !$('#gShowStylesOpt')?.checked;   // решение на всю партию: переключатель посреди партии стили не раскроет
  resetSituationCard();
  guess = null;
  guessTally = { n: 0, good: 0 };

  const botCount = botCountSetting();
  const startDice = Math.max(1, Math.min(10, +($('#gDice')?.value || 5)));
  const calzaEnabled = !!$('#gCalzaOpt')?.checked;
  const palificoEnabled = !!$('#gPalificoOpt')?.checked;
  const assistMode = $('#gAssist')?.value || 'training';
  const botSpeed = $('#gSpeed')?.value || 'normal';
  applyBotMindSettings();
  rememberGameSettings();
  clearActiveGame();         // новая партия заменяет незавершённую
  lastSavedKey = '';
  resetSound();

  assistConfig = createAssistConfig(assistMode);
  moveSettings(false);
  sideApi.close();
  sideApi.pick();
  $('#game')?.classList.remove('is-prestart');
  $$('.side-start').forEach((b) => { b.textContent = 'Начать новую партию'; });

  // Имена ботов не повторяются и не совпадают с вашим именем.
  const characters = generateCharacters(chosenBotStyles(botCount), { avoidNames: [playerDisplayName(getPlayer())] });

  game = createGame({
    playerId: 'human',
    botCount,
    startDice,
    calzaEnabled,
    palificoEnabled,
    assistMode,
    botSpeed,
    botNames: characters.map((c) => c.name),
  });

  for (let i = 0; i < botCount; i++) {
    const bot = game.players[i + 1];
    if (!bot) continue;
    bot.character = characters[i];
    bot.style = characters[i].style;
    bot.gender = characters[i].gender;
    bot.avatar = characters[i].avatar;
  }

  applyPlayerToGame();
  gameLogEntries = [];
  reviewEntries = [];
  lastBidKey = '';
  hideRevealUi();
  hideResultUi();
  lastLoggedRound = 0;

  startGame(game);
  startDecisionLog(game.id);
  startRoundsLog(game.id);
  lastKeyMoments = [];

  addGameLog('info', `Партия началась: ${botCount + 1} игроков, по ${startDice} кубиков.` +
    (calzaEnabled ? ' Calza включён.' : '') +
    (palificoEnabled ? ' Палифико включён.' : ''));

  renderGame();
  if (game.state === 'active' && game.currentPlayer !== 0) scheduleBotTurn();
}

// ----- Журнал и разбор -----

const LOG_ROW_CLASS = { dudo: 'dudo', calza: 'calza', result: 'log-result', round: 'round-head', loss: 'log-loss', gain: 'log-gain', elim: 'log-elim' };

/** Кто потерял кубик, кто выбыл, результат Calza — после «Проверка: …». Строка внизу стола остаётся прежней. */
function logRoundEffects(events) {
  if (!game) return;
  for (const l of describeRoundEvents(events, game.players, 'human')) {
    if (l.type === 'result') addGameLog('result', escapeHtml(l.text));
    else addGameLog(l.type, escapeHtml(l.text), { feed: false });
  }
}

function renderGameLog() {
  const el = $('#gHistory');
  if (!el) return;
  el.innerHTML = gameLogEntries
    .map((e) => {
      const cls = LOG_ROW_CLASS[e.type] || '';
      return `<div class="log-row ${cls}">${e.html}</div>`;
    })
    .join('');
  sideApi.keepAtEnd('panLog');
}

function addGameLog(type, html, { feed = true } = {}) {
  gameLogEntries.push({ type, html, round: game ? game.round : 0 });
  renderGameLog();
  const feedEl = $('#gFeed');
  if (feedEl && feed) feedEl.innerHTML = html;
}

/** Шанс ставки q×f с учётом ставок за столом + размер руки и число подходящих кубиков (для воспроизведения разбора). */
function tableRead(q, f, me) {
  return readInfo((...a) => P.probBidRead(...a), {
    q, f, hand: me.hand, players: game.players, bidHistory: game.bidHistory, meId: me.id, wild: !game.palifico,
  });
}

function addReview(kind, prob, text, extra) {
  const v = getClassification(prob, kind, extra?.probRead);
  const entry = { kind, prob, text, v, round: game ? game.round : 0, outcome: '', ...extra };
  reviewEntries.push(entry);
  return entry;
}

function renderReview() {
  const el = $('#gReview');
  if (!el) return;
  if (!reviewEntries.length) {
    el.innerHTML = '<span class="muted">Здесь появится оценка ваших ходов.</span>';
    return;
  }
  el.innerHTML = reviewEntries.map((e) => `
    <div class="review-row ${e.v.code}">
      <span class="review-badge">${e.v.code === 'good' ? '✓' : e.v.code === 'meh' ? '~' : '✗'}</span>
      <div>
        <b>Раунд ${e.round}.</b> ${e.text}
        ${readNote(e, pct)}
        ${e.note ? `<div class="review-note">${escapeHtml(e.note)}</div>` : ''}
        ${e.outcome ? `<div class="muted">${e.outcome}</div>` : ''}
      </div>
    </div>
  `).join('');
  sideApi.keepAtEnd('panReview');
}

/**
 * Вкладка «Стол»: наблюдения за соперниками по вскрытым ставкам этой партии.
 * Нет в режиме «Игра» и при выключенных объяснениях; стиль бота показывается так же, как за столом (скрыт до конца партии).
 */
function renderTableProfile() {
  const tab = $('#tabOpp');
  const box = $('#gOpp');
  if (!tab || !box || !game) return;
  const mode = game.config?.assistMode;
  const allowed = mode !== 'game' && effectiveExplain(mode, $('#gExplain')?.value || 'auto') !== 'off';
  tab.hidden = !allowed;
  if (!allowed) {
    box.innerHTML = '';
    $('#gOppNote').textContent = '';
    if (tab.getAttribute('aria-selected') === 'true') sideApi.pick();
    return;
  }
  if ($('#panOpp')?.hidden) return;   // читаем раунды только когда вкладка открыта (см. sideApi.onSelect)
  const gameRounds = roundsOfGame(getRounds(), game.id);
  const { profiles, rounds } = opponentProfiles(gameRounds);
  $('#gOppNote').textContent = `${TABLE_NOTE} ${ME_NOTE}`;
  if (!rounds) { box.innerHTML = `<p class="muted">${escapeHtml(TABLE_EMPTY)}</p>`; return; }
  const finished = game.state === 'finished';
  const mine = `<div class="opp-row opp-me"><div class="opp-name"><b>${escapeHtml(ME_TITLE)}</b></div>` +
    `<ul class="opp-lines">${meLines(myBidProfile(gameRounds)).lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul></div>`;
  box.innerHTML = profiles.map((p) => {
    const pl = game.players.find((x) => x.id === p.id);
    const st = visibleStyle(p.style, stylesHidden, finished);
    const def = st ? BOT_STYLES[st] : null;
    return `<div class="opp-row"><div class="opp-name"><b>${escapeHtml(pl?.name ?? p.id)}</b>` +
      (def ? ` <span class="opp-style">${def.icon} ${escapeHtml(def.name)}</span>` : '') + '</div>' +
      `<ul class="opp-lines">${profileLines(p).lines.map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul></div>`;
  }).join('') + mine;
}

/** «Как вы отвечали разным стилям»: ваши ответы на ставки ботов по стилям; пусто, если стилей в раундах нет. */
function matchupHtml(rs) {
  const { styles } = styleMatchups(rs);
  const known = styles.filter((m) => BOT_STYLES[m.style]);
  if (!known.length) return '';
  const nameOf = (st) => BOT_STYLES[st].name;
  const cmp = compareLine(known, nameOf);
  const rows = known.map((m) => `<div class="opp-row"><div class="opp-name"><b>${BOT_STYLES[m.style].icon} ${escapeHtml(nameOf(m.style))}</b></div>` +
    `<ul class="opp-lines">${matchupLines(m).map((l) => `<li>${escapeHtml(l)}</li>`).join('')}</ul></div>`).join('');
  return `<div class="style-matchup"><b>${escapeHtml(MATCHUP_TITLE)}</b>${rows}` +
    (cmp ? `<p>${escapeHtml(cmp)}</p>` : '') + `<p class="muted">${escapeHtml(MATCHUP_NOTE)}</p></div>`;
}

/**
 * «Картина партии» для итога: график кубиков по раундам и факты, которые считаются по вскрытым раундам.
 * Раскрытие стилей ботов — отдельно: если стили были скрыты, их показывают в конце в любом режиме.
 */
function gamePictureHtml() {
  let inner = '';
  let title = 'Стили ботов в этой партии';
  const explain = effectiveExplain(game.config?.assistMode, $('#gExplain')?.value || 'auto');
  if (explain !== 'off') {
    const rs = gameRounds(getRounds(), game.id);
    const finalDice = Object.fromEntries(game.players.map((p) => [p.id, p.dice]));
    const names = Object.fromEntries(game.players.map((p) => [p.id, p.name]));
    const data = diceByRound(rs, finalDice);
    if (data) {
      const lines = pictureLines({
        rounds: rs, finalDice, names,
        entryFor: (n) => reviewEntries.filter((e) => e.round === n).at(-1) ?? null,
      });
      title = 'Картина партии';
      inner += `<div class="dice-chart-box">${diceChartSvg(data, { names })}</div>` +
        `<ul class="picture-lines">${lines.map((l) => `<li>${escapeHtml(l.text)}</li>`).join('')}</ul>` +
        matchupHtml(rs) +
        '<p class="muted">Только то, что считается по вскрытым раундам этой партии.</p>';
    }
  }
  if (stylesHidden) {
    const rows = game.players.filter((p) => p.isBot && BOT_STYLES[p.style])
      .map((p) => `<li>${escapeHtml(p.name)} — ${BOT_STYLES[p.style].icon} ${escapeHtml(BOT_STYLES[p.style].name)}</li>`).join('');
    // если блок состоит только из стилей, заголовок уже стоит в summary
    const head = inner ? '<b>Стили ботов в этой партии</b>' : '';
    if (rows) inner += `<div class="styles-reveal">${head}<ul class="picture-lines">${rows}</ul></div>`;
  }
  // свёрнуто, как «Ключевые моменты»: итог остаётся компактным и помещается в экран
  return inner ? `<details class="game-picture"><summary>${title}</summary>${inner}</details>` : '';
}

/** Имя и аватар из профиля — человеку за столом. Вызывается при старте партии и при смене профиля. */
function applyPlayerToGame() {
  const me = game?.players?.[0];
  if (!me) return;
  const profile = getPlayer();
  me.name = playerDisplayName(profile);
  me.avatar = renderPlayerAvatar(profile.avatar) || undefined;   // нет аватара — стандартный
}

// ----- Рендер -----

function gameViewForRender() {
  return {
    state: game.state,
    winner: game.winner,
    round: game.round,
    palifico: game.palifico,
    bid: game.bid,
    players: game.players.map((p, i) => ({
      id: p.id,
      name: p.name,
      label: i === 0 ? p.name : undefined,     // имя человека из профиля (подпись места)
      dice: p.dice,
      alive: p.alive,
      isHuman: i === 0,
      isBot: p.isBot,
      hand: p.hand || [],
      style: visibleStyle(p.style, stylesHidden, game.state === 'finished'),
      avatar: p.avatar,
      gender: p.gender,
      lastBid: (game.bid && game.bid.playerId === p.id)
        ? { q: game.bid.q, f: game.bid.f }
        : null,
    })),
  };
}

/* P1.5: прямой совет для режима «Новичок».
   Появляется только когда assistConfig.showDirectAdvice === true.
   В режиме «Игра» блок пуст — там стратегических подсказок быть не должно. */
function renderAdvice() {
  const el = $('#gAdvice');
  if (!el) return;

  if (!game || game.state !== 'active' || !assistConfig.showDirectAdvice) {
    el.innerHTML = '';
    return;
  }

  const me = game.players[0];
  if (!me.alive || game.currentPlayer !== 0) { el.innerHTML = ''; return; }

  const total = totalDice();
  const b = game.bid;
  const wild = !game.palifico;
  let html = '';

  // Единственная подсказка, которая осталась здесь — Dudo или Raise.
  if (b && b.playerId !== 'human') {
    const p = P.probBid(b.q, b.f, total, me.hand, wild);
    if (p < 0.5) {
      html += `<div class="advice good">💡 Лучше сказать «Не верю»: ставка ${renderBid(b.q, b.f)} верна лишь в ${pct(p)}.</div>`;
    } else {
      html += `<div class="advice">💡 Ставка вероятна (${pct(p)}) — лучше повысить.</div>`;
    }
  }

  el.innerHTML = html;
}
/* Практический расчёт в уме — какие числа складывать, чтобы
   получить безопасную ставку. Показывается в Новичке и Тренировке,
   полностью скрыт в режиме «Игра». */
/** Описание ситуации для вашего хода: только публичные данные и ваша рука (чужих рук здесь нет). */
function buildSituation() {
  const me = game?.players?.[0];
  if (!game || !me) return null;
  return describeSituation({
    publicState: {
      players: game.players.map((p) => ({ id: p.id, dice: p.dice, alive: p.alive, style: p.style })),
      bid: game.bid ? { playerId: game.bid.playerId, q: game.bid.q, f: game.bid.f } : null,
      palifico: !!game.palifico,
    },
    myHand: me.hand.slice(),
    bidLog: game.bidHistory.map((b) => ({ playerId: b.playerId, q: b.q, f: b.f })),
    meSeat: 0,
    rules: { startDice: game.config.startDice },
    settings: { hideStyles: stylesHidden },
    probBid: P.probBid,
    probBidRead: P.probBidRead,
  });
}

/**
 * Блоки окна вскрытия: «Кто что называл» и «Решение и результат». Только после вскрытия, когда руки уже открыты;
 * в режиме «Игра» и при выключенных объяснениях — нет.
 */
function revealExtras(snap, rec, events) {
  const mode = game?.config?.assistMode;
  if (!rec || !snap || mode === 'game') return null;
  if (effectiveExplain(mode, $('#gExplain')?.value || 'auto') === 'off') return null;
  const nameOf = (id) => (id === 'human' ? 'Вы' : (game.players.find((p) => p.id === id)?.name ?? id));
  const said = buildSaid(rec, snap.seats.map((s) => nameOf(s.id)));
  const entry = [...reviewEntries].reverse().find((e) => e.round === rec.round) ?? null;
  const lostMe = (events || []).some((e) => e.type === 'PLAYER_LOST_DIE' && e.playerId === 'human');
  const decision = buildDecision({ round: rec, entry, lostMe });
  const guessLines = settleGuess(snap, rec);
  return { said, decision: guessLines.length ? [...(decision || []), ...guessLines] : decision };
}

/**
 * Комментарий к вашему ходу для «Разбора»: смысл выбора и альтернатива, без итога вскрытия.
 * Нужно вызывать до applyAction. В режиме «Игра» и при «Объяснениях: выключены» — пустая строка.
 */
function explainNote(action, p) {
  const mode = game?.config?.assistMode;
  if (!game || mode === 'game') return '';
  if (effectiveExplain(mode, $('#gExplain')?.value || 'auto') === 'off') return '';
  try {
    const sit = buildSituation();
    if (!sit) return '';
    return explainAction(sit, action, { p, depth: $('#gExplainDepth')?.value || 'short' }).map((l) => l.text).join(' ');
  } catch (e) {
    console.warn('explain note failed:', e);
    return '';
  }
}

/** Данные для блока догадки: есть чужая ставка, на которую вы ещё не ответили. */
function guessView(names) {
  if (!game || !canGuess(game.bid)) return null;
  const chosen = guessMatchesBid(guess, game.round, game.bid) ? guess.answer : null;
  return { who: names[game.bid.playerId] ?? game.bid.playerId, q: game.bid.q, f: game.bid.f, chosen };
}

/**
 * Итог догадки после вскрытия: строки для окна, запись в статистику и счёт за партию.
 * Догадка засчитывается только если вскрыта именно та ставка, на которую она сделана.
 */
function settleGuess(snap, rec) {
  const g = guess;
  guess = null;
  if (!g || !rec || !snap || g.round !== rec.round) return [];
  const ids = snap.seats.map((s) => s.id);
  const res = checkGuess(g, rec, ids);
  if (!res) return [];
  guessTally = addGuessToTally(guessTally, res.ok);
  updateStats((S) => { S.byTag = addGuessToStats(S.byTag, res.ok); });
  const name = game.players.find((p) => p.id === g.id)?.name ?? g.id;
  return [guessLine(res, name), tallyText(guessTally)].filter(Boolean);
}

/**
 * Карточка «Картина стола»: на вашем ходу при объяснениях «до и после хода», не в режиме «Игра».
 * В описание передаются только публичные данные (кубики, ставки раунда) и ваша рука — чужих рук там нет.
 */
function renderSituation() {
  const el = $('#gSituation');
  if (!el) return;
  const me = game?.players?.[0];
  const show = !!game && !!me && shouldShowCard({
    assistMode: game.config.assistMode,
    explain: $('#gExplain')?.value || 'auto',
    active: game.state === 'active',
    myTurn: me.alive && game.currentPlayer === 0,
  });
  if (!show) { renderSituationCard(el, null); return; }
  try {
    const sit = buildSituation();
    const names = Object.fromEntries(game.players.map((p) => [p.id, p.name]));
    renderSituationCard(el, {
      lines: situationLines(sit, { depth: $('#gExplainDepth')?.value || 'short', names }),
      plan: planLines(sit),
      guess: guessView(names),
      key: `${game.id}:${game.round}:${game.bidHistory.length}`,
    });
  } catch (e) {
    console.warn('situation card failed:', e);
    renderSituationCard(el, null);
  }
}

/** Точка на вкладке «Расчёт», пока там есть совет на вашем ходу (в «Новичке» и «Тренировке»); открытая вкладка точку не показывает. */
function syncCalcHint() {
  const tab = $('#tabCalc');
  if (!tab) return;
  const has = !!(assistConfig.showFutureBidOdds && game && game.state === 'active' && game.players[0].alive && game.currentPlayer === 0);
  tab.classList.toggle('has-hint', has);
  tab.setAttribute('aria-label', has ? 'Расчёт: есть подсказка' : 'Расчёт');
}

function renderPractical() {
  const el = $('#gPractical');
  if (!el) return;

  // В честном режиме не показываем ничего стратегического.
  // Берём showFutureBidOdds как маркер: он true в novice и training,
  // false в game (см. assist.js).
  syncCalcHint();
  if (!assistConfig.showFutureBidOdds) { el.innerHTML = ''; return; }

  if (!game || game.state !== 'active') { el.innerHTML = ''; return; }
  const me = game.players[0];
  if (!me.alive || game.currentPlayer !== 0) { el.innerHTML = ''; return; }

  const total = totalDice();
  const face = selectedFace;
  const wild = !game.palifico;

  const unknown = total - me.hand.length;
  const own = P.own(me.hand, face, wild);
  const p = P.pFace(face, wild);      // 1/3 для 2–6, 1/6 для 1 / Palifico
  const denom = (p === 1 / 3) ? 3 : 6;
  const third = unknown / denom;
  const E = own + third;

  // Округление: при большом столе — к ближайшему, при среднем — вниз.
  const safe = unknown >= 15 ? Math.round(E) : Math.floor(E);
  const pSafe = P.probBid(safe, face, total, me.hand, wild);

  // Пометка, что грань — единица или Palifico (нет джокеров)
  const wildNote = face === 1
    ? ' · грань 1, джокеры не считаются'
    : (game.palifico ? ' · Palifico, без джокеров' : '');

  el.innerHTML = `
    <div class="ph-title">🔢 Безопасная ставка — быстрый расчёт для грани ${face}${wildNote}</div>
    <div class="ph-grid">
      <div class="ph-row"><span>Всего кубиков на столе</span><span>${total}</span></div>
      <div class="ph-row"><span>Ваших в руке</span><span>${me.hand.length}</span></div>
      <div class="ph-row"><span>Неизвестных кубиков</span><span>${unknown}</span></div>
      <div class="ph-row ph-row-sep"><span>Своих «${face}» + джокеров</span><span>${own}</span></div>
      <div class="ph-row"><span>Неизвестные / ${denom}</span><span>${unknown} / ${denom} ≈ ${third.toFixed(1)}</span></div>
    </div>
    <div class="ph-total">Безопасная ставка (грань ${face}) ≈ <b>${safe}</b></div>
    <div class="ph-note">
      ${own} + ${third.toFixed(1)} = ${E.toFixed(1)} → округляем до ${safe}.
      Шанс, что ${safe}×${face} верна: <b>${pct(pSafe)}</b>.
      ${assistConfig.showDirectAdvice
      ? `<br>Формула: E[X] = свои + неизвестные × ${p === 1 / 3 ? '1/3' : '1/6'}.`
      : ''}
    </div>
  `;
}

function renderGame() {
  if (!game) return;

  if (game.round > lastLoggedRound) {
    lastLoggedRound = game.round;
    playCue('deal');
    if (game.round > 1) {
      const totalNow = totalDice();
      const starterName = escapeHtml(game.players[game.currentPlayer]?.name || '');
      addGameLog('round', roundHeadText({ round: game.round, total: totalNow, starter: starterName, palifico: game.palifico }));
    }
  }

  const tableEl = $('#gameTable');
  if (tableEl) {
    tableEl.innerHTML = renderTable(gameViewForRender(), game.currentPlayer);
  }

  const me = game.players[0];
  const total = totalDice();
  const aliveCnt = game.players.filter((p) => p.alive).length;

  if ($('#gStatus')) {
    let txt;
    if (game.state === 'finished') {
      // победитель и раунд названы в баннере итога: здесь только состояние, без повтора
      txt = 'Партия окончена';
    } else if (!me.alive) {
      txt = 'Вы выбыли, партия идёт без вас…';
    } else if (game.currentPlayer === 0) {
      txt = 'Ваш ход';
    } else {
      txt = `Ходит: <span class="c${game.currentPlayer}">${game.players[game.currentPlayer].name}</span>`;
    }
    $('#gStatus').innerHTML = txt;
  }

  if ($('#gMeta')) {
    $('#gMeta').innerHTML = game.state === 'finished' ? '' :
      `Раунд ${game.round} · 🎲 ${total}` +
      (game.palifico ? ' · <b class="warn">ПАЛИФИКО</b>' : '');
  }
  // «Сыграть ещё» стоит в баннере итога: вторая кнопка «Новая» рядом только дублирует её
  if ($('#gNew')) $('#gNew').hidden = game.state === 'finished';

  if ($('#gHand')) $('#gHand').innerHTML = renderHand(me.hand, !game.palifico);

  const oddsEl = $('#gDudoOdds');
  if (oddsEl) {
    const b = game.bid;
    oddsEl.textContent = (assistConfig.showCurrentBidOdds && b && b.playerId !== 'human' && me.alive)
      ? `верна на ${pct(P.probBid(b.q, b.f, total, me.hand, !game.palifico))}`
      : '';
  }

  const dis = game.state !== 'active' || game.currentPlayer !== 0 || !me.alive;

  if ($('#gDudo')) {
    $('#gDudo').disabled = dis || !game.bid || game.bid.playerId === 'human';
  }

  if ($('#gCalza')) {
    // P0.4: используем единое условие из движка.
    const calzaAvailable = engineCanCalza(game) && game.bid && game.bid.playerId !== game.players[0].id;
    $('#gCalza').disabled = dis || !calzaAvailable;
    $('#gCalza').classList.toggle('hide', !game.calzaEnabled);
  }

  ['#gRaise', '#gQ', '#gMinus', '#gPlus'].forEach((s) => {
    const el = $(s);
    if (el) el.disabled = dis;
  });
  $('#gDock')?.classList.toggle('is-waiting', dis);
  renderStepButton();
  $('.game-main')?.classList.toggle('is-finished', game.state === 'finished');

  // Новый раунд: сначала выбираем минимальную легальную ставку,
  // и только затем строим кнопки граней по актуальному selectedFace.
  const bidKey = `${game.round}:${game.bid ? `${game.bid.q}x${game.bid.f}` : '-'}`;
  if (bidKey !== lastBidKey) {
    lastBidKey = bidKey;
    resetBidInput();
  }

  const pick = $('#gPick');
  if (pick) {
    pick.innerHTML = '';
    for (let f = 1; f <= 6; f++) {
      const b = document.createElement('button');
      b.className = 'face-btn' + (f === selectedFace ? ' sel' : '');
      b.innerHTML = renderDie(f, 's');
      // legal() не убывает по количеству: если нет допустимой ставки на
      // total кубиков, то нет её и на меньшее количество.
      b.disabled = dis || !legal(total, f, game.bid, { wild: !game.palifico });
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-label', `Цифра ${f}`);
      b.setAttribute('aria-checked', String(f === selectedFace));
      b.onclick = () => {
        selectedFace = f;
        renderGame();
      };
      pick.append(b);
    }
  }

  // Ручной выбор грани не должен принудительно заменяться автоматической нормализацией.
  updatePrev();
  renderAdvice();
  renderSituation();
  renderPractical();
  renderReview();
  renderTableProfile();

  if (game.state === 'finished') finalizeGame();
  cueMyTurn();
  persistGame();
}

// Звук «ваш ход»: один раз на ход, а не при каждой перерисовке (выбор грани тоже вызывает renderGame).
let lastTurnCueKey = '';
function cueMyTurn() {
  if (!game || game.state !== 'active' || game.currentPlayer !== 0) return;
  const key = `${game.id}|${game.round}|${game.bidHistory.length}`;
  if (key === lastTurnCueKey) return;
  lastTurnCueKey = key;
  playCue('turn');
}

/** Звуки проверки: «Не верю!» / Calza, а если кто-то потерял кубик — ещё и звук потери. */
function cueResolution(type, events) {
  playCue(type === 'calza' ? 'calza' : 'dudo');
  if ((events || []).some((e) => e.type === 'PLAYER_LOST_DIE')) playCue('loseDie');
}

function renderPick() { updatePrev(); }

function resetBidInput() {
  if (!game) return;
  const total = totalDice();
  const m = minLegal(game.bid, total, { wild: !game.palifico });
  if (m) {
    if ($('#gQ')) $('#gQ').value = m.q;
    selectedFace = m.f;
  }
}

function ensureLegalBidInput() {
  if (!game || game.currentPlayer !== 0) return;
  const total = totalDice();
  const q = +($('#gQ')?.value || 1);
  const f = selectedFace;
  if (!legal(q, f, game.bid, { wild: !game.palifico })) {
    const m = minLegal(game.bid, total, { wild: !game.palifico });
    if (m) {
      if ($('#gQ')) $('#gQ').value = m.q;
      selectedFace = m.f;
    }
  }
}

function updatePrev() {
  const err = $('#gPrev');
  if (err) err.innerHTML = '';

  const raise = $('#gRaise');
  if (!raise) return;

  const myTurn = game && game.state === 'active'
    && game.currentPlayer === 0 && game.players[0].alive;
  if (!myTurn) {                      // disabled уже выставлен в renderGame
    raise.innerHTML = '<span class="btn-main">Ставлю</span>';
    return;
  }

  const total = totalDice();
  const q = +($('#gQ')?.value || 1);
  const f = selectedFace;
  const ok = legal(q, f, game.bid, { wild: !game.palifico });

  raise.disabled = !ok;
  if (!ok) {
    const why = game.palifico ? 'та же цифра' : 'слишком мало';
    raise.innerHTML = `<span class="btn-main">Ставлю ${q}×${f}</span><span class="btn-sub">${why}</span>`;
    return;
  }

  const me = game.players[0];
  const p = P.probBid(q, f, total, me.hand, !game.palifico);
  const odds = assistConfig.showFutureBidOdds
    ? `<span class="btn-sub">шанс ${pct(p)}</span>` : '';
  raise.innerHTML = `<span class="btn-main">Ставлю ${q}×${f}</span>${odds}`;
}

// ----- Ходы игрока -----

/** Состояние стола перед ходом игрока — для записи решения (после хода движок уже его меняет). */
function decisionContext(total, me) {
  return {
    round: game.round,
    total,
    hand: me.hand.slice(),
    bid: game.bid ? { q: game.bid.q, f: game.bid.f } : null,
    palifico: !!game.palifico,
    ctx: buildCtx({ players: game.players, bidHistory: game.bidHistory, meId: 'human' }),
  };
}

function onPlayerRaise() {
  if (!game || game.state !== 'active' || game.currentPlayer !== 0) return;
  const total = totalDice();
  const q = +$('#gQ').value;
  const f = selectedFace;
  const me = game.players[0];

  if (!legal(q, f, game.bid, { wild: !game.palifico })) {
    flash($('#gPrev'), 'Ставка недопустима.');
    playCue('illegal');
    return;
  }

  const p = P.probBid(q, f, total, me.hand, !game.palifico);
  const entry = addReview('raise', p, `вы поставили ${renderBid(q, f)} — шанс ${pct(p)}.`, tableRead(q, f, me));
  entry.note = explainNote({ type: 'raise', q, f }, p);
  const before = decisionContext(total, me);

  const res = applyAction(game, 'human', { type: 'raise', quantity: q, face: f });
  if (!res.success) {
    reviewEntries.pop();
    flash($('#gPrev'), `Ставка отклонена: ${res.error}`);
    playCue('illegal');
    return;
  }
  playCue('bidYou');
  recordDecision({ ...before, kind: 'raise', played: { q, f }, p, code: entry.v.code });

  addGameLog('', logRowHtml({ name: 'Вы', color: 0, chip: renderBid(q, f) }));
  if (game.state === 'round_resolving') game.state = 'active';
  renderGame();
  if (game.state === 'active' && game.currentPlayer !== 0) scheduleBotTurn();
}

function onPlayerDudo() {
  if (!game || game.state !== 'active' || game.currentPlayer !== 0) return;
  const b = game.bid;
  if (!b || b.playerId === 'human') return;

  const total = totalDice();
  const me = game.players[0];
  const q = b.q, f = b.f;
  const p = P.probBid(q, f, total, me.hand, !game.palifico);
  const entry = addReview('dudo', p,
    `вы не поверили ${renderBid(q, f)} — шанс, что ставка верна: ${pct(p)}.`, tableRead(q, f, me));
  entry.note = explainNote({ type: 'dudo' }, p);
  const before = decisionContext(total, me);
  const roundSnap = snapRound(game);

  const res = applyAction(game, 'human', { type: 'dudo' });
  if (!res.success) { reviewEntries.pop(); return; }
  const roundRec = recordRound(roundSnap, res.events);
  cueResolution('dudo', res.events);
  recordDecision({ ...before, kind: 'dudo', p, code: entry.v.code });
  markRoundOutcome(res.events, before.round);

  observeReveal(res.events, game);
  const revealed = res.events.find((e) => e.type === 'DICE_REVEALED');
  if (revealed) {
    entry.outcome = `На столе было ${revealed.actualCount} при ставке ${q} — ` +
      (revealed.bidSuccessful ? 'ставка верна' : 'ставка ложна') + '.';
  }

  addGameLog('dudo', logRowHtml({ name: 'Вы', color: 0, chip: renderBid(q, f), kind: 'dudo' }));
  if (revealed) addGameLog('result', checkText(revealed.actualCount, q, revealed.bidSuccessful));
  logRoundEffects(res.events);

  if (game.state === 'round_resolving') game.state = 'active';
  renderGame();
  presentReveal(game, res.events, revealExtras(roundSnap, roundRec, res.events));
  continueFlow();
}

function onPlayerCalza() {
  if (!game || game.state !== 'active' || game.currentPlayer !== 0) return;
  const b = game.bid;
  if (!b || b.playerId === 'human' || !game.calzaEnabled) return;

  const total = totalDice();
  const me = game.players[0];
  const q = b.q, f = b.f;
  const pe = P.exactProb(q, f, total, me.hand, !game.palifico);
  const entry = addReview('calza', pe,
    `вы сказали Calza на ${renderBid(q, f)} — шанс точного совпадения ${pct(pe)}.`);
  entry.note = explainNote({ type: 'calza' }, pe);
  const before = decisionContext(total, me);
  const roundSnap = snapRound(game);

  const res = applyAction(game, 'human', { type: 'calza' });
  if (!res.success) { reviewEntries.pop(); return; }
  const roundRec = recordRound(roundSnap, res.events);
  cueResolution('calza', res.events);
  recordDecision({ ...before, kind: 'calza', p: pe, code: entry.v.code });
  markRoundOutcome(res.events, before.round);

  const revealed = res.events.find((e) => e.type === 'DICE_REVEALED');
  if (revealed) {
    entry.outcome = `На столе ${revealed.actualCount} при ставке ${q} — ` +
      (revealed.calzaExact ? 'точно' : 'мимо') + '.';
  }

  addGameLog('calza', logRowHtml({ name: 'Вы', color: 0, chip: renderBid(q, f), kind: 'calza' }));
  logRoundEffects(res.events);
  if (game.state === 'round_resolving') game.state = 'active';
  renderGame();
  presentReveal(game, res.events, revealExtras(roundSnap, roundRec, res.events));
  continueFlow();
}

// ----- Вскрытие кубиков после «Не верю» / Calza -----

// Дальше ходят боты — но не пока на экране вскрытие.
function continueFlow() {
  if (!game || revealIsOpen()) return;
  if (game.state === 'active' && game.currentPlayer !== 0) scheduleBotTurn();
}

// ----- Ход бота -----

/** «Пошагово»: кнопка «Ход бота →» вместо кнопок действий, пока очередь бота. */
let stepLockUntil = 0;
function renderStepButton() {
  const btn = $('#gStepBot');
  if (!btn || !game) return;
  const wait = needsStepButton({ speed: $('#gSpeed')?.value || 'normal', state: game.state, currentPlayer: game.currentPlayer });
  const was = !btn.classList.contains('hide');
  btn.classList.toggle('hide', !wait);
  $('#gDock')?.classList.toggle('is-step', wait);
  if (!wait) return;
  const who = $('#gStepWho');
  if (who) who.textContent = game.players[game.currentPlayer]?.name ?? '';
  // фокус не теряется, когда кнопки действий пропали: клавиатурный игрок жмёт Enter / пробел
  const a = document.activeElement;
  if (!was && (!a || a === document.body || $('#gDock')?.contains(a))) btn.focus({ preventScroll: true });
}

function onStepBot() {
  if (!game || Date.now() < stepLockUntil) return;
  if (!needsStepButton({ speed: $('#gSpeed')?.value || 'normal', state: game.state, currentPlayer: game.currentPlayer })) return;
  stepLockUntil = Date.now() + 250;       // двойной щелчок не пропускает ход следующего бота
  clearTimeout(botTimer);
  runBotTurn();
}

function scheduleBotTurn() {
  clearTimeout(botTimer);
  if (!game || game.state !== 'active') return;
  if (game.currentPlayer === 0) return;

  const delay = botDelayMs($('#gSpeed')?.value || 'normal');
  if (delay === null) return;             // «Пошагово»: ход бота делает кнопка #gStepBot
  const snapshot = game;
  botTimer = setTimeout(() => {
    if (game === snapshot) runBotTurn();
  }, delay);
}

function runBotTurn() {
  if (!game || game.state !== 'active') return;
  if (game.currentPlayer === 0) return;

  const idx = game.currentPlayer;
  const bot = game.players[idx];
  const total = totalDice();
  const roundBefore = game.round;

  const opps = game.players
    .map((p, i) => ({ k: p.dice, faces: [], isSelf: i === idx }))
    .filter((o) => !o.isSelf && o.k > 0)
    .map(({ k, faces }) => ({ k, faces }));

  let decision;
  try {
    decision = botDecide({
      hand: bot.hand,
      publicState: { totalDice: total },
      bid: game.bid ? { q: game.bid.q, f: game.bid.f } : null,
      rules: { wild: !game.palifico },
      style: BOT_STYLES[bot.style] || BOT_STYLES.smart,
      ...botMindFor(game),
      opps,
      canCalza: game.calzaEnabled && !!game.bid && game.bid.playerId !== bot.id && engineCanCalza(game),
    });
  } catch (e) {
    console.warn('botDecide failed, fallback to dudo/min-raise:', e);
    decision = game.bid
      ? { type: 'dudo' }
      : { type: 'raise', ...minLegal(null, total, { wild: !game.palifico }) };
  }

  let action;
  if (decision.type === 'raise') action = { type: 'raise', quantity: decision.q, face: decision.f };
  else if (decision.type === 'calza') action = { type: 'calza' };
  else action = { type: 'dudo' };

  const roundSnap = snapRound(game);
  let res = applyAction(game, bot.id, action);

  if (!res.success) {
    let fallback;
    if (game.bid && game.bid.playerId !== bot.id) {
      fallback = { type: 'dudo' };
    } else {
      const m = minLegal(game.bid, total, { wild: !game.palifico });
      fallback = m ? { type: 'raise', quantity: m.q, face: m.f } : { type: 'dudo' };
    }
    const res2 = applyAction(game, bot.id, fallback);
    if (!res2.success) { console.error('Bot fallback also failed:', res2.error); return; }
    action = fallback;
    res = res2;     // дальше нужны события сработавшего хода, а не отклонённого
  }
  let roundRec = null;
  if (action.type !== 'raise') { markRoundOutcome(res.events, roundBefore); roundRec = recordRound(roundSnap, res.events); }
  if (action.type === 'raise') playCue('bidBot'); else cueResolution(action.type, res.events);

  // у вызова в строке стоит проверяемая ставка: берём её из события вскрытия
  const shown = res.events.find((e) => e.type === 'DICE_REVEALED')?.bid;
  const chip = action.type === 'raise'
    ? renderBid(action.quantity, action.face)
    : (shown ? renderBid(shown.q ?? shown.quantity, shown.f ?? shown.face) : '');
  addGameLog(action.type === 'raise' ? '' : action.type === 'dudo' ? 'dudo' : 'calza',
    logRowHtml({ name: bot.name, color: idx, chip, kind: action.type }));

  if (action.type === 'dudo') {
    observeReveal(res.events, game);
    const revealed = res.events.find((e) => e.type === 'DICE_REVEALED');
    if (revealed) {
      const bidQ = revealed.bid?.q ?? revealed.bid?.quantity;
      addGameLog('result', checkText(revealed.actualCount, bidQ, revealed.bidSuccessful));
    }
  }
  if (action.type !== 'raise') logRoundEffects(res.events);

  if (game.state === 'round_resolving') game.state = 'active';
  renderGame();
  if (action.type !== 'raise') presentReveal(game, res.events, revealExtras(roundSnap, roundRec, res.events));
  continueFlow();
}

// ----- Финализация -----

// Итог партии подводится один раз: renderGame() вызывается много раз, в том числе
// уже после финала, и без этой защиты история и статистика дублировались бы.
let finalizedGameId = null;
const RESULT_DIALOG_DELAY_MS = 700;

function finalizeGame() {
  if (!game || finalizedGameId === game.id) return;
  finalizedGameId = game.id;
  lastKeyMoments = saveKeyMoments();

  const me = game.players[0];
  const aliveCnt = game.players.filter((p) => p.alive).length;
  const won = me.alive && aliveCnt === 1;
  playCue(won ? 'win' : 'lose');

  addGame({
    ts: Date.now(),
    players: game.players.length,
    startDice: game.config.startDice,
    rounds: game.round,
    won,
    decisions: reviewEntries.length,
    assistMode: game.config.assistMode,
    calza: !!game.config.calzaEnabled,
    palifico: !!game.config.palificoEnabled,
  });

  updateStats((stats) => {
    stats.totalGames = (stats.totalGames || 0) + 1;
    if (won) stats.totalWins = (stats.totalWins || 0) + 1;
  });
  askPersistenceIfNeeded();
  cloudApi?.afterGame();

  // Онбординг: первая начатая с приветствия партия закончена — дальше задачи в Тренажёре
  const ob = getDeviceState().onboarding;
  const obNext = gameFinished(ob);
  if (obNext.step !== ob.step) setDeviceState({ ...getDeviceState(), onboarding: obNext });
  const toTasks = isTaskMode(obNext);

  const result = buildGameResult(game);
  const h = resultHeadline(result);

  // 1) Баннер над столом (на телефоне — закреплён внизу вместо панели действий)
  const banner = $('#gSummary');
  if (banner && result) {
    banner.innerHTML = `
      <div class="card result-banner ${result.isHumanWinner ? 'is-win' : 'is-lose'}" role="group" aria-label="Итог партии">
        <div class="result-banner-text">
          <b>${h.icon} ${escapeHtml(h.title)}</b>
          <span class="muted">${escapeHtml(h.lead)}</span>
        </div>
        <div class="result-banner-actions">
          ${toTasks ? `<button type="button" class="btn-primary" data-action="onboarding-tasks">${TASKS_TEXT.cta}</button>
          <button type="button" data-action="new-game">Сыграть ещё</button>`
    : '<button type="button" class="btn-primary" data-action="new-game">Сыграть ещё</button>'}
          <button type="button" data-result-details>Итоги</button>
        </div>
      </div>`;
  }

  // 2) Подробности — в начале боковой панели
  const card = $('#gResultCard');
  if (card) {
    const good = reviewEntries.filter((e) => e.v.code === 'good').length;
    const meh = reviewEntries.filter((e) => e.v.code === 'meh').length;
    const bad = reviewEntries.filter((e) => e.v.code === 'bad').length;
    const acc = reviewEntries.length ? (good + 0.5 * meh) / reviewEntries.length : null;
    card.innerHTML = `
      <b>Итог партии: ${won ? 'победа 🏆' : 'поражение'}</b>
      <p>Решений: ${reviewEntries.length}. Точность по модели: <b>${acc == null ? '—' : pct(acc)}</b>.</p>
      <table>
        <tr><th></th><th>✓ верно</th><th>~ спорно</th><th>✗ ошибка</th></tr>
        <tr><td>Решения</td><td>${good}</td><td>${meh}</td><td>${bad}</td></tr>
      </table>` + gamePictureHtml() + keyMomentsHtml(currentDecisions(), lastKeyMoments) + backupReminderHtml(cloudConnected());
    card.hidden = false;
    sideApi.select('tabReview');
    // select() прокручивает «Разбор» вниз, а итог лежит выше вкладок: возвращаем его на виду
    const sideBody = $('#gSide .side-body');
    if (sideBody) sideBody.scrollTop = 0;
  }

  // 3) Окно — чуть позже, чтобы успеть увидеть итог последней проверки
  scheduleResultDialog(() => game, RESULT_DIALOG_DELAY_MS);
}

// ================= Точка входа =================

function bootstrap() {
  setupTabs((tab) => {
    if (tab === 'stats') renderStats();
    if (tab === 'train') trainerApi?.reloadQueue();
    if (tab === 'game') showPrestart();
    cloudApi?.offerIfReady();
  });
  setupCalculator();
  setupWelcome({ startGame: startNewGame });
  trainerApi = setupTrainer({ account: () => cloudApi });
  setupDrill();
  setupSidePanel(() => assistConfig.showFutureBidOdds);
  sideApi.onSelect = (id) => { if (id === 'tabOpp') renderTableProfile(); };
  setupGame();
  setupDuel();
  setupStats({
    onReset: clearBotMemoryState,
    onTrain: trainInMode,
    onPlayerChange: () => { applyPlayerToGame(); renderGame(); },
  });
  cloudApi = setupCloudCard({ downloadBackup });
  setupSim();
  renderStats();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}

window.__perudo_v2 = {
  get game() { return game; },
  get reviews() { return reviewEntries; },
  get duelTree() { return getDuelTree(); },
  get duelState() { return getDuelState(); },
  startNewGame,
  renderGame,
  setThemeMode: changeThemeMode,   // __perudo_v2.setThemeMode('light'): то же, что выбор темы в интерфейсе
  setSoundMode: changeSoundMode,   // то же, что значок звука в шапке: __perudo_v2.setSoundMode('on')
  solveNow,
  startDuel,
  moveDuel,
};