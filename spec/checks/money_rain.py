"""Грошовий дощ: нові доходи після мітки пристрою, сума в центрі, тап закриває, reduced motion, розкладка на трьох ширинах."""
import io
import math
from decimal import Decimal

from helpers import SHOTS, check, freeze, num
from checks.live_refresh import DAY, MOCK, mount, updated

KEY = 'cf_rain_seen'
LATER = '2026-10-15T20:00:00Z'  # після замороженого «зараз» (15.10.2026 12:00)


def _push(page, rows):
    """Додає операції в мок Supabase і шле подію transactions (як Realtime після зарахування)."""
    page.evaluate("""rows=>{const m=__liveMock,base=m.data.transactions[0];rows.forEach((r,i)=>m.data.transactions.push({...base,id:100+m.data.transactions.length+i,
      date:'2026-10-15',source:'mono',category_id:null,categories:r.cat?{name:r.cat,icon:'',color:'#2f9e5b'}:null,transfer_id:null,...r}));m.event('transactions')}""", rows)


def _ref_bills(total):
    """Еталон формули кількості купюр."""
    return max(6, min(70, round(6 + 18 * math.log10(max(total, 1) / 100))))


def _overlay(page, timeout=8000):
    page.wait_for_selector('.money-rain .money-rain-sum', timeout=timeout)
    return page.locator('.money-rain')


def first_run_sets_mark(page):
    mount(page)
    mark = page.evaluate(f'localStorage.getItem("{KEY}")')
    check(mark is not None and float(mark) > 0, f'перший запуск не поставив мітку: {mark!r}')
    now = page.evaluate('Date.now()')
    check(abs(float(mark) - now) < 60000, f'мітка не «зараз»: {mark} проти {now}')
    check(page.locator('.money-rain').count() == 0, 'перший запуск показав дощ по історії')
    # дохід, створений до мітки (історія), теж не сиплеться
    _push(page, [{'type': 'income', 'amount': 5000, 'created_at': '2026-10-15T09:00:00Z', 'description': 'Old income'}])
    page.wait_for_timeout(1500)
    check(page.locator('.money-rain').count() == 0, 'дохід до мітки показав дощ')


def one_income(page):
    mount(page)
    check(page.locator('.money-rain').count() == 0, 'дощ без доходу')
    _push(page, [{'type': 'income', 'amount': 112590.16, 'created_at': LATER, 'cat': 'Зарплата', 'description': 'Salary'}])
    ov = _overlay(page)
    total = Decimal('112590.16')
    got = num(ov.locator('.money-rain-sum').inner_text())
    check(Decimal(str(got)) == total, f'сума {got} != {total}')
    check(ov.locator('.money-rain-sum').inner_text().startswith('+'), 'немає знака +')
    src = ov.locator('.money-rain-src').inner_text()
    check(src == 'Зарплата · Synthetic cash', f'джерело: {src!r}')
    bills = int(ov.get_attribute('data-bills'))
    check(bills == _ref_bills(float(total)) == 61, f'купюр {bills}, еталон {_ref_bills(float(total))}')
    check(ov.get_attribute('role') == 'status' and ov.get_attribute('aria-live') == 'polite', 'немає role=status / aria-live')
    mark = float(page.evaluate(f'localStorage.getItem("{KEY}")'))
    check(mark == page.evaluate(f'Date.parse("{LATER}")'), f'мітка не дорівнює created_at показаного: {mark}')
    # той самий дохід після наступної синхронізації не сиплеться вдруге
    page.wait_for_selector('.money-rain', state='detached', timeout=6000)
    page.evaluate("__liveMock.event('transactions')")
    page.wait_for_timeout(1500)
    check(page.locator('.money-rain').count() == 0, 'дощ повторився на ту саму операцію')
    print(f'    один дохід: сума {got}, купюр {bills} (еталон {_ref_bills(float(total))}), 800 ₴ -> {_ref_bills(800)}')


def two_incomes_and_transfer(page):
    mount(page)
    rows = [{'type': 'income', 'amount': 1234.56, 'created_at': '2026-10-15T20:00:00Z', 'cat': 'Кешбек'},
            {'type': 'income', 'amount': 800.01, 'created_at': '2026-10-15T20:05:00Z', 'cat': 'Подарунок'},
            {'type': 'income', 'amount': 50000, 'created_at': '2026-10-15T20:10:00Z', 'transfer_id': 77, 'description': 'Own card transfer'}]
    _push(page, rows)
    ov = _overlay(page)
    expect = sum(Decimal(str(r['amount'])) for r in rows if not r.get('transfer_id'))
    got = Decimal(str(num(ov.locator('.money-rain-sum').inner_text())))
    check(got == expect, f'сума двох доходів {got} != {expect} (переказ не має входити)')
    src = ov.locator('.money-rain-src').inner_text()
    check(src == '2 зарахування', f'джерело для двох: {src!r}')
    check(int(ov.get_attribute('data-bills')) == _ref_bills(float(expect)), 'кількість купюр не за формулою')
    print(f'    два доходи + переказ: сума {got} (Python {expect}), «{src}»')


def transfer_only(page):
    mount(page)
    _push(page, [{'type': 'income', 'amount': 50000, 'created_at': LATER, 'transfer_id': 77, 'description': 'Own card transfer'}])
    page.wait_for_timeout(2000)
    check(page.locator('.money-rain').count() == 0, 'переказ між своїми картками запустив дощ')


def _frames(page):
    return page.evaluate('window.__rainFrames||0')


def tap_closes(page):
    mount(page)
    _push(page, [{'type': 'income', 'amount': 800, 'created_at': LATER, 'cat': 'Кешбек'}])
    ov = _overlay(page)
    check(page.locator('.money-rain canvas').count() == 1, 'немає канваса')
    page.wait_for_timeout(300)
    check(_frames(page) > 3, 'анімація не крутиться')
    page.mouse.click(30, 30)
    page.wait_for_selector('.money-rain', state='detached', timeout=1000)
    f0 = _frames(page)
    page.wait_for_timeout(500)
    f1 = _frames(page)
    check(f0 == f1, f'rAF продовжує після закриття: {f0} -> {f1}')
    check(page.locator('canvas.money-rain-cv').count() == 0, 'канвас лишився')


def esc_closes_and_auto_end(page):
    mount(page)
    _push(page, [{'type': 'income', 'amount': 800, 'created_at': LATER, 'cat': 'Кешбек'}])
    _overlay(page)
    page.keyboard.press('Escape')
    page.wait_for_selector('.money-rain', state='detached', timeout=1000)
    # сам дощ закінчується приблизно за 3,2 с і знімає оверлей (заморожений годинник не заважає)
    _push(page, [{'type': 'income', 'amount': 112590, 'created_at': '2026-10-15T21:00:00Z', 'cat': 'Зарплата'}])
    _overlay(page)
    t0 = page.evaluate('performance.now()')
    page.wait_for_selector('.money-rain', state='detached', timeout=6000)
    dt = (page.evaluate('performance.now()') - t0) / 1000
    check(dt < 4.0, f'дощ тривав {dt:.2f} с')
    f0 = _frames(page)
    page.wait_for_timeout(400)
    check(_frames(page) == f0, 'rAF після автозавершення')
    print(f'    автозавершення за {dt:.2f} с після появи суми')


def reduced_motion(page):
    page.emulate_media(reduced_motion='reduce')
    page.goto(page.url.split('?')[0] + '?rain=800')
    ov = _overlay(page)
    check(page.locator('.money-rain canvas').count() == 0, 'reduced motion створив канвас')
    check(num(ov.locator('.money-rain-sum').inner_text()) == 800, 'немає суми')
    page.wait_for_selector('.money-rain', state='detached', timeout=3000)
    check(page.evaluate('window.__rainFrames||0') == 0, 'reduced motion крутив rAF')


def _layout(page, w, hgt, name):
    page.set_viewport_size({'width': w, 'height': hgt})
    page.goto(page.url.split('?')[0] + '?rain=112590&rainsrc=' + 'Зарплата · Monobank')
    page.wait_for_selector('.side' if w >= 1024 else '.tab-bar', timeout=20000)
    scroll0 = page.evaluate('[scrollX,scrollY]')
    ov = _overlay(page)
    page.wait_for_function("document.querySelector('.money-rain-lbl.on')")
    page.wait_for_timeout(1200)
    SHOTS.mkdir(parents=True, exist_ok=True)
    page.screenshot(path=str(SHOTS / f'money-rain-{name}.png'), type='png')
    g = page.evaluate("""()=>{const o=document.querySelector('.money-rain').getBoundingClientRect(),l=document.querySelector('.money-rain-lbl').getBoundingClientRect(),
      c=document.querySelector('.money-rain canvas'),d=document.documentElement;
      return {ox:o.left,oy:o.top,ow:o.width,oh:o.height,lx:l.left+l.width/2,ly:l.top+l.height/2,lw:l.width,vw:d.clientWidth,vh:d.clientHeight,
        cw:c&&c.width,ch:c&&c.height,dpr:devicePixelRatio,scroll:[scrollX,scrollY],sw:d.scrollWidth}}""")
    check(g['ox'] == 0 and g['oy'] == 0 and g['ow'] >= g['vw'] and g['oh'] >= g['vh'], f'{name}: оверлей не накриває вʼюпорт {g}')
    check(abs(g['lx'] - g['vw'] / 2) <= 1 and abs(g['ly'] - g['vh'] / 2) <= 1, f'{name}: підпис не по центру {g}')
    check(g['lw'] <= g['vw'] - 16, f'{name}: підпис ширший за екран {g}')
    check(g['cw'] == round(g['ow'] * min(2, g['dpr'])), f'{name}: канвас не за DPR {g}')
    check(g['scroll'] == scroll0, f'{name}: зсунулась прокрутка {scroll0} -> {g["scroll"]}')
    check(g['sw'] <= g['vw'], f'{name}: горизонтальний скрол {g}')
    page.wait_for_selector('.money-rain', state='detached', timeout=6000)
    print(f'    {name}: оверлей {g["ow"]}x{g["oh"]}, центр підпису {g["lx"]:.1f},{g["ly"]:.1f} при {g["vw"]}x{g["vh"]}')


def layout_390(page):
    _layout(page, 390, 844, '390x844')


def layout_1440(page):
    _layout(page, 1440, 900, '1440x900')


def layout_1920(page):
    _layout(page, 1920, 1080, '1920x1080')


def no_param_in_normal_use(page):
    # без ?rain у превʼю дощу немає; з БД (мок) параметр ігнорується
    check(page.locator('.money-rain').count() == 0, 'дощ без причини')
    page.add_init_script(f"try{{localStorage.setItem('{KEY}', String(Date.parse('2026-10-15T23:00:00Z')))}}catch(e){{}}")
    page.evaluate("history.replaceState(null, '', '?rain=5000')")
    mount(page)
    check('rain=5000' in page.url, 'параметр загубився')
    page.wait_for_timeout(800)
    check(page.locator('.money-rain').count() == 0, '?rain спрацював при наявній БД')


def _hide(page, hidden):
    """Імітує згорнутий застосунок: visibilityState і подія visibilitychange."""
    page.evaluate("""h=>{Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>h?'hidden':'visible'});
      Object.defineProperty(document,'hidden',{configurable:true,get:()=>h});document.dispatchEvent(new Event('visibilitychange'))}""", hidden)


def hidden_then_resume(page):
    mount(page)
    mark0 = page.evaluate(f'localStorage.getItem("{KEY}")')
    _hide(page, True)
    _push(page, [{'type': 'income', 'amount': 800, 'created_at': LATER, 'cat': 'Кешбек'}])
    page.wait_for_timeout(1500)
    check(page.locator('.money-rain').count() == 0, 'дощ у фоні')
    check(page.evaluate(f'localStorage.getItem("{KEY}")') == mark0, 'мітка зсунулась, поки застосунок у фоні')
    _hide(page, False)
    ov = _overlay(page)
    check(num(ov.locator('.money-rain-sum').inner_text()) == 800, 'після повернення сума не та')


def offscreen_by_end(page):
    """Усі купюри виходять за нижній край до згасання (n=61), по 3 прогони на 390x844 і 1920x1080."""
    out = []
    for w, hgt in ((390, 844), (1920, 1080)):
        page.set_viewport_size({'width': w, 'height': hgt})
        for _ in range(3):
            page.goto(page.url.split('?')[0] + '?rain=112590')
            _overlay(page, 20000)
            page.wait_for_selector('.money-rain', state='detached', timeout=6000)
            st = page.evaluate('window.__rainStat')
            check(st and st['n'] == 61, f'немає статистики дощу {st}')
            check(st['live'] == 0, f'{w}x{hgt}: {st["live"]} купюр ще на екрані на {st["fadeAt"]:.2f} с')
            out.append(f'{w}:{st["fadeAt"]:.2f}с/{st["frames"]}к')
    print('    усі купюри за краєм до згасання: ' + ', '.join(out))


def art_images(page):
    """Шлях із готовими зображеннями: список RAIN_ART, файл віддає маршрут, купюри беруться із зображення."""
    from PIL import Image
    buf = io.BytesIO()
    Image.new('RGB', (470, 200), (120, 170, 110)).save(buf, 'PNG')
    body = buf.getvalue()
    page.route('**/assets/rain/bill-1.webp', lambda r: r.fulfill(status=200, body=body, headers={'content-type': 'image/png'}))
    page.add_init_script(MOCK)
    freeze(page, DAY, patch=[("const RAIN_ART=[];", "const RAIN_ART=['assets/rain/bill-1.webp'];")])
    updated(page)
    page.wait_for_timeout(300)
    _push(page, [{'type': 'income', 'amount': 800, 'created_at': LATER, 'cat': 'Кешбек'}])
    _overlay(page)
    page.wait_for_selector('.money-rain', state='detached', timeout=6000)
    st = page.evaluate('window.__rainStat')
    check(st and st['art'] == 1, f'зображення купюри не використано: {st}')


def date_guard(page):
    """Підвантаження історії: created_at = зараз, дата 10 днів тому, дощу немає; дата вчора дає дощ."""
    mount(page)
    _push(page, [{'type': 'income', 'amount': 25000, 'date': '2026-10-05', 'created_at': LATER, 'cat': 'Зарплата'}])
    page.wait_for_timeout(1500)
    check(page.locator('.money-rain').count() == 0, 'операція 10-денної давності (backfill) запустила дощ')
    _push(page, [{'type': 'income', 'amount': 431.7, 'date': '2026-10-14', 'created_at': '2026-10-15T20:30:00Z', 'cat': 'Кешбек'}])
    ov = _overlay(page)
    got = Decimal(str(num(ov.locator('.money-rain-sum').inner_text())))
    check(got == Decimal('431.7'), f'вчорашній дохід: сума {got}, backfill не має входити')
    print(f'    backfill 05.10 без дощу; вчорашній дохід дав {got}')


def _lum(rgb):
    def ch(c):
        c = c / 255
        return c / 12.92 if c <= 0.03928 else ((c + 0.055) / 1.055) ** 2.4
    r, g, b = (ch(x) for x in rgb)
    return 0.2126 * r + 0.7152 * g + 0.0722 * b


def label_contrast(page):
    """WCAG: білий текст проти центру овалу під підписом, накладеного на найгірший фон (білий відблиск купюри)."""
    import re
    page.set_viewport_size({'width': 390, 'height': 844})
    page.goto(page.url.split('?')[0] + '?rain=112590')
    _overlay(page, 20000)
    st = page.evaluate("""()=>{const l=document.querySelector('.money-rain-lbl'),b=getComputedStyle(l,'::before'),s=document.querySelector('.money-rain-sum');
      return {bg:b.backgroundImage,color:getComputedStyle(s).color,lw:l.getBoundingClientRect().width}}""")
    stops = re.findall(r'rgba\((\d+), (\d+), (\d+), ([\d.]+)\)', st['bg'])
    check(stops, f'немає овалу під підписом: {st["bg"][:80]}')
    r, g, b, a = (float(x) for x in stops[0])
    text = tuple(int(x) for x in re.findall(r'\d+', st['color'])[:3])
    check(text == (255, 255, 255), f'текст не білий: {st["color"]}')
    worst = tuple(255 * (1 - a) + c * a for c in (r, g, b))
    ratio = (_lum(text) + 0.05) / (_lum(worst) + 0.05)
    check(ratio >= 4.5, f'контраст {ratio:.2f} < 4.5')
    print(f'    контраст білого проти центру овалу (alpha {a}) над білим: {ratio:.2f}')


CHECKS = [
    ('money_rain: перший запуск ставить мітку без дощу', 'desktop', first_run_sets_mark),
    ('money_rain: новий дохід дає дощ із точною сумою', 'mobile', one_income),
    ('money_rain: два доходи сумуються, переказ ні', 'desktop', two_incomes_and_transfer),
    ('money_rain: переказ між своїми картками без дощу', 'mobile', transfer_only),
    ('money_rain: тап закриває і зупиняє rAF', 'mobile', tap_closes),
    ('money_rain: Esc і автозавершення', 'desktop', esc_closes_and_auto_end),
    ('money_rain: reduced motion лише підпис', 'mobile', reduced_motion),
    ('money_rain: розкладка 390x844', 'mobile', layout_390),
    ('money_rain: розкладка 1440x900', 'desktop', layout_1440),
    ('money_rain: розкладка 1920x1080', 'desktop', layout_1920),
    ('money_rain: ?rain не спрацьовує з БД', 'desktop', no_param_in_normal_use),
    ('money_rain: у фоні чекає, після повернення сиплеться', 'mobile', hidden_then_resume),
    ('money_rain: купюри за краєм до згасання', 'desktop', offscreen_by_end),
    ('money_rain: готові зображення купюр', 'desktop', art_images),
    ('money_rain: backfill без дощу, вчорашній дохід з дощем', 'desktop', date_guard),
    ('money_rain: контраст підпису над овалом', 'mobile', label_contrast),
]
