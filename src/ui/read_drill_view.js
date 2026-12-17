// src/ui/read_drill_view.js — упражнение «Читай вскрытие» во вкладке «Упражнения».
//
// Логика задания и проверки — в read_drill.js. Здесь только экран: чужие руки в страницу попадают
// не раньше, чем нажата «Проверить».

import { getRounds, updateStats, getSettings, setSettings } from '../storage.js';
import { renderBid, renderHand, renderDie, renderHiddenDice, escapeHtml } from '../table.js';
import { $ } from './common.js';
import { pickReadRound, buildReadTask, checkReadAnswers, seatLabel as rawSeatLabel, addReadResult, canRead, addSeries, seriesSummary, feedRows, priorHint } from '../read_drill.js';
import { makeSimRound, chooseSource, isSimRound } from '../read_sim.js';
import { verdictMark } from '../quiz_text.js';

const seatLabel = (round, seat) => escapeHtml(rawSeatLabel(round, seat));

export function setupReadDrill() {
  const body = $('#dCBody');
  const empty = $('#dCEmpty');
  const head = $('#dCq');
  const bidsEl = $('#dCBids');
  const ask = $('#dCAsk');
  const fb = $('#dCfb');
  const btn = $('#dCCheck');
  if (!body || !head || !bidsEl || !ask || !fb || !btn) return null;

  // Места соперников: рубашками по числу кубиков (до проверки) или открытыми кубиками (после неё, «вскрытие»).
  // Значения кубиков в страницу попадают только при open = true, то есть после проверки.
  const seatsHtml = (open) => task.dice.map((d, i) => {
    if (i === round.me) return '';
    const name = seatLabel(round, i);
    const dice = open ? renderHand(round.hands[i], round.wild) : renderHiddenDice(d);
    const label = open
      ? `${name}: ${round.hands[i].slice().sort().join(', ')}`
      : `${name}: ${d} ${plural(d, 'кубик', 'кубика', 'кубиков')}`;
    return `<span class="exercise-seat" aria-label="${label}"><span class="exercise-seat-name">${name}</span>${dice}</span>`;
  }).join('');

  const seen = new Set();
  let round = null;
  let task = null;
  let done = false;
  let series = null;   // ответы за сеанс для оценки серии; в хранилище не пишется

  const plural = (n, one, few, many) => {
    const m10 = n % 10; const m100 = n % 100;
    if (m10 === 1 && m100 !== 11) return one;
    return m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14) ? few : many;
  };

  /** Подсказка «Режима новичка» одной строкой: сколько нужных кубиков у вас и сколько скрыто; показывается только в этом режиме. */
  function knownHtml(q) {
    return `<p class="read-know">${priorHint(q, task.wild)}</p>`;
  }

  // «Режим новичка»: подсказка с начальным шансом; по умолчанию выключен, выбор запоминается в настройках
  const beginner = $('#dBeginner');
  const panel = $('#dPanelC');
  const applyBeginner = (on) => {
    if (panel) { if (on) panel.dataset.beginner = '1'; else delete panel.dataset.beginner; }
  };
  if (beginner) {
    beginner.checked = getSettings().beginnerMode === true;
    applyBeginner(beginner.checked);
    beginner.addEventListener('change', () => {
      setSettings({ beginnerMode: beginner.checked });
      applyBeginner(beginner.checked);
    });
  }

  const hint = $('#dCHint');
  const answers = {};   // номер ставки → 'few' | 'many'
  const sync = () => {
    const left = task ? task.questions.filter((q) => !answers[q.n]).length : 0;
    btn.disabled = done || !task || left > 0;
    if (hint) hint.textContent = done || !task || !left ? '' : `Чтобы проверить, ответьте на все вопросы. Осталось: ${left}.`;
  };

  function show(on) {
    body.classList.toggle('hide', !on);
    empty?.classList.toggle('hide', on);
  }

  /** Новое задание: раунд из сохранённых, ещё не показанные идут первыми. */
  function next() {
    const real = getRounds();
    const useSim = chooseSource(real.filter(canRead).length) === 'sim';
    round = useSim ? makeSimRound(Math.floor(Math.random() * 2 ** 31)) : pickReadRound(real, seen);
    if (!round) round = useSim ? pickReadRound(real, seen) : null;
    task = round ? buildReadTask(round) : null;
    done = false;
    for (const k of Object.keys(answers)) delete answers[k];
    fb.innerHTML = '';
    fb.classList.remove('is-result');
    btn.classList.add('btn-primary');
    btn.querySelector('.btn-main').textContent = 'Проверить';
    if (!round || !task) { round = null; task = null; show(false); sync(); return; }
    seen.add(round.id);
    show(true);
    // кубики соперников — рубашками по числу кубиков, как в «Читай стол»; цифры остаются в подписи для чтения с экрана
    head.innerHTML = '<h3 class="exercise-title">Ситуация</h3>' +
      `<p class="read-hand">Ваши кубики: ${renderHand(task.hand, task.wild)}</p>` +
      `<div class="exercise-seats" role="group" aria-label="Кубиков у соперников">${seatsHtml(false)}</div>` +
      (isSimRound(round) ? '<p class="read-sim"><b>Учебный раунд.</b> Его сыграли боты программы, в статистику он не идёт.</p>' : '');
    const rules = $('#dCRules');
    if (rules) {
      rules.textContent = task.wild ? 'В этом раунде единицы — джокеры: считаются за любую цифру.'
        : 'В этом раунде Палифико: единицы обычные, за другие цифры не считаются.';
    }
    let askedNo = 0;
    bidsEl.innerHTML = feedRows(task).map((b) => {
      const tag = b.asked ? `<span class="read-bid-tag">Вопрос ${++askedNo}</span>` : '';
      // подпись только у первой ставки: «Повышение» в каждой строке — шум
      const cap = b.action === 'Первая ставка' ? `<span class="read-bid-act muted">${b.action}</span>` : '';
      return `<li class="read-bid${b.asked ? ' is-asked' : ''}"><span class="read-bid-n">${b.n}</span>` +
        `<span class="read-bid-who">${seatLabel(round, b.seat)}${cap}</span>${tag}` +
        `${renderBid(b.q, b.f)}</li>`;
    }).join('');
    ask.innerHTML = task.questions.map((q, i) =>
      `<div class="read-q" role="group" data-n="${q.n}" aria-label="Вопрос ${i + 1}: ${escapeHtml(seatLabel(round, q.seat))}, ставка №${q.n}">` +
      '<div class="read-q-row"><span class="read-q-who">' +
      `<span class="read-bid-tag">Вопрос ${i + 1}</span>` +
      `<b class="read-q-name">${seatLabel(round, q.seat)}</b>${renderDie(q.f, 's')}` +
      `<span class="read-q-bid muted">ставка №${q.n}</span></span>` +
      '<div class="read-yn" role="group" aria-label="Ваш ответ">' +
      `<button type="button" class="read-yn-btn" data-n="${q.n}" data-v="few" aria-pressed="false">0–1</button>` +
      `<button type="button" class="read-yn-btn" data-n="${q.n}" data-v="many" aria-pressed="false">2 и больше</button></div></div>` +
      knownHtml(q) +
      '</div>').join('');
    sync();
  }

  ask.addEventListener('click', (e) => {
    const b = e.target.closest('.read-yn-btn');
    if (!b || done) return;
    const n = Number(b.dataset.n);
    answers[n] = b.dataset.v;
    for (const x of ask.querySelectorAll(`.read-yn-btn[data-n="${n}"]`)) {
      const on = x === b;
      x.classList.toggle('on', on);
      x.setAttribute('aria-pressed', on ? 'true' : 'false');
    }
    sync();
  });

  btn.onclick = () => {
    if (done || !round || !task) return;
    const res = checkReadAnswers(round, task, { ...answers });
    if (!res) return;
    done = true;
    if (!isSimRound(round)) updateStats((S) => { S.byTag = addReadResult(S.byTag, res); });
    series = addSeries(series, res);
    const ss = seriesSummary(series);
    for (const it of res.items) {
      const box = ask.querySelector(`.read-q[data-n="${it.n}"]`);
      box?.classList.add(it.ok ? 'is-ok' : 'is-bad');
      box?.querySelector(`.read-yn-btn[data-v="${it.many ? 'many' : 'few'}"]`)?.classList.add('is-right');
    }
    ask.querySelectorAll('.read-yn-btn').forEach((i) => { i.disabled = true; });
    // вскрытие: заглушки соперников в «Ситуации» переворачиваются в настоящие кубики
    const seatsEl = head.querySelector('.exercise-seats');
    if (seatsEl) { seatsEl.innerHTML = seatsHtml(true); seatsEl.setAttribute('aria-label', 'Кубики соперников'); }
    fb.classList.add('is-result');
    btn.classList.remove('btn-primary');
    btn.querySelector('.btn-main').textContent = 'Проверено';
    const dieHtml = (d, f) => {
      const match = d === f || (round.wild && d === 1);
      return `<span class="read-die${match ? '' : ' is-dim'}">${renderDie(d, 's', round.wild && d === 1 && f !== 1)}</span>`;
    };
    const answersHtml = res.items.map((it, i) =>
      `<div class="read-ans ${it.ok ? 'is-ok' : 'is-bad'}">` +
      `<div class="read-ans-head"><span class="read-ans-mark" aria-hidden="true">${it.ok ? '✓' : '✗'}</span>` +
      `<b>Вопрос ${i + 1} · ${seatLabel(round, it.seat)}</b><span class="read-ans-bid">${renderBid(it.q, it.f)}</span></div>` +
      `<p class="read-ans-said">Вы ответили «${it.answer === 'many' ? '2 и больше' : '0–1'}» — <b>${it.ok ? 'верно' : 'неверно'}</b>.</p>` +
      `<div class="read-ans-hand">${round.hands[it.seat].slice().sort().map((d) => dieHtml(d, it.f)).join('')}</div>` +
      `<p class="read-ans-fact">${it.fact}</p>` +
      it.notes.map((n) => `<p class="read-ans-note muted">${n}</p>`).join('') + '</div>').join('');
    const seriesBlock = ss
      ? '<div class="read-series"><h4 class="exercise-title">Серия за сеанс</h4><div class="read-tiles">' +
        `<div class="read-tile"><b>${ss.good} из ${ss.n}</b><span class="muted">Вы</span></div>` +
        `<div class="read-tile"><b>${ss.guess} из ${ss.n}</b><span class="muted">Простой счёт кубиков</span></div>` +
        `<div class="read-tile"><b>${ss.same} из ${ss.n}</b><span class="muted">Один ответ на всё</span></div></div>` +
        '<p class="read-ans-note muted">Простые правила не читают ставки: один и тот же ответ на каждый вопрос или ответ по числу кубиков игрока. Чтобы считаться умением, ваш счёт должен их обгонять.</p>' +
        `<p class="read-series-verdict">${ss.verdict}</p></div>` : '';
    const legend = round.wild
      ? 'Подходящие кубики — с нужной цифрой и единицы-джокеры (оранжевые). Остальные приглушены.'
      : 'Подходящие кубики — только с нужной цифрой: в этом раунде Палифико, единицы обычные. Остальные приглушены.';
    fb.innerHTML =
      '<h3 class="exercise-result-title">Разбор</h3>' +
      `<div class="read-answers">${answersHtml}</div><p class="read-legend muted">${legend}</p>` +
      seriesBlock;
    sync();
  };

  return { next };
}
