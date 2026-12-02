"""Измеритель вёрстки учебных вкладок: Калькулятор, Тренажёр, Упражнения.

Запуск (из корня проекта):  python3 -m tests.layout_audit [--json]

Печатает таблицу показателей на пяти размерах экрана. Сам ничего не проверяет:
пороги проверяет tests/test_learning_layout.py (он использует measure_all отсюда).
Таблицу удобно смотреть глазами при правках вёрстки.

Показатели на каждое состояние вкладки:
  hscroll   — у страницы есть горизонтальная прокрутка (1/0);
  small     — элементов управления меньше 44×44 px (чекбоксы не считаются);
  font<16   — полей ввода и списков с шрифтом меньше 16 px;
  doc/vh    — высота страницы к высоте экрана, в процентах;
  result    — нижний край результата относительно низа экрана (px, минус значит
              «помещается»; плюс — уходит за экран).
"""
import functools
import http.server
import json
import os
import re
import sys
import threading

from playwright.sync_api import sync_playwright

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

# (ширина, высота, касания). Заказчик: 360×640, 390×844, 844×390, 768×1024, 1366×768.
VIEWPORTS = [(360, 640, True), (390, 844, True), (844, 390, True), (768, 1024, False), (1366, 768, False)]

# Одинаковые «случайные» кубики при каждом запуске, чтобы цифры можно было сравнивать.
SEED = "let s = 7; Math.random = () => { s = (s * 16807) % 2147483647; return s / 2147483647; };"

GAMES_SEED = """(() => { const now = Date.now();
  localStorage.setItem('perudo.games', JSON.stringify(Array.from({ length: 15 }, (_, i) =>
    ({ ts: now - i * 3600000, players: 4, rounds: 12 + i, won: i % 2 === 0, decisions: 30 + i })))); })()"""

MEASURE = """(resultSel) => {
  const vw = innerWidth, vh = innerHeight;
  // Открытое модальное окно измеряется само, иначе — видимый раздел
  const sec = document.querySelector('dialog[open]')
    || [...document.querySelectorAll('main > section')].find((s) => !s.classList.contains('hide'));
  const visible = (e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e);
    return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && e.offsetParent !== null; };
  const controls = [...sec.querySelectorAll('button, input, select, summary, [role=tab]')].filter(visible);
  // Флажки и переключатели лежат внутри крупной подписи (label), она и есть зона касания; её размер проверяют отдельные тесты
  const boxy = (e) => e.type === 'checkbox' || e.type === 'radio';
  const small = controls.filter((e) => { const r = e.getBoundingClientRect();
    return !boxy(e) && (r.height < 44 || r.width < 44); }).length;
  const font = controls.filter((e) => ['INPUT', 'SELECT'].includes(e.tagName) && !boxy(e)
    && parseFloat(getComputedStyle(e).fontSize) < 16).length;
  const res = sec.querySelector(resultSel);
  const resBottom = res && visible(res) ? Math.round(res.getBoundingClientRect().bottom - vh) : null;
  return { hscroll: document.documentElement.scrollWidth > vw + 1 ? 1 : 0, small, font,
           docPct: Math.round(document.documentElement.scrollHeight / vh * 100), result: resBottom };
}"""


WEAK_SEED = """() => {
  const p = JSON.parse(localStorage.getItem('perudo.userProfile') || '{}');
  p.byTag = { endgame: { n: 12, good: 3 }, palifico: { n: 9, good: 4 }, dudo: { n: 30, good: 18 },
              lastDie: { n: 3, good: 1 } };
  localStorage.setItem('perudo.userProfile', JSON.stringify(p));
  localStorage.setItem('perudo.player', JSON.stringify({ name: 'Максимилиан Игоревич', avatar: { type: 'emoji', value: '🦊' } }));
}"""


# Сохранённый раунд для упражнения «Читай вскрытие»: четыре игрока по пять кубиков, три вопроса.
READ_SEED = """() => localStorage.setItem('perudo.rounds', JSON.stringify([1, 2, 3, 4, 5].map((n) => ({
  id: 'layout-r' + n, ts: 1, round: n, wild: true, me: 0, dice: [5, 5, 5, 5], styles: [null, null, null, null],
  hands: [[2, 3, 5, 6, 4], [5, 5, 1, 3, 2], [4, 6, 2, 2, 3], [6, 6, 3, 1, 4]],
  bids: [{ s: 2, q: 2, f: 4 }, { s: 3, q: 3, f: 6 }, { s: 0, q: 3, f: 4 }, { s: 1, q: 3, f: 5 }],
  end: { kind: 'dudo', by: 0, bidder: 1, actual: 5, ok: true } }))))"""


# Самая длинная лестница ставок (пять ставок, четыре соперника) в очереди повторов тренажёра.
LADDER_SEED = """() => localStorage.setItem('perudo.trainingQueue', JSON.stringify([{
  mode: 'ladder', n: 22, h: [5, 1, 2, 3, 6], f: 5, q: 8, streak: 0, wild: true, ks: [4, 4, 5, 4],
  bids: [{ s: 0, q: 3, f: 5 }, { s: 1, q: 4, f: 5 }, { s: 2, q: 5, f: 6 }, { s: 3, q: 7, f: 5 }, { s: 0, q: 8, f: 5 }] }]))"""


# Постоянный игрок уже выбрал режим: окно «Как вы будете играть?» не открывается.
# Тема для замеров: PERUDO_THEME=dark|light (по умолчанию — как в приложении). Нужна, чтобы проверить вёрстку в тёмной теме.
THEME = os.environ.get("PERUDO_THEME", "")
THEME_SEED = (
    "(() => { const s = JSON.parse(localStorage.getItem('perudo.settings') || '{}'); s.theme = '%s'; "
    "localStorage.setItem('perudo.settings', JSON.stringify(s)); })();" % THEME
    if THEME in ("dark", "light") else ""
)

GUEST_SEED = "if (!localStorage.getItem('perudo.device')) localStorage.setItem('perudo.device', '{\"account\":\"guest\",\"firstRunHidden\":true}');"

# Вход в облако выполнен, на устройстве есть партии, а в облаке другая копия: окно выбора и блок «Игрок» с выбором.
CLOUD_SEED = """() => {
  localStorage.setItem('perudo.cloud', JSON.stringify({ token: 'y0_layout_token_0123456789', expiresAt: Date.now() + 86400000, syncedExportedAt: 1 }));
  sessionStorage.setItem('perudo.importNotice', 'Откройте «Профиль».');   // страница откроется на этой вкладке
}"""
CLOUD_FILE = json.dumps({"format": "perudo-backup", "version": 2, "exportedAt": 1700000000000,
                         "data": {"perudo.player": {"name": "Облако", "avatar": None}}})
CORS = {"access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*"}


def _stub_cloud(ctx):
    """Яндекс Диск без сети: ссылки на скачивание и сам файл."""
    def api(route):
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=CORS)
        return route.fulfill(status=200, headers=CORS, content_type="application/json",
                             body=json.dumps({"href": "https://downloader.stub.test/file"}))

    def file(route):
        if route.request.method == "OPTIONS":
            return route.fulfill(status=204, headers=CORS)
        return route.fulfill(status=200, headers=CORS, content_type="application/json", body=CLOUD_FILE)

    ctx.route("https://cloud-api.yandex.net/**", api)
    ctx.route("https://downloader.stub.test/**", file)


class _Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def _tab(page, name):
    # Ошибка облака остаётся на экране, пока её не закроют, и сдвигает страницу вниз; замеры вкладок делаем без неё
    page.evaluate("document.querySelector('#clToastClose')?.click()")
    btn = page.locator(f'.tab-btn[data-t="{name}"]')
    if not btn.is_visible():
        page.locator(".hud-menu:visible").click()
    btn.click()


def measure_all(base_url, browser):
    rows = []
    for w, h, touch in VIEWPORTS:
        ctx = browser.new_context(viewport={"width": w, "height": h}, has_touch=touch, is_mobile=touch)
        ctx.add_init_script(SEED)
        # Новичок: окно выбора «гость / Яндекс» поверх страницы
        fresh = ctx.new_page()
        # Окно выбора открывается после первого результата: у «новичка» в замере уже есть одна партия
        fresh.add_init_script("if (!localStorage.getItem('perudo.userProfile')) localStorage.setItem('perudo.userProfile', JSON.stringify({ totalGames: 1 }));")
        fresh.goto(base_url)
        fresh.wait_for_selector("#clWelcome[open]")
        m = fresh.evaluate(MEASURE, "#clGuest")
        rows.append({"size": f"{w}x{h}", "state": "stats: welcome dialog", **m})
        fresh.close()
        ctx.add_init_script(GUEST_SEED + THEME_SEED)
        page = ctx.new_page()
        page.goto(base_url)
        page.wait_for_selector("#cRes")

        def snap(label, result_sel):
            m = page.evaluate(MEASURE, result_sel)
            rows.append({"size": f"{w}x{h}", "state": label, **m})

        _tab(page, "calc")
        snap("calc", "#cRes")

        _tab(page, "train")
        snap("train", "#tDudo")
        page.click("#tDudo")
        snap("train: after answer", "#tFb")

        # «Лестница ставок»: самая длинная история торгов (повтор из очереди), затем разбор
        page.evaluate(LADDER_SEED)
        page.evaluate("window.__rnd = Math.random; Math.random = () => 0")
        _tab(page, "calc")
        _tab(page, "train")
        page.click(".trainer-settings-more > summary")
        page.click('#tModePick [data-mode="ladder"]')
        page.click(".trainer-settings-more > summary")
        page.wait_for_function("document.querySelectorAll('#tBid .read-bid').length === 5")
        page.evaluate("Math.random = window.__rnd")
        snap("train: ladder", "#tDudo")
        page.click("#tDudo")
        snap("train: ladder after answer", "#tFb")

        _tab(page, "drill")
        snap("drill A", "#dACheck")
        page.fill("#dA1", "5")
        page.fill("#dA2", "5")
        page.click("#dACheck")
        snap("drill A: after check", "#dAfb")
        page.click("#dAfb .hint-more summary")
        snap("drill A: hint open", "#dAfb")
        # Памятка «Как прикинуть в уме» до ответа: развёрнутый текст не должен ломать вёрстку
        page.click("#dNew")
        page.click("#dPanelA .hint-more summary")
        snap("drill A: memo (hint open)", "#dACheck")

        # «Правило единиц»: условие, задание, поле, разбор после проверки
        page.click('.drill-tab[data-drill="B"]')
        snap("drill B", "#dBCheck")
        page.fill("#dB1", "5")
        page.click("#dBCheck")
        snap("drill B: after check", "#dBfb")

        # «Шанс ставки»: этап над ситуацией, кнопки решений, итог после десятой ситуации
        page.click('.drill-tab[data-drill="D"]')
        snap("drill D", "#dDBelieve")
        page.click("#dDBelieve")
        snap("drill D: after answer", "#dDfb")
        for _ in range(9):
            page.click("#dDBelieve")
        snap("drill D: summary", "#dDfb .exercise-summary")

        # «Читай вскрытие»: без раундов — подсказка, с раундом — задание и разбор после проверки
        page.click('.drill-tab[data-drill="C"]')
        snap("drill C: simulated", "#dCCheck")
        page.evaluate(READ_SEED)
        page.click("#dNew")
        snap("drill C", "#dCCheck")
        # режим новичка добавляет под каждым вопросом строку подсказки: самый высокий вид упражнения
        page.check("#dBeginner")
        snap("drill C: beginner", "#dCCheck")
        page.uncheck("#dBeginner")
        # ответ «Да» на каждый вопрос задания (ползунков уверенности больше нет)
        for btn in page.locator('#dCAsk .read-q .read-yn-btn[data-v="yes"]').all():
            btn.click()
        page.click("#dCCheck")
        # длинный разбор прокручивается внутри панели (.dock-scroll): на экране должна остаться кнопка
        snap("drill C: after check", "#dCCheck")
        # «Все руки при вскрытии» раскрыты принудительно: на телефоне блок по умолчанию свёрнут, а в раскрытом виде разбор самый высокий
        page.evaluate("document.querySelector('#dCfb .read-hands').open = true")
        snap("drill C: all hands", "#dCCheck")

        # Викторина «Читай стол»: старт, вопрос, вскрытие стола и итог серии
        page.click('.drill-tab[data-drill="E"]')
        snap("drill E: start", "#dEGo")
        page.click("#dEGo")
        snap("drill E: question", "#dEProgress")

        def quiz_answer():
            opts = page.locator("#dEAsk .quiz-opt")
            if opts.count():
                opts.first.click()
            else:
                page.click("#dEAsk .quiz-send")
            page.click("#dENext")

        for _ in range(4):
            quiz_answer()
        snap("drill E: reveal", "#dERevealBody .quiz-table-head")
        page.click("#dERevealNext")
        for i in range(16):
            quiz_answer()
            if i % 4 == 3:
                page.click("#dERevealNext")
        snap("drill E: end", "#dEEndText")

        _tab(page, "duel")
        snap("duel", "#dStart")
        page.click("#dStart")
        page.wait_for_selector("#dPlay [data-i]", timeout=60000)
        snap("duel: playing", "#dStart")
        page.click("#dSolve")
        page.wait_for_selector("#dOpen table", timeout=60000)
        snap("duel: solved table", "#dInfo")

        page.evaluate(GAMES_SEED)
        _tab(page, "stats")
        # Страница «Профиля» длинная и прокручивается: на экране без прокрутки должны быть переключатель вкладок и начало содержимого
        snap("stats: results", "#stTabs")
        page.click("#stTabPlayer")
        snap("stats: player", "#stTabs")
        page.click("#plToggle")
        snap("stats: player avatar picker", "#stTabs")
        page.click("#plToggle")
        page.click("#stTabData")
        snap("stats: data", "#stTabs")
        page.click("#stTabResults")
        # «Навыки» с данными и заполненный блок «Игрок»: три слабые темы (две с кнопкой) и тема с малой выборкой
        page.evaluate(WEAK_SEED)
        _tab(page, "sim")
        _tab(page, "stats")
        page.click("#stTabResults")
        page.wait_for_selector("#stSkills .skill-card")
        snap("stats: weak spots", "#stTabs")

        # Облако: окно выбора версии поверх «Профиля», затем тот же выбор в блоке «Игрок»
        _stub_cloud(ctx)
        page.evaluate(CLOUD_SEED)
        page.reload()
        page.wait_for_selector("#clDialog[open]")
        snap("stats: cloud dialog", "#clDialog [data-cl='later']")
        page.click("#clDialog [data-cl='later']")
        page.wait_for_selector("#clPending")
        snap("stats: cloud pending", "#stTabs")

        # Сбой скачивания копии: блок с подробностями и отчёт диагностики
        ctx.route("https://downloader.stub.test/**", lambda r: r.abort())
        ctx.route(re.compile(r"^https://(yandex\.ru|www\.gstatic\.com|uploader\.disk\.yandex\.net|downloader\.disk\.yandex\.ru)/"),
                  lambda r: r.fulfill(status=204, headers=CORS))
        page.evaluate("sessionStorage.setItem('perudo.importNotice', 'x')")
        page.reload()
        page.wait_for_selector(".cloud-detail")
        snap("stats: cloud error", "#stTabs")
        page.click("#clDiag")
        page.wait_for_function("document.querySelector('#clDiagOut') && document.querySelector('#clDiagOut').textContent.includes('Достижимость')")
        snap("stats: cloud diagnostics", "#stTabs")

        _tab(page, "sim")
        snap("sim", "#sGo")
        page.fill("#sR", "2000")
        page.click("#sGo")
        page.wait_for_selector("#sOut table")
        snap("sim: after run", "#sOut p")
        ctx.close()
    return rows


def main(argv):
    handler = functools.partial(_Quiet, directory=ROOT)
    httpd = http.server.ThreadingHTTPServer(("127.0.0.1", 0), handler)
    threading.Thread(target=httpd.serve_forever, daemon=True).start()
    base = f"http://127.0.0.1:{httpd.server_address[1]}/index.html"
    with sync_playwright() as pw:
        browser = pw.chromium.launch()
        rows = measure_all(base, browser)
        browser.close()
    httpd.shutdown()
    if "--json" in argv:
        print(json.dumps(rows, ensure_ascii=False, indent=1))
        return
    print(f"{'size':9} {'state':24} {'hscroll':>7} {'small':>5} {'font<16':>7} {'doc/vh%':>7} {'result':>7}")
    for r in rows:
        res = "—" if r["result"] is None else f"{r['result']:+d}"
        print(f"{r['size']:9} {r['state']:24} {r['hscroll']:>7} {r['small']:>5} {r['font']:>7} {r['docPct']:>7} {res:>7}")


if __name__ == "__main__":
    main(sys.argv[1:])
