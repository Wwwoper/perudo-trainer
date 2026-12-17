// read_drill.js — упражнение «Читай вскрытие»: по ставкам раунда понять, сколько нужных кубиков в руке автора: 0–1 или 2 и больше.
//
// Чистый модуль: без DOM и хранилища. Раунд берётся из rounds.js (sanitizeRound), ответы проверяются по рукам,
// которые стали известны при вскрытии. Задание (task) чужих рук и итога раунда не содержит:
// в интерфейс уходит только то, что видел бы игрок до вскрытия.

import { saidText, dieMatches } from './reveal.js';
import { BOT_NAMES } from './bots.js';

/** Ключ темы «чтение рук по ставкам» в byTag (на него ссылается weak_spots.js; здесь, чтобы не было циклического импорта). */
export const HAND_TAG = 'readHand';

/** Сколько вопросов в одном задании. */
export const MAX_QUESTIONS = 3;
const plural = (n, one, few, many) => {
  const m10 = n % 10; const m100 = n % 100;
  if (m10 === 1 && m100 !== 11) return one;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return few;
  return many;
};

/** Число из строки: одинаковое для одной и той же строки (FNV-1a). */
function hashString(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/** Детерминированный генератор случайных чисел по зерну (mulberry32). */
function seeded(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * Имена соперников раунда. Если раунд хранит настоящие имена из партии (round.names), берутся они;
 * для остальных мест — имена из списка имён ботов: в одном раунде разные, для одного раунда всегда одни и те же
 * (зерно — идентификатор раунда). Ваше место — «Вы».
 * @returns {string[]} имя для каждого места
 */
export function seatNames(round) {
  const n = Array.isArray(round?.dice) ? round.dice.length : 0;
  const stored = Array.isArray(round?.names) ? round.names : [];
  const used = new Set(stored.filter((v, i) => typeof v === 'string' && v && i !== round.me));
  const rnd = seeded(hashString(String(round?.id ?? '')));
  const pool = BOT_NAMES.filter((x) => !used.has(x));
  for (let i = pool.length - 1; i > 0; i--) {   // перемешивание Фишера — Йетса
    const j = Math.floor(rnd() * (i + 1));
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  let k = 0;
  const names = [];
  for (let seat = 0; seat < n; seat++) {
    if (seat === round.me) { names.push('Вы'); continue; }
    const own = stored[seat];
    if (typeof own === 'string' && own) { names.push(own); continue; }
    names.push(k < pool.length ? pool[k] : `Игрок ${seat + 1}`);
    k++;
  }
  return names;
}

/** Подпись места за столом: «Вы» или имя из списка имён ботов. */
export function seatLabel(round, seat) {
  if (seat === round.me) return 'Вы';
  return seatNames(round)[seat] ?? `Игрок ${seat + 1}`;
}

/** Сколько нужных кубиков делит ответы: «0–1» и «2 и больше». */
export const MANY = 2;

/** У автора должно быть хотя бы MANY кубиков: иначе ответ «2 и больше» невозможен и вопрос ничему не учит. */
const askable = (round, b) => b.s !== round.me && Number.isInteger(round.dice?.[b.s]) && round.dice[b.s] >= MANY;

/** Годится ли раунд для упражнения: вы были за столом и у кого-то другого с хотя бы двумя кубиками есть ставка. */
export function canRead(round) {
  return !!round && Number.isInteger(round.me) && round.me >= 0
    && Array.isArray(round.bids) && round.bids.some((b) => askable(round, b));
}

/**
 * Шанс, что среди size кубиков есть хотя бы один нужной грани (до любых ставок).
 * Единицы-джокеры считаются, если wild и грань не 1.
 */
export function priorHas(size, face, wild) {
  const p = (face === 1 || !wild) ? 1 / 6 : 1 / 3;
  return 1 - Math.pow(1 - p, Math.max(0, size));
}

/**
 * Шанс, что среди size кубиков нужной грани не меньше MANY (до любых ставок): 1 − P(0) − P(1).
 * Для двух кубиков и выше это от 11 % до 73 % — ответ не очевиден, в отличие от «хотя бы один».
 */
export function priorMany(size, face, wild) {
  const n = Math.max(0, size);
  const p = (face === 1 || !wild) ? 1 / 6 : 1 / 3;
  const p0 = Math.pow(1 - p, n);
  const p1 = n * p * Math.pow(1 - p, Math.max(0, n - 1));
  return Math.max(0, 1 - p0 - p1);
}

/**
 * Выбор раунда: сначала ещё не показанные, затем любой подходящий.
 * @param {object[]} rounds раунды из хранилища
 * @param {Set<string>} seen id уже показанных раундов
 * @param {() => number} rnd источник случайных чисел [0,1)
 * @returns {object|null}
 */
export function pickReadRound(rounds, seen = new Set(), rnd = Math.random) {
  const ok = (Array.isArray(rounds) ? rounds : []).filter(canRead);
  if (!ok.length) return null;
  const fresh = ok.filter((r) => !seen.has(r.id));
  const pool = fresh.length ? fresh : ok;
  return pool[Math.min(pool.length - 1, Math.floor(rnd() * pool.length))];
}

/**
 * Задание по раунду: ваша рука, число кубиков, ставки по порядку и до MAX_QUESTIONS вопросов
 * «сколько нужных кубиков в руке автора: 0–1 или 2 и больше» (по чужим ставкам автора минимум с двумя кубиками;
 * повтор «автор + цифра» не спрашивается дважды).
 * @returns {object|null}
 */
export function buildReadTask(round, { rnd = Math.random, max = MAX_QUESTIONS } = {}) {
  if (!canRead(round)) return null;
  const bids = round.bids.map((b, i) => ({ n: i + 1, seat: b.s, q: b.q, f: b.f, isMe: b.s === round.me }));
  // повтор «автор + цифра» спрашивается один раз — по последней ставке: к ней повтор уже виден по торгам
  const lastOf = new Map(bids.map((b) => [`${b.seat}:${b.f}`, b.n]));
  let cand = bids.filter((b) => !b.isMe && askable(round, { s: b.seat }) && lastOf.get(`${b.seat}:${b.f}`) === b.n);
  // случайные max вопросов, порядок затем возвращается к порядку ставок
  const pool = cand.slice();
  const chosen = [];
  while (pool.length && chosen.length < Math.max(1, max)) {
    chosen.push(pool.splice(Math.min(pool.length - 1, Math.floor(rnd() * pool.length)), 1)[0]);
  }
  cand = chosen.sort((a, b) => a.n - b.n);
  return {
    id: round.id,
    wild: round.wild,
    me: round.me,
    hand: round.hands[round.me].slice(),
    dice: round.dice.slice(),
    bids,
    questions: cand.map((b) => {
      const size = round.dice[b.seat];
      return { n: b.n, seat: b.seat, q: b.q, f: b.f, size, prior: priorMany(size, b.f, round.wild) };
    }),
  };
}

/**
 * Строки ленты ставок: порядок торгов с подписью действия и пометкой тех ставок, о которых задан вопрос.
 * Подписи без родов («Первая ставка», «Повышение»): имена в списке мужские и женские.
 * @returns {{n:number, seat:number, q:number, f:number, isMe:boolean, asked:boolean, action:string}[]}
 */
export function feedRows(task) {
  if (!task || !Array.isArray(task.bids)) return [];
  const asked = new Set((task.questions || []).map((q) => q.n));
  return task.bids.map((b, i) => ({
    n: b.n, seat: b.seat, q: b.q, f: b.f, isMe: !!b.isMe, asked: asked.has(b.n),
    action: i === 0 ? 'Первая ставка' : 'Повышение',
  }));
}

/** Ставка выше ожидания хотя бы на столько кубиков считается заметно высокой (в симуляции там «2 и больше» ≈ 69 %). */
export const OVER_BY = 2;

/**
 * Признаки ставки номер n, видимые по торгам: повторил ли автор цифру, которую уже называл, и насколько ставка выше
 * ожидания (ваши подходящие кубики плюс шанс на чужих). Учитываются только ставки до n включительно.
 * @returns {{repeat:boolean, expected:number, excess:number, over:boolean}|null}
 */
export function bidSignals(round, n) {
  const i = Number.isInteger(n) ? n - 1 : -1;
  const b = round?.bids?.[i];
  if (!b || !Array.isArray(round.hands?.[round.me]) || !Array.isArray(round.dice)) return null;
  const repeat = round.bids.slice(0, i).some((x) => x.s === b.s && x.f === b.f);
  const p = (b.f === 1 || !round.wild) ? 1 / 6 : 1 / 3;
  const mine = round.hands[round.me].filter((d) => dieMatches(d, b.f, round.wild)).length;
  const others = round.dice.reduce((a, x) => a + x, 0) - round.hands[round.me].length;
  const expected = mine + others * p;
  const excess = b.q - expected;
  return { repeat, expected, excess, over: excess >= OVER_BY };
}

/**
 * Подсказка «Режима новичка» к вопросу «0–1 или 2 и больше»: одно главное число — шанс «2 и больше»
 * по числу кубиков игрока, и короткое пояснение, откуда оно. Влияние ставки словами, без процента.
 * @param {{f:number, size:number, prior:number}} q вопрос задания
 * @param {boolean} wild единицы — джокеры
 * @returns {string} HTML с одним выделенным числом
 */
export function priorHint(q, wild) {
  const jokers = !!wild && q.f !== 1;
  const one = `${jokers ? '1 из 3' : '1 из 6'}${jokers ? ' (цифра или единица-джокер)' : ''}`;
  const any = Math.round((Number.isFinite(q.prior) ? q.prior : 0) * 100);
  const lead = `Нужная цифра хотя бы на двух из ${q.size} кубиков игрока — около <b>${any} %</b>. На одном кубике она с шансом ${one}.`;
  return `${lead} Ставка — отдельная улика: торги могут и поднять, и опустить эту оценку.`;
}
/** Ответ на вопрос: 'few' — нужных кубиков в руке автора 0–1, 'many' — два и больше. */
export const ANSWERS = Object.freeze(['few', 'many']);

/**
 * Проверка ответов по рукам вскрытия.
 * @param {object} round тот же раунд, из которого собрано задание
 * @param {object} task результат buildReadTask
 * @param {Object<number,'few'|'many'>} answers номер ставки → ответ «0–1» или «2 и больше»
 * @returns {{items: object[], good: number, guessGood: number, manyCount: number, total: number}|null}
 *   null, если ответы неполные или неверные.
 *   item.ok — ответ совпал с рукой; item.guessOk — совпала бы догадка «по начальному шансу»
 *   ('2 и больше', если шанс такого числа кубиков не ниже половины);
 *   item.fact, item.notes — готовые фразы карточки ответа
 */
export function checkReadAnswers(round, task, answers) {
  if (!round || !task || task.id !== round.id || !answers || typeof answers !== 'object') return null;
  const items = [];
  for (const qn of task.questions) {
    const answer = answers[qn.n];
    if (!ANSWERS.includes(answer)) return null;
    const hand = round.hands[qn.seat] || [];
    const matches = hand.filter((d) => dieMatches(d, qn.f, round.wild)).length;
    const many = matches >= MANY;
    const guess = qn.prior >= 0.5 ? 'many' : 'few';
    const text = saidText({ q: qn.q, f: qn.f, matches, size: hand.length });
    items.push({
      n: qn.n, seat: qn.seat, q: qn.q, f: qn.f, answer, truth: many ? 'many' : 'few', many,
      ok: (answer === 'many') === many, guess, guessOk: (guess === 'many') === many,
      matches, size: hand.length, prior: qn.prior, text,
    });
  }
  const good = items.filter((i) => i.ok).length;
  const guessGood = items.filter((i) => i.guessOk).length;
  const manyCount = items.filter((i) => i.many).length;   // сколько раз правильным было «2 и больше»
  for (const it of items) {
    const sg = bidSignals(round, it.n);
    it.signals = [];
    if (sg?.repeat) it.signals.push('автор уже называл эту цифру раньше — после повтора «2 и больше» бывает заметно чаще');
    if (sg?.over) it.signals.push(`ставка выше ожидания примерно на ${Math.round(sg.excess)} — такие ставки чаще опираются на несколько кубиков в руке`);
    it.fact = it.matches === 0 ? 'В руке нет подходящих кубиков.'
      : `В руке ${it.matches} ${plural(it.matches, 'подходящий кубик', 'подходящих кубика', 'подходящих кубиков')} из ${it.size}.`;
    it.notes = [];
    if (!it.ok) it.notes.push(`По числу кубиков шанс «2 и больше» был около ${Math.round(it.prior * 100)} %.`);
    if (it.signals.length) it.notes.push(`Что было видно по торгам: ${it.signals.join('; ')}.`);
    if (it.matches === 0) it.notes.push('Это ещё не блеф: ставка могла опираться на кубики других игроков.');
  }
  return { items, good, guessGood, manyCount, total: items.length };
}

/** Минимум ответов за сеанс, после которого серия сравнивается с догадкой по числу кубиков у автора. */
export const MIN_SERIES = 10;

/**
 * Серия ответов за сеанс (в хранилище не пишется).
 * @param {{n:number, good:number, guess:number, many:number}|null} series предыдущая серия
 * @param {{good:number, guessGood:number, manyCount:number, total:number}} res результат checkReadAnswers
 */
export function addSeries(series, res) {
  const s = series && Number.isInteger(series.n) ? series : { n: 0, good: 0, guess: 0, many: 0 };
  const many = Number.isInteger(s.many) ? s.many : 0;
  if (!res || !Number.isInteger(res.total) || res.total < 1) return { ...s, many };
  return { n: s.n + res.total, good: s.good + res.good, guess: s.guess + res.guessGood, many: many + (Number.isInteger(res.manyCount) ? res.manyCount : 0) };
}

/** Разница в ответах, меньше которой серия не считается лучше или хуже догадки (как в «Читай стол»). */
export const SURE_GAP = 3;

/**
 * Итог серии за сеанс для плиток и вывода: сколько верных ответов у вас, у простого счёта кубиков и у одного и того же
 * ответа на все вопросы (лучшего из «0–1» и «2 и больше»). Обогнать нужно лучшую из двух простых догадок.
 * @param {{n:number, good:number, guess:number, many?:number}|null} series
 * @returns {{n:number, good:number, guess:number, same:number, best:number, verdict:string}|null} null, если ответов ещё нет
 */
export function seriesSummary(series, { min = MIN_SERIES } = {}) {
  if (!series || !Number.isInteger(series.n) || series.n < 1) return null;
  const many = Number.isInteger(series.many) ? series.many : 0;
  const same = Math.max(many, series.n - many);   // верных при одном и том же ответе на все вопросы
  const best = Math.max(series.guess, same);
  const gain = series.good - best;
  let verdict;
  if (series.n < min) verdict = `Пока мало данных: выводы после ${min} ответов (сейчас ${series.n}).`;
  else if (gain >= SURE_GAP) verdict = `Вы читаете ставки лучше, чем один ответ на всё и счёт кубиков: на ${gain} ${plural(gain, 'ответ', 'ответа', 'ответов')} больше.`;
  else if (gain <= -SURE_GAP) verdict = 'Пока простые правила точнее: один ответ на всё или счёт кубиков. Следите, повторял ли игрок цифру и сколько у него кубиков.';
  else verdict = 'Разница с лучшей простой догадкой мала — сыграйте ещё раунды.';
  return { n: series.n, good: series.good, guess: series.guess, same, best, verdict };
}

/**
 * Копия счётчиков по темам с учтённым результатом (n — ответов, good — верных). Тема по умолчанию — «чтение рук по ставкам»
 * (упражнение «Читай вскрытие»); догадки в партии пишутся в тему «read» (guess.js).
 * @param {object} byTag текущие счётчики (мусор заменяется пустым объектом)
 * @param {{good: number, total: number}} res результат checkReadAnswers
 * @param {string} tag ключ темы
 */
export function addReadResult(byTag, res, tag = HAND_TAG) {
  const src = byTag && typeof byTag === 'object' && !Array.isArray(byTag) ? byTag : {};
  const total = Number.isInteger(res?.total) && res.total > 0 ? res.total : 0;
  const good = Number.isInteger(res?.good) ? Math.max(0, Math.min(res.good, total)) : 0;
  if (!total) return { ...src };
  const cur = src[tag];
  const old = cur && Number.isInteger(cur.n) && Number.isInteger(cur.good) ? cur : { n: 0, good: 0 };
  return { ...src, [tag]: { n: old.n + total, good: old.good + good } };
}
