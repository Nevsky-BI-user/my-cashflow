"""v236 «Живий Кешфлоу», реліз A: кнопка «+» на Огляді телефона, рахунок нової витрати підставляється,
позначка застарілого ручного рахунку на мобільній картці Огляду без зміни висоти."""
from helpers import check, dialog, freeze, go_tab, shot

ADD = '[role=dialog][aria-label="Нова операція"]'
SEL = ADD + ' .acc-seg button[aria-pressed=true]'
# демо-мітка балансу ручних рахунків: сьогодні 9:00; фікстура зсуває мітку Ощадбанку і Привату на 01.10
STALE = [("is_salary:true,balance_updated_at:upd}", "is_salary:true,balance_updated_at:'2026-10-01T06:00:00.000Z'}"),
         ("is_salary:false,balance_updated_at:upd},{id:'l3'", "is_salary:false,balance_updated_at:'2026-10-01T06:00:00.000Z'},{id:'l3'")]
DAY = '2026-10-31'


def fab_overview(page):
    """Огляд: «+» є, дотик відкриває нову операцію, кнопка над нижньою панеллю щонайменше на 8 px."""
    go_tab(page, 0)
    fab = page.locator('button.fab')
    check(fab.count() == 1 and fab.is_visible(), 'на Огляді телефона немає кнопки «+»')
    check(fab.get_attribute('aria-label') == 'Додати операцію', f'підпис «+» на Огляді: {fab.get_attribute("aria-label")!r}')
    r = page.evaluate("()=>{const f=document.querySelector('button.fab').getBoundingClientRect(),t=document.querySelector('.tab-bar').getBoundingClientRect();return {fab:f.bottom,bar:t.top}}")
    check(r['bar'] - r['fab'] >= 8, f'«+» ближче 8 px до нижньої панелі: {r}')
    # кнопка не накриває останній блок: сторінка докручується так, що низ вмісту вище кнопки
    page.evaluate('window.scrollTo(0,document.scrollingElement.scrollHeight)')
    page.wait_for_timeout(300)
    r = page.evaluate("()=>{const f=document.querySelector('button.fab').getBoundingClientRect(),c=[...document.querySelectorAll('.p-overview .card,.p-overview .o-recent')].filter(e=>e.getClientRects().length).map(e=>e.getBoundingClientRect().bottom);return {fab:f.top,last:Math.max(...c)}}")
    check(r['last'] <= r['fab'] - 4, f'«+» накриває останній блок Огляду: {r}')
    shot(page, 'live-overview-bottom-375.jpg', full=False)
    fab.tap()
    page.wait_for_timeout(400)
    check(page.locator(ADD).count() == 1, 'дотик «+» на Огляді не відкрив нову операцію')
    check(page.locator(ADD + ' .amt-zone.out.on').count() == 1, 'нова операція з Огляду не витрата')
    shot(page, 'live-new-expense-375.jpg', full=False)


def fab_desktop(page):
    """ПК: на Огляді кнопки «+» немає."""
    go_tab(page, 0)
    check(page.locator('button.fab').count() == 0, 'на ПК-Огляді зʼявилась кнопка «+»')


def _new_expense(page):
    go_tab(page, 0)
    page.locator('button.fab').tap()
    page.wait_for_timeout(400)
    check(page.locator(ADD).count() == 1, 'форма нової операції не відкрилась')


def last_account(page):
    """Після витрати з рахунку X наступна нова витрата має X обраним; дохід як раніше бере зарплатний рахунок."""
    _new_expense(page)
    # хвиля 2: без збереженого рахунку вибрано найчастіший ручний
    check(page.locator(SEL).count() == 1, 'без збереженого рахунку не вибрано найчастіший')
    page.locator(ADD + ' .amt-in').fill('123')
    page.locator(ADD + ' button', has_text='Продукти').first.click()
    acc = page.locator(ADD + ' .acc-seg button').nth(1)
    want = acc.get_attribute('data-acc')
    acc.click()
    page.locator(ADD + ' .tx-save').click()
    page.wait_for_timeout(500)
    check(page.locator(ADD).count() == 0, 'витрата не збереглась')
    _new_expense(page)
    sel = page.locator(SEL)
    check(sel.count() == 1 and sel.get_attribute('data-acc') == want, f'рахунок не підставився: обрано {sel.count()}, очікували {want}')
    # дохід: як і раніше зарплатний рахунок; назад у витрату: знову останній
    sal = page.evaluate("String((ACCOUNTS_DEMO.find(a=>a.is_salary)||{}).id||'')")
    page.locator(ADD + ' .amt-zone.in').click()
    page.wait_for_timeout(200)
    check(page.locator(SEL).get_attribute('data-acc') == sal, 'на «Дохід» не підставився зарплатний рахунок')
    page.locator(ADD + ' .amt-zone.out').click()
    page.wait_for_timeout(200)
    check(page.locator(SEL).get_attribute('data-acc') == want, 'повернення на «Витрата» не повернуло останній рахунок')


def missing_account(page):
    """last_acc, якого немає серед активних ручних рахунків (тут monobank і вигаданий): не підставляється, вибрано найчастіший ручний."""
    for bad in ('l3', 'no-such-account'):
        page.evaluate("v=>localStorage.setItem(LAST_ACC_KEY,v)", bad)
        _new_expense(page)
        sel = page.locator(SEL)
        check(sel.count() == 1 and sel.get_attribute('data-acc') not in ('l3', 'no-such-account'), f'last_acc={bad}: обрано рахунок, якого не можна підставити')
        page.keyboard.press('Escape')
        page.wait_for_timeout(300)


def _card(page, name):
    go_tab(page, 0)
    card = page.locator('.o-bank-card', has_text=name).first
    return card


def stale_badge(page):
    """Застарілий ручний рахунок: позначка «N дн.» у рядку назви, висота картки як у свіжого (допуск 1 px)."""
    freeze(page, DAY)
    fresh = _card(page, 'Ощадбанк')
    check(fresh.locator('.o-bank-stale').count() == 0, 'свіжий рахунок має позначку застарілого')
    h0 = fresh.evaluate('e=>e.getBoundingClientRect().height')
    fresh.scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    shot(page, 'live-card-fresh-375.jpg', full=False)
    freeze(page, DAY, STALE)
    f = page.evaluate("()=>{const a=ACCOUNTS_DEMO.find(x=>x.id==='l1');return a.balance_updated_at}")
    check(f.startswith('2026-10-01'), f'фікстура мітки не застосувалась: {f}')
    card = _card(page, 'Ощадбанк')
    badge = card.locator('.o-bank-stale')
    check(badge.count() == 1, 'застарілий рахунок без позначки «N дн.»')
    txt = badge.inner_text().strip()
    check(txt.endswith('дн.') and int(txt.split()[0]) >= 4, f'позначка: {txt!r}')
    h1 = card.evaluate('e=>e.getBoundingClientRect().height')
    check(abs(h1 - h0) <= 1, f'висота картки змінилась: {h0} -> {h1}')
    # позначка в рядку назви, не налазить на «i» і не виходить за картку
    r = card.evaluate("""e=>{const c=e.getBoundingClientRect(),b=e.querySelector('.o-bank-stale').getBoundingClientRect(),n=e.querySelector('.o-bank-name').getBoundingClientRect(),i=e.querySelector('.bank-advice-info');const ir=i?i.getBoundingClientRect():null;
      return {inRow:b.top>=n.top-1&&b.bottom<=n.bottom+1,inCard:b.right<=c.right-10&&b.left>=c.left,overlapI:!!ir&&b.right>ir.left&&b.left<ir.right&&b.bottom>ir.top&&b.top<ir.bottom,nameH:n.height}}""")
    check(r['inRow'] and r['inCard'] and not r['overlapI'], f'позначка поза рядком назви чи під «i»: {r}')
    # рахунок без операцій (Приват кредитна, демо-операцій немає) не застарілий навіть зі старою міткою
    check(_card(page, 'ПриватБанк').locator('.o-bank-stale').count() == 0, 'рахунок без операцій позначено застарілим')
    card.scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    shot(page, 'live-card-stale-375.jpg', full=False)


CHECKS = [
    ('v236: «+» на Огляді телефона над панеллю вкладок', 'mobile', fab_overview),
    ('v236: на ПК-Огляді «+» немає', 'desktop', fab_desktop),
    ('v236: нова витрата бере останній рахунок', 'mobile', last_account),
    ('v236: last_acc поза активними ручними не підставляється', 'mobile', missing_account),
    ('v236: позначка застарілого рахунку без зміни висоти картки', 'mobile', stale_badge),
]
