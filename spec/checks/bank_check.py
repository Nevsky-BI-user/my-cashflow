"""v237 «У банку зараз»: залишок із банку записується з історії рахунку, те саме число на картці Огляду
і в історії, операція після звірки рахується, поля форми рівні між собою і не виходять за аркуш."""
import re
from helpers import check, freeze, go_tab, shot

DAY = '2026-10-13'
SHEET = '.account-history-sheet'
ADD = '[role=dialog][aria-label="Нова операція"]'


def money(text):
    """«4 321,50 ₴» -> копійки (ціле)."""
    t = re.sub(r'[^0-9,−-]', '', text.replace('−', '-'))
    return round(float(t.replace(',', '.')) * 100)


def fmt(cents):
    """Копійки -> запис, який друкує застосунок (ціле без копійок, інакше два знаки)."""
    whole, frac = divmod(abs(cents), 100)
    s = f'{whole:,}'.replace(',', ' ')
    return s if frac == 0 else f'{s},{frac:02d}'


def _open(page, name):
    go_tab(page, 0)
    mobile = page.viewport_size['width'] < 1024
    card = page.locator('.o-bank-card' if mobile else '.dv-cards .bcard', has_text=name).first
    card.scroll_into_view_if_needed()
    if mobile:
        # у колоді гортаємо до потрібної картки стрілкою: дотик по неактивній картці лише перемикає її
        for _ in range(4):
            if card.get_attribute('aria-current') == 'true':
                break
            page.locator('.o-bank-card[aria-current=true]').first.focus()
            page.keyboard.press('ArrowRight')
            page.wait_for_timeout(550)
    card.click()
    sheet = page.locator(SHEET)
    sheet.wait_for(state='visible')
    page.wait_for_timeout(500)  # аркуш виїжджає з анімацією: заміри лише після неї
    check(name in sheet.locator('h2').inner_text(), f'відкрилась історія іншого рахунку: {sheet.locator("h2").inner_text()!r}')
    return sheet


def _amounts(sheet):
    b = sheet.locator('.account-amounts b')
    return money(b.nth(0).inner_text()), money(b.nth(1).inner_text())


def _geometry(page, sheet, fields):
    """Ворота розкладки форми: поля одного ряду з одним top і висотою, усе в межах аркуша, дотик 44 px, шрифт поля 16 px."""
    g = sheet.evaluate("""s=>{const r=e=>{const b=e.getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom,h:b.height,w:b.width}};
      const cs=getComputedStyle(s),pad={l:r(s).l+parseFloat(cs.paddingLeft),r:r(s).r-parseFloat(cs.paddingRight)};
      const ins=[...s.querySelectorAll('.bank-now-fields input')],labs=[...s.querySelectorAll('.bank-now-fields label>small:first-child')],diffs=[...s.querySelectorAll('.bank-now-diff')];
      return {pad,ins:ins.map(r),labs:labs.map(r),diffs:diffs.map(r),font:ins.map(e=>parseFloat(getComputedStyle(e).fontSize)),save:r(s.querySelector('.bank-now-save')),cancel:r(s.querySelector('.bank-now-actions .ck-link')),
        amounts:[...s.querySelectorAll('.account-amounts>span')].map(r),overflow:s.scrollWidth>s.clientWidth+1,page:document.documentElement.scrollWidth>innerWidth+1}}""")
    w = page.viewport_size['width']
    check(len(g['ins']) == fields, f'{w}: полів {len(g["ins"])}, очікували {fields}')
    check(not g['overflow'] and not g['page'], f'{w}: форма розширила аркуш або сторінку')
    for key in ('ins', 'labs', 'diffs'):
        rows = g[key]
        check(all(x['l'] >= g['pad']['l'] - 1 and x['r'] <= g['pad']['r'] + 1 for x in rows), f'{w}: {key} поза полями аркуша: {rows} {g["pad"]}')
        if len(rows) == 2:
            check(abs(rows[0]['t'] - rows[1]['t']) <= 1 and abs(rows[0]['h'] - rows[1]['h']) <= 1, f'{w}: {key} у ряду не на одній лінії: {rows}')
    if fields == 2:
        check(abs(g['ins'][0]['w'] - g['ins'][1]['w']) <= 1, f'{w}: поля різної ширини: {g["ins"]}')
        # колонки форми стоять під колонками «Баланс» і «Заборгованість»
        check(all(abs(g['ins'][i]['l'] - g['amounts'][i]['l']) <= 1 for i in (0, 1)), f'{w}: поля не під колонками сум: {g["ins"]} {g["amounts"]}')
    check(abs(g['ins'][0]['l'] - g['pad']['l']) <= 1, f'{w}: перше поле не від лівого краю аркуша: {g["ins"][0]} {g["pad"]}')
    check(all(x['h'] >= 44 for x in g['ins']) and g['save']['h'] >= 44 and g['cancel']['h'] >= 44, f'{w}: ціль дотику менша за 44 px: {g}')
    check(all(f >= 16 for f in g['font']), f'{w}: шрифт поля менший за 16 px (iOS наближає сторінку): {g["font"]}')
    check(abs((g['save']['t'] + g['save']['b']) - (g['cancel']['t'] + g['cancel']['b'])) <= 2, f'{w}: «Зберегти» і «Скасувати» не на одній лінії: {g["save"]} {g["cancel"]}')


def _actions(page, sheet, stamp):
    """Ворота розкладки закритого стану: «У банку зараз» від лівого краю аркуша, дії одного ряду на одній лінії, у межах аркуша."""
    g = sheet.evaluate("""s=>{const r=e=>{const b=e.getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom,h:b.height,x:e.textContent.trim()}};
      const cs=getComputedStyle(s),row=s.querySelector('.account-history-actions'),tx=e=>{const g=document.createRange();g.selectNodeContents(e);return g.getBoundingClientRect().left};
      return {pad:{l:r(s).l+parseFloat(cs.paddingLeft),r:r(s).r-parseFloat(cs.paddingRight)},row:r(row),items:[...row.querySelectorAll('button,small')].map(r),
        amounts:r(s.querySelector('.account-amounts')),edit:r(s.querySelector('.account-history-edit')),text:{bank:tx(row.querySelector('.bank-now-open')),edit:tx(s.querySelector('.account-history-edit')),label:tx(s.querySelector('.account-amounts small')||s.querySelector('.account-amounts span'))},overflow:s.scrollWidth>s.clientWidth+1}}""")
    w = page.viewport_size['width']
    names = [x['x'] for x in g['items']]
    check(names[0] == 'У банку зараз', f'{w}: ряд дій починається не з «У банку зараз»: {names}')
    check(any(x.startswith('звірено ') for x in names) == stamp, f'{w}: дата звірки в ряду дій: {names}, очікували {stamp}')
    check(abs(g['items'][0]['l'] - g['pad']['l']) <= 1, f'{w}: «У банку зараз» не від лівого краю аркуша: {g["items"][0]} {g["pad"]}')
    check(abs(g['items'][0]['l'] - g['edit']['l']) <= 1, f'{w}: «У банку зараз» і «Редагувати рахунок» з різним лівим краєм: {g["items"][0]} {g["edit"]}')
    check(all(x['l'] >= g['pad']['l'] - 1 and x['r'] <= g['pad']['r'] + 1 for x in g['items']) and not g['overflow'], f'{w}: дії поза полями аркуша: {g["items"]} {g["pad"]}')
    check(max(g['text'].values()) - min(g['text'].values()) <= 1, f'{w}: текст «У банку зараз», «Редагувати рахунок» і підпис «Баланс» з різним лівим краєм: {g["text"]}')
    mid = [(x['t'] + x['b']) / 2 for x in g['items']]
    check(max(mid) - min(mid) <= 1, f'{w}: дії не в одному ряду: {g["items"]}')
    check(all(a['r'] <= b['l'] for a, b in zip(g['items'], g['items'][1:])), f'{w}: дії накладаються: {g["items"]}')
    check(all(x['h'] >= 44 for x in g['items'] if not x['x'].startswith('звірено ')), f'{w}: дія нижча за 44 px: {g["items"]}')
    check(g['row']['t'] >= g['amounts']['b'] - 1 and g['edit']['t'] >= g['row']['b'] - 1, f'{w}: ряд дій накладається на суми чи «Редагувати»: {g}')


def _row(sheet):
    """Ліві краї дій ряду (кнопки й дата звірки) і їхній верх від рядка сум: аркуш росте разом із формою, тож верх екрана не мірило."""
    return sheet.evaluate("s=>{const y=s.querySelector('.account-amounts').getBoundingClientRect().top;return [...s.querySelector('.account-history-actions').querySelectorAll(':scope>.bank-now>*,:scope>button')].map(e=>{const b=e.getBoundingClientRect();return [e.textContent.trim(),Math.round(b.left*10)/10,Math.round((b.top-y)*10)/10]})}")


def _steady(page, sheet, before):
    """Сталі елементи не зсуваються: з відкритою формою дії ряду стоять там само, що й із закритою."""
    after = _row(sheet)
    w = page.viewport_size['width']
    check(len(after) == len(before) and all(a[0] == b[0] and abs(a[1] - b[1]) <= 1 and abs(a[2] - b[2]) <= 1 for a, b in zip(after, before)),
          f'{w}: дії ряду зсунулись після відкриття форми: було {before}, стало {after}')
    g = sheet.evaluate("s=>{const r=e=>e.getBoundingClientRect(),a=r(s.querySelector('.account-history-actions .bank-now-open')),f=r(s.querySelector('.bank-now-form')),e=r(s.querySelector('.account-history-edit'));return {row:a.bottom,form:[f.top,f.bottom],edit:e.top}}")
    check(g['form'][0] >= g['row'] - 1 and g['edit'] >= g['form'][1] - 1, f'{w}: форма накладається на ряд дій чи «Редагувати рахунок»: {g}')


def _widths(page, sheet, stamp):
    mobile = page.viewport_size['width'] < 1024
    for width in ((375,) if mobile else (1280, 1440, 1920)):
        if not mobile:
            page.set_viewport_size({'width': width, 'height': 900})
            page.wait_for_timeout(200)
        _actions(page, sheet, stamp)
    if not mobile:
        page.set_viewport_size({'width': 1280, 'height': 860})
        page.wait_for_timeout(200)


def _spend(page, mobile, amount, acc, date=None):
    """Нова витрата з вікна «Нова операція»; date: дата фактичної оплати (YYYY-MM-DD), якщо не сьогодні."""
    if mobile:
        page.locator('button.fab').tap()
    else:
        page.keyboard.press('n')
    page.wait_for_timeout(400)
    check(page.locator(ADD).count() == 1, 'вікно «Нова операція» не відкрилось')
    page.locator(ADD + ' .amt-in').fill(str(amount))
    page.locator(ADD + ' button', has_text='Продукти').first.click()
    page.locator(ADD + ' .acc-seg button[data-acc=' + acc + ']').click()
    if date:
        page.locator(ADD + ' input[type=date]').fill(date)
    page.locator(ADD + ' .tx-save').click()
    page.wait_for_timeout(500)
    check(page.locator(ADD).count() == 0, 'витрата не збереглась')


def _card_amount(page, name, mobile):
    go_tab(page, 0)
    card = page.locator('.o-bank-card' if mobile else '.dv-cards .bcard', has_text=name).first
    if not mobile:
        # картка ПК показує одне головне число: власні для дебетового рахунку, борг для кредитного
        return [card.locator('.bcard-sum').inner_text()]
    return card.evaluate("e=>[...e.querySelectorAll('.account-amounts b')].map(b=>b.getAttribute('data-exact-amount')||b.textContent)")


def debit(page):
    """Дебетовий рахунок: одне поле, різниця до показаного залишку, після запису те саме число в історії й на картці."""
    freeze(page, DAY)
    mobile = page.viewport_size['width'] < 1024
    sheet = _open(page, 'Ощадбанк')
    own0, debt0 = _amounts(sheet)
    opener = sheet.locator('.bank-now-open')
    check(opener.count() == 1 and opener.inner_text().strip() == 'У банку зараз', 'в історії ручного рахунку немає «У банку зараз»')
    check(sheet.locator('.bank-now-when').count() == 0, 'рахунок без звірки показує дату звірки')
    _widths(page, sheet, False)
    hgt = opener.evaluate('e=>e.getBoundingClientRect().height')
    check(hgt >= 44, f'«У банку зараз» нижча за 44 px: {hgt}')
    row0 = _row(sheet)
    opener.click()
    _steady(page, sheet, row0)
    form = sheet.locator('.bank-now-form')
    check(form.count() == 1, 'форма «У банку зараз» не відкрилась')
    save = form.locator('.bank-now-save')
    check(save.is_disabled(), '«Зберегти» активна без суми')
    inp = form.locator('input')
    for bad in ('abc', '-5', '1,234'):
        inp.fill(bad)
        check(save.is_disabled(), f'«Зберегти» активна для {bad!r}')
    want = 432150
    inp.fill('4 321,50')
    diff = want - own0
    shown = form.locator('.bank-now-diff').inner_text().strip()
    expect = 'різниця ' + ('+' if diff > 0 else '−' if diff < 0 else '') + fmt(diff) + ' ₴'
    check(shown.replace(' ', ' ') == expect, f'різниця: показано {shown!r}, очікували {expect!r} (у застосунку {own0}, у банку {want})')
    _geometry(page, sheet, 1)
    shot(page, f'bank-now-debit-{page.viewport_size["width"]}.jpg', full=False)
    save.click()
    page.wait_for_timeout(400)
    check(sheet.locator('.bank-now-form').count() == 0, 'форма не закрилась після запису')
    own1, debt1 = _amounts(sheet)
    check(own1 == want and debt1 == debt0, f'історія після запису: власні {own1}, борг {debt1}; очікували {want} і {debt0}')
    when = sheet.locator('.bank-now-when')
    check(when.count() == 1 and when.inner_text().strip() == 'звірено ' + DAY[8:10] + '.' + DAY[5:7], f'дата звірки: {when.inner_text() if when.count() else None!r}')
    _widths(page, sheet, True)
    shot(page, f'bank-now-closed-debit-{page.viewport_size["width"]}.jpg', full=False)
    page.keyboard.press('Escape')
    sheet.wait_for(state='hidden')
    card = _card_amount(page, 'Ощадбанк', mobile)
    # картка ПК показує цілі гривні (округлення до найближчого), телефон: до копійок
    near = lambda c: c if mobile else (c + 50) // 100 * 100
    check(money(card[0]) == near(want), f'картка Огляду показує {card[0]!r}, історія {want}')
    # операція, внесена після звірки сьогоднішньою датою, рахується: залишок менший рівно на її суму
    page.clock.set_fixed_time(DAY + 'T13:30:00')
    _spend(page, mobile, 100, 'l1')
    card = _card_amount(page, 'Ощадбанк', mobile)
    check(money(card[0]) == near(want - 10000), f'після витрати 100 картка показує {card[0]!r}, очікували {fmt(near(want - 10000))}')
    sheet = _open(page, 'Ощадбанк')
    check(_amounts(sheet)[0] == want - 10000, f'історія після витрати: {_amounts(sheet)[0]}')


def backdated(page):
    """Головний випадок: після звірки внесли витрату вчорашньою датою. Банк її вже врахував: залишок не міняється
    на картці Огляду, в історії рахунку і в рядку звірки налаштувань, а сама операція в історії є."""
    freeze(page, DAY)
    mobile = page.viewport_size['width'] < 1024
    near = lambda c: c if mobile else (c + 50) // 100 * 100
    sheet = _open(page, 'Ощадбанк')
    page.wait_for_timeout(300)
    rows0 = sheet.locator('.account-history-row').count()
    sheet.locator('.bank-now-open').click()
    sheet.locator('.bank-now-form input').fill('4000')
    sheet.locator('.bank-now-save').click()
    page.wait_for_timeout(400)
    want = 400000
    check(_amounts(sheet)[0] == want, f'історія після запису: {_amounts(sheet)[0]}')
    page.keyboard.press('Escape')
    sheet.wait_for(state='hidden')
    page.clock.set_fixed_time(DAY + 'T13:30:00')
    _spend(page, mobile, 250, 'l1', '2026-10-12')
    core = page.evaluate("(()=>{const a=window.__cashCore.accounts.find(x=>x.id==='l1');return {balance:a.balance,n:a.drv.n,base:a.drv.base}})()")
    print(f'      рушій: {core}')
    check(round(core['balance'] * 100) == want and core['n'] == 0 and round(core['base'] * 100) == want, f'рушій після витрати заднім числом: {core}')
    card = _card_amount(page, 'Ощадбанк', mobile)
    check(money(card[0]) == near(want), f'картка Огляду після витрати заднім числом: {card[0]!r}, очікували {fmt(near(want))}')
    sheet = _open(page, 'Ощадбанк')
    page.wait_for_timeout(300)
    check(_amounts(sheet)[0] == want, f'історія після витрати заднім числом: {_amounts(sheet)[0]}')
    rows = [r.inner_text().replace('\xa0', ' ') for r in sheet.locator('.account-history-row').all()]
    check(len(rows) == rows0 + 1 and any('12.10' in r and '250' in r for r in rows), f'витрати заднім числом немає в історії: було {rows0}, стало {len(rows)}')
    page.keyboard.press('Escape')
    sheet.wait_for(state='hidden')
    if not mobile:
        page.locator('.side-item', has_text='Налаштування').click()
        page.wait_for_timeout(400)
        page.get_by_text('Рахунки', exact=True).first.click()
        page.wait_for_timeout(400)
        line = page.locator('.acc-rec[data-acc="l1"]')
        t = line.inner_text().replace('\xa0', ' ')
        print(f'      звірка: {t!r}')
        check('Ощадбанк 4 000 = вказано 4 000' in t and 'операцій після мітки немає' in t, f'рядок звірки: {t!r}')
        check(line.locator('.acc-rec-btn').is_disabled(), '«Звірити» активна, хоча операція не входить у залишок')
        go_tab(page, 0)
    # та сама сума сьогоднішньою датою входить у залишок (годинник зсунуто: демо-режим дає операції номер за часом)
    page.clock.set_fixed_time(DAY + 'T13:45:00')
    _spend(page, mobile, 250, 'l1')
    card = _card_amount(page, 'Ощадбанк', mobile)
    check(money(card[0]) == near(want - 25000), f'картка після сьогоднішньої витрати: {card[0]!r}, очікували {fmt(near(want - 25000))}')


def new_debt(page):
    """Кредитна картка без боргу: борг із банку зʼявляється вперше, форма питає місяць боргу, типово поточний."""
    freeze(page, DAY)
    sheet = _open(page, 'ПриватБанк')
    sheet.locator('.bank-now-open').click()
    form = sheet.locator('.bank-now-form')
    form.locator('input').nth(0).fill('300')
    form.locator('input').nth(1).fill('0')
    check(form.locator('.bank-now-month').count() == 0, 'місяць боргу питають за нульового боргу')
    form.locator('.bank-now-save').click()
    page.wait_for_timeout(400)
    check(_amounts(sheet) == (30000, 0), f'після запису без боргу: {_amounts(sheet)}')
    row0 = _row(sheet)
    sheet.locator('.bank-now-open').click()
    _steady(page, sheet, row0)
    form.locator('input').nth(0).fill('0')
    check(form.locator('.bank-now-month').count() == 0, 'місяць боргу питають до введення боргу')
    form.locator('input').nth(1).fill('1 500')
    sel = form.locator('.bank-now-month select')
    check(sel.count() == 1, 'для нового боргу немає вибору місяця')
    opts = sel.evaluate('e=>[...e.options].map(o=>o.value)')
    check(sel.input_value() == DAY[:7] + '-01' and len(opts) == 6 and opts[0] == DAY[:7] + '-01', f'місяць боргу типово {sel.input_value()!r}, варіанти {opts}')
    g = form.evaluate("""f=>{const r=e=>{const b=e.getBoundingClientRect();return {l:b.left,r:b.right,t:b.top,b:b.bottom,h:b.height,w:b.width}};
      const ins=[...f.querySelectorAll('input')].map(r);return {ins,sel:r(f.querySelector('select')),save:r(f.querySelector('.bank-now-save')),font:parseFloat(getComputedStyle(f.querySelector('select')).fontSize)}}""")
    check(abs(g['sel']['l'] - g['ins'][1]['l']) <= 1 and abs(g['sel']['w'] - g['ins'][1]['w']) <= 1, f'вибір місяця не під полем боргу: {g}')
    check(g['sel']['h'] >= 44 and abs(g['sel']['h'] - g['ins'][1]['h']) <= 1 and g['font'] >= 16, f'вибір місяця іншої висоти чи шрифту: {g}')
    check(g['sel']['t'] >= g['ins'][1]['b'] and g['save']['t'] >= g['sel']['b'], f'вибір місяця накладається на сусідів: {g}')
    _geometry(page, sheet, 2)
    shot(page, f'bank-now-new-debt-{page.viewport_size["width"]}.jpg', full=False)
    form.locator('.bank-now-save').click()
    page.wait_for_timeout(400)
    check(form.count() == 0, 'форма не закрилась після запису нового боргу')
    check(_amounts(sheet) == (0, 150000), f'після запису нового боргу: {_amounts(sheet)}')
    dm = page.evaluate("String(window.__cashCore.accounts.find(x=>x.id==='l2').debt_month||'').slice(0,7)")
    check(dm == DAY[:7], f'місяць нового боргу: {dm!r}, очікували {DAY[:7]!r}')


def credit(page):
    """Кредитна картка: два поля під колонками сум, борг обовʼязковий, місяць боргу лишається."""
    freeze(page, DAY)
    mobile = page.viewport_size['width'] < 1024
    sheet = _open(page, 'ПриватБанк')
    own0, debt0 = _amounts(sheet)
    _widths(page, sheet, False)
    row0 = _row(sheet)
    sheet.locator('.bank-now-open').click()
    _steady(page, sheet, row0)
    form = sheet.locator('.bank-now-form')
    ins = form.locator('input')
    check(ins.count() == 2, f'для кредитної картки полів {ins.count()}, очікували 2')
    save = form.locator('.bank-now-save')
    ins.nth(0).fill('250')
    check(save.is_disabled(), '«Зберегти» активна без боргу')
    ins.nth(1).fill('8 000')
    diffs = [d.inner_text().strip().replace(' ', ' ') for d in form.locator('.bank-now-diff').all()]
    sign = lambda d: ('+' if d > 0 else '−' if d < 0 else '') + fmt(d) + ' ₴'
    check(diffs == ['різниця ' + sign(25000 - own0), 'різниця ' + sign(800000 - debt0)], f'різниці: {diffs}; у застосунку власні {own0}, борг {debt0}')
    _geometry(page, sheet, 2)
    if not mobile:
        for width in (1440, 1920):
            page.set_viewport_size({'width': width, 'height': 900})
            page.wait_for_timeout(200)
            _geometry(page, sheet, 2)
    shot(page, f'bank-now-credit-{page.viewport_size["width"]}.jpg', full=False)
    month = page.evaluate("String(ACCOUNTS_DEMO.find(a=>a.id==='l2').debt_month).slice(0,7)")
    save.click()
    page.wait_for_timeout(400)
    check(form.count() == 0, 'форма кредитної картки не закрилась після запису')
    check(_amounts(sheet) == (25000, 800000), f'історія після запису: {_amounts(sheet)}')
    _widths(page, sheet, True)
    shot(page, f'bank-now-closed-credit-{page.viewport_size["width"]}.jpg', full=False)
    page.keyboard.press('Escape')
    sheet.wait_for(state='hidden')
    card = _card_amount(page, 'ПриватБанк', mobile)
    got = [abs(money(x)) for x in card]
    check(got == ([25000, 800000] if mobile else [800000]), f'картка Огляду після запису: {card}')
    sheet = _open(page, 'ПриватБанк')
    sheet.locator('.account-history-edit').click()
    page.wait_for_timeout(300)
    dm = page.evaluate("(()=>{const s=[...document.querySelectorAll('[role=dialog] select')].find(x=>/^\\d{4}-\\d{2}/.test(x.value));return s?s.value.slice(0,7):null})()")
    check(dm == month, f'місяць боргу після звірки: {dm!r}, був {month!r}')


def mono_hidden(page):
    """Рахунок Monobank оновлюється з банку: форми «У банку зараз» у нього немає."""
    freeze(page, DAY)
    sheet = _open(page, 'monobank')
    check(sheet.locator('.bank-now').count() == 0, 'у рахунку Monobank є «У банку зараз»')


CHECKS = [
    ('v237: «У банку зараз», дебетовий рахунок, телефон', 'mobile', debit),
    ('v237: «У банку зараз», кредитна картка, телефон', 'mobile', credit),
    ('v237: «У банку зараз», кредитна картка, ПК 1280/1440/1920', 'desktop', credit),
    ('v237: «У банку зараз», дебетовий рахунок, ПК', 'desktop', debit),
    ('v237: у рахунку Monobank форми немає', 'mobile', mono_hidden),
    ('v237: витрата заднім числом після звірки не міняє залишок, телефон', 'mobile', backdated),
    ('v237: витрата заднім числом після звірки не міняє залишок, ПК', 'desktop', backdated),
    ('v237: новий борг кредитної картки питає місяць, телефон', 'mobile', new_debt),
    ('v237: новий борг кредитної картки питає місяць, ПК', 'desktop', new_debt),
]
