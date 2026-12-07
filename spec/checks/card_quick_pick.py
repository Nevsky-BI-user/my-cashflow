"""Швидкий вибір картки при 10 рахунках: пігулки на телефоні, компактна сітка на ПК."""
import json
from datetime import datetime, timedelta
from helpers import check, dialog, settle, shot, touch_drag

ACTIVE_TAB = "[...document.querySelectorAll('.tab-bar .tab-btn')].findIndex(b=>b.style.color==='var(--indigo)')"


def _accounts():
    t = datetime.now()
    dm = datetime(t.year, t.month if t.day > 21 else (t.month - 1 or 12), 1)
    if t.day <= 21 and t.month == 1:
        dm = dm.replace(year=t.year - 1)
    upd = t.replace(hour=9, minute=0, second=0, microsecond=0).isoformat()
    stale = (t - timedelta(days=12)).isoformat()
    base = dict(debt=0, debt_month=None, active=True, is_salary=False, balance_updated_at=upd, min_spend=None, min_spend_fee=None)
    rows = [
        dict(id='l1', name='Ощадбанк', bank='oschad', card_last4='4366', kind='debit', balance=5000, min_spend=15000, min_spend_fee=400, is_salary=True, balance_updated_at=stale),
        dict(id='l2', name='ПриватБанк кредитна', bank='privat', card_last4='0882', kind='credit', balance=0, debt=10000, credit_limit=30000, debt_month=dm.strftime('%Y-%m-%d')),
        dict(id='l3', name='Monobank · Віталік', bank='mono', card_last4='4388', kind='debit', mono_account_id='m1', mono_type='black', balance=14022.22),
        dict(id='l4', name='Monobank Біла', bank='mono', card_last4='1658', kind='debit', mono_account_id='m2', mono_type='white', balance=21590.16),
        dict(id='l5', name='Monobank · Юля', bank='mono', card_last4='2674', kind='credit', mono_account_id='m3', mono_type='black', balance=20351.25, credit_limit=10000),
        dict(id='l6', name='Приват Біла', bank='privat', card_last4='8814', kind='debit', balance=1200),
        dict(id='l7', name='Приват Юля, окремий рахунок для сімейних витрат', bank='privat', card_last4='2369', kind='debit', balance=3400, min_spend=24000, min_spend_fee=600),
        dict(id='l8', name='Готівка', bank='cash', kind='cash', balance=2000),
        dict(id='l9', name='Monobank Зроблено в Україні', bank='mono', card_last4='2975', kind='debit', mono_account_id='m4', mono_type='madeInUkraine', balance=0),
        dict(id='l10', name='Monobank Зроблено в Україні', bank='mono', card_last4='7129', kind='debit', mono_account_id='m5', mono_type='madeInUkraine', balance=0),
    ]
    return [dict(base, sort_order=i, **r) for i, r in enumerate(rows)]


def _load_many(page):
    data = json.dumps(_accounts(), ensure_ascii=False)
    old = 'return accountOrder(ACCOUNTS_DEMO,ids)})'

    def fix(route):
        r = route.fetch()
        body = r.text()
        check(body.count(old) == 1, 'фікстура 10 рахунків не знайшла рядок')
        route.fulfill(response=r, body=body.replace(old, 'return ' + data + '})'))
    page.route('**/index.html', fix)
    page.reload()
    page.wait_for_selector('.side' if page.viewport_size['width'] >= 1024 else '.tab-bar', timeout=20000)
    page.wait_for_timeout(400)
    settle(page)


GRID = r"""()=>{
 const g=document.querySelector('.p-overview.desk .dv-cards');if(!g)return null;
 const cards=[...g.querySelectorAll(':scope>.bcard')],box=g.getBoundingClientRect();
 const cut=e=>e.scrollWidth>e.clientWidth+1;
 return {
  height:box.height,many:g.classList.contains('dv-cards-many'),
  cards:cards.map(c=>{const r=c.getBoundingClientRect();return {top:r.top,left:r.left,right:r.right,height:r.height,width:r.width}}),
  // назва: один рядок; обрізання лише трикрапкою з повною назвою в title
  names:cards.map(c=>{const n=c.querySelector('.bcard-name'),nm=c.querySelector('.bcard-nm');const s=getComputedStyle(nm);
   return {text:n.textContent,lines:Math.round(n.getBoundingClientRect().height/parseFloat(getComputedStyle(n).lineHeight)),cut:cut(nm),ellipsis:s.textOverflow==='ellipsis',title:n.title,l4:c.querySelector('.bcard-l4')?!cut(c.querySelector('.bcard-l4'))&&c.querySelector('.bcard-l4').getBoundingClientRect().right<=c.getBoundingClientRect().right:true}}),
  // суми й доступний залишок цілком і всередині картки
  sums:cards.map(c=>[...c.querySelectorAll('.bcard-sum,.bcard-avail,.bcard-due,.bcard-badge,.bcard-updated')].map(e=>{const r=e.getBoundingClientRect(),k=c.getBoundingClientRect();return {cls:e.className,text:e.textContent,ok:!cut(e)&&r.right<=k.right+1&&r.left>=k.left-1&&r.bottom<=k.bottom+1}})),
  ms:g.querySelectorAll('.ms-wrap').length,due:g.querySelectorAll('.bcard-due').length,advice:g.querySelectorAll('.bank-advice-info').length,
  add:(()=>{const a=g.querySelector('.bcard-add');if(!a)return null;const r=a.getBoundingClientRect();return {top:r.top,bottom:r.bottom}})()
 }
}"""


def desktop_grid(page):
    page.emulate_media(reduced_motion='reduce')
    for w, hgt in ((1440, 900), (1920, 1080)):
        page.set_viewport_size({'width': w, 'height': hgt})
        _load_many(page)
        shot(page, f'card-quick-pick-{w}.jpg', full=False)
        m = page.evaluate(GRID)
        check(m and len(m['cards']) == 10, f'{w}: на Огляді не 10 карток')
        check(m['many'], f'{w}: 10 рахунків без компактної сітки')
        check(m['height'] <= 200, f'{w}: блок карток {m["height"]:.0f}px, більше 200')
        rows = {}
        for c in m['cards']:
            rows.setdefault(round(c['top']), []).append(c)
        check(len(rows) == 2, f'{w}: карток у {len(rows)} рядах, очікувано 2')
        for top, row in rows.items():
            hs = [c['height'] for c in row]
            check(max(hs) - min(hs) <= 1, f'{w}: різна висота карток ряду {top}: {hs}')
            ws = [c['width'] for c in row]
            check(max(ws) - min(ws) <= 1, f'{w}: різна ширина карток ряду {top}: {ws}')
        # спільні межі колонок між рядами
        r1, r2 = [sorted(r, key=lambda c: c['left']) for r in rows.values()]
        for a, b in zip(r1, r2):
            check(abs(a['left'] - b['left']) <= 1 and abs(a['right'] - b['right']) <= 1, f'{w}: колонки рядів не збігаються')
        for n in m['names']:
            check(n['lines'] == 1, f'{w}: назва «{n["text"]}» у {n["lines"]} рядки')
            check(not n['cut'] or n['ellipsis'], f'{w}: назва «{n["text"]}» обрізана без трикрапки')
            check(n['title'], f'{w}: назва «{n["text"]}» без title')
            check(n['l4'], f'{w}: останні 4 цифри «{n["text"]}» сховано')
        bad = [s for card in m['sums'] for s in card if not s['ok']]
        check(not bad, f'{w}: обрізані суми чи позначки: {bad}')
        check(m['ms'] >= 2 and m['due'] >= 1 and m['advice'] >= 1, f'{w}: зникли смужка обороту, план погашення чи порада: {m["ms"]}/{m["due"]}/{m["advice"]}')
        upd = page.locator('.dv-cards .bcard').first.locator('.bcard-updated')
        check(upd.count() == 1 and upd.is_visible() and 'оновлено' in (upd.get_attribute('title') or ''), f'{w}: мітку оновлення прибрано')
        add = m['add']
        top, bottom = min(c['top'] for c in m['cards']), max(c['top'] + c['height'] for c in m['cards'])
        check(add and add['top'] >= top - 1 and add['bottom'] <= bottom + 1, f'{w}: «+ Рахунок» поза блоком карток')
        check(page.evaluate('document.documentElement.scrollWidth<=innerWidth'), f'{w}: горизонтальна прокрутка сторінки')
        page.locator('.dv-cards .bcard').nth(7).click()
        sheet = page.locator('.account-history-sheet')
        sheet.wait_for(state='visible')
        page.keyboard.press('Escape')
        sheet.wait_for(state='hidden')


def mobile_pick(page):
    page.set_viewport_size({'width': 390, 'height': 844})
    _load_many(page)
    pills = page.locator('.o-acc-pick .o-acc-pill')
    check(pills.count() == 10, f'пігулок {pills.count()}, очікувано 10')
    check(page.locator('.o-acc-pick').get_attribute('data-noswipe') is not None, 'ряд пігулок без data-noswipe')
    labels = pills.evaluate_all('es=>es.map(e=>e.querySelector(".o-acc-pill-name").textContent)')
    check(len(set(labels)) == 10, f'однакові підписи пігулок: {labels}')
    check(pills.first.get_attribute('aria-current') == 'true', 'перша пігулка не позначена поточною')
    page.locator('.o-account-section').scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    y0 = page.evaluate('scrollY')
    pills.nth(7).scroll_into_view_if_needed()
    y0 = page.evaluate('scrollY')
    pills.nth(7).tap()
    page.wait_for_timeout(700)
    items = page.locator('.o-account-deck .o-stack-item')
    check(items.nth(7).get_attribute('aria-hidden') == 'false', 'тап по 8-й пігулці не зробив 8-му картку поточною')
    check(page.locator('.o-account-deck .o-bank-card[aria-current=true]').inner_text().find('Готівка') >= 0, 'поточна картка не «Готівка»')
    check(pills.nth(7).get_attribute('aria-current') == 'true' and pills.first.get_attribute('aria-current') is None, 'пігулка 8 не виділена')
    check(abs(page.evaluate('scrollY') - y0) <= 1, 'вибір картки прокрутив сторінку вертикально')
    inside = pills.nth(7).evaluate('e=>{const r=e.getBoundingClientRect(),p=e.parentElement.getBoundingClientRect();return r.left>=p.left-1&&r.right<=p.right+1}')
    check(inside, 'активна пігулка поза полем зору ряду')
    # клавіатура: Tab до пігулки і Enter
    pills.nth(2).focus()
    page.keyboard.press('Enter')
    page.wait_for_timeout(500)
    check(items.nth(2).get_attribute('aria-hidden') == 'false', 'Enter на пігулці не перемкнув картку')
    # свайп по ряду пігулок не перемикає вкладку
    row = page.locator('.o-acc-pick').bounding_box()
    y = row['y'] + row['height'] / 2
    touch_drag(page, row['x'] + row['width'] - 30, y, row['x'] + 30, y)
    page.wait_for_timeout(300)
    check(page.evaluate(ACTIVE_TAB) == 0, 'свайп по ряду пігулок перемкнув вкладку')
    check(page.evaluate('document.documentElement.scrollWidth<=innerWidth'), 'ряд пігулок розширив сторінку')
    shot(page, 'card-quick-pick-390.jpg', full=False)


def transfer_pick(page):
    """Вікно переказу: пігулки всіх активних рахунків, включно з Monobank; друга сторона вимкнена; «поміняти місцями»."""
    page.set_viewport_size({'width': 390, 'height': 844})
    _load_many(page)
    page.locator('.account-transfer-open').first.scroll_into_view_if_needed()
    page.locator('.account-transfer-open').first.click()
    d = dialog(page, 'Переказ між рахунками')
    src, dst = d.get_by_label('З рахунку', exact=True), d.get_by_label('На рахунок', exact=True)
    check(src.locator('[data-acc]').count() == 10 and dst.locator('[data-acc]').count() == 10, 'у переказі не всі 10 рахунків')
    # телефон: кожна сторона одним рядом, поле суми видно без прокрутки вікна
    tops = [g.locator('[data-acc]').evaluate_all('es=>[...new Set(es.map(e=>Math.round(e.offsetTop)))]') for g in (src, dst)]
    check(all(len(t) == 1 for t in tops), f'пігулки переказу не в один ряд: {tops}')
    amt = d.get_by_label('Сума переказу', exact=True)
    fit = amt.evaluate('e=>{const s=e.closest(".sheet"),r=e.getBoundingClientRect(),b=s.getBoundingClientRect();return {top:s.scrollTop,bottom:r.bottom,sheet:Math.min(b.bottom,innerHeight)}}')
    check(fit['top'] == 0 and fit['bottom'] <= fit['sheet'] + 1, f'поле суми не видно без прокрутки: {fit}')
    # обрана пігулка в кінці ряду прокручується в поле зору лише горизонтально
    y0 = page.evaluate('scrollY')
    src.locator('[data-acc="l10"]').click()
    page.wait_for_timeout(600)
    seen = src.locator('[data-acc="l10"]').evaluate('e=>{const r=e.getBoundingClientRect(),p=e.parentElement.getBoundingClientRect();return r.left>=p.left-1&&r.right<=p.right+1&&e.closest(".sheet").scrollTop===0}')
    check(seen and page.evaluate('scrollY') == y0, 'обрана пігулка поза рядом або вікно прокрутилось')
    src.locator('[data-acc="l3"]').scroll_into_view_if_needed()
    src.locator('[data-acc="l3"]').click()
    dst.locator('[data-acc="l6"]').click()
    check(dst.locator('[data-acc="l3"]').is_disabled() and src.locator('[data-acc="l6"]').is_disabled(), 'рахунок другої сторони не вимкнено')
    d.get_by_role('button', name='Поміняти рахунки місцями').click()
    check(src.locator('[aria-pressed=true]').get_attribute('data-acc') == 'l6' and dst.locator('[aria-pressed=true]').get_attribute('data-acc') == 'l3', 'обмін місцями не переставив пігулки')
    check(d.evaluate('e=>e.scrollWidth<=e.clientWidth+1'), 'пігулки розширили вікно переказу')
    page.wait_for_timeout(700)
    for g in (src, dst):
        check(g.locator('[aria-pressed=true]').evaluate('e=>{const r=e.getBoundingClientRect(),p=e.parentElement.getBoundingClientRect();return r.left>=p.left-1&&r.right<=p.right+1}'), 'після обміну обрана пігулка поза рядом')
    shot(page, 'card-quick-pick-transfer-390.jpg', full=False)


CHECKS = [
    ('Швидкий вибір картки: 10 рахунків на ПК 1440 і 1920, сітка з двох рядів без обрізань', 'desktop', desktop_grid),
    ('Швидкий вибір картки: телефон 390, тап по 8-й пігулці і свайп по ряду', 'mobile', mobile_pick),
    ('Швидкий вибір картки: вікно переказу пігулками з 10 рахунками', 'mobile', transfer_pick),
]
