"""Хвиля 3: керування карткою як у Wallet. Аркуш рахунку з Огляду (ПК дровер, телефон аркуш знизу), архів зі скасуванням і
відновленням у Налаштуваннях, перестановка карток (ПК перетягування і Alt+стрілка, телефон довге натискання), власний колір із
контрастом тексту від 4,5:1 (рахує скрипт на справжньому виводі cardBase), однакові мітки карток у вікнах вибору.
Кількість дотиків до і після рахує сам сценарій: кожен click/tap/drag/клавіша через tap()."""
from helpers import check, dialog, settle, shot, touch_drag

TAPS = {}
GRID = '.p-overview.desk:not(.acct-face) .dv-cards>.bcard'


def tap(name, n=1):
    TAPS[name] = TAPS.get(name, 0) + n


def _ids(page):
    return page.evaluate('__financeInput.accounts.map(a=>String(a.id))')


def _grid_ids(page):
    return page.locator('.p-overview.desk .dv-cards>.bcard').evaluate_all('(l)=>l.map(e=>e.dataset.accId)')


def _sheet(page, name):
    return dialog(page, 'Рахунок: ' + name)


# --- контраст тексту на картці з власним кольором (WCAG 2.x) ---
def _rgb(h):
    h = h.lstrip('#')
    return [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]


def _lum(c):
    f = [v / 12.92 if v <= 0.03928 else ((v + 0.055) / 1.055) ** 2.4 for v in c]
    return 0.2126 * f[0] + 0.7152 * f[1] + 0.0722 * f[2]


def _mix(top, alpha, bottom):
    return [t * alpha + b * (1 - alpha) for t, b in zip(top, bottom)]


def _ratio(fg, bg):
    a, b = sorted([_lum(fg), _lum(bg)], reverse=True)
    return (a + 0.05) / (b + 0.05)


def contrast(page):
    """Усі 10 пресетів: тло картки (обидва кінці градієнта і відблиск 6% білого) проти кожного кольору тексту картки."""
    rows = page.evaluate("CARD_COLORS.map(c=>{const b=userBase(c[0]);return {hex:c[0],name:c[1],a:b.a,b:b.b,light:b.light}})")
    check(len(rows) >= 10, f'пресетів {len(rows)}, треба 10')
    worst = 99
    for r in rows:
        bgs = [_rgb(r['a']), _rgb(r['b'])]
        bgs.append(_mix([1, 1, 1], 0.06, bgs[0]))
        texts = [(_rgb('#15171b'), 1), (_rgb('#3a3d44'), 1)] if r['light'] else [([1, 1, 1], 1), ([1, 1, 1], 0.78)]
        lo = min(_ratio(_mix(t, al, bg), bg) for bg in bgs for t, al in texts)
        worst = min(worst, lo)
        print(f"      {r['name']:8} {r['hex']} -> a {r['a']} b {r['b']} {'світла' if r['light'] else 'темна'}: мін. контраст {lo:.2f}")
        check(lo >= 4.5, f"{r['name']} {r['hex']}: контраст {lo:.2f} < 4,5")
    print(f'      найнижчий контраст серед пресетів: {worst:.2f}')


def desk_sheet(page):
    contrast(page)
    page.locator(GRID + '[data-acc-id="l1"]').click()
    d = _sheet(page, 'Ощадбанк')
    check(d.count() == 1, 'аркуш рахунку не відкрився з сітки')
    check(d.evaluate('e=>e.classList.contains("drawer")'), 'на ПК аркуш не дровер праворуч')
    check(d.locator('.acct-face .bcard').count() == 1, 'немає картки зверху аркуша')
    names = d.locator('.acct-acts button').all_inner_texts()
    check(any('Переказ' in t for t in names) and any('Архівувати' in t for t in names), f'дії аркуша: {names}')
    check(not any('Погасити' in t for t in names), 'Погасити на дебетовій картці')
    check(d.get_by_role('button', name='Редагувати рахунок').count() == 0 and d.get_by_role('button', name='Видалити').count() == 0, 'лишилися старі дублі редагування')
    # поле одразу зберігається: назва на виході з поля
    f = d.get_by_role('textbox', name='Назва')
    f.fill('Ощадбанк зарплатна')
    f.press('Enter')
    page.wait_for_function("__financeInput.accounts.find(a=>a.id==='l1').name==='Ощадбанк зарплатна'")
    shot(page, 'card_manage-sheet-desk.jpg', full=False)
    page.keyboard.press('Escape')
    page.wait_for_timeout(250)
    check(dialog(page, 'Рахунок: Ощадбанк зарплатна').count() == 0, 'Escape не закрив аркуш')
    page.locator(GRID + '[data-acc-id="l2"]').click()
    d = _sheet(page, 'ПриватБанк кредитна')
    check(d.get_by_role('button', name='Погасити').count() == 1, 'немає «Погасити» на кредитці з боргом')
    page.keyboard.press('Escape')


def desk_color(page):
    before = 'не було: кольору картки не існувало'
    page.locator(GRID + '[data-acc-id="l3"]').click(); tap('колір')
    d = _sheet(page, 'monobank')
    sw = d.get_by_role('button', name='Індиго', exact=True)
    sw.click(); tap('колір')
    page.wait_for_function("__financeInput.accounts.find(a=>a.id==='l3').user_color==='#2f3a8f'")
    check(sw.get_attribute('aria-pressed') == 'true', 'пресет не позначений')
    tone = page.locator(GRID + '[data-acc-id="l3"]').evaluate('e=>getComputedStyle(e).getPropertyValue("--tone-a").trim()')
    want = page.evaluate("userBase('#2f3a8f').a")
    check(tone.lower() == want.lower(), f'картка не взяла власний колір: {tone} проти {want}')
    print(f'      дотики «змінити колір картки»: до {before}, після {TAPS["колір"]}')
    d.get_by_role('button', name='Як у банку').click()
    page.wait_for_function("__financeInput.accounts.find(a=>a.id==='l3').user_color===null")
    tone2 = page.locator(GRID + '[data-acc-id="l3"]').evaluate('e=>getComputedStyle(e).getPropertyValue("--tone-a").trim()')
    check(tone2.lower() != want.lower(), '«Як у банку» не повернуло колір банку')
    page.keyboard.press('Escape')


def desk_archive(page):
    n0 = len(_ids(page))
    page.locator(GRID + '[data-acc-id="l3"]').click(); tap('архів')
    _sheet(page, 'monobank').get_by_role('button', name='Архівувати').click(); tap('архів')
    check(page.locator(GRID + '[data-acc-id="l3"]').count() == 0, 'картка не зникла одразу')
    snack = page.locator('.snack')
    check('Архівовано' in snack.inner_text(), f'снекбар: {snack.inner_text()!r}')
    check(len(_ids(page)) == n0 - 1, 'архівна картка лишилась у підсумках')
    snack.get_by_role('button', name='Скасувати').click()
    page.wait_for_timeout(200)
    check(page.locator(GRID + '[data-acc-id="l3"]').count() == 1 and len(_ids(page)) == n0, 'Скасувати не повернуло картку')
    check(_grid_ids(page).index('l3') == 2, 'картка повернулась не на своє місце')
    page.locator(GRID + '[data-acc-id="l3"]').click()
    _sheet(page, 'monobank').get_by_role('button', name='Архівувати').click()
    page.wait_for_selector('.snack', state='detached', timeout=8000)
    check(len(_ids(page)) == n0 - 1, 'після спливу снекбара картка повернулась')
    page.get_by_role('button', name='Переказ', exact=True).first.click()
    opts = dialog(page, 'Переказ між рахунками').get_by_label('З рахунку', exact=True).locator('[data-acc]').evaluate_all('(l)=>l.map(x=>x.dataset.acc)')
    check('l3' not in opts, f'архівна картка у виборі переказу: {opts}')
    # мітки карток у виборі: кольорова мітка, коротка назва, •••• 4 цифри
    lbl = dialog(page, 'Переказ між рахунками').get_by_label('З рахунку', exact=True).locator('[data-acc="l1"]')
    check(lbl.locator('.acc-chip').count() == 1 and lbl.locator('.acc-lbl-n').count() == 1, 'мітка без кольору чи назви')
    check(lbl.locator('.acc-lbl-4').inner_text().replace('\xa0', ' ') == '•••• 4366', f"4 цифри: {lbl.locator('.acc-lbl-4').inner_text()!r}")
    page.keyboard.press('Escape')
    page.wait_for_timeout(200)
    if dialog(page, 'Переказ між рахунками').count():
        page.mouse.click(5, 5)  # клік по тлу закриває вікно переказу
        page.wait_for_timeout(200)
    print(f'      дотики «архівувати картку»: до 4 (картка, Редагувати рахунок, Видалити, підтвердження), після {TAPS["архів"]}')
    page.locator('.side-item', has_text='Налаштування').click()
    page.wait_for_timeout(400)
    page.get_by_text('Рахунки', exact=True).first.click()
    page.wait_for_timeout(400)
    arch = page.locator('section.acc-archive')
    check(arch.count() == 1 and arch.locator('[data-acc-id="l3"]').count() == 1, 'немає розділу «Архів» з карткою')
    shot(page, 'card_manage-archive.jpg', full=False)
    arch.get_by_role('button', name='Відновити monobank').click()
    page.wait_for_timeout(250)
    check(page.locator('section.acc-archive').count() == 0, 'архів не спорожнів')
    check('l3' in _ids(page), 'відновлена картка не повернулась')


def desk_reorder(page):
    ids = _grid_ids(page)
    check(len(ids) == 3, f'рахунків {ids}')
    a = page.locator(GRID + f'[data-acc-id="{ids[0]}"]').bounding_box()
    b = page.locator(GRID + f'[data-acc-id="{ids[2]}"]').bounding_box()
    page.mouse.move(a['x'] + a['width'] / 2, a['y'] + a['height'] / 2)
    page.mouse.down()
    page.mouse.move(b['x'] + b['width'] * 0.8, b['y'] + b['height'] / 2, steps=12)
    check(page.locator(GRID + '.acc-drop-after').count() == 1, 'немає лінії місця під час перетягування')
    shot(page, 'card_manage-reorder-desk.jpg', full=False)
    page.mouse.up(); tap('порядок')
    page.wait_for_timeout(200)
    want = [ids[1], ids[2], ids[0]]
    check(_grid_ids(page) == want, f'перетягування: {_grid_ids(page)} замість {want}')
    check(page.locator('.account-history-sheet').count() == 0, 'перетягування відкрило аркуш')
    page.reload()
    page.wait_for_selector('.side')
    page.wait_for_timeout(400)
    check(_ids(page) == want, f'порядок не пережив reload: {_ids(page)}')
    card = page.locator(GRID + f'[data-acc-id="{want[2]}"]')
    card.focus()
    page.keyboard.press('Alt+ArrowLeft')
    page.wait_for_timeout(200)
    want2 = [want[0], want[2], want[1]]
    check(_ids(page) == want2, f'Alt+← : {_ids(page)}')
    check(page.evaluate('document.activeElement.dataset.accId') == want[2], 'фокус пішов з переставленої картки')
    check(page.locator('.p-overview.desk [role=status]').filter(has_text='місце 2 з 3').count() == 1, 'немає оголошення нового місця')
    page.reload()
    page.wait_for_selector('.side')
    check(_ids(page) == want2, 'порядок з клавіатури не збережено')
    print(f'      дотики «переставити одну картку» ПК: до 3 (Порядок карток, перетягнути, Зберегти порядок), після {TAPS["порядок"]} (перетягнути) або 1 клавіша Alt+стрілка')


def mobile_sheet(page):
    page.locator('.o-account-deck .o-bank-card').first.click()
    d = page.locator('[role=dialog][aria-label^="Рахунок: "]')
    check(d.count() == 1 and d.evaluate('e=>e.classList.contains("sheet")'), 'на телефоні не аркуш знизу')
    check(d.locator('.acct-face-m .o-bank-card').count() == 1, 'немає картки зверху аркуша')
    settle(page)
    sw = d.locator('.acct-sw').first.bounding_box()
    check(sw['height'] >= 44 and sw['width'] >= 44, f'зразок кольору менше 44 px: {sw}')
    for b in d.locator('.acct-act').all():
        check(b.bounding_box()['height'] >= 44, 'дія аркуша нижча за 44 px')
    shot(page, 'card_manage-sheet-phone.jpg', full=False)
    page.keyboard.press('Escape')
    # пігулки вибору: 44 px, «+ Рахунок» тієї ж висоти
    hs = page.locator('.o-acc-pick .o-acc-pill,.o-acc-pick .o-acc-add').evaluate_all('(l)=>l.map(e=>Math.round(e.getBoundingClientRect().height))')
    check(hs and min(hs) >= 44 and len(set(hs)) == 1, f'висоти пігулок {hs}')
    check(page.locator('.o-acc-pick .o-acc-add').inner_text() == '+ Рахунок', 'немає «+ Рахунок» у ряду')
    t = page.locator('.o-acc-pick .o-acc-pill').first
    check(t.locator('.acc-chip').count() == 1 and '••••' in t.locator('.acc-lbl-4').inner_text(), 'мітка пігулки не у форматі')


def mobile_reorder(page):
    ids = _ids(page)
    page.locator('.o-account-deck .o-bank-card').first.scroll_into_view_if_needed()
    page.wait_for_timeout(200)
    box = page.locator('.o-account-deck .o-bank-card').first.bounding_box()
    x, y = box['x'] + box['width'] / 2, box['y'] + box['height'] / 2
    touch_drag(page, x, y, x, y, steps=2, hold=650, after=300); tap('порядок-тел')
    rl = page.locator('.o-reorder')
    check(rl.count() == 1, 'довге натискання не ввімкнуло режим порядку')
    check(page.locator('.account-history-sheet').count() == 0, 'довге натискання відкрило аркуш')
    shot(page, 'card_manage-reorder-phone.jpg', full=False)
    rl.scroll_into_view_if_needed()
    h0 = rl.locator('.account-order-handle').first.bounding_box()
    r2 = rl.locator('.account-order-row').nth(2).bounding_box()
    hx, hy = h0['x'] + h0['width'] / 2, h0['y'] + h0['height'] / 2
    touch_drag(page, hx, hy, hx, r2['y'] + r2['height'] / 2, steps=10, after=300); tap('порядок-тел')
    want = [ids[1], ids[2], ids[0]]
    check(_ids(page) == want, f'перетягування на телефоні: {_ids(page)}')
    rl.get_by_role('button', name='Готово').click(); tap('порядок-тел')
    check(page.locator('.o-reorder').count() == 0, '«Готово» не вийшло з режиму')
    page.reload()
    page.wait_for_selector('.tab-bar')
    page.wait_for_timeout(400)
    check(_ids(page) == want, f'порядок не пережив reload: {_ids(page)}')
    print(f'      дотики «переставити одну картку» телефон: до 3 (Порядок карток, перетягнути, Зберегти порядок), після {TAPS["порядок-тел"]} (утримати, перетягнути, Готово)')


def mobile_archive(page):
    page.locator('.o-account-deck .o-bank-card').first.click()
    d = page.locator('[role=dialog][aria-label^="Рахунок: "]')
    name = d.get_attribute('aria-label')[len('Рахунок: '):]
    d.get_by_role('button', name='Архівувати').click()
    check(page.locator('.snack').filter(has_text='Архівовано').count() == 1, 'немає снекбара на телефоні')
    check(page.locator('.o-account-deck .o-bank-card').count() == 2, 'картка лишилась у колоді')
    page.locator('.snack').get_by_role('button', name='Скасувати').click()
    page.wait_for_timeout(200)
    check(page.locator('.o-account-deck .o-bank-card').count() == 3, f'{name}: Скасувати не повернуло')


CHECKS = [
    ('Картка як у Wallet: аркуш рахунку з сітки, поле зберігається одразу, Погасити лише на кредитці, контраст пресетів', 'desktop', desk_sheet),
    ('Картка як у Wallet: власний колір і «Як у банку»', 'desktop', desk_color),
    ('Картка як у Wallet: архів, Скасувати, архів знову, вибір без архівної, Відновити в Налаштуваннях', 'desktop', desk_archive),
    ('Картка як у Wallet: перетягування в сітці, reload, Alt+стрілка з фокусом', 'desktop', desk_reorder),
    ('Картка як у Wallet: телефон, аркуш знизу з колоди, пігулки 44 px', 'mobile', mobile_sheet),
    ('Картка як у Wallet: телефон, довге натискання, перетягування, Готово, reload', 'mobile', mobile_reorder),
    ('Картка як у Wallet: телефон, архів і Скасувати', 'mobile', mobile_archive),
]
