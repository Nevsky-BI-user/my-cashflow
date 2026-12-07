"""Щоденні операції: видалення зі скасуванням, оптимістичне додавання, правка на місці, клавіші, розміри цілей дотику.
Справжній App із підміною Supabase (копія мока live_refresh із записами, що змінюють дані, і прапорцем помилки запису)."""
from helpers import check, freeze, go_tab, num, settle, shot, touch_drag
from checks.live_refresh import MOCK

DAY = '2026-10-15'

_APPLY_OLD = "const apply=()=>{const update=q.ops.find(x=>x[0]==='update'),eq=q.ops.find(x=>x[0]==='eq');if(update)(m.data[table]||[]).forEach(row=>{if(!eq||row[eq[1]]===eq[2])Object.assign(row,update[1])});return{data:[],error:null}};"
_APPLY_NEW = (
    "const apply=()=>{if(m.failWrite&&table==='transactions')return{data:null,error:{message:'Synthetic write failure'}};"
    "const rows=m.data[table]=(m.data[table]||[]);const eqs=q.ops.filter(x=>x[0]==='eq'),neqs=q.ops.filter(x=>x[0]==='neq');"
    "const hit=r=>eqs.every(e=>String(r[e[1]])===String(e[2]))&&neqs.every(e=>String(r[e[1]])!==String(e[2]));"
    "const catOf=r=>{const c=m.data.categories.find(c=>String(c.id)===String(r.category_id));r.categories=c?{name:c.name,icon:c.icon,color:c.color}:null};"
    "if(q.mode==='insert'){const list=[].concat(q.ops.find(x=>x[0]==='insert')[1]).map(r=>Object.assign({id:++m.seq,created_at:'2026-10-15T12:00:00Z'},r));list.forEach(r=>{if(table==='transactions')catOf(r);rows.push(r)});return{data:list.map(r=>({id:r.id})),error:null}}"
    "if(q.mode==='delete'){m.data[table]=rows.filter(r=>!hit(r));return{data:[],error:null}}"
    "if(q.mode==='update'){const upd=q.ops.find(x=>x[0]==='update')[1],out=[];rows.forEach(r=>{if(!hit(r))return;Object.assign(r,upd);if(table==='transactions'&&'category_id' in upd)catOf(r);out.push({id:r.id})});return{data:out,error:null}}"
    "return{data:[],error:null}};"
)
OPS_MOCK = (MOCK
            .replace(_APPLY_OLD, _APPLY_NEW)
            .replace("for(const method of ['insert','update','delete'])", "for(const method of ['insert','update','delete','upsert'])")
            .replace("removed:0,channels:0};", "removed:0,channels:0,seq:100,failWrite:false};")
            .replace("budget_limit:1,group_id:1,sort_order:0}]",
                     "budget_limit:1,group_id:1,sort_order:0},{id:'cafe',name:'Кафе',icon:'☕',color:'#e67e22',budget_limit:1,group_id:1,sort_order:1}]"))
check(OPS_MOCK.count('m.failWrite') == 1 and "'cafe'" in OPS_MOCK and "'upsert'" in OPS_MOCK, 'мок live_refresh змінився: заміни не застосовано')


def mount(page, w=None, hgt=None):
    if w:
        page.set_viewport_size({'width': w, 'height': hgt})
    page.add_init_script(OPS_MOCK)
    page.add_init_script("window.__dialogs=0;window.alert=()=>{__dialogs++};window.confirm=()=>{__dialogs++;return true};window.prompt=()=>{__dialogs++;return null}")
    freeze(page, DAY)
    page.wait_for_selector('.sync-status[data-state=updated]', state='attached', timeout=20000)


def no_dialogs(page):
    check(page.evaluate('window.__dialogs') == 0, 'спрацювало системне вікно (confirm/alert)')


def writes(page, mode):
    return page.evaluate("m=>__liveMock.writes.filter(w=>w.table==='transactions'&&w.mode===m)", mode)


def db_ids(page):
    return sorted(page.evaluate("__liveMock.data.transactions.map(t=>t.id)"))


def wait_snack(page, text):
    page.wait_for_function("t=>{const s=document.querySelector('.snack');return s&&s.innerText.includes(t)}", arg=text, timeout=5000)


def no_snack(page, timeout=8000):
    page.wait_for_function("!document.querySelector('.snack')", timeout=timeout)


def desk_totals(page, label):
    """Підсумок списку ПК = сума показаних рядків (рахує Python із DOM)."""
    settle(page)
    amts = [num(t) for t in page.locator('.flow-row.tx .flow-amt').all_inner_texts()]
    out = -sum(a for a in amts if a < 0)
    inc = sum(a for a in amts if a > 0)
    s = page.locator('.flow-sum').inner_text()
    parts = s.split('·')
    n = int(parts[0].split()[0])
    s_out, s_in = abs(num(parts[1])), num(parts[2])
    check(n == len(amts), f'{label}: у підсумку {n} операцій, показано {len(amts)}')
    check(abs(s_out - out) < .01 and abs(s_in - inc) < .01, f'{label}: підсумок {s_out}/{s_in} не дорівнює сумі рядків {out}/{inc}')
    print(f'      {label}: рядків {len(amts)}, витрати {out:.2f} = {s_out:.2f}, доходи {inc:.2f} = {s_in:.2f}')
    return out


def overview_spent(page):
    """Огляд: витрачено = бюджет періоду мінус «Доступно» у плитці бюджету."""
    go_tab(page, 0)
    t = page.locator('.kpi-budget').first.inner_text().splitlines()
    t = [x.strip() for x in t if x.strip()]
    pool = num(t[t.index('i') + 1]) if 'i' in t else num(t[1])
    avail = num(t[t.index('Доступно') + 1])
    return pool - avail


def open_desk_row(page, text):
    page.locator('.flow-row.tx', has_text=text).first.click()
    page.wait_for_selector('aside.drawer[role=dialog]')


def add_via_sheet(page, amount):
    page.get_by_role('button', name='Додати операцію').first.click() if page.viewport_size['width'] < 1024 else page.keyboard.press('n')
    sheet = page.locator('.tx-sheet')
    sheet.wait_for()
    check(sheet.locator('.cchip[aria-pressed=true]').count() == 1, 'категорію не вибрано заздалегідь')
    page.locator('.tx-sheet .amt-in').fill(str(amount))
    sheet.locator('.tx-go').click()


# --- ПК ---

def desk_add_undo_fail(page):
    mount(page)
    go_tab(page, 2)
    base_ids = db_ids(page)
    base = desk_totals(page, 'база')
    spent0 = overview_spent(page)
    go_tab(page, 2)
    page.evaluate('__liveMock.holdWrites=true')
    add_via_sheet(page, 120)
    check(page.locator('.tx-sheet').count() == 0, 'форма не закрилась одразу')
    page.wait_for_selector('.flow-row.tx-pending')
    wait_snack(page, 'Додано 120 ₴ · Продукти')
    check(page.locator('.snack .snack-act', has_text='Скасувати').count() == 1, 'немає «Скасувати» в снекбарі додавання')
    desk_totals(page, 'очікує запису')
    page.evaluate('__liveMock.releaseWrites()')
    page.wait_for_function("!document.querySelector('.flow-row.tx-pending')", timeout=8000)
    page.wait_for_function("n=>document.querySelectorAll('.flow-row.tx').length===n", arg=len(base_ids) + 1)
    check(len(db_ids(page)) == len(base_ids) + 1, 'рядок не записано в БД')
    after = desk_totals(page, 'після додавання')
    check(abs(after - base - 120) < .01, f'витрати мали зрости на 120: {base} -> {after}')
    spent1 = overview_spent(page)
    check(abs(spent1 - spent0 - 120) < .01, f'Огляд: витрачено мало зрости на 120: {spent0} -> {spent1}')
    go_tab(page, 2)
    page.locator('.snack .snack-act').click()
    page.wait_for_function("n=>document.querySelectorAll('.flow-row.tx').length===n", arg=len(base_ids), timeout=8000)
    page.wait_for_function("n=>__liveMock.data.transactions.length===n", arg=len(base_ids))
    check(db_ids(page) == base_ids, 'скасування додавання не видалило рядок у БД')
    check(abs(desk_totals(page, 'після скасування') - base) < .01, 'підсумок не повернувся після скасування')
    check(abs(overview_spent(page) - spent0) < .01, 'Огляд не повернувся після скасування')
    go_tab(page, 2)
    # помилка запису: форма знову відкрита з тими самими значеннями
    page.evaluate('__liveMock.failWrite=true')
    add_via_sheet(page, 55)
    page.wait_for_selector('.tx-sheet', timeout=5000)
    check(page.locator('.tx-sheet .amt-in').input_value() == '55', 'після помилки сума не збереглась')
    check('Synthetic write failure' in page.locator('.tx-why').inner_text(), 'немає тексту помилки у формі')
    check(page.locator('.flow-row.tx-pending').count() == 0, 'приглушений рядок лишився після помилки')
    check(db_ids(page) == base_ids, 'помилковий запис змінив БД')
    page.keyboard.press('Escape')
    desk_totals(page, 'після помилки')
    no_dialogs(page)


def desk_delete(page):
    mount(page)
    page.evaluate("()=>{const m=__liveMock;m.data.transactions.push({...m.data.transactions[0],id:2,amount:40,description:'Second row'},{...m.data.transactions[0],id:3,amount:7,description:'Third row'})}")
    page.evaluate("__liveMock.event('transactions')")
    page.wait_for_timeout(600)
    go_tab(page, 2)
    page.wait_for_function("document.querySelectorAll('.flow-row.tx').length===3", timeout=8000)
    base = desk_totals(page, 'база')
    # кнопка «Видалити» в дровері, скасування: БД не чіпаємо
    open_desk_row(page, 'Second row')
    settle(page)
    shot(page, 'ops_flow_pc_drawer.jpg', full=False)
    page.locator('aside.drawer .tx-del').click()
    check(page.locator('aside.drawer').count() == 0, 'дровер лишився після видалення')
    check(page.locator('.flow-row.tx', has_text='Second row').count() == 0, 'рядок не зник одразу')
    wait_snack(page, 'Видалено')
    shot(page, 'ops_flow_pc_snackbar.jpg', full=False)
    desk_totals(page, 'приховано')
    page.locator('.snack .snack-act').click()
    page.wait_for_selector('.flow-row.tx:has-text("Second row")')
    check(not writes(page, 'delete'), 'скасування все одно записало видалення')
    check(abs(desk_totals(page, 'після скасування') - base) < .01, 'підсумок не повернувся')
    # клавіша Del: запис лише після спливу 5 с
    open_desk_row(page, 'Third row')
    page.keyboard.press('Delete')
    check(page.locator('.flow-row.tx', has_text='Third row').count() == 0, 'Del не прибрав рядок')
    wait_snack(page, 'Видалено')
    page.wait_for_timeout(2000)
    check(not writes(page, 'delete'), 'видалення записано до спливу снекбара')
    no_snack(page)
    page.wait_for_function("!__liveMock.data.transactions.some(t=>t.id===3)", timeout=5000)
    page.wait_for_timeout(500)
    check(page.locator('.flow-row.tx', has_text='Third row').count() == 0, 'рядок повернувся після запису')
    after = desk_totals(page, 'після видалення')
    check(abs(base - after - 7) < .01, f'витрати мали зменшитись на 7: {base} -> {after}')
    # помилка видалення: рядок повертається, видно помилку
    page.evaluate('__liveMock.failWrite=true')
    open_desk_row(page, 'Second row')
    page.keyboard.press('Delete')
    wait_snack(page, 'Видалено')
    page.locator('.snack .snack-x').click()
    page.wait_for_selector('.snack.err', timeout=5000)
    check('Synthetic write failure' in page.locator('.snack.err').inner_text(), 'немає тексту помилки видалення')
    page.wait_for_selector('.flow-row.tx:has-text("Second row")')
    desk_totals(page, 'після помилки видалення')
    no_dialogs(page)


def desk_edit(page):
    mount(page)
    go_tab(page, 2)
    open_desk_row(page, 'Initial mock row')
    drw = page.locator('aside.drawer')
    check(drw.locator('.cchip[aria-pressed=true]', has_text='Продукти').count() == 1, 'поточна категорія не позначена')
    # стрілки в групі чипів: одна зупинка Tab, стрілка переводить фокус
    drw.locator('.cchip[aria-pressed=true]').focus()
    page.keyboard.press('ArrowRight')
    check(page.evaluate("document.activeElement.dataset.cat") == 'cafe', 'стрілка не перевела фокус на наступний чип')
    check(drw.locator('.cchip[tabindex="0"]').count() == 1, 'у групі чипів більше однієї зупинки Tab')
    page.keyboard.press('Enter')
    page.wait_for_function("__liveMock.data.transactions[0].category_id==='cafe'", timeout=5000)
    page.wait_for_function("document.querySelector('aside.drawer .tx-saved')&&document.querySelector('aside.drawer .tx-saved').innerText.includes('Збережено')", timeout=3000)
    upd = writes(page, 'update')
    check(len(upd) == 1 and upd[0]['ops'][0][1].get('auto_categorized') is False, f'запис категорії неочікуваний: {upd}')
    page.keyboard.press('Escape')
    page.wait_for_selector('.flow-row.tx:has-text("Кафе")', timeout=5000)
    # опис і дата на місці
    open_desk_row(page, 'Initial mock row')
    drw.get_by_label('Опис').fill('Edited row')
    drw.get_by_label('Дата').fill('2026-10-14')
    drw.locator('.tx-go').click()
    page.wait_for_function("__liveMock.data.transactions[0].description==='Edited row'&&__liveMock.data.transactions[0].date==='2026-10-14'", timeout=5000)
    wait_snack(page, 'Збережено')
    page.wait_for_selector('.flow-row.tx:has-text("Edited row")', timeout=5000)
    desk_totals(page, 'після правки')
    no_dialogs(page)


# --- телефон ---

def phone_ops(page):
    mount(page, 390, 844)
    go_tab(page, 2)
    page.wait_for_selector('.p-flow .swipe-row', timeout=8000)
    # цілі дотику
    fab = page.get_by_role('button', name='Додати операцію').first.bounding_box()
    check(fab['width'] >= 44 and fab['height'] >= 44, f'FAB менший за 44: {fab}')
    page.get_by_role('button', name='Додати операцію').first.click()
    sheet = page.locator('.tx-sheet')
    sheet.wait_for()
    settle(page)
    small = page.evaluate("""()=>[...document.querySelectorAll('.tx-sheet button')].filter(b=>b.offsetParent&&!b.closest('.amt-type')).map(b=>[b.innerText.trim()||b.getAttribute('aria-label'),Math.round(b.getBoundingClientRect().height),Math.round(b.getBoundingClientRect().width)]).filter(x=>x[1]<44||x[2]<44)""")
    check(not small, f'кнопки форми менші за 44 px: {small}')
    # клавіатура: видима область 508 px, «Зберегти» над нею
    page.locator('.tx-sheet .amt-in').fill('35')
    page.evaluate("()=>{const vv=window.visualViewport;Object.defineProperty(vv,'height',{configurable:true,get:()=>508});vv.dispatchEvent(new Event('resize'))}")
    page.wait_for_timeout(300)
    b = sheet.locator('.tx-go').bounding_box()
    check(b['y'] + b['height'] <= 508, f'«Зберегти» під клавіатурою: низ {b["y"] + b["height"]}')
    shot(page, 'ops_flow_phone_add_keyboard.jpg', full=False)
    page.evaluate("()=>{delete window.visualViewport.height;window.visualViewport.dispatchEvent(new Event('resize'))}")
    sheet.locator('.tx-go').click()
    wait_snack(page, 'Додано 35 ₴')
    sn = page.locator('.snack .snack-act').bounding_box()
    check(sn['height'] >= 44, f'«Скасувати» менша за 44: {sn}')
    page.wait_for_function("__liveMock.data.transactions.length===2", timeout=5000)
    page.locator('.snack .snack-x').click()
    no_snack(page)
    # деталі: «Зберегти» без прокрутки, «Видалити» зі скасуванням і зі спливом
    page.locator('.p-flow .swipe-row', has_text='Initial mock row').first.click()
    det = page.locator('.tx-dsheet')
    det.wait_for()
    settle(page)
    x = det.locator('.drw-x').bounding_box()
    check(x['width'] >= 44 and x['height'] >= 44, f'хрестик менший за 44: {x}')
    g = det.locator('.tx-go').bounding_box()
    check(g['y'] + g['height'] <= 844 and det.evaluate('e=>e.scrollTop') == 0, f'«Зберегти» поза екраном: {g}')
    shot(page, 'ops_flow_phone_detail.jpg', full=False)
    det.locator('.tx-del').click()
    check(page.locator('.p-flow .swipe-row', has_text='Initial mock row').count() == 0, 'рядок не зник одразу')
    wait_snack(page, 'Видалено')
    shot(page, 'ops_flow_phone_snackbar.jpg', full=False)
    page.locator('.snack .snack-act').click()
    page.wait_for_selector('.p-flow .swipe-row:has-text("Initial mock row")')
    check(not writes(page, 'delete'), 'скасування записало видалення')
    page.locator('.p-flow .swipe-row', has_text='Initial mock row').first.click()
    det.wait_for()
    det.locator('.tx-del').click()
    wait_snack(page, 'Видалено')
    no_snack(page)
    page.wait_for_function("!__liveMock.data.transactions.some(t=>t.id===1)", timeout=5000)
    check(len(writes(page, 'delete')) == 1, 'видалення не записано після спливу')
    # свайп «Видалити» без підтвердження (лишився рядок, доданий вище)
    row = page.locator('.p-flow .swipe-row').first
    b = row.bounding_box()
    y = b['y'] + b['height'] / 2
    touch_drag(page, b['x'] + b['width'] - 30, y, b['x'] + 60, y)
    page.locator('.swipe-row.open .swipe-acts button', has_text='Видалити').click()
    wait_snack(page, 'Видалено')
    check(page.locator('.p-flow .swipe-row').count() == 0, 'свайп-видалення не прибрало рядок одразу')
    page.locator('.snack .snack-x').click()
    page.wait_for_function("__liveMock.data.transactions.length===0", timeout=5000)
    no_dialogs(page)


CHECKS = [
    ('ops_flow: ПК оптимістичне додавання, скасування, помилка запису, підсумки', 'desktop', desk_add_undo_fail),
    ('ops_flow: ПК видалення в дровері, Del, сплив, помилка', 'desktop', desk_delete),
    ('ops_flow: ПК категорія чипом, стрілки, опис і дата на місці', 'desktop', desk_edit),
    ('ops_flow: телефон клавіатура, цілі 44 px, деталі, видалення', 'mobile', phone_ops),
]
