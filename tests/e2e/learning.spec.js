// tests/e2e/learning.spec.js
// Дымовые сценарии учебных вкладок: Калькулятор, Тренажёр, Упражнения.
// Страхуют переделку вёрстки: после неё вкладки должны делать то же самое.
import { readFileSync } from 'node:fs';
import { test, expect } from './fixtures.js';
import { openTab, openStatsTab, openAvatarPicker } from './helpers.js';

async function open(page, tab) {
  await openTab(page, tab);
}

/** Ползунок уверенности в «Читай вскрытие»: задаёт значение так, как это делает пользователь (событие input). */
/** Ответ на вопрос о ставке n в «Читай вскрытие»: 'yes' или 'no'. */
const answer = (page, n, v) => page.locator(`#dCAsk .read-yn-btn[data-n="${n}"][data-v="${v}"]`).click();

test.describe('Учебные вкладки', () => {
  let errors;

  test.beforeEach(async ({ page }) => {
    errors = [];
    page.on('pageerror', (e) => errors.push(String(e)));
    page.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()); });
    await page.goto('/');
    await page.evaluate(() => localStorage.clear());
    await page.reload();
  });

  test('«Упражнения»: «Оценка в уме» и «Правило единиц» — ситуация и задание в общем каркасе, задание стоит над полями ответа', async ({ page }) => {
    await open(page, 'drill');
    for (const [panel, scene, task, field] of [['A', '#dAq', '#dPanelA .exercise-task', '#dA1'], ['B', '#dBq', '#dBTask', '#dB1']]) {
      if (panel === 'B') await page.click('.drill-tab[data-drill="B"]');
      await expect(page.locator(scene)).toHaveClass(/exercise-scene/);
      await expect(page.locator(task)).toBeVisible();
      await expect(page.locator(task)).not.toBeEmpty();
      const [t, f, s] = await Promise.all([page.locator(task).boundingBox(), page.locator(field).boundingBox(), page.locator(scene).boundingBox()]);
      expect(s.y + s.height).toBeLessThanOrEqual(t.y + 1);        // сначала ситуация, потом задание
      expect(t.y + t.height).toBeLessThanOrEqual(f.y + 1);        // задание выше поля ответа
    }
    await expect(page.locator('#dBTask')).toContainText('минимальное');
    await expect(page.locator('#dBq')).not.toContainText('минимальное');   // в ситуации только данные
  });

  test('«Упражнения»: первая задача с раскрытой памяткой, затем подставленное первое число, затем самостоятельно', async ({ page }) => {
    await open(page, 'drill');
    const hint = page.locator('#dPanelA .hint-more');
    const note = page.locator('#dAScaffold');
    // ступень 1: пример — памятка раскрыта, поле пустое
    await expect(hint).toHaveJSProperty('open', true);
    await expect(note).toContainText('разберите пример');
    await expect(page.locator('#dA1')).toHaveValue('');
    await page.fill('#dA1', '5');
    await page.fill('#dA2', '5');
    await page.click('#dACheck');
    await page.click('#dNew');
    // ступени 2 и 3: первое число подставлено и его можно исправить
    for (let i = 0; i < 2; i++) {
      await expect(note).toContainText('Первое число уже подставлено');
      await expect(page.locator('#dA1')).toHaveValue(/^\d+\.\d$/);
      await page.fill('#dA1', '5');
      await page.fill('#dA2', '5');
      await page.click('#dACheck');
      await page.click('#dNew');
    }
    // ступень 4: самостоятельно — пояснения и подстановки нет
    await expect(note).toBeHidden();
    await expect(page.locator('#dA1')).toHaveValue('');
    // «Правило единиц»: памятка раскрыта только в первой задаче
    await page.click('.drill-tab[data-drill="B"]');
    await expect(page.locator('#dPanelB .hint-more')).toHaveJSProperty('open', true);
    await expect(page.locator('#dBScaffold')).toContainText('Первая задача');
    await page.fill('#dB1', '3');
    await page.click('#dBCheck');
    await page.click('#dNew');
    await expect(page.locator('#dBScaffold')).toBeHidden();
  });

  test('«Упражнения»: таймер есть у A и B, у «Читай вскрытие» его нет, время не мешает проверке', async ({ page }) => {
    await open(page, 'drill');
    await page.check('#dTimerOn');
    await expect(page.locator('#dTimerOut')).toBeVisible();
    await page.fill('#dA1', '5');
    await page.fill('#dA2', '5');
    await page.click('#dACheck');
    await expect(page.locator('#dAfb')).not.toBeEmpty();
    await expect(page.locator('#dAfb')).not.toContainText(/врем/i);
    await page.click('.drill-tab[data-drill="B"]');
    await expect(page.locator('#dTimer')).toBeVisible();
    await page.click('.drill-tab[data-drill="C"]');
    await expect(page.locator('#dTimer')).toBeHidden();
    await page.click('.drill-tab[data-drill="A"]');
    await expect(page.locator('#dTimer')).toBeVisible();
  });

  test('«Упражнения»: «Читай стол» — серия из 20 вопросов, оценка только при вскрытии стола, чужих рук на экране нет', async ({ page }) => {
    await open(page, 'drill');
    await page.click('.drill-tab[data-drill="E"]');
    await expect(page.locator('#dPanelE')).toBeVisible();
    await expect(page.locator('#dDock')).toBeHidden();
    await expect(page.locator('#dTimer')).toBeHidden();
    await expect(page.locator('#dEGo')).toBeVisible();
    {   // старт: заголовок, три факта о серии, кнопка на всю ширину блока
      await expect(page.locator('#dEStart .quiz-start-title')).toHaveText('Читай стол');
      await expect(page.locator('#dEStart .quiz-fact')).toHaveText(['5 столов', '4 вопроса на стол', '20 вопросов']);
      const sb = await page.locator('#dEStart').boundingBox();
      const gb = await page.locator('#dEGo').boundingBox();
      expect(gb.width).toBeGreaterThan(sb.width - 4);
    }
    await page.click('#dEGo');
    await expect(page.locator('#dEProgress')).toHaveText('Стол 1 из 5 · вопрос 1 из 4');
    await expect(page.locator('#dEProgress')).toHaveClass(/exercise-progress-label/);
    {   // этап стоит над сценой, как в «Шансе ставки»
      const [pr, sc] = await Promise.all([page.locator('#dEProgress').boundingBox(), page.locator('#dEScene').boundingBox()]);
      expect(pr.y + pr.height).toBeLessThanOrEqual(sc.y + 1);
    }
    let seenPoints = 0;   // счёт на экране вопросов меняется только после вскрытия стола
    for (let i = 0; i < 20; i++) {
      await expect(page.locator('#dEAsk .quiz-q')).toBeVisible();
      if (i === 0) expect((await page.locator('#dEScene .quiz-call').boundingBox()).height).toBeGreaterThanOrEqual(44);   // строка «Не верю» не мельче строк ставок
      await expect(page.locator('#dEBar')).toHaveAttribute('value', String(i));
      if (i === 0) await expect(page.locator('#dEScene .quiz-hand-row')).toHaveCount(0);
      // кубики в вопросе и вариантах нарисованы, а не набраны мелкими символами
      expect(await page.locator('#dEAsk .die').count()).toBeGreaterThan(0);
      await expect(page.locator('#dEAsk')).not.toContainText(/[⚀-⚅]/);
      await expect(page.locator('#dEAsk')).not.toContainText(/автор|проверили|Она верна/i);
      if ((await page.locator('#dEAsk .quiz-q').innerText()).startsWith('Кто держит')) {   // вопрос и подсказка отдельными блоками
        await expect(page.locator('#dEAsk .quiz-q')).not.toContainText('Своя цифра');
        await expect(page.locator('#dEAsk .quiz-hint')).toContainText('Своя цифра — из последней ставки игрока.');
      }
      if ((await page.locator('#dEAsk .quiz-q').innerText()).startsWith('Верна ли')) {
        await expect(page.locator('#dEAsk .quiz-q')).toHaveText(/\?$/);   // знак вопроса после кубика, без точки перед ним
      }
      // подсказка о джокерах: значок ⓘ и оранжевый кубик, в строке «Ваши кубики» справа
      await expect(page.locator('#dEScene .quiz-mine .quiz-hint')).toContainText(/джокеры|Палифико/);
      {   // оранжевый кубик — только в раундах с джокерами; в Палифико единицы обычные и кубика нет
        const jokers = /джокеры/.test(await page.locator('#dEScene .quiz-mine .quiz-hint').innerText());
        await expect(page.locator('#dEScene .quiz-mine .quiz-hint .die.wild')).toHaveCount(jokers ? 1 : 0);
      }
      await expect(page.locator('#dEScene .quiz-mine .quiz-hint-i')).toHaveText('ⓘ');
      await expect(page.locator('#dEScene')).not.toContainText('считаются за любую цифру');
      const opt = page.locator('#dEAsk .quiz-opt').first();
      if (await page.locator('#dEAsk .quiz-opts-two').count()) {   // «Верна» и «Не верна» стоят в одной строке
        const tops = await page.locator('#dEAsk .quiz-opts-two .quiz-opt').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
        expect(tops).toHaveLength(2);
        expect(tops[0]).toBe(tops[1]);
      }
      const isNumber = !(await opt.count());
      if (!isNumber) await opt.click();
      else {
        await page.click('#dEAsk .quiz-plus');
        await page.click('#dEAsk .quiz-send');
        await expect(page.locator('#dEAsk .quiz-send')).toBeHidden();   // «Ответить» уступает место кнопке «Дальше»
      }
      // до вскрытия стола ни вердикта, ни чисел, ни роста счёта: они подсказывали бы следующие вопросы
      // одна кнопка вместо сообщения и «Дальше»; на четвёртом вопросе стола она открывает руки
      await expect(page.locator('#dENext')).toHaveText(i % 4 === 3 ? 'Ответ принят. Открываем руки' : 'Ответ принят. Идём дальше');
      await expect(page.locator('#dEFb')).toBeEmpty();
      await expect(page.locator('#dENext')).not.toContainText(/Верно|Мимо|Почти|Точно|undefined|NaN/);
      const nxt = await page.locator('#dENext').boundingBox();
      // все кнопки викторины одной высоты, различается только ширина
      const ref = await page.locator(isNumber ? '#dEAsk .quiz-plus' : '#dEAsk .quiz-opt').first().boundingBox();
      expect(Math.round(nxt.height)).toBe(Math.round(ref.height));
      expect(Math.round(nxt.height)).toBeGreaterThanOrEqual(52);
      const plb = await page.locator('#dEPlay').boundingBox();
      expect(nxt.width).toBeGreaterThan(plb.width - 40);   // кнопка на всю ширину блока, как «Следующий стол»
      await expect(page.locator('#dEPlay')).not.toContainText(/Оценка будет/);
      await expect(page.locator('#dEPlay .quiz-verdict')).toHaveCount(0);
      await expect(page.locator('#dEPoints')).toHaveText(new RegExp(`Баллы: ${seenPoints}$`));
      await page.click('#dENext');
      if (i % 4 === 3) {   // стол закончился: руки открыты, ответы перечислены
        await expect(page.locator('#dEReveal .quiz-hand-row').first()).toBeVisible();
        await expect(page.locator('#dEReveal .quiz-recap li')).toHaveCount(4);
        await expect(page.locator('#dEReveal')).not.toContainText(/[⚀-⚅]/);
        await expect(page.locator('#dEReveal .quiz-recap .quiz-verdict')).toHaveCount(4);
        await expect(page.locator('#dEReveal .quiz-recap .quiz-mark')).toHaveCount(4);
        await expect(page.locator('#dEReveal .quiz-recap .quiz-said')).toHaveCount(4);   // что вы ответили, у каждого вопроса
        await expect(page.locator('#dEReveal .quiz-recap .quiz-said').first()).toContainText(/^Вы (ответили|выбрали|сказали): /);
        await expect(page.locator('#dEReveal .quiz-recap .quiz-verdict').first()).toContainText(/баллы: \d из [12]$/);   // баллы «N из максимума»
        await expect(page.locator('#dEReveal .quiz-legend summary')).toContainText('Как считаются баллы');
        await expect(page.locator('#dEReveal .quiz-legend p')).toBeHidden();   // строка про баллы свёрнута, с кнопкой не сливается
        await page.click('#dEReveal .quiz-legend summary');
        await expect(page.locator('#dEReveal .quiz-legend p')).toContainText('2 балла, если назвали точно');
        await page.click('#dEReveal .quiz-legend summary');
        await expect(page.locator('#dEReveal .quiz-table-no')).toHaveText(`Стол ${(i - 3) / 4 + 1}`);
        await expect(page.locator('#dEReveal .quiz-table-score')).toHaveText(/^Верно \d из 4 · баллы: \d+ из \d+$/);
        await expect(page.locator('#dEReveal')).not.toContainText(/Последняя ставка \d|ставка не верна|ставка верна\./);   // факт один раз, у своего вопроса
        // у каждого ответа цветная полоса слева, итог стола справа, кнопка «Следующий стол» на всю ширину блока
        await expect(page.locator('#dEReveal .quiz-ans')).toHaveCount(4);
        const box = await page.locator('#dEReveal').boundingBox();
        const nb = await page.locator('#dERevealNext').boundingBox();
        expect(nb.width).toBeGreaterThan(box.width - 4);
        expect(nb.height).toBeGreaterThanOrEqual(48);
        await expect(page.locator('#dEReveal')).not.toContainText(/автор/i);
        if (i === 3) {   // длинное имя не сдвигает кубики: они остаются в одной колонке, страница не шире экрана
          await page.evaluate(() => {
            document.querySelector('#dEReveal .quiz-hand-who').textContent = 'Очень-Длинное-Имя-Соперника-Из-Сорока-Знаков-Подряд';
          });
          const lefts = await page.locator('#dEReveal .quiz-hand-dice').evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
          expect(new Set(lefts).size).toBe(1);
          expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
        }
        seenPoints = Number((await page.locator('#dEPoints').textContent()).replace(/\D/g, ''));
        await page.click('#dERevealNext');
      }
    }
    await expect(page.locator('#dEEnd')).toBeVisible();
    await expect(page.locator('#dEEndText')).toContainText(/Верно: \d+ из 20/);
    await expect(page.locator('#dEEndText')).toHaveClass(/exercise-summary-main/);   // итог: главный результат, затем разделы
    await expect(page.locator('#dEEnd .exercise-title')).toHaveText(['Разбор по темам', 'Что тренировать дальше']);
    await expect(page.locator('#dEEndPoints')).toContainText('Баллов:');
    await expect(page.locator('#dEEndPoints')).not.toContainText('постоянн');
    await expect(page.locator('#dEKinds .quiz-kind').first()).toBeVisible();
    await expect(page.locator('#dEEnd')).not.toContainText(/undefined|NaN/);
    // серия записана: в профиле есть последняя серия и счётчики по видам вопросов, а после перезагрузки она видна на старте
    const profile = await page.evaluate(() => JSON.parse(localStorage.getItem('perudo.userProfile') || '{}'));
    expect(profile.quizLast.total).toBe(20);
    expect(profile.quizPrev).toBeUndefined();   // первая серия: сравнивать пока не с чем
    expect(Object.keys(profile.byTag).some((k) => k.startsWith('quiz'))).toBe(true);
    await page.reload();
    await open(page, 'drill');
    await page.click('.drill-tab[data-drill="E"]');
    await expect(page.locator('#dELast')).toContainText('Последняя серия: верно');
    await expect(page.locator('#dELast')).not.toContainText('постоянн');
    await page.click('#dEGo');   // новая серия начинается с первого стола
    await expect(page.locator('#dEProgress')).toHaveText('Стол 1 из 5 · вопрос 1 из 4');
    // вторая серия: прошлая становится «предыдущей», и старт показывает обе
    for (let i = 0; i < 20; i++) {
      const opt = page.locator('#dEAsk .quiz-opt').first();
      if (await opt.count()) await opt.click();
      else await page.click('#dEAsk .quiz-send');
      await page.click('#dENext');
      if (i % 4 === 3) await page.click('#dERevealNext');
    }
    await expect(page.locator('#dEEnd')).toBeVisible();
    const after = await page.evaluate(() => JSON.parse(localStorage.getItem('perudo.userProfile') || '{}'));
    expect(after.quizPrev.total).toBe(20);
    await page.reload();
    await open(page, 'drill');
    await page.click('.drill-tab[data-drill="E"]');
    await expect(page.locator('#dELast')).toContainText('до этого');
  });

  test('«Упражнения»: «Читай стол» — незаконченная серия переживает обновление страницы, продолжить или начать новую (с подтверждением)', async ({ page }) => {
    const openQuiz = async () => {
      await open(page, 'drill');
      await page.click('.drill-tab[data-drill="E"]');
    };
    const answerOne = async () => {
      const opt = page.locator('#dEAsk .quiz-opt').first();
      if (await opt.count()) await opt.click();
      else await page.click('#dEAsk .quiz-send');
    };
    await openQuiz();
    await expect(page.locator('#dEResume')).toBeHidden();   // сохранённой серии нет
    await page.click('#dEGo');
    for (let i = 0; i < 13; i++) {
      await answerOne();
      await page.click('#dENext');
      if (i % 4 === 3) await page.click('#dERevealNext');
    }
    await page.reload();
    await openQuiz();
    await expect(page.locator('#dEResumeText')).toHaveText('Незаконченная серия: 13 из 20 · стол 4 из 5');
    await expect(page.locator('#dEGo')).toBeHidden();
    {   // кнопки карточки на всю ширину блока
      const sb = await page.locator('#dEStart').boundingBox();
      for (const id of ['#dEResumeGo', '#dEResumeNew']) expect((await page.locator(id).boundingBox()).width).toBeGreaterThan(sb.width - 40);
    }
    await page.click('#dEResumeGo');
    await expect(page.locator('#dEProgress')).toHaveText('Стол 4 из 5 · вопрос 2 из 4');
    for (let i = 0; i < 3; i++) {   // дойти до конца стола и уйти, не открыв руки
      await answerOne();
      if (i < 2) await page.click('#dENext');
    }
    await expect(page.locator('#dENext')).toBeVisible();
    await page.reload();
    await openQuiz();
    await expect(page.locator('#dEResumeText')).toHaveText('Незаконченная серия: 16 из 20 · стол 4 из 5');
    await page.click('#dEResumeGo');
    await expect(page.locator('#dEReveal')).toBeVisible();   // вскрытие, которое ещё не видели, показывается первым
    await expect(page.locator('.quiz-table-no')).toHaveText('Стол 4');
    await page.reload();
    await openQuiz();   // вскрытие уже видели: продолжение с пятого стола
    await expect(page.locator('#dEResumeText')).toHaveText('Незаконченная серия: 16 из 20 · стол 5 из 5');
    await page.click('#dEResumeGo');
    await expect(page.locator('#dEProgress')).toHaveText('Стол 5 из 5 · вопрос 1 из 4');
    await page.reload();
    await openQuiz();
    await page.click('#dEResumeNew');   // первое нажатие только просит подтверждение
    await expect(page.locator('#dEResumeNew')).toContainText('Точно начать новую? Прогресс 16 из 20 пропадёт');
    await expect(page.locator('#dEResume')).toBeVisible();
    await page.click('#dEResumeNew');
    await expect(page.locator('#dEProgress')).toHaveText('Стол 1 из 5 · вопрос 1 из 4');
    await page.reload();
    await openQuiz();
    await expect(page.locator('#dEResume')).toBeHidden();   // у новой серии ответов ещё нет
    await expect(page.locator('#dEGo')).toBeVisible();
  });

  test('«Упражнения»: «Шанс ставки» — десять ситуаций, итог только в конце, шанс можно сменить', async ({ page }) => {
    await open(page, 'drill');
    await expect(page.locator('.drill-tab[data-drill="D"]')).toHaveText('Шанс ставки');   // не «Серия»: серия — ещё и за сеанс, и из пяти столов
    await page.click('.drill-tab[data-drill="D"]');
    await expect(page.locator('#dPanelD')).toBeVisible();
    await expect(page.locator('#dDock')).toBeHidden();
    await expect(page.locator('#dDq')).toContainText('шансом 30 %');
    await expect(page.locator('#dDProgress .exercise-progress-label')).toHaveText('Ситуация 1 из 10.');
    {   // общий прогресс: этап стоит над ситуацией, как и в «Читай стол»
      const [pr, sc] = await Promise.all([page.locator('#dDProgress').boundingBox(), page.locator('#dDq').boundingBox()]);
      expect(pr.y + pr.height).toBeLessThanOrEqual(sc.y + 1);
      await expect(page.locator('#dDProgress')).toHaveClass(/exercise-progress/);
    }
    await expect(page.locator('#dDProgress .series-dot')).toHaveCount(10);
    await expect(page.locator('#dDProgress .series-dot.is-cur')).toHaveCount(1);
    for (let i = 0; i < 9; i++) {
      await page.click(i % 2 ? '#dDBelieve' : '#dDDudo');
      await expect(page.locator('#dDfb')).toContainText('Один исход не оценивает решение');
      await expect(page.locator('#dDfb .series-ans')).toHaveCount(1);                  // карточка ответа с цветом и значком
      await expect(page.locator('#dDProgress .series-dot.is-ok, #dDProgress .series-dot.is-miss')).toHaveCount(i + 1);
      await expect(page.locator('#dDfb .exercise-summary')).toHaveCount(0);        // итога до конца серии нет
    }
    await expect(page.locator('#dDProgress .exercise-progress-label')).toHaveText('Ситуация 10 из 10.');
    await page.click('#dDDudo');
    await expect(page.locator('#dDProgress .exercise-progress-label')).toHaveText('Все ситуации пройдены: 10 из 10.');
    await expect(page.locator('#dDfb .exercise-summary')).toContainText('Совпало с исходом');
    await expect(page.locator('#dDBelieve')).toBeHidden();      // после десятой решать нечего
    await expect(page.locator('#dDDudo')).toBeHidden();
    await expect(page.locator('#dDNew')).toHaveText('Ещё одна серия');
    await expect(page.locator('#dDfb .exercise-summary-main')).toContainText('Совпало с исходом');
    const text = await page.locator('#dDfb').textContent();
    expect(text).not.toMatch(/undefined|NaN|обманщик|врёт/i);
    // смена шанса начинает новую серию
    await page.click('.series-chance[data-chance="0.7"]');
    await expect(page.locator('#dDq')).toContainText('шансом 70 %');
    await expect(page.locator('#dDProgress .exercise-progress-label')).toHaveText('Ситуация 1 из 10.');
    await expect(page.locator('#dDfb')).toBeEmpty();
    await expect(page.locator('#dDNew')).toHaveText('Новая серия');
    await expect(page.locator('#dDBelieve')).toBeEnabled();
    // возврат к другому упражнению возвращает нижний блок
    await page.click('.drill-tab[data-drill="A"]');
    await expect(page.locator('#dDock')).toBeVisible();
    expect(errors).toEqual([]);
  });

  test('«Упражнения»: у игрока с историей подсказок нет, памятка свёрнута', async ({ page }) => {
    await page.evaluate(() => localStorage.setItem('perudo.userProfile', JSON.stringify({
      n: 0, good: 0, totalGames: 0, totalWins: 0, byMode: {}, drill: { A: { n: 9, good: 5 }, B: { n: 4, good: 2 } },
    })));
    await page.reload();
    await open(page, 'drill');
    await expect(page.locator('#dPanelA .hint-more')).toHaveJSProperty('open', false);
    await expect(page.locator('#dAScaffold')).toBeHidden();
    await expect(page.locator('#dA1')).toHaveValue('');
    await page.click('.drill-tab[data-drill="B"]');
    await expect(page.locator('#dPanelB .hint-more')).toHaveJSProperty('open', false);
    await expect(page.locator('#dBScaffold')).toBeHidden();
  });

  test('«?» в каждом разделе ведёт на свою страницу руководства и открывается в новой вкладке', async ({ page }) => {
    const pages = {
      calc: 'calculator.html', train: 'trainer.html', drill: 'drill.html', game: 'game.html',
      duel: 'duel-sim.html', sim: 'duel-sim.html', stats: 'stats.html',
    };
    for (const [tab, file] of Object.entries(pages)) {
      await open(page, tab);
      // Широкий экран: «?» в шапке приложения. Телефон: «?» в шапке учебного раздела, а в партии (в HUD нет места) в меню ☰
      const menuBtn = page.locator('.hud-menu:visible');
      const inMenu = tab === 'game' && (await menuBtn.count()) > 0;
      if (inMenu) await menuBtn.click();
      const link = inMenu ? page.locator('#helpLinkMenu') : page.locator('.help-link:visible');
      await expect(link).toHaveCount(1);
      await expect(link).toBeVisible();
      await expect(link).toHaveAttribute('href', `docs/guide/${file}`);
      await expect(link).toHaveAttribute('target', '_blank');
      if (!inMenu) await expect(link).toHaveAttribute('aria-label', /^Справка по разделу «/);
      const box = await link.boundingBox();
      expect(box.width, `${tab}: ширина`).toBeGreaterThanOrEqual(44);
      expect(box.height, `${tab}: высота`).toBeGreaterThanOrEqual(44);
      if (inMenu) await page.keyboard.press('Escape');
    }
  });

  test.afterEach(() => {
    expect(errors, 'на странице нет ошибок JavaScript и сетевых ошибок').toEqual([]);
  });

  test.describe('Калькулятор', () => {
    test('показывает шанс и вердикт для ставки по умолчанию', async ({ page }) => {
      await open(page, 'calc');
      const res = page.locator('#cRes');
      await expect(res).toContainText('44.1%');           // рука 1,3,5,5,6; 15 кубиков; ставка 7×5
      await expect(res).toContainText('НЕ ВЕРЮ');
    });

    test('под процентом две строки: шанс ставки и шанс проверки «Не верю!», вместе 100 %', async ({ page }) => {
      await open(page, 'calc');
      const lines = page.locator('#cRes .calc-explain span');
      await expect(lines).toHaveCount(2);
      await expect(lines.nth(0)).toHaveText('Ставка верна с шансом 44.1%.');          // рука 1,3,5,5,6; ставка 7×5
      await expect(lines.nth(1)).toHaveText('«Не верю!» сработает с шансом 55.9%.');
      // сумма остаётся 100 % при любой ставке; слов о блефе нет
      for (const q of ['1', '3', '12', '15']) {
        await page.fill('#cQ', q);
        const [a, b] = (await lines.allTextContents()).map((t) => Number(t.match(/(\d+(?:\.\d)?)%/)[1]));
        expect(Math.abs(a + b - 100)).toBeLessThan(0.11);
      }
      expect(await page.locator('#cRes').textContent()).not.toMatch(/блеф|обман|undefined|NaN/i);
    });

    test('вердикт меняется вместе со ставкой', async ({ page }) => {
      await open(page, 'calc');
      await page.fill('#cQ', '3');
      await expect(page.locator('#cRes')).toContainText('ВЕРЮ / можно');
      await page.fill('#cQ', '12');
      await expect(page.locator('#cRes')).toContainText('НЕ ВЕРЮ');
    });

    test('степпер и выбор цифры меняют ставку и результат', async ({ page }) => {
      await open(page, 'calc');
      const res = page.locator('#cRes');
      await expect(page.locator('#cPick .face-btn[aria-checked="true"]')).toHaveAttribute('aria-label', 'Цифра 5');
      await page.click('#cMinus');
      await expect(page.locator('#cQ')).toHaveValue('6');
      await page.click('#cPlus');
      await page.click('#cPlus');
      await expect(page.locator('#cQ')).toHaveValue('8');
      await page.click('#cMinus');
      await page.click('#cPick .face-btn[aria-label="Цифра 2"]');
      await expect(page.locator('#cF')).toHaveValue('2');
      await expect(page.locator('#cPick .face-btn[aria-checked="true"]')).toHaveAttribute('aria-label', 'Цифра 2');
      await expect(res).toContainText('НЕ ВЕРЮ');
      await page.fill('#cQ', '1');
      await page.click('#cMinus');
      await expect(page.locator('#cQ')).toHaveValue('1');   // ниже единицы не уходит
    });

    test('ставка и результат видны одновременно, страница не прокручивается вбок', async ({ page }) => {
      await open(page, 'calc');
      const vh = page.viewportSize().height;
      for (const sel of ['#cQ', '#cPick', '#cRes']) {
        const b = await page.locator(sel).boundingBox();
        expect(b.y + b.height, `${sel} в пределах экрана`).toBeLessThanOrEqual(vh + 1);
      }
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('«Чтение чужих ставок» лежит в панели ставки: на широком экране раскрыто, на телефоне свёрнуто и открывается', async ({ page }) => {
      await open(page, 'calc');
      const box = page.locator('#cReadBox');
      expect(await box.evaluate((el) => el.closest('#cDock') !== null)).toBe(true);
      const wide = page.viewportSize().width >= 720;
      expect(await box.evaluate((el) => el.open)).toBe(wide);
      await box.locator('summary').click();
      if (wide) await box.locator('summary').click();      // на широком раскрыто с начала: закрыли, открываем снова
      await expect(page.locator('#cK')).toBeVisible();
      const before = await page.locator('#cRead').innerText();
      await page.locator('#cK').fill('6');
      await expect(page.locator('#cRead')).not.toHaveText(before);
    });

    test('поле чтения ставок: подпись про размер рук, пример «10» и связь подсказки с полем', async ({ page }) => {
      await open(page, 'calc');
      const box = page.locator('#cReadBox');
      if (!(await box.evaluate((el) => el.open))) await box.locator('summary').click();
      await expect(page.locator('#cReadBox label.field').first()).toContainText('Всего кубиков у игроков, называвших эту цифру');
      const hint = page.locator('#cKHint');
      await expect(hint).toBeVisible();
      await expect(hint).toContainText('введите 10');
      await expect(hint).toContainText('Угадывать совпадения не нужно');
      await expect(page.locator('#cK')).toHaveAttribute('aria-describedby', 'cKHint');
      // пока поле пустое, под ним короткая просьба ввести число (подробности — в подсказке к полю)
      await expect(page.locator('#cRead')).toContainText('введите число в поле выше');
    });

    test('рука собирается кнопками «+», «Убрать последний» и «Очистить»', async ({ page }) => {
      await open(page, 'calc');
      const dice = page.locator('#cHand .die');
      await page.click('#cClr');
      await expect(dice).toHaveCount(0);
      await page.locator('#cPad button', { hasText: '+5' }).click();
      await page.locator('#cPad button', { hasText: '+2' }).click();
      await expect(dice).toHaveCount(2);
      await page.click('#cUndo');
      await expect(dice).toHaveCount(1);
      await page.click('#cRnd');
      await expect(dice).toHaveCount(5);
    });

    test('таблица лучших ставок содержит строку на каждую цифру', async ({ page }) => {
      await open(page, 'calc');
      await expect(page.locator('#cTbl tr')).toHaveCount(7);   // заголовок и шесть цифр
    });
  });

  test.describe('Тренажёр', () => {
    test('ответ «Не верю!» даёт разбор, «Новая ситуация» его убирает', async ({ page }) => {
      await open(page, 'train');
      await expect(page.locator('#tHand .die')).not.toHaveCount(0);
      await expect(page.locator('#tFb')).toBeEmpty();

      await page.click('#tDudo');
      await expect(page.locator('#tFb')).toContainText('решение');
      await expect(page.locator('#tFb')).toContainText('Шанс');

      await page.click('#tNext');
      await expect(page.locator('#tFb')).toBeEmpty();
    });

    test('необязательный таймер: по умолчанию выключен, включается и запоминается, статистику не меняет', async ({ page }) => {
      await open(page, 'train');
      await expect(page.locator('#tTimerOn')).not.toBeChecked();
      await expect(page.locator('#tTimerOut')).toBeHidden();
      await page.check('#tTimerOn');
      await expect(page.locator('#tTimerOut')).toBeVisible();
      await expect(page.locator('#tTimerOut')).toHaveText(/^\d+:\d\d$/);
      await expect.poll(() => page.locator('#tTimerOut').textContent(), { timeout: 4000 }).not.toBe('0:00');
      await page.click('#tDudo');
      const stopped = await page.locator('#tTimerOut').textContent();
      await page.waitForTimeout(1300);
      expect(await page.locator('#tTimerOut').textContent()).toBe(stopped);   // после ответа время стоит
      await expect(page.locator('#tFb')).not.toContainText(/врем/i);          // на разбор время не влияет
      await page.click('#tNext');
      await expect(page.locator('#tTimerOut')).toHaveText('0:00');             // новая ситуация — отсчёт заново
      await page.reload();
      await open(page, 'train');
      await expect(page.locator('#tTimerOn')).toBeChecked();
      await page.uncheck('#tTimerOn');
      await expect(page.locator('#tTimerOut')).toBeHidden();
    });

    test('после ответа разбор и «Новая ситуация» видны без прокрутки', async ({ page }) => {
      await open(page, 'train');
      await page.click('#tDudo');
      const vh = page.viewportSize().height;
      for (const sel of ['#tFb', '#tNext']) {
        const b = await page.locator(sel).boundingBox();
        expect(b.y, `${sel} не выше экрана`).toBeGreaterThanOrEqual(0);
        expect(b.y + b.height, `${sel} в пределах экрана`).toBeLessThanOrEqual(vh + 1);
      }
      await expect(page.locator('#tDudo')).toBeHidden();
      await expect(page.locator('#tNew')).toBeHidden();
      await page.click('#tNext');
      await expect(page.locator('#tDudo')).toBeVisible();
      await expect(page.locator('#tNext')).toBeHidden();
    });

    test('после «Не верю!» показаны варианты хода, выбранный отмечен полосой', async ({ page }) => {
      await open(page, 'train');
      await page.click('#tDudo');
      const rows = page.locator('#tFb .trainer-all .tm-row');
      const count = await rows.count();
      expect(count).toBeGreaterThanOrEqual(1);
      expect(count).toBeLessThanOrEqual(4);
      await expect(rows.first()).toContainText('Не верю');
      await expect(rows.first()).toHaveClass(/is-mine/);
      await expect(page.locator('#tFb .trainer-all .tm-row.is-mine')).toHaveCount(1);
      await expect(page.locator('#tFb')).not.toContainText(/ваш выбор|проверка сработает|ставка верна|Варианты по шансу|Лучший ход/);
    });

    test('после «Ставлю» варианты тоже показаны, проверка не отмечена', async ({ page }) => {
      await open(page, 'train');
      await page.click('#tRaise');   // поля по умолчанию всегда содержат допустимую ставку
      const rows = page.locator('#tFb .trainer-all .tm-row');
      expect(await rows.count()).toBeGreaterThanOrEqual(1);
      await expect(rows.first()).toContainText('Не верю');
      await expect(rows.first()).not.toHaveClass(/is-mine/);
    });

    test('варианты помещаются: разбор и «Новая ситуация» остаются в пределах экрана', async ({ page }) => {
      await open(page, 'train');
      await page.click('#tDudo');
      const vh = page.viewportSize().height;
      const b = await page.locator('#tFb').boundingBox();
      expect(b.y).toBeGreaterThanOrEqual(0);
      expect(b.y + b.height).toBeLessThanOrEqual(vh + 1);
      const hs = await page.locator('#tFb').evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
      expect(hs, 'в разборе нет горизонтальной прокрутки').toBe(true);
    });

    test('степпер и выбор цифры меняют ставку «Ставлю»', async ({ page }) => {
      await open(page, 'train');
      await expect(page.locator('#tPick .face-btn[aria-checked="true"]')).toHaveCount(1);
      await page.click('#tPick .face-btn[aria-label="Цифра 4"]');
      await expect(page.locator('#tF')).toHaveValue('4');
      const q = Number(await page.inputValue('#tQ'));
      await page.click('#tPlus');
      await expect(page.locator('#tQ')).toHaveValue(String(q + 1));
      await page.click('#tMinus');
      await page.click('#tMinus');
      await expect(page.locator('#tQ')).toHaveValue(String(Math.max(1, q - 1)));
    });

    test('ставка «Ставлю» принимается и оценивается', async ({ page }) => {
      await open(page, 'train');
      await page.click('#tRaise');
      await expect(page.locator('#tFb')).toContainText('Шанс вашей ставки');
    });

    test('плашка «Хорошее / Сомнительное решение» с шансом и порогом, под ней оговорка: оценка не про итог раунда', async ({ page }) => {
      await open(page, 'train');
      await page.click('#tDudo');
      await expect(page.locator('#tFb .tm-plaque-title')).toHaveText(/^(Хорошее|Сомнительное) решение$/);
      await expect(page.locator('#tFb .tm-plaque')).toContainText(/Шанс, что «Не верю» сработает, — (<1|>99|\d+) % при пороге 50 %\./);
      await expect(page.locator('#tFb .trainer-model-note')).toHaveText(/по шансу, а не по итогу раунда/);
      await expect(page.locator('#tFb .fb-block').filter({ hasText: 'Шанс при повышении' })).toHaveCount(0);   // для «Не верю» только плашка
      expect(await page.locator('#tFb').textContent()).not.toMatch(/undefined|NaN|блеф|обман/i);
    });

    test('«Шанс при повышении»: выбранная ставка и соседи на кубик меньше и больше, у выбранной маркер, внизу легенда по порогу', async ({ page }) => {
      await open(page, 'train');
      await page.click('#tRaise');                       // ставка, подставленная по умолчанию, всегда допустима
      const block = page.locator('#tFb .fb-block').filter({ hasText: 'Шанс при повышении' });
      await expect(block).toHaveCount(1);
      const rows = block.locator('.tm-row');
      expect(await rows.count()).toBeGreaterThanOrEqual(2);   // недопустимые соседи не показываются, но своя и верхняя есть всегда
      expect(await rows.count()).toBeLessThanOrEqual(3);
      await expect(block.locator('.tm-row.is-mine')).toHaveCount(1);
      await expect(block.locator('.tm-row.is-mine')).not.toContainText('ваш выбор');   // выбор — только полоса слева
      const bar = await block.locator('.tm-row.is-mine').evaluate((e) => { const c = getComputedStyle(e, '::before'); return [c.content, c.width]; });
      expect(bar).toEqual(['""', '3px']);
      await expect(block.locator('.tm-row:not(.is-mine)').first().evaluate((e) => getComputedStyle(e, '::before').content)).resolves.toBe('none');
      const qs = await rows.evaluateAll((els) => els.map((e) => parseInt(e.querySelector('.chip').textContent, 10)));
      qs.slice(1).forEach((q, i) => expect(q).toBe(qs[i] + 1));   // подряд по возрастанию количества
      await expect(block.locator('.tm-row-p span').first()).toHaveText(/ниже порога|небольшой запас|уверенный запас/);
      await expect(block.locator('.tm-legend-list li')).toHaveText(['51–64 % · небольшой запас', '65–100 % · уверенный запас', '≤ 50 % · ниже порога']);
      await expect(page.locator('#tFb .trainer-model-note')).toHaveCount(1);
    });

    test('условие задачи: вопрос крупно, правило подсказкой', async ({ page }) => {
      await open(page, 'train');
      await expect(page.locator('#tTask')).toHaveText('Верить ставке соперника и повысить или сказать «Не верю»?');
      await expect(page.locator('#tTaskRule')).toContainText('Верен ход, проходящий порог шанса');
      const q = await page.locator('#tTask').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      const r = await page.locator('#tTaskRule').evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
      expect(q).toBeGreaterThan(r);
    });

    test('разбор хода: плашка, при ошибке метка «лучший» в списке; список вариантов свёрнут, проценты без «.0»', async ({ page }) => {
      await open(page, 'train');
      await page.click('#tDudo');
      const fb = page.locator('#tFb');
      await expect(fb.locator('.tm-plaque')).toBeVisible();
      const good = /Хорошее/.test(await fb.locator('.tm-plaque-title').textContent());
      await expect(fb.locator('.fb-block.is-best')).toHaveCount(0);                 // отдельного блока «Лучший ход» нет
      await expect(fb.locator('details.trainer-all')).not.toHaveAttribute('open', '');
      await expect(fb.locator('.trainer-all .tm-row').first()).toBeHidden();        // список вариантов свёрнут
      await fb.locator('details.trainer-all summary').click();
      await expect(fb.locator('.trainer-all .tm-row').first()).toBeVisible();
      await expect(fb.locator('.tm-row-tag')).toHaveCount(good ? 0 : 1);            // метка «лучший» — одна и только при ошибке
      if (!good) await expect(fb.locator('.tm-row-tag')).toHaveText('лучший');
      expect(await fb.textContent()).not.toMatch(/\d\.\d%|\.0\b|undefined|NaN/);   // «6.2%» и «50.0%» заменены на «6,2 %» и «50 %»
    });

    test('недопустимая ставка отклоняется и не попадает в статистику', async ({ page }) => {
      await open(page, 'train');
      const before = await page.locator('#tStat').textContent();
      // 1×2 после любой чужой ставки недопустимо
      await page.fill('#tQ', '1');
      await page.click('#tPick .face-btn[aria-label="Цифра 2"]');
      await page.click('#tRaise');
      await expect(page.locator('#tFb')).toContainText(/не меньше|нельзя/);
      await expect(page.locator('#tFb')).not.toContainText('Хорошее решение');
      await expect(page.locator('#tFb')).not.toContainText('не по итогу раунда');   // оговорка только у оценки
      await expect(page.locator('#tLayout')).not.toHaveClass(/is-answered/);
      expect(await page.locator('#tStat').textContent()).toBe(before);
    });

    test('смена режима даёт новую ситуацию и обновляет подпись', async ({ page }) => {
      await open(page, 'train');
      await page.click('.trainer-settings-more summary');
      await page.locator('#tModePick [data-mode="endgame"]').click();
      await expect(page.locator('#tMode')).toHaveValue('endgame');
      await expect(page.locator('#tSettingsHint')).toContainText('Эндшпиль');
      await expect(page.locator('#tModePick [data-mode="endgame"]')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('#tModePick [aria-checked="true"]')).toHaveCount(1);
      await expect(page.locator('#tDesc')).toContainText('3–6 кубиков');
      await expect(page.locator('#tDescName')).toHaveText('Эндшпиль (3–6 кубиков всего)');
    });

    test('до ответа «Новая ситуация» — тихая кнопка, после ответа единственная главная; без эмодзи', async ({ page }) => {
      await open(page, 'train');
      await expect(page.locator('#tNew')).toHaveText('Новая ситуация');
      await expect(page.locator('#tNew')).toHaveClass(/quiet-btn/);
      await expect(page.locator('#tNew')).not.toHaveClass(/btn-primary/);
      await expect(page.locator('#tNext')).toBeHidden();
      await page.click('#tDudo');
      await expect(page.locator('#tNew')).toBeHidden();
      await expect(page.locator('#tNext')).toBeVisible();
      await expect(page.locator('#tNext')).toHaveClass(/btn-primary/);
      await expect(page.locator('#tNext')).toHaveText('Новая ситуация');
      await expect(page.locator('#tDock .btn-primary:visible')).toHaveCount(1);   // главная кнопка одна
    });

    test('«Результаты тренажёра»: список без эмодзи — всего, верных, в режиме, в очереди', async ({ page }) => {
      await open(page, 'train');
      await expect(page.locator('.trainer-stats-card > summary')).toHaveText('Результаты тренажёра');
      await expect(page.locator('#tStat dt')).toHaveText(['Всего решений', 'Верных', /^В режиме «.+»$/, 'В очереди повторов']);
      await expect(page.locator('#tStat dd')).toHaveText(['0', '—', '—', '0']);
      await page.click('#tDudo');
      await expect(page.locator('#tStat dd').first()).toHaveText('1');
      await expect(page.locator('#tStat dd').nth(1)).toHaveText(/^[01] · (0|100) %$/);
      expect(await page.locator('.trainer-stats-card').textContent()).not.toMatch(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u);
    });

    test('сверка §9: кнопка настроек называет себя настройками и повторяет видимый текст; цели ≥ 44 px; кубики условия одного размера', async ({ page }) => {
      await open(page, 'train');
      const trigger = page.locator('.trainer-settings-more > summary');
      await expect(trigger).toHaveAttribute('aria-label', 'Настройки тренажёра: Классика · порог 50%');
      await page.click('.trainer-settings-more > summary');
      await page.locator('#tModePick [role="radio"]').nth(1).click();
      const label = await trigger.getAttribute('aria-label');
      expect(label).toMatch(/^Настройки тренажёра: .+ · порог 50%$/);
      expect(label.endsWith(await page.locator('#tSettingsHint').textContent())).toBe(true);   // видимый текст входит в имя
      await page.click('.trainer-settings-more > summary');
      const small = await page.evaluate(() => [...document.querySelectorAll('#tLayout button, #tLayout summary, #tDock button, #tDock [role=radio], #tDock input')]
        .filter((e) => e.offsetParent).map((e) => { const b = e.getBoundingClientRect(); return [e.id || e.className || e.tagName, Math.round(b.width), Math.round(b.height)]; })
        .filter((x) => x[1] < 44 || x[2] < 44));
      expect(small, 'цели нажатия меньше 44 px').toEqual([]);
      const [hand, bid] = await Promise.all([page.locator('#tHand .die').first().boundingBox(), page.locator('#tBid .die').boundingBox()]);
      expect([Math.round(hand.width), Math.round(hand.height)]).toEqual([Math.round(bid.width), Math.round(bid.height)]);
    });

    test('панель ответа: сначала грань, затем количество', async ({ page }) => {
      await open(page, 'train');
      const [pick, step] = await Promise.all([page.locator('#tPick').boundingBox(), page.locator('#tDock .stepper').boundingBox()]);
      expect(pick.y < step.y || (Math.abs(pick.y - step.y) < 4 && pick.x < step.x), 'грань раньше количества').toBe(true);
      const order = await page.evaluate(() => {
        const a = document.querySelector('#tPick'); const b = document.querySelector('#tDock .stepper');
        return !!(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);   // и в порядке обхода Tab
      });
      expect(order).toBe(true);
    });

    test('грани переключаются с клавиатуры: стрелки по кругу, Home и End; в группу заходят одним Tab', async ({ page }) => {
      await open(page, 'train');
      const faces = page.locator('#tPick [role="radio"]');
      const value = () => page.evaluate(() => document.querySelector('#tF').value);
      await expect(page.locator('#tPick [role="radio"][tabindex="0"]')).toHaveCount(1);
      await faces.nth(2).click();
      expect(await value()).toBe('3');
      await page.keyboard.press('ArrowRight');
      expect(await value()).toBe('4');
      await expect(faces.nth(3)).toHaveAttribute('aria-checked', 'true');
      await expect(faces.nth(3)).toBeFocused();
      await page.keyboard.press('ArrowDown');
      expect(await value()).toBe('5');
      await page.keyboard.press('End');
      expect(await value()).toBe('6');
      await page.keyboard.press('ArrowRight');
      expect(await value()).toBe('1');                   // по кругу
      await page.keyboard.press('ArrowLeft');
      expect(await value()).toBe('6');
      await page.keyboard.press('Home');
      expect(await value()).toBe('1');
      await expect(page.locator('#tPick [role="radio"][tabindex="0"]')).toHaveCount(1);
      await expect(faces.nth(0)).toHaveAttribute('tabindex', '0');
    });

    test('режимы переключаются с клавиатуры: стрелки, Home и End', async ({ page }) => {
      await open(page, 'train');
      await page.click('.trainer-settings-more summary');
      const tiles = page.locator('#tModePick [role="radio"]');
      const n = await tiles.count();
      const on = () => page.evaluate(() => document.querySelector('#tMode').value);
      await tiles.first().click();
      const first = await on();
      await page.keyboard.press('ArrowRight');
      const second = await on();
      expect(second).not.toBe(first);
      await expect(tiles.nth(1)).toBeFocused();
      await expect(tiles.nth(1)).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('End');
      await expect(tiles.nth(n - 1)).toBeFocused();
      await expect(tiles.nth(n - 1)).toHaveAttribute('aria-checked', 'true');
      await page.keyboard.press('ArrowRight');
      expect(await on()).toBe(first);                    // по кругу
      await page.keyboard.press('Home');
      await expect(tiles.first()).toBeFocused();
      await expect(page.locator('#tModePick [role="radio"][tabindex="0"]')).toHaveCount(1);
    });

    test('порог — поле в процентах: «−» и «+» двигают на 5 в пределах 5–95, фраза и пилюля обновляются, подсказка свёрнута', async ({ page }) => {
      await open(page, 'train');
      await expect(page.locator('#tSettingsHint')).toContainText('порог 50%');
      await page.click('.trainer-settings-more summary');
      await expect(page.locator('#tT')).toHaveValue('50');
      await expect(page.locator('#tThrRule')).toHaveText('В режиме «Классика» решение будет считаться хорошим, если шанс выше 50 %.');
      await expect(page.locator('.tm-thr-help')).not.toHaveAttribute('open', '');
      await page.locator('#tTPlus').click();
      await expect(page.locator('#tT')).toHaveValue('55');
      await expect(page.locator('#tSettingsHint')).toContainText('порог 55%');
      await expect(page.locator('#tThrRule')).toContainText('выше 55 %');
      await page.locator('#tTMinus').click();
      await page.locator('#tTMinus').click();
      await expect(page.locator('#tT')).toHaveValue('45');
      await page.fill('#tT', '95');
      await page.locator('#tTPlus').click();
      await expect(page.locator('#tT')).toHaveValue('95');
      await page.fill('#tT', '52');
      await page.locator('#tTPlus').click();
      await expect(page.locator('#tT')).toHaveValue('55');   // с неровного значения — к ближайшему кратному 5
    });

    test('порог: введённое число применяется сразу, лишнее подрезается до 5–95 при выходе из поля, фраза называет режим', async ({ page }) => {
      await open(page, 'train');
      await page.click('.trainer-settings-more summary');
      await page.locator('#tModePick [data-mode="endgame"]').click();
      await page.fill('#tT', '70');
      await expect(page.locator('#tThrRule')).toContainText('выше 70 %');
      await expect(page.locator('#tThrRule')).toContainText('«Эндшпиль»');
      await page.fill('#tT', '150');
      await page.locator('#tT').blur();
      await expect(page.locator('#tT')).toHaveValue('95');
      await page.fill('#tT', '');
      await page.locator('#tT').blur();
      await expect(page.locator('#tT')).toHaveValue('50');
    });

    test('«Сбросить статистику»: без подтверждения ничего не стирается, с подтверждением счётчики обнуляются', async ({ page }) => {
      await open(page, 'train');
      await page.locator('#tDudo').click();
      await expect(page.locator('#tStat')).toContainText('Всего решений1');
      await page.click('.trainer-settings-more summary');
      page.once('dialog', (d) => d.dismiss());
      await page.locator('#tReset').click();
      await expect(page.locator('#tStat')).toContainText('Всего решений1');
      page.once('dialog', (d) => d.accept());
      await page.locator('#tReset').click();
      await expect(page.locator('#tStat')).toContainText('Всего решений0');
    });
  });

  test.describe('Упражнения', () => {
    test('сброс статистики тренажёра не стирает упражнения и чужие темы, но стирает тему «Лестницы»', async ({ page }) => {
      await page.evaluate(() => {
        localStorage.setItem('perudo.userProfile', JSON.stringify({
          n: 4, good: 3, byMode: { classic: { n: 4, good: 3 } },
          drill: { A: { n: 6, good: 4 }, B: { n: 3, good: 1 } },
          byTag: { endgame: { n: 9, good: 4 }, ladder: { n: 5, good: 2 } },
        }));
      });
      await page.reload();
      await open(page, 'train');
      await page.click('.trainer-settings-more summary');
      page.once('dialog', (d) => { expect(d.message()).toContain('торги с несколькими соперниками'); d.accept(); });
      await page.locator('#tReset').click();
      await expect(page.locator('#tStat')).toContainText('Всего решений0');
      const p = await page.evaluate(() => JSON.parse(localStorage.getItem('perudo.userProfile')));
      expect(p.n).toBe(0);
      expect(p.drill).toMatchObject({ A: { n: 6, good: 4 }, B: { n: 3, good: 1 } });
      expect(p.byTag.endgame).toMatchObject({ n: 9, good: 4 });
      expect(p.byTag.ladder).toBeUndefined();
    });

    test('«Оценка в уме»: проверка даёт разбор и раскрывает подсказку', async ({ page }) => {
      await open(page, 'drill');
      await page.fill('#dA1', '5');
      await page.fill('#dA2', '5');
      await page.click('#dACheck');
      await expect(page.locator('#dAfb')).toContainText('Ожидание');
      await expect(page.locator('#dAfb')).toContainText('Безопасная ставка');

      await page.locator('#dAfb .hint-more summary').click();
      await expect(page.locator('#dAfb .hint-more-body')).toBeVisible();
    });

    test.describe('«Читай вскрытие»', () => {
      const ROUND = {
        id: 'g1-r3', ts: 1, round: 3, wild: true, me: 0, dice: [3, 3, 3], styles: [null, null, null],
        hands: [[2, 3, 5], [5, 5, 1], [4, 6, 2]],
        bids: [{ s: 2, q: 1, f: 4 }, { s: 0, q: 2, f: 4 }, { s: 1, q: 3, f: 5 }],
        end: { kind: 'dudo', by: 0, bidder: 1, actual: 4, ok: true },
      };
      // пять раундов: этого хватает, чтобы учебные раунды не подмешивались (REAL_ENOUGH)
      const FIVE = [3, 4, 5, 6, 7].map((n) => ({ ...ROUND, id: `g1-r${n}`, round: n }));
      const seed = async (page) => {
        await page.evaluate((rs) => localStorage.setItem('perudo.rounds', JSON.stringify(rs)), FIVE);
        await page.reload();
      };

      test('без сохранённых раундов: учебный раунд от ботов, в статистику не идёт', async ({ page }) => {
        await open(page, 'drill');
        await page.locator('.drill-tab[data-drill="C"]').click();
        await expect(page.locator('#dCBody')).toBeVisible();
        await expect(page.locator('#dCEmpty')).toBeHidden();
        await expect(page.locator('#dCq')).toContainText('Учебный раунд');
        await expect(page.locator('#dCq .read-sim')).toBeVisible();
        const n = await page.locator('#dCAsk .read-q').count();
        expect(n).toBeGreaterThanOrEqual(1);
        await expect(page.locator('#dCCheck')).toBeDisabled();
        await expect(page.locator('#dCHint')).toContainText('Осталось');
        for (const q of await page.locator('#dCAsk .read-q').all()) await q.locator('.read-yn-btn[data-v="many"]').click();
        await expect(page.locator('#dCHint')).toBeEmpty();
        await page.locator('#dCCheck').click();
        await expect(page.locator('#dCfb .read-ans').first()).toBeVisible();   // карточки ответов сразу под «Разбором», без итога «N из M»
        await expect(page.locator('#dCfb .read-score')).toHaveCount(0);
        await expect(page.locator('#dCfb .read-end, #dCfb .read-marks')).toHaveCount(0);   // ни меток «✓ 1», ни строки «Вскрытие»: то же видно в карточках ниже
        await expect(page.locator('#dCq .exercise-seat .die-hidden')).toHaveCount(0);   // заглушки перевёрнуты в кубики
        await expect(page.locator('#dCq .exercise-seat .die:not(.die-hidden)').first()).toBeVisible();
        await expect(page.locator('#dCfb .read-hands')).toHaveCount(0);
        // результат — отдельный блок с заголовком (он в панели действий, а не среди вопросов)
        await expect(page.locator('#dCfb')).toHaveClass(/is-result/);
        await expect(page.locator('#dCfb .exercise-result-title')).toHaveText('Разбор');
        const tag = await page.evaluate(() => (JSON.parse(localStorage.getItem('perudo.userProfile') || 'null')?.byTag || {}).read || null);
        expect(tag).toBeNull();
      });

      test('задание по сохранённому раунду: чужих рук нет до проверки, затем разбор по рукам', async ({ page }) => {
        await seed(page);
        await open(page, 'drill');
        await page.locator('.drill-tab[data-drill="C"]').click();
        await expect(page.locator('#dCBody')).toBeVisible();
        await expect(page.locator('#dCBids li')).toHaveCount(3);
        await expect(page.locator('#dCBids li.is-asked')).toHaveCount(2);
        await expect(page.locator('#dCBids li').first()).toContainText('Первая ставка');
        await expect(page.locator('#dCBids li').nth(1)).not.toContainText('Повышение');
        await expect(page.locator('#dCBids li.is-me')).toHaveCount(0);
        await expect(page.locator('#dCBids .read-bid-tag')).toHaveText(['Вопрос 1', 'Вопрос 2']);
        await expect(page.locator('#dCq')).not.toContainText('Учебный раунд');
        await expect(page.locator('#dCAsk .read-q')).toHaveCount(2);
        await expect(page.locator('#dPanelC .exercise-title')).toHaveText(['Ситуация', 'Ставки раунда']);
        await expect(page.locator('#dCAsk .read-q .read-bid-tag')).toHaveText(['Вопрос 1', 'Вопрос 2']);
        await expect(page.locator('#dCAsk .read-yn-btn[data-v="many"]').first()).toHaveText('2 и больше');
        await expect(page.locator('#dCAsk .read-yn-btn[data-v="few"]').first()).toHaveText('0–1');
        await expect(page.locator('#dCAsk .read-q-bid').first()).toContainText(/ставка №\d+/);
        // метка вопроса, игрок, кубик, ставка и «Да / Нет» — одной компактной карточкой; вопрос не повторяется текстом
        await expect(page.locator('#dCAsk')).not.toContainText('есть ли в руке хоть одна');
        {
          const q = page.locator('#dCAsk .read-q').first();
          const row = (await q.locator('.read-q-row').boundingBox());
          expect(row.height).toBeLessThan(160);
        }
        // «Что вы знаете» без режима новичка не показывается
        await expect(page.locator('#dCAsk .read-know').first()).toBeHidden();
        await expect(page.locator('#dCq .exercise-title')).toHaveText('Ситуация');
        await expect(page.locator('#dCq')).toContainText('Ваши кубики:');
        // кубики соперников — рубашками, как в «Читай стол»: по одному ряду на игрока, число кубиков в подписи
        const seatsN = await page.locator('#dCq .exercise-seat').count();
        expect(seatsN).toBeGreaterThanOrEqual(1);
        for (const seat of await page.locator('#dCq .exercise-seat').all()) {
          const label = await seat.getAttribute('aria-label');
          const n = Number(/: (\d+) куб/.exec(label)[1]);
          await expect(seat.locator('.die-hidden')).toHaveCount(n);
        }
        await expect(page.locator('#dCq')).not.toContainText('Кубиков в руках');
        await expect(page.locator('#dCq')).not.toContainText('считаются за любую цифру');      // правила — в «Как это решать»
        await expect(page.locator('#dCRules')).toContainText('единицы');
        // «Режим новичка» и «Как это решать» — один ряд тихих действий
        const [bg, hw] = await Promise.all([page.locator('#dBeginner').boundingBox(), page.locator('.read-how > summary').boundingBox()]);
        expect(Math.abs((bg.y + bg.height / 2) - (hw.y + hw.height / 2))).toBeLessThan(hw.height);
        await expect(page.locator('.read-hands')).toHaveCount(0);
        // кнопка ждёт ответов на оба вопроса
        await expect(page.locator('#dCCheck')).toBeDisabled();
        await answer(page, 1, 'few');
        await expect(page.locator('#dCCheck')).toBeDisabled();
        await answer(page, 3, 'few');
        await expect(page.locator('#dCCheck')).toBeEnabled();
        await page.locator('#dCCheck').click();
        await expect(page.locator('#dCfb')).not.toContainText('Вскрытие:');
        await expect(page.locator('#dCfb .read-ans')).toHaveCount(2);
        await expect(page.locator('#dCfb .read-ans-head').first()).toContainText('Вопрос 1');
        await expect(page.locator('#dCfb')).toContainText('В руке 3 подходящих кубика из 3.');
        await expect(page.locator('#dCfb .read-ans.is-bad .read-ans-said')).toHaveText('Вы ответили «0–1» — неверно.');
        await expect(page.locator('#dCfb .read-ans.is-bad .read-ans-note')).toContainText('По числу кубиков шанс «2 и больше» был около');
        await expect(page.locator('#dCfb .read-ans.is-ok .read-ans-note')).toHaveCount(0);
        // подходящие кубики обычные, остальные приглушены; единица-джокер оранжевая
        await expect(page.locator('#dCfb .read-ans.is-ok .read-die.is-dim')).toHaveCount(2);
        await expect(page.locator('#dCfb .read-ans-hand .die.wild')).toHaveCount(1);
        await expect(page.locator('#dCfb .read-legend')).toContainText('единицы-джокеры');
        // вскрытие: в «Ситуации» у каждого соперника открытые кубики вместо рубашек, блока «Все руки» нет
        expect(await page.locator('#dCfb').evaluate((e) => getComputedStyle(e).borderLeftWidth)).toBe('0px');   // у разбора нет цветной полосы слева
        await expect(page.locator('#dCfb .read-hands')).toHaveCount(0);
        await expect(page.locator('#dCq .die-hidden')).toHaveCount(0);
        for (const seat of await page.locator('#dCq .exercise-seat').all()) {
          const dice = await seat.locator('.die').count();
          expect(dice).toBeGreaterThanOrEqual(1);
          await expect(seat).toHaveAttribute('aria-label', /^.+: \d(, \d)*$/);
        }
        await expect(page.locator('#dCq .exercise-seats')).toHaveAttribute('aria-label', 'Кубики соперников');
        // серия плитками, вывод по числу ответов
        await expect(page.locator('#dCfb .read-tile')).toHaveText([/из 2\s*Вы/, /из 2\s*Простой счёт кубиков/, /из 2\s*Один ответ на всё/]);
        await expect(page.locator('#dCfb .read-series-verdict')).toContainText('Пока мало данных: выводы после 10 ответов (сейчас 2).');
        // после проверки главная кнопка — «Новое», «Проверить» превращается в «Проверено»
        await expect(page.locator('#dCCheck')).toHaveText('Проверено');
        await expect(page.locator('#dCCheck')).not.toHaveClass(/btn-primary/);
        const [bNew, bCheck] = await Promise.all([page.locator('#dNew').boundingBox(), page.locator('#dCCheck').boundingBox()]);
        expect(bNew.width).toBeGreaterThan(bCheck.width);
        const bgOf = (sel) => page.locator(sel).evaluate((e) => getComputedStyle(e).backgroundColor);
        expect(await bgOf('#dNew')).not.toBe(await bgOf('#dCCheck'));   // «Новое» залито акцентом, «Проверено» — нет
        await expect(page.locator('.read-q.is-ok')).toHaveCount(1);
        await expect(page.locator('.read-q.is-bad')).toHaveCount(1);
        await expect(page.locator('.read-q .read-q-verdict')).toHaveCount(0);   // вердикт — только в разборе
        await expect(page.locator('#dCAsk .read-yn-btn').first()).toBeDisabled();
        await expect(page.locator('#dCCheck')).toBeDisabled();
        expect(await page.locator('#dCfb').textContent()).not.toMatch(/обманщик|врёт/i);
        // «Новое» даёт чистое задание
        await page.click('#dNew');
        await expect(page.locator('#dCCheck')).toHaveText('Проверить');
        await expect(page.locator('#dCCheck')).toHaveClass(/btn-primary/);
        await expect(page.locator('#dCfb')).toBeEmpty();
        await expect(page.locator('#dCq .exercise-seat .die-hidden').first()).toBeAttached();   // снова рубашки
        await expect(page.locator('#dCAsk .read-yn-btn.on')).toHaveCount(0);
        await expect(page.locator('#dCCheck')).toBeDisabled();
      });

      const readTag = (page) => page.evaluate(() =>
        (JSON.parse(localStorage.getItem('perudo.userProfile') || 'null')?.byTag || {}).readHand || { n: 0, good: 0 });

      test('«Режим новичка»: подсказка с шансом скрыта по умолчанию, включается и запоминается', async ({ page }) => {
        await seed(page);
        await open(page, 'drill');
        await page.locator('.drill-tab[data-drill="C"]').click();
        const hint = page.locator('#dCAsk .read-know').first();
        await expect(page.locator('#dBeginner')).not.toBeChecked();
        await expect(hint).toBeHidden();
        await page.locator('#dBeginner').check();
        await expect(hint).toBeVisible();
        await expect(hint).toContainText('около');
        await expect(hint).toContainText('Ставка — отдельная улика');
        await expect(hint).not.toContainText('Нужной цифры у вас');
        await expect(hint).not.toContainText('Скрыто от вас');
        await expect(hint).not.toContainText('Начальный шанс');
        await expect(hint.locator('b')).toContainText('%');
        await page.reload();
        await open(page, 'drill');
        await page.locator('.drill-tab[data-drill="C"]').click();
        await expect(page.locator('#dBeginner')).toBeChecked();
        await expect(page.locator('#dCAsk .read-know').first()).toBeVisible();
        await page.locator('#dBeginner').uncheck();
        await expect(page.locator('#dCAsk .read-know').first()).toBeHidden();
      });

      test('проверка пишет ответы в статистику один раз на задание', async ({ page }) => {
        await seed(page);
        await open(page, 'drill');
        await page.locator('.drill-tab[data-drill="C"]').click();
        expect(await readTag(page)).toEqual({ n: 0, good: 0 });
        await answer(page, 1, 'few');
        await answer(page, 3, 'few');
        await page.locator('#dCCheck').click();
        expect(await readTag(page)).toEqual({ n: 2, good: 1 });
        await page.locator('#dCCheck').dispatchEvent('click');
        expect(await readTag(page)).toEqual({ n: 2, good: 1 });
        await page.click('#dNew');
        await answer(page, 1, 'many');
        await answer(page, 3, 'many');
        await page.locator('#dCCheck').click();
        expect(await readTag(page)).toEqual({ n: 4, good: 2 });
      });

      test('«Навыки»: слабое чтение ставок ведёт кнопкой в упражнение', async ({ page }) => {
        await page.evaluate((r) => {
          localStorage.setItem('perudo.rounds', JSON.stringify([r]));
          localStorage.setItem('perudo.userProfile', JSON.stringify({ byTag: { readHand: { n: 10, good: 3 } } }));
        }, ROUND);
        await page.reload();
        await open(page, 'stats');
        const item = page.locator('#stSkills .skill-card', { hasText: 'Чтение рук по ставкам' });
        await expect(item).toContainText('30\u00a0%');
        await expect(item).toContainText('10 ответов');
        await item.locator('.skill-train').click();
        await expect(page.locator('#dPanelC')).toBeVisible();
        await expect(page.locator('#dCBody')).toBeVisible();
      });

      test('переключение между упражнениями не ломает остальные', async ({ page }) => {
        await seed(page);
        await open(page, 'drill');
        await page.locator('.drill-tab[data-drill="C"]').click();
        await expect(page.locator('#dPanelA')).toBeHidden();
        await expect(page.locator('#dCCheck')).toBeVisible();
        await expect(page.locator('#dACheck')).toBeHidden();
        await page.locator('.drill-tab[data-drill="A"]').click();
        await expect(page.locator('#dPanelA')).toBeVisible();
        await expect(page.locator('#dPanelC')).toBeHidden();
        await expect(page.locator('#dACheck')).toBeVisible();
      });
    });

    test.describe('учёт попыток', () => {
      const drillStat = (page, k) => page.evaluate((key) =>
        (JSON.parse(localStorage.getItem('perudo.userProfile') || 'null')?.drill || {})[key] || { n: 0, good: 0 }, k);

      test('A: пустой или неполный ответ не засчитывается, показано сообщение', async ({ page }) => {
        await open(page, 'drill');
        await page.click('#dACheck');
        await expect(page.locator('#dAfb')).toContainText('Введите оба ответа');
        await page.fill('#dA1', '5');
        await page.click('#dACheck');
        await expect(page.locator('#dAfb')).toContainText('Введите оба ответа');
        await page.fill('#dA2', '5.5');
        await page.click('#dACheck');
        await expect(page.locator('#dAfb')).toContainText('целое');
        expect((await drillStat(page, 'A')).n).toBe(0);
        await expect(page.locator('#dACheck')).toBeEnabled();
      });

      test('A: повторная проверка одной задачи не накручивает счётчик; после «Новое» снова пишется', async ({ page }) => {
        await open(page, 'drill');
        await page.fill('#dA1', '5');
        await page.fill('#dA2', '5');
        await page.click('#dACheck');
        await expect(page.locator('#dACheck')).toBeDisabled();
        await page.locator('#dACheck').dispatchEvent('click');
        expect((await drillStat(page, 'A')).n).toBe(1);
        await page.click('#dNew');
        await expect(page.locator('#dACheck')).toBeEnabled();
        await page.fill('#dA1', '5');
        await page.fill('#dA2', '5');
        await page.click('#dACheck');
        expect((await drillStat(page, 'A')).n).toBe(2);
      });

      // Задача n=8, у вас 2,3,4,5,6 (без единиц), цифра 1: безопасной ставки нет
      const forceNoSafeTask = (page) => page.evaluate(() => {
        const seq = [0, 0.99, 0.2, 0.4, 0.5, 0.7, 0.9, 0];
        const real = Math.random;
        Math.random = () => { if (seq.length) return seq.shift(); Math.random = real; return real(); };
      });

      test('A: безопасной ставки нет — понятный текст без «0.0% ✔» и без формулы', async ({ page }) => {
        await open(page, 'drill');
        await forceNoSafeTask(page);
        await page.click('#dNew');
        await page.fill('#dA1', '0.5');
        await page.fill('#dA2', '0');
        await page.click('#dACheck');
        const fb = page.locator('#dAfb');
        await expect(fb).toContainText('Безопасной ставки нет');
        await expect(fb).toContainText('Правильный ответ — 0');
        await page.locator('#dAfb .hint-more summary').click();
        await expect(fb).not.toContainText('✔');
        await expect(fb).not.toContainText('Для любознательных');
        await expect(fb).not.toContainText('0.0%');
      });

      test('A: ответ выше безопасного — пометка о шансе', async ({ page }) => {
        await open(page, 'drill');
        await page.fill('#dA1', '5');
        await page.fill('#dA2', '100');
        await page.click('#dACheck');
        await expect(page.locator('#dAfb')).toContainText(/не принята: шанс|Безопасной ставки нет/);
      });

      test('B: пустое и дробное не засчитываются, повторные нажатия дают одну запись', async ({ page }) => {
        await open(page, 'drill');
        await page.click('.drill-tab[data-drill="B"]');
        await page.click('#dBCheck');
        await expect(page.locator('#dBfb')).toContainText('Введите число');
        await page.fill('#dB1', '5.7');
        await page.click('#dBCheck');
        await expect(page.locator('#dBfb')).toContainText('целое');
        expect((await drillStat(page, 'B')).n).toBe(0);
        await page.fill('#dB1', '5');
        await page.click('#dBCheck');
        await page.locator('#dBCheck').dispatchEvent('click');
        await page.locator('#dBCheck').dispatchEvent('click');
        expect((await drillStat(page, 'B')).n).toBe(1);
        await expect(page.locator('#dBCheck')).toBeDisabled();
        await page.click('#dNew');
        await expect(page.locator('#dBCheck')).toBeEnabled();
      });
    });

    test('«Оценка в уме»: памятка «Как прикинуть в уме» с правилом и примером (у опытного игрока свёрнута)', async ({ page }) => {
      await page.evaluate(() => localStorage.setItem('perudo.userProfile', JSON.stringify({
        n: 0, good: 0, totalGames: 0, totalWins: 0, byMode: {}, drill: { A: { n: 9, good: 5 }, B: { n: 4, good: 2 } },
      })));
      await page.reload();
      await open(page, 'drill');
      const memo = page.locator('#dPanelA .hint-more');
      await expect(memo.locator('summary')).toHaveText('Как прикинуть в уме');
      await expect(memo.locator('.hint-more-body')).toBeHidden();             // по умолчанию свёрнута
      await memo.locator('summary').click();
      const body = memo.locator('.hint-more-body');
      await expect(body).toBeVisible();
      await expect(body).toContainText('свои + чужие × шанс');
      await expect(body).toContainText('1/3');
      await expect(body).toContainText('1/6');
      await expect(body).toContainText('ближайшего целого');
      await expect(body).toContainText('ровно посередине');
      await expect(body).toContainText('6,3 → 6');
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });

    test('поля «− число +»: пустое начинается с минимума, шаги, границы, ввод с клавиатуры, ↑/↓', async ({ page }) => {
      await open(page, 'drill');
      const a1 = page.locator('#dA1');
      const a2 = page.locator('#dA2');
      const box = (id) => page.locator(`.drill-stepper:has(${id})`);
      await expect(a2).toHaveValue('');
      await box('#dA2').getByRole('button', { name: 'Больше' }).click();
      await expect(a2).toHaveValue('0');                                    // пустое поле не подсказывает ответ
      await box('#dA2').getByRole('button', { name: 'Больше' }).click();
      await expect(a2).toHaveValue('1');
      await box('#dA2').getByRole('button', { name: 'Меньше' }).click();
      await box('#dA2').getByRole('button', { name: 'Меньше' }).click();
      await expect(a2).toHaveValue('0');                                    // ниже минимума не уходит
      await a1.fill('5,3');                                                 // вписанное с клавиатуры остаётся
      await box('#dA1').getByRole('button', { name: 'Больше' }).click();
      await expect(a1).toHaveValue('5.5');                                  // шаг 0,5, значение притянуто к сетке
      await a1.press('ArrowDown');
      await expect(a1).toHaveValue('5');
      await a1.press('ArrowUp');
      await a1.press('ArrowUp');
      await expect(a1).toHaveValue('6');
      await a2.fill('4');
      await page.click('#dACheck');                                         // проверка берёт значения степпера как обычные
      await expect(page.locator('#dAfb')).not.toBeEmpty();
      await page.locator('.drill-tab[data-drill="B"]').click();
      const b1 = page.locator('#dB1');
      await box('#dB1').getByRole('button', { name: 'Меньше' }).click();
      await expect(b1).toHaveValue('1');                                    // минимум для «Правила единиц» — 1
    });

    test('поля «− число +»: удержание «+» повторяет шаг, на телефоне кнопки не меньше зоны нажатия', async ({ page }) => {
      await open(page, 'drill');
      const plus = page.locator('.drill-stepper:has(#dA2)').getByRole('button', { name: 'Больше' });
      const b = await plus.boundingBox();
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2);
      await page.mouse.down();
      await page.waitForTimeout(900);
      await page.mouse.up();
      const v = Number(await page.locator('#dA2').inputValue());
      expect(v).toBeGreaterThanOrEqual(3);
      await page.waitForTimeout(300);
      expect(Number(await page.locator('#dA2').inputValue())).toBe(v);     // после отпускания повтор остановлен
      expect(b.width).toBeGreaterThanOrEqual(44);
      expect(b.height).toBeGreaterThanOrEqual(44);
    });

    test('«Правило единиц»: ситуация без рамки вокруг ставки и без повторов, поле «− число +» под вопросом', async ({ page }) => {
      await open(page, 'drill');
      await page.click('.drill-tab[data-drill="B"]');
      const scene = page.locator('#dBq');
      await expect(scene).toContainText('Текущая ставка:');
      await expect(scene).not.toContainText('(единицы)');
      await expect(scene.locator('.chip')).toHaveCSS('border-top-width', '0px');      // ставка в сцене — без второй рамки
      await expect(page.locator('#dPanelB .drill-label')).toHaveCount(0);             // подпись повторяла вопрос
      await expect(page.locator('#dB1')).toHaveAccessibleName('Минимальное количество');
      const [t, f] = await Promise.all([page.locator('#dBTask').boundingBox(), page.locator('#dPanelB .drill-stepper').boundingBox()]);
      expect(f.y).toBeGreaterThanOrEqual(t.y + t.height);
      await page.locator('#dPanelB .drill-stepper').getByRole('button', { name: 'Больше' }).click();
      await expect(page.locator('#dB1')).toHaveValue('1');
    });

    test('задание в каждом режиме — крупная жирная строка над ответом, крупнее серых пояснений', async ({ page }) => {
      await open(page, 'drill');
      const cases = [
        ['A', '#dPanelA .exercise-task', 'Оцените ожидание'],
        ['B', '#dBTask', 'минимальное'],
        ['C', '#dPanelC .exercise-task', 'Сколько кубиков с этой цифрой в руке игрока'],
        ['D', '#dDPickLabel', 'Выберите шанс'],
        ['E', '#dEStart .exercise-task', 'Запомните стол'],
      ];
      for (const [tab, sel, text] of cases) {
        await page.locator(`.drill-tab[data-drill="${tab}"]`).click();
        const task = page.locator(sel).first();
        await expect(task).toBeVisible();
        await expect(task).toContainText(text);
        const [size, weight] = await task.evaluate((el) => {
          const c = getComputedStyle(el);
          return [parseFloat(c.fontSize), Number(c.fontWeight)];
        });
        const hint = await page.locator(`#dPanel${tab} .muted, #dPanel${tab} .read-intro`).first().evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
        expect(weight, tab).toBeGreaterThanOrEqual(700);
        expect(size, tab).toBeGreaterThan(hint);                 // задание крупнее пояснений
      }
      await page.locator('.drill-tab[data-drill="C"]').click();
      await expect(page.locator('#dPanelC .read-task')).toHaveCount(0);
      await expect(page.locator('#dPanelC')).not.toContainText('Ответ — «Да» или «Нет»');
    });

    test('«Оценка в уме»: разбор после ответа — шаги с числами задачи и округление по правилу', async ({ page }) => {
      await open(page, 'drill');
      await page.fill('#dA1', '5');
      await page.fill('#dA2', '5');
      await page.click('#dACheck');
      await page.locator('#dAfb .hint-more summary').click();
      const body = page.locator('#dAfb .hint-more-body');
      await expect(body).toContainText('1. Ожидание');
      await expect(body).toContainText('Ваши подходящие кубики');
      await expect(body).toContainText('Шанс одного чужого');
      await expect(body).toContainText('Округляем к ближайшему целому');
      await expect(body).toContainText('Проверка точным расчётом');
      await expect(body).not.toContainText('E[X]');                             // обозначений из учебника в разборе нет
      await expect(body).not.toContainText('на 1–2 меньше');
    });

    test('панель проверки видна на экране, кнопки следуют за выбранным упражнением', async ({ page }) => {
      await open(page, 'drill');
      const vh = page.viewportSize().height;
      for (const sel of ['#dACheck', '#dNew']) {
        const b = await page.locator(sel).boundingBox();
        expect(b.y + b.height, `${sel} в пределах экрана`).toBeLessThanOrEqual(vh + 1);
      }
      await expect(page.locator('#dBCheck')).toBeHidden();
      await page.click('.drill-tab[data-drill="B"]');
      await expect(page.locator('#dACheck')).toBeHidden();
      await expect(page.locator('#dBCheck')).toBeVisible();
    });

    test('после проверки разбор виден на экране, подробный разбор прокручивается внутри панели', async ({ page }) => {
      await open(page, 'drill');
      await page.fill('#dA1', '5');
      await page.fill('#dA2', '5');
      await page.click('#dACheck');
      const vh = page.viewportSize().height;
      const fb = await page.locator('#dAfb').boundingBox();
      expect(fb.y).toBeGreaterThanOrEqual(0);
      expect(fb.y + fb.height).toBeLessThanOrEqual(vh + 1);
      const before = await page.evaluate(() => document.documentElement.scrollHeight);
      await page.locator('#dAfb .hint-more summary').click();
      const after = await page.evaluate(() => document.documentElement.scrollHeight);
      expect(after - before, 'раскрытие разбора растягивает страницу не больше чем на 15% экрана').toBeLessThanOrEqual(vh * 0.15);
    });

    test('«Правило единиц»: переключение, проверка и новый вопрос', async ({ page }) => {
      await open(page, 'drill');
      await page.click('.drill-tab[data-drill="B"]');
      await expect(page.locator('#dPanelB')).toBeVisible();
      await expect(page.locator('#dPanelA')).toBeHidden();

      await page.fill('#dB1', '5');
      await page.click('#dBCheck');
      await expect(page.locator('#dBfb')).not.toBeEmpty();

      await page.click('#dNew');
      await expect(page.locator('#dBfb')).toBeEmpty();
      await expect(page.locator('#dB1')).toHaveValue('');
    });
  });

  test.describe('Дуэль', () => {
    test('«Играть» считает равновесие и ведёт раунд до результата', async ({ page }) => {
      await open(page, 'duel');
      const vh = page.viewportSize().height;
      const startBox = await page.locator('#dStart').boundingBox();
      expect(startBox.y + startBox.height, 'кнопка «Играть» на экране').toBeLessThanOrEqual(vh + 1);
      await page.click('#dStart');
      await expect(page.locator('#dPlay [data-i]').first()).toBeVisible({ timeout: 60_000 });
      await expect(page.locator('#dOpen table')).toBeVisible();
      // ходим первой доступной ставкой, пока раунд не закончится «Не верю!»
      for (let i = 0; i < 12; i++) {
        const done = await page.locator('#dPlay').innerText();
        if (/выиграли раунд|проиграли раунд/.test(done)) break;
        const moves = page.locator('#dPlay [data-i]');
        await moves.nth((await moves.count()) - 1).click();   // последняя кнопка — «Не верю!» или самая высокая ставка
      }
      await expect(page.locator('#dPlay')).toContainText('раунд');
      await expect(page.locator('#dPlay')).toContainText('Сессия: партий 1');
    });

    test('таблица равновесия не растягивает страницу вбок', async ({ page }) => {
      await open(page, 'duel');
      await page.click('#dSolve');
      await expect(page.locator('#dOpen table')).toBeVisible({ timeout: 60_000 });
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });

  test.describe('Профиль', () => {
    const seedGames = (page) => page.evaluate(() => {
      const now = Date.now();
      localStorage.setItem('perudo.games', JSON.stringify(Array.from({ length: 15 }, (_, i) =>
        ({ ts: now - i * 3600000, players: 4, rounds: 12 + i, won: i % 2 === 0, decisions: 30 + i }))));
    });

    test('«Профиль» — последняя вкладка в ленте разделов', async ({ page }) => {
      const names = await page.locator('#mainNav .tab-btn').evaluateAll((b) => b.map((x) => x.dataset.t));
      expect(names.at(-1)).toBe('stats');
      expect(names).toEqual(['game', 'train', 'drill', 'calc', 'duel', 'sim', 'stats']);
    });

    test('таблица партий помещается в карточку, кнопки доступны', async ({ page }) => {
      await seedGames(page);
      await open(page, 'stats');
      await page.locator('#stGamesBox > summary').click();
      await expect(page.locator('#stGames .game-list')).toBeVisible();
      expect(await page.locator('#stGames').evaluate((e) => e.scrollWidth <= e.clientWidth + 1)).toBe(true);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await openStatsTab(page, 'data');
      for (const sel of ['#stExport', '#stClear']) {
        const b = await page.locator(sel).boundingBox();
        expect(b.height).toBeGreaterThanOrEqual(44);
      }
    });
  });

  test.describe('Симуляция', () => {
    test('запуск Монте-Карло показывает таблицу рядом с формулой, кнопка всегда на экране', async ({ page }) => {
      await open(page, 'sim');
      const vh = page.viewportSize().height;
      let b = await page.locator('#sGo').boundingBox();
      expect(b.y + b.height).toBeLessThanOrEqual(vh + 1);
      await page.fill('#sR', '2000');
      await page.click('#sGo');
      await expect(page.locator('#sOut table')).toBeVisible();
      await expect(page.locator('#sOut th').nth(2)).toHaveText('Формула');
      b = await page.locator('#sGo').boundingBox();
      expect(b.y + b.height).toBeLessThanOrEqual(vh + 1);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    });
  });

  test.describe('Резервная копия', () => {
    const KEYS = {
      stats: 'perudo.userProfile', games: 'perudo.games', settings: 'perudo.settings',
      memory: 'perudo.botMemory', duel: 'perudo.duelStats',
    };
    const seed = (page) => page.evaluate((K) => {
      localStorage.setItem(K.stats, JSON.stringify({ n: 5, good: 4, totalGames: 0, totalWins: 0, totalDecisions: 0, goodDecisions: 0, byMode: { classic: { n: 5, good: 4 } }, drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } } }));
      localStorage.setItem(K.games, JSON.stringify([{ ts: 1700000000000, players: 4, startDice: 5, rounds: 8, won: true, decisions: 20, calza: false, palifico: false }]));
      localStorage.setItem(K.settings, JSON.stringify({ assistMode: 'game', botSpeed: 'fast' }));
      localStorage.setItem(K.duel, JSON.stringify({ games: 2, wins: 1, moves: 4, dev: 0 }));
    }, KEYS);
    const dump = (page) => page.evaluate((K) => Object.fromEntries(
      Object.entries(K).map(([n, k]) => [n, JSON.parse(localStorage.getItem(k) || 'null')])), KEYS);

    test('экспорт содержит настройки и все данные в формате perudo-backup', async ({ page }) => {
      await seed(page);
      await page.reload();
      await open(page, 'stats');
      await openStatsTab(page, 'data');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#stExport')]);
      expect(download.suggestedFilename()).toMatch(/^perudo-backup-\d{4}-\d{2}-\d{2}\.json$/);
      const text = readFileSync(await download.path(), 'utf8');
      const b = JSON.parse(text);
      expect(b.format).toBe('perudo-backup');
      expect(b.version).toBe(2);
      expect(b.data[KEYS.settings]).toEqual({ assistMode: 'game', botSpeed: 'fast' });
      expect(b.data[KEYS.stats].n).toBe(5);
      expect(b.data[KEYS.duel].games).toBe(2);
    });

    test('импорт возвращает данные после «Сбросить всё»', async ({ page }) => {
      await seed(page);
      await page.reload();
      await open(page, 'stats');
      await openStatsTab(page, 'data');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#stExport')]);
      const file = await download.path();
      const before = await dump(page);

      page.once('dialog', (d) => d.accept());
      await page.click('#stClear');
      expect((await dump(page)).stats.n).toBe(0);

      page.once('dialog', (d) => d.accept());
      await page.setInputFiles('#stImportFile', file);
      await page.waitForFunction(() => document.querySelector('#stBackupMsg')?.textContent.includes('восстановлены'));
      const after = await dump(page);
      expect(after.stats).toEqual(before.stats);
      expect(after.games).toEqual(before.games);
      expect(after.settings).toEqual(before.settings);
      expect(after.duel).toEqual(before.duel);
      await expect(page.locator('#stats')).toBeVisible();
    });

    test('«Сбросить всё» стирает и сохранённые раунды', async ({ page }) => {
      await seed(page);
      await page.evaluate(() => localStorage.setItem('perudo.rounds', JSON.stringify([{
        id: 'g-r1', ts: 1, round: 1, wild: true, me: 0, dice: [1, 1], styles: [null, 'smart'],
        hands: [[2], [3]], bids: [{ s: 0, q: 1, f: 2 }], end: { kind: 'dudo', by: 1, bidder: 0, actual: 1, ok: true },
      }])));
      await page.reload();
      await open(page, 'stats');
      await openStatsTab(page, 'data');
      page.once('dialog', (d) => d.accept());
      await page.click('#stClear');
      expect(await page.evaluate(() => localStorage.getItem('perudo.rounds'))).toBeNull();
    });

    test('отмена в окне подтверждения ничего не меняет', async ({ page }) => {
      await seed(page);
      await page.reload();
      await open(page, 'stats');
      await openStatsTab(page, 'data');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#stExport')]);
      const file = await download.path();
      await page.evaluate((k) => localStorage.setItem(k, JSON.stringify({ n: 99, good: 1, byMode: {}, drill: {} })), KEYS.stats);
      page.once('dialog', (d) => d.dismiss());
      await page.setInputFiles('#stImportFile', file);
      await expect(page.locator('#stBackupMsg')).toHaveText('Импорт отменён.');
      expect((await dump(page)).stats.n).toBe(99);
    });

    test('чужой файл отклоняется с понятным сообщением, данные целы', async ({ page }) => {
      await seed(page);
      await page.reload();
      await open(page, 'stats');
      await openStatsTab(page, 'data');
      await page.setInputFiles('#stImportFile', { name: 'x.json', mimeType: 'application/json', buffer: Buffer.from('{"hello":1}') });
      await expect(page.locator('#stBackupMsg')).toContainText('не копия данных Перудо');
      await page.setInputFiles('#stImportFile', { name: 'y.json', mimeType: 'application/json', buffer: Buffer.from('не json') });
      await expect(page.locator('#stBackupMsg')).toContainText('не JSON');
      expect((await dump(page)).stats.n).toBe(5);
    });

    test('файл с повреждёнными записями: сообщается число пропущенных, годное восстанавливается', async ({ page }) => {
      await seed(page);
      await page.reload();
      await open(page, 'stats');
      await openStatsTab(page, 'data');
      const file = {
        format: 'perudo-backup', version: 2, exportedAt: 1700000000000,
        data: {
          'perudo.userProfile': { n: 7, good: 3, byMode: { classic: { n: 7, good: 3 }, junk: 'x' } },
          'perudo.games': [
            { ts: 1700000000000, players: 4, rounds: 8, won: true, decisions: 20 },
            { ts: 'вчера' }, 42,
          ],
        },
      };
      let confirmText = '';
      page.once('dialog', (d) => { confirmText = d.message(); d.accept(); });
      await page.setInputFiles('#stImportFile', { name: 'half.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(file)) });
      await page.waitForFunction(() => document.querySelector('#stBackupMsg')?.textContent.includes('восстановлены'));
      expect(confirmText).toContain('повреждённые записи (3)');
      await expect(page.locator('#stBackupMsg')).toContainText('Пропущено повреждённых записей: 3');
      const after = await dump(page);
      expect(after.stats.n).toBe(7);
      expect(Object.keys(after.stats.byMode)).toEqual(['classic']);
      expect(after.games).toHaveLength(1);
    });

    test('игрок (имя и аватар) входит в копию, возвращается при импорте и стирается «Сбросить всё»', async ({ page }) => {
      const player = { name: 'Анна', avatar: { type: 'emoji', value: '🦊' } };
      await seed(page);
      await page.evaluate((v) => localStorage.setItem('perudo.player', JSON.stringify(v)), player);
      await page.reload();
      await open(page, 'stats');
      await openStatsTab(page, 'data');
      const [download] = await Promise.all([page.waitForEvent('download'), page.click('#stExport')]);
      const file = await download.path();
      expect(JSON.parse(readFileSync(file, 'utf8')).data['perudo.player']).toEqual(player);

      page.once('dialog', (d) => d.accept());
      await page.click('#stClear');
      expect(await page.evaluate(() => localStorage.getItem('perudo.player'))).toBeNull();

      page.once('dialog', (d) => d.accept());
      await page.setInputFiles('#stImportFile', file);
      await page.waitForFunction(() => document.querySelector('#stBackupMsg')?.textContent.includes('восстановлены'));
      expect(await page.evaluate(() => JSON.parse(localStorage.getItem('perudo.player')))).toEqual(player);
    });

    test('старая копия (версия 1) читается', async ({ page }) => {
      await open(page, 'stats');
      await openStatsTab(page, 'data');
      const old = { schemaVersion: 1, exportedAt: 1700000000000, stats: { n: 7, good: 6, byMode: {}, drill: {} }, queue: [], games: [], duel: { games: 1, wins: 1, moves: 2, dev: 0 } };
      page.once('dialog', (d) => d.accept());
      await page.setInputFiles('#stImportFile', { name: 'old.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(old)) });
      await page.waitForFunction(() => document.querySelector('#stBackupMsg')?.textContent.includes('восстановлены'));
      expect((await dump(page)).stats.n).toBe(7);
    });
  });

  test.describe('Слабые места в «Профиле»', () => {
    const seedTags = (page, byTag) => page.evaluate((bt) => {
      localStorage.setItem('perudo.userProfile', JSON.stringify({ n: 0, good: 0, byMode: {}, byTag: bt,
        drill: { A: { n: 0, good: 0 }, B: { n: 0, good: 0 } } }));
    }, byTag);

    test('пустой профиль: подсказка, кнопок нет', async ({ page }) => {
      await open(page, 'stats');
      await expect(page.locator('#stSkills')).toContainText('Навыки');
      await expect(page.locator('#stSkills')).toContainText('после нескольких партий');
      await expect(page.locator('#stSkills .skill-train')).toHaveCount(0);
    });

    test('навыки по группам с числом решений; кнопка только у тем с режимом; мало данных — отдельной группой', async ({ page }) => {
      await seedTags(page, {
        endgame: { n: 10, good: 3 }, dudo: { n: 12, good: 6 }, lastDie: { n: 4, good: 0 },
      });
      await page.reload();
      await open(page, 'stats');
      const groups = page.locator('#stSkills .skill-group');
      await expect(groups).toHaveCount(2 + 1);                       // нестабильно, нужно поработать, мало данных
      await expect(groups.nth(0)).toContainText('Есть над чем поработать');
      await expect(groups.nth(0)).toContainText('Проверки ставок');
      await expect(groups.nth(0).locator('.skill-train')).toHaveCount(0);   // у проверок ставок нет режима
      await expect(groups.nth(1)).toContainText('Слабые места');
      await expect(groups.nth(1)).toContainText('Эндшпиль');
      await expect(groups.nth(1)).toContainText('10 решений');
      await expect(groups.nth(1).locator('.skill-train')).toBeVisible();
      await expect(groups.nth(2)).toContainText('Мало данных');
      await expect(groups.nth(2)).toContainText('Игра на последнем кубике');
      await expect(groups.nth(2)).toContainText('4 решения');
    });

    test('«Тренировать» открывает тренажёр в нужном режиме', async ({ page }) => {
      await seedTags(page, { palifico: { n: 9, good: 2 } });
      await page.reload();
      await open(page, 'stats');
      await page.locator('#stSkills .skill-train').click();
      await expect(page.locator('#tMode')).toHaveValue('nowild');
      await expect(page.locator('#tDudo')).toBeVisible();
    });

    test('«Сбросить всё» очищает блок', async ({ page }) => {
      await seedTags(page, { endgame: { n: 10, good: 3 } });
      await page.reload();
      await open(page, 'stats');
      await expect(page.locator('#stSkills .skill-card')).toHaveCount(1);
      await openStatsTab(page, 'data');
      page.once('dialog', (d) => d.accept());
      await page.locator('#stClear').click();
      await openStatsTab(page, 'results');
      await expect(page.locator('#stSkills .skill-card')).toHaveCount(0);
    });
  });

  test.describe('«Лестница ставок» в «Тренажёре»', () => {
    const LADDER = {
      mode: 'ladder', n: 14, h: [5, 1, 2, 3], f: 5, q: 5, streak: 0, wild: true, ks: [3, 4, 3], names: ['Анна', 'Иван', 'Ольга'],
      bids: [{ s: 0, q: 3, f: 5 }, { s: 1, q: 4, f: 5 }, { s: 2, q: 5, f: 5 }],
    };
    const pickLadder = async (page) => {
      await open(page, 'train');
      await page.click('.trainer-settings-more summary');
      await page.locator('#tModePick [data-mode="ladder"]').click();
      await expect(page.locator('#tMode')).toHaveValue('ladder');
    };
    const queue = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('perudo.trainingQueue') || '[]'));

    test('показана история торгов, подпись «История ставок», описание режима', async ({ page }) => {
      await pickLadder(page);
      await expect(page.locator('#tBidLabel')).toHaveText('История ставок');
      const n = await page.locator('#tBid .read-bid').count();
      expect(n).toBeGreaterThanOrEqual(3);
      expect(n).toBeLessThanOrEqual(5);
      await expect(page.locator('#tBid .read-bid').last()).toContainText('последняя');
      await expect(page.locator('#tInfo')).toContainText('Соперников');
      await expect(page.locator('#tDesc')).toContainText('Несколько соперников');
    });

    test('ситуация одной панелью: кубик в ставке того же размера, что в руке, ставка без рамки; параметры под панелью', async ({ page }) => {
      await open(page, 'train');
      const hand = await page.locator('#tHand .die').first().boundingBox();
      const bid = await page.locator('#tBid .die').boundingBox();
      expect(Math.round(bid.width)).toBe(Math.round(hand.width));
      expect(Math.round(bid.height)).toBe(Math.round(hand.height));
      await expect(page.locator('#tSit .tm-cap')).toHaveText(['Ваши кубики', 'Ставка соперника']);
      await expect(page.locator('#tBid .chip')).toHaveCount(0);
      await expect(page.locator('#tInfo .chip.is-param').first()).toHaveText(/^На столе \d+ куб/);
      const [sit, info] = await Promise.all([page.locator('#tSit').boundingBox(), page.locator('#tInfo').boundingBox()]);
      expect(info.y).toBeGreaterThanOrEqual(sit.y + sit.height);   // параметры ниже панели
    });

    test('у обычной ситуации подписи «Ставка соперника» и параметры стола, у «Лестницы» — «История ставок»', async ({ page }) => {
      await open(page, 'train');
      await expect(page.locator('#tBidLabel')).toHaveText('Ставка соперника');
      await expect(page.locator('#tInfo')).toContainText('На столе');
      await expect(page.locator('#tInfo')).toContainText('Единицы');
      await expect(page.locator('#tInfo')).not.toContainText('Соперников');   // число соперников — только в «Лестнице»
      await pickLadder(page);
      await expect(page.locator('#tBidLabel')).toHaveText('История ставок');
      await expect(page.locator('#tDescName')).toHaveText('Лестница ставок (история торгов)');
      await expect(page.locator('#tDesc')).toContainText('предыдущих ставок');
    });

    test('«Не верю» даёт разбор с двумя шансами без списка вариантов хода', async ({ page }) => {
      await pickLadder(page);
      await page.click('#tDudo');
      await expect(page.locator('#tFb')).toContainText('По вашим кубикам');
      await expect(page.locator('#tFb')).toContainText('с учётом стола');
      await expect(page.locator('#tFb')).toContainText('приблизительная');
      await expect(page.locator('#tFb .trainer-all')).toHaveCount(0);
      expect(await page.locator('#tFb').textContent()).not.toMatch(/обманщик|врёт/i);
      await page.click('#tNext');
      await expect(page.locator('#tFb')).toBeEmpty();
      await expect(page.locator('#tBid .read-bid').first()).toBeVisible();
    });

    test('«Ставлю» оценивает новую ставку с учётом стола', async ({ page }) => {
      await pickLadder(page);
      await page.click('#tRaise');
      await expect(page.locator('#tFb')).toContainText('с учётом стола верна с шансом');
      await expect(page.locator('#tFb')).toContainText('По вашим кубикам');
    });

    test('ответ записывается в тему «торги с несколькими соперниками» (по одному на ответ)', async ({ page }) => {
      const tag = () => page.evaluate(() => (JSON.parse(localStorage.getItem('perudo.userProfile') || 'null')?.byTag || {}).ladder || null);
      await pickLadder(page);
      await page.click('#tDudo');
      await expect(page.locator('#tFb')).toContainText('По вашим кубикам');
      const t = await tag();
      expect(t.n).toBe(1);
      expect([0, 1]).toContain(t.good);
      await page.click('#tNext');
      await page.click('#tRaise');
      await expect(page.locator('#tFb')).toContainText('с учётом стола верна с шансом');
      expect((await tag()).n).toBe(2);
    });

    test('«Навыки»: слабая тема торгов ведёт кнопкой в режим «Лестница»', async ({ page }) => {
      await page.evaluate(() => localStorage.setItem('perudo.userProfile', JSON.stringify({ byTag: { ladder: { n: 10, good: 4 } } })));
      await page.reload();
      await open(page, 'stats');
      const item = page.locator('#stSkills .skill-card', { hasText: 'Торги с несколькими соперниками' });
      await expect(item).toContainText('40\u00a0%');
      await item.locator('.skill-train').click();
      await expect(page.locator('#tMode')).toHaveValue('ladder');
      await expect(page.locator('#tBidLabel')).toHaveText('История ставок');
    });

    test('ошибка уходит в очередь вместе с историей торгов', async ({ page }) => {
      await page.addInitScript(() => { Math.random = () => 0; });   // одна и та же ситуация при каждом запуске
      await page.reload();
      await pickLadder(page);
      await page.evaluate(() => { document.querySelector('#tT').value = '50'; });   // ставка верна с шансом 26 %: «Не верю» проходит порог, повышение — нет
      await page.fill('#tQ', '6');
      await page.evaluate(() => { document.querySelector('#tF').value = '2'; document.querySelector('#tF').dispatchEvent(new Event('change', { bubbles: true })); });
      const shownNames = (await page.locator('#tBid .read-bid-who').allTextContents()).map((t) => t.replace(' (последняя)', ''));
      await page.click('#tRaise');
      await expect(page.locator('#tFb')).toContainText('Сомнительное решение');
      const q = await queue(page);
      expect(q).toHaveLength(1);
      expect(q[0].mode).toBe('ladder');
      expect(q[0].names).toHaveLength(q[0].ks.length);               // повтор покажет тех же ботов
      shownNames.forEach((n) => expect(q[0].names).toContain(n));
      expect(q[0].bids.length).toBeGreaterThanOrEqual(3);
      expect(q[0].ks.length).toBeGreaterThanOrEqual(2);
      expect(q[0].q).toBe(q[0].bids.at(-1).q);
    });

    test('в истории ставок имена ботов вместо «Соперник N»: разные у разных соперников; ошибка уносит те же имена в очередь', async ({ page }) => {
      await open(page, 'train');
      await pickLadder(page);
      const shown = await page.locator('#tBid .read-bid-who').allTextContents();
      expect(shown.length).toBeGreaterThanOrEqual(3);
      shown.forEach((t) => expect(t).not.toMatch(/^Соперник/));
      const names = shown.map((t) => t.replace(' (последняя)', ''));
      const authors = await page.evaluate(() => document.querySelectorAll('#tBid .read-bid').length);
      expect(authors).toBe(shown.length);
      // у одного и того же автора одно имя; у разных авторов имена не повторяются
      const info = await page.locator('#tInfo').textContent();
      const opponents = +info.match(/Соперников\s*(\d+)/)[1];
      expect(new Set(names).size).toBeLessThanOrEqual(opponents);
      expect(new Set(names).size).toBeGreaterThanOrEqual(2);
    });

    test('повтор из очереди показывает ту же историю и помечен «повтор»', async ({ page }) => {
      await page.evaluate((it) => localStorage.setItem('perudo.trainingQueue', JSON.stringify([it])), LADDER);
      await page.addInitScript(() => { Math.random = () => 0; });
      await page.reload();
      await pickLadder(page);
      await expect(page.locator('#tInfo .trainer-repeat')).toBeVisible();
      await expect(page.locator('#tBid .read-bid')).toHaveCount(3);
      await expect(page.locator('#tBid .read-bid').last()).toContainText('Ольга (последняя)');
      await expect(page.locator('#tBid .read-bid-who').first()).toHaveText('Анна');
      // ставка верна с шансом 92 %, «Не верю» сработает с шансом 8 %: при пороге 5 % это верное решение
      await page.evaluate(() => { document.querySelector('#tT').value = '5'; });
      await page.click('#tDudo');
      await expect(page.locator('#tFb')).toContainText('Хорошее решение');
    });

    test('нет хода, проходящего порог: верным считается ход с наибольшим шансом, как в других режимах', async ({ page }) => {
      // фиксированная ситуация: ставка 5×5 с учётом стола верна с шансом 92 %, лучшее повышение 6×5 — 77 %; при пороге 90 % ходов нет
      await page.evaluate((it) => localStorage.setItem('perudo.trainingQueue', JSON.stringify([it])), LADDER);
      await page.addInitScript(() => { Math.random = () => 0; });
      await page.reload();
      await pickLadder(page);
      await page.evaluate(() => { document.querySelector('#tT').value = '90'; });
      await page.click('#tDudo');                                  // «Не верю» слабее повышения: неверно, и разбор называет лучший ход
      await expect(page.locator('#tFb .tm-plaque-title')).toHaveText('Сомнительное решение');
      await expect(page.locator('#tFb')).toContainText('ни один ход не проходит порог');
      await expect(page.locator('#tFb')).toContainText('Верным было бы повышение');
      await page.click('#tNext');
      await page.evaluate((it) => localStorage.setItem('perudo.trainingQueue', JSON.stringify([it])), LADDER);
      await page.reload();
      await pickLadder(page);
      await page.evaluate(() => { document.querySelector('#tT').value = '90'; });
      await page.fill('#tQ', '6');
      await page.evaluate(() => { document.querySelector('#tF').value = '5'; document.querySelector('#tF').dispatchEvent(new Event('change', { bubbles: true })); });
      await page.click('#tRaise');
      await expect(page.locator('#tFb .tm-plaque-title')).toHaveText('Хорошее решение');
      await expect(page.locator('#tFb')).toContainText('ни один ход не проходит порог');
    });

    test('повтор показывает причину и «N из 2 успешных повторов»; верный ответ засчитывается и убирает ситуацию из очереди', async ({ page }) => {
      await page.evaluate((it) => localStorage.setItem('perudo.trainingQueue', JSON.stringify([{ ...it, streak: 1 }])), LADDER);
      await page.addInitScript(() => { Math.random = () => 0; });
      await page.reload();
      await pickLadder(page);
      await expect(page.locator('#tInfo .trainer-repeat')).toContainText('1 из 2 успешных повторов');
      await expect(page.locator('#tRepeatNote')).toBeVisible();
      await expect(page.locator('#tRepeatNote')).toContainText('раньше решение в ней было неудачным');
      await page.evaluate(() => { document.querySelector('#tT').value = '5'; });
      await page.click('#tDudo');
      await expect(page.locator('#tFb .trainer-repeat-note')).toContainText('убрана из очереди повторов');
      const q = await page.evaluate(() => JSON.parse(localStorage.getItem('perudo.trainingQueue') || '[]'));
      expect(q).toHaveLength(0);
    });

    test('ошибка на повторе сбрасывает счёт и сообщает об этом', async ({ page }) => {
      await page.evaluate((it) => localStorage.setItem('perudo.trainingQueue', JSON.stringify([{ ...it, streak: 1 }])), LADDER);
      await page.addInitScript(() => { Math.random = () => 0; });
      await page.reload();
      await pickLadder(page);
      await page.evaluate(() => { document.querySelector('#tT').value = '95'; });
      await page.click('#tRaise');   // при пороге 0.95 повышение заведомо неверно
      await expect(page.locator('#tFb .trainer-repeat-note')).toContainText('Счёт повторов сброшен: 0 из 2');
      const q = await page.evaluate(() => JSON.parse(localStorage.getItem('perudo.trainingQueue') || '[]'));
      expect(q).toHaveLength(1);
      expect(q[0].streak).toBe(0);
    });

    test('на новой ситуации (не повторе) пояснения о повторе нет', async ({ page }) => {
      await pickLadder(page);
      await expect(page.locator('#tRepeatNote')).toBeHidden();
    });

    test('испорченная запись лестницы в очереди не ломает тренажёр', async ({ page }) => {
      await page.evaluate(() => localStorage.setItem('perudo.trainingQueue', JSON.stringify([
        { mode: 'ladder', n: 14, h: [5], f: 5, q: 5, streak: 0, ks: [3], bids: [] }])));
      await page.reload();
      await pickLadder(page);
      await expect(page.locator('#tBid .read-bid').first()).toBeVisible();
      await expect(page.locator('#tInfo .trainer-repeat')).toHaveCount(0);
    });
  });

  test.describe('Пауза между повторами в «Тренажёре»', () => {
    const repeatVisible = (page) => page.locator('#tInfo .trainer-repeat').isVisible();
    // Случайные числа выключены: повтор берётся всякий раз, когда он разрешён.
    const noRandom = (page) => page.addInitScript(() => { Math.random = () => 0; });

    test('ошибка в новой ситуации возвращается не раньше чем через три другие', async ({ page }) => {
      await noRandom(page);
      await page.reload();
      await open(page, 'train');
      expect(await repeatVisible(page)).toBe(false);
      await page.evaluate(() => { document.querySelector('#tT').value = '50'; });   // при фиксированной ситуации «Не верю» на таком пороге — ошибка
      await page.locator('#tDudo').click();
      await expect(page.locator('#tFb')).toContainText('Сомнительное решение');
      for (let i = 1; i <= 3; i++) {
        // после ответа есть только «Новая ситуация» в разборе; дальше доступна обычная кнопка
        await page.locator(i === 1 ? '#tNext' : '#tNew').click();
        expect(await repeatVisible(page), `ситуация ${i} после ошибки`).toBe(false);
      }
      await page.locator('#tNew').click();
      expect(await repeatVisible(page)).toBe(true);
    });

    test('после показа повтора следующий — не раньше чем через три новые', async ({ page }) => {
      await page.evaluate(() => localStorage.setItem('perudo.trainingQueue', JSON.stringify([
        { mode: 'classic', n: 14, h: [2, 3, 4, 5, 6], f: 5, q: 7, streak: 0 }])));
      await noRandom(page);
      await page.reload();
      await open(page, 'train');
      expect(await repeatVisible(page), 'первая ситуация — повтор').toBe(true);
      for (let i = 1; i <= 3; i++) {
        await page.locator('#tNew').click();
        expect(await repeatVisible(page), `новая ${i}`).toBe(false);
      }
      await page.locator('#tNew').click();
      expect(await repeatVisible(page)).toBe(true);
    });
  });

  test.describe('Блок «Игрок» в «Профиле»', () => {
    const readPlayer = (page) => page.evaluate(() => JSON.parse(localStorage.getItem('perudo.player') || 'null'));

    test('по умолчанию имя не задано, аватар стандартный, «Убрать аватар» недоступна', async ({ page }) => {
      await open(page, 'stats');
      await openStatsTab(page, 'player');
      await expect(page.locator('#plName')).toHaveValue('');
      await expect(page.locator('#plName')).toHaveAttribute('placeholder', 'Вы');
      await expect(page.locator('#plEmojis [aria-checked="true"]')).toHaveCount(0);
      await expect(page.locator('#plAvatar svg')).toHaveCount(1);
      await expect(page.locator('#plClear')).toBeDisabled();
      expect(await readPlayer(page)).toBeNull();
    });

    test('имя сохраняется при вводе и после перезагрузки; лишнее обрезается', async ({ page }) => {
      await open(page, 'stats');
      await openStatsTab(page, 'player');
      await page.locator('#plName').fill('  Анна   Иванова  ');
      expect((await readPlayer(page)).name).toBe('Анна Иванова');
      await page.locator('#plName').fill('я'.repeat(40));
      expect((await readPlayer(page)).name).toBe('я'.repeat(20));       // maxlength поля
      await page.locator('#plName').fill('Анна');
      await page.reload();
      await open(page, 'stats');
      await openStatsTab(page, 'player');
      await expect(page.locator('#plName')).toHaveValue('Анна');
    });

    test('эмодзи-аватар выбирается, подсвечивается и убирается', async ({ page }) => {
      await open(page, 'stats');
      await openStatsTab(page, 'player');
      await openAvatarPicker(page);
      await page.locator('#plEmojis [data-emoji="🦊"]').click();
      await expect(page.locator('#plEmojis [data-emoji="🦊"]')).toHaveAttribute('aria-checked', 'true');
      await expect(page.locator('#plAvatar .seat-emoji')).toHaveText('🦊');
      expect((await readPlayer(page)).avatar).toEqual({ type: 'emoji', value: '🦊' });
      await page.locator('#plEmojis [data-emoji="🐼"]').click();
      await expect(page.locator('#plEmojis [aria-checked="true"]')).toHaveCount(1);
      await page.locator('#plClear').click();
      expect((await readPlayer(page)).avatar).toBeNull();
      await expect(page.locator('#plAvatar svg')).toHaveCount(1);
      await expect(page.locator('#plClear')).toBeDisabled();
    });

    test('выбор аватара свёрнут: видны имя и текущий аватар, сетка раскрывается и сворачивается', async ({ page }) => {
      await open(page, 'stats');
      await openStatsTab(page, 'player');
      const toggle = page.locator('#plToggle');
      await expect(toggle).toHaveText('Изменить аватар');
      await expect(toggle).toHaveAttribute('aria-expanded', 'false');
      await expect(page.locator('#plPicker')).toBeHidden();
      await expect(page.locator('#plAvatar')).toBeVisible();
      await toggle.click();
      await expect(page.locator('#plPicker')).toBeVisible();
      await expect(page.locator('#plEmojis .player-emoji')).toHaveCount(16);
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      await expect(toggle).toHaveText('Свернуть выбор');
      await toggle.click();
      await expect(page.locator('#plPicker')).toBeHidden();
    });

    test('действия с аватаром: «Выбрать фото» обычная, «Убрать аватар» тихая и предупреждающая, «Свернуть» тихая', async ({ page }) => {
      await open(page, 'stats');
      await openStatsTab(page, 'player');
      await page.locator('#plToggle').click();
      await expect(page.locator('#plToggle')).toHaveClass(/quiet-btn/);
      await expect(page.locator('#plClear')).toHaveClass(/quiet-btn/);
      await expect(page.locator('#plClear')).toHaveClass(/is-danger/);
      await expect(page.locator('#plPhoto')).not.toHaveClass(/quiet-btn/);
      const box = await page.locator('#stPlayer').boundingBox();
      const toggle = await page.locator('#plToggle').boundingBox();
      expect(toggle.width).toBeLessThan(box.width / 2);          // не растянута на всю карточку
    });

    test('выбранный аватар отличается от аватара в фокусе: рамка выбора и внешнее кольцо фокуса', async ({ page }) => {
      await open(page, 'stats');
      await openStatsTab(page, 'player');
      await page.locator('#plToggle').click();
      const [first, second] = [page.locator('#plEmojis .player-emoji').nth(0), page.locator('#plEmojis .player-emoji').nth(1)];
      await first.click();
      await second.focus();
      await page.keyboard.press('Shift+Tab');                    // фокус вернулся к первому: клавиатурный, а не мышиный
      await page.keyboard.press('Tab');
      await expect(second).toBeFocused();
      const css = (loc, prop) => loc.evaluate((el, p) => getComputedStyle(el)[p], prop);
      expect(await css(first, 'boxShadow')).not.toBe('none');   // у выбранного утолщённая рамка
      expect(await css(second, 'boxShadow')).toBe('none');      // у невыбранного в фокусе её нет
      expect(await css(second, 'outlineStyle')).toBe('solid');  // а кольцо фокуса есть
      expect(await css(first, 'outlineStyle')).not.toBe('solid');
    });

    test('фото сжимается до небольшого JPEG и показывается; не-картинка отклоняется', async ({ page }) => {
      await open(page, 'stats');
      await openStatsTab(page, 'player');
      await page.setInputFiles('#plFile', 'apple-touch-icon.png');
      await expect(page.locator('#plMsg')).toContainText('Фото сохранено');
      const a = (await readPlayer(page)).avatar;
      expect(a.type).toBe('photo');
      expect(a.value).toMatch(/^data:image\/jpeg;base64,/);
      expect(a.value.length).toBeLessThanOrEqual(12000);
      await expect(page.locator('#plAvatar img.seat-photo')).toBeVisible();

      await page.setInputFiles('#plFile', { name: 'x.txt', mimeType: 'text/plain', buffer: Buffer.from('привет') });
      await expect(page.locator('#plMsg')).toContainText('Это не картинка');
      expect((await readPlayer(page)).avatar).toEqual(a);               // прежний аватар цел
      await page.setInputFiles('#plFile', { name: 'bad.png', mimeType: 'image/png', buffer: Buffer.from('не картинка') });
      await expect(page.locator('#plMsg')).toContainText('Не удалось прочитать');
      expect((await readPlayer(page)).avatar).toEqual(a);
    });

    test('«Сбросить всё» очищает профиль и поля', async ({ page }) => {
      await open(page, 'stats');
      await openStatsTab(page, 'player');
      await page.locator('#plName').fill('Анна');
      await openAvatarPicker(page);
      await page.locator('#plEmojis [data-emoji="🦊"]').click();
      await openStatsTab(page, 'data');
      page.once('dialog', (d) => { expect(d.message()).toContain('профиль игрока'); d.accept(); });
      await page.locator('#stClear').click();
      await openStatsTab(page, 'player');
      await expect(page.locator('#plName')).toHaveValue('');
      await expect(page.locator('#plEmojis [aria-checked="true"]')).toHaveCount(0);
      expect(await readPlayer(page)).toBeNull();
    });
  });
});
