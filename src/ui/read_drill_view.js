// src/ui/read_drill_view.js — упражнение «Читай вскрытие» во вкладке «Упражнения».
//
// Логика задания и проверки — в read_drill.js. Здесь только экран: чужие руки в страницу попадают
// не раньше, чем нажата «Проверить».

import { getRounds, updateStats, getSettings, setSettings } from '../storage.js';
import { renderBid, renderHand, renderDie, renderHiddenDice, escapeHtml } from '../table.js';
import { $ } from './common.js';
import { pickReadRound, buildReadTask, checkReadAnswers, seatLabel as rawSeatLabel, addReadResult, canRead, addSeries, seriesSummary, matchCounts, feedRows, knownFacts, priorHint } from '../read_drill.js';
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
    const k = knownFacts(task, q);
    return '<div class="read-know">' +
      `<p>Нужной цифры у вас: ${k.mine}. Скрыто от вас: ${k.hidden} ${plural(k.hidden, 'кубик', 'кубика', 'кубиков')}.</p>` +
      `<p class="read-prior">${priorHint(q, task.wild)}</p></div>`;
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
  const answers = {};   // номер ставки → 'yes' | 'no'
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
    const seats = task.dice.map((d, i) => (i === round.me ? '' :
      `<span class="exercise-seat" aria-label="${seatLabel(round, i)}: ${d} ${plural(d, 'кубик', 'кубика', 'кубиков')}">` +
      `<span class="exercise-seat-name">${seatLabel(round, i)}</span>${renderHiddenDice(d)}</span>`)).join('');
    head.innerHTML = '<h3 class="exercise-title">Ситуация</h3>' +
      `<p class="read-hand">Ваши кубики: ${renderHand(task.hand, task.wild)}</p>` +
      `<div class="exercise-seats" role="group" aria-label="Кубиков у соперников">${seats}</div>` +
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
      `<button type="button" class="read-yn-btn" data-n="${q.n}" data-v="yes" aria-pressed="false">Да</button>` +
      `<button type="button" class="read-yn-btn" data-n="${q.n}" data-v="no" aria-pressed="false">Нет</button></div></div>` +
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
      box?.querySelector(`.read-yn-btn[data-v="${it.has ? 'yes' : 'no'}"]`)?.classList.add('is-right');
    }
    ask.querySelectorAll('.read-yn-btn').forEach((i) => { i.disabled = true; });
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
      `<p class="read-ans-said">Вы ответили «${it.answer === 'yes' ? 'Да' : 'Нет'}» — <b>${it.ok ? 'верно' : 'неверно'}</b>.</p>` +
      `<div class="read-ans-hand">${round.hands[it.seat].slice().sort().map((d) => dieHtml(d, it.f)).join('')}</div>` +
      `<p class="read-ans-fact">${it.fact}</p>` +
      it.notes.map((n) => `<p class="read-ans-note muted">${n}</p>`).join('') + '</div>').join('');
    const mc = matchCounts(round);
    const handsHtml = mc ? round.hands.map((h, i) =>
      `<div class="read-hand-row"><span class="read-hand-who">${seatLabel(round, i)}</span>` +
      `<span class="read-hand-dice">${h.slice().sort().map((d) => dieHtml(d, mc.face)).join('')}</span>` +
      `<span class="read-hand-count" aria-label="подходит: ${mc.counts[i]}">${mc.counts[i]}</span></div>`).join('') : '';
    const sumHtml = mc ? `<p class="read-ans-note muted">Подходят к ставке ${renderBid(round.bids[round.bids.length - 1].q, mc.face)}: ${mc.counts.join(' + ')} = ${mc.total} (${mc.label}).</p>` : '';
    const seriesBlock = ss
      ? '<div class="read-series"><h4 class="exercise-title">Серия за сеанс</h4><div class="read-tiles">' +
        `<div class="read-tile"><b>${ss.good} из ${ss.n}</b><span class="muted">Вы</span></div>` +
        `<div class="read-tile"><b>${ss.guess} из ${ss.n}</b><span class="muted">Простой счёт кубиков</span></div></div>` +
        '<p class="read-ans-note muted">Простой счёт — ответ без чтения ставок, только по числу кубиков у игрока.</p>' +
        `<p class="read-series-verdict">${ss.verdict}</p></div>` : '';
    const legend = round.wild
      ? 'Подходящие кубики — с нужной цифрой и единицы-джокеры (оранжевые). Остальные приглушены.'
      : 'Подходящие кубики — только с нужной цифрой: в этом раунде Палифико, единицы обычные. Остальные приглушены.';
    const marks = res.items.map((it, i) =>
      `<span class="read-mark ${it.ok ? 'is-ok' : 'is-bad'}" aria-label="Вопрос ${i + 1}: ${it.ok ? 'верно' : 'неверно'}">${it.ok ? '✓' : '✗'} ${i + 1}</span>`).join('');
    const end = res.end;
    const endHtml = end
      ? `<p class="read-end"><b>${end.lead}</b> ${renderBid(end.q, end.f)} <b>${end.verdict}</b> — ${end.detail}</p>` : '';
    fb.innerHTML =
      '<h3 class="exercise-result-title">Разбор</h3>' +
      `<div class="read-score"><span class="read-score-main"><b>${res.good} из ${res.total}</b> <span class="muted">${plural(res.total, 'ответа', 'ответов', 'ответов')} верно</span></span>` +
      `<span class="read-marks">${marks}</span></div>` + endHtml +
      `<h4 class="exercise-title">Ваши ответы</h4>${answersHtml}<p class="read-legend muted">${legend}</p>` +
      `<details class="read-hands"${window.matchMedia?.('(min-width: 720px)').matches ? ' open' : ''}><summary>Все руки при вскрытии</summary>${handsHtml}${sumHtml}</details>` +
      seriesBlock;
    sync();
  };

  return { next };
}
