"""Ворота розкладки за рендером: кожна вкладка на 1920x1080, 1440x900, 1970x1150 і 390x844.

Запуск з кореня репо:
  .venv/Scripts/python.exe spec/layout_gate.py [--fixture dense|owner|demo] [--only Огляд] [--widths 1440]
Headless Chromium з --mute-audio. Знімки й JSON у spec/.out/layout/.
Свідоме обрізання не рахується: сховані дії .swipe-row і таблиці з власною прокруткою.
"""
import argparse
import importlib.util
import json
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
OUT = REPO / 'spec' / '.out' / 'layout'
sys.path.insert(0, str(REPO / 'spec'))


def _load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


preview = _load('cf_preview', REPO / 'spec' / 'preview.py')
cqp = _load('cf_cqp', REPO / 'spec' / 'checks' / 'card_quick_pick.py')

TODAY = '2026-12-07'
SIZES = [(1920, 1080), (1440, 900), (1970, 1150), (390, 844)]
TABS = ['Огляд', 'Бюджет', 'Операції', 'Платежі', 'Заощадження', 'Налаштування']

# 46 операцій у 8 категоріях; r0 21..31 при сьогодні 7-го стискається в дні 5..7 поточного періоду
CATS = ['food', 'cafe', 'transport', 'auto', 'comm', 'subs', 'child', 'health']
NAMES = {'food': 'Сільпо', 'cafe': 'Кава Aroma', 'transport': 'Укрзалізниця', 'auto': 'WOG', 'comm': 'Київстар',
         'subs': 'Netflix', 'child': 'Дитячий світ', 'health': 'Аптека Доброго дня'}
DENSE_ROWS = [[21 + (i % 11), NAMES[CATS[i % 8]] + ' ' + str(i), 120 + 37 * i, 'out', 'mono', 5411, CATS[i % 8], 1] for i in range(46)]
OWNER_ROWS = [[31, 'Паркінг', 20, 'out', 'mono', 7523, 'auto', 1]]


def fixture_patches(kind):
    """Пари (старе, нове) для подаваного index.html."""
    acc = json.dumps(cqp._accounts(), ensure_ascii=False)
    p = [('return accountOrder(ACCOUNTS_DEMO,ids)})', 'return ' + acc + '})')]
    if kind == 'dense':
        p.append(('const TX_DEMO_ROWS=[', 'const TX_DEMO_ROWS=' + json.dumps(DENSE_ROWS, ensure_ascii=False)[:-1] + ','))
    elif kind == 'owner':
        p.append(('const TX_DEMO_ROWS=[', 'const TX_DEMO_ROWS_ORIG=['))
        p.append(('function txDemo(y,m){', 'const TX_DEMO_ROWS=TX_DEMO_ROWS_ORIG.filter(function(r){return r[3]==="in"}).concat(' + json.dumps(OWNER_ROWS, ensure_ascii=False) + ');function txDemo(y,m){'))
    return p


MEASURE = r"""()=>{
const vis=e=>{if(!e.getClientRects().length)return false;const s=getComputedStyle(e);return s.visibility!=='hidden'&&s.display!=='none'&&parseFloat(s.opacity)>0.01};
const R=e=>{const r=e.getBoundingClientRect();return {l:Math.round(r.left),t:Math.round(r.top),r:Math.round(r.right),b:Math.round(r.bottom),w:Math.round(r.width),h:Math.round(r.height)}};
const name=e=>{const lab=(e.querySelector('h1,h2,h3,.lbl,[class*=label],[class*=Label]')||e).textContent.trim().replace(/\s+/g,' ').slice(0,38);return (e.className&&e.className.baseVal===undefined?String(e.className).split(' ').slice(0,3).join('.'):e.tagName)+' «'+lab+'»'};
const root=document.querySelector('.content')||document.body;
const all=[...root.querySelectorAll('.surface')].filter(vis);
const cards=all.filter(c=>!c.parentElement.closest('.surface')&&c.getBoundingClientRect().width>60);
const out={overflow:[],rows:[],clip:[],edges:[],empty:[],kpigap:[],page:{}};
const de=document.documentElement;
out.page={sw:de.scrollWidth,vw:innerWidth,sh:de.scrollHeight,vh:innerHeight,cards:cards.length};
// 1. вміст за межами картки
for(const c of cards){const cr=c.getBoundingClientRect();const cs=getComputedStyle(c);const scroller=/auto|scroll/.test(cs.overflowY);
 if(!scroller&&c.scrollHeight>c.clientHeight+1)out.overflow.push({card:name(c),kind:'scrollH '+c.scrollHeight+'>'+c.clientHeight+' ovY='+cs.overflowY,box:R(c)});
 let worst=null;for(const d of c.querySelectorAll('*')){if(!vis(d))continue;{let sc=false;for(let a=d.parentElement;a&&a!==c.parentElement;a=a.parentElement){if(/auto|scroll|hidden|clip/.test(getComputedStyle(a).overflowY)&&a!==d){sc=true;break}}if(sc)continue}const r=d.getBoundingClientRect();if(r.width<2||r.height<2)continue;
  const dx=Math.max(cr.left-r.left,r.right-cr.right),dy=Math.max(cr.top-r.top,r.bottom-cr.bottom),o=Math.max(dx,dy);
  if(o>1&&(!worst||o>worst.o))worst={o:Math.round(o),el:name(d),box:R(d)}}
 if(worst)out.overflow.push({card:name(c),kind:'descendant out by '+worst.o+'px: '+worst.el,box:R(c),child:worst.box});}
// 2. картки одного ряду: однакові top і висота (сусіди одного батька, що перекриваються по вертикалі)
const groups=new Map();for(const c of cards){const p=c.parentElement;if(!groups.has(p))groups.set(p,[]);groups.get(p).push(c)}
for(const [p,list] of groups){const rows=[];for(const c of list){const r=c.getBoundingClientRect();let row=rows.find(x=>r.top<x.b-4&&r.bottom>x.t+4&&Math.abs(r.top-x.t)<60);if(!row){row={t:r.top,b:r.bottom,m:[]};rows.push(row)}row.m.push(c)}
 for(const row of rows){if(row.m.length<2)continue;const bs=row.m.map(R);const tops=bs.map(b=>b.t),hs=bs.map(b=>b.h);
  if(Math.max(...tops)-Math.min(...tops)>1||Math.max(...hs)-Math.min(...hs)>1)out.rows.push({cards:row.m.map(name),tops,heights:hs})}}
// 3. обрізаний текст без трикрапки чи title
for(const e of root.querySelectorAll('*')){if(!vis(e)||!e.childNodes.length||e.clientWidth<=2||e.clientHeight<=2)continue;const s=getComputedStyle(e);if(s.position==='absolute'&&/rect\(0/.test(s.clip))continue;
 const hidX=/hidden|clip/.test(s.overflowX),hidY=/hidden|clip/.test(s.overflowY);if(!hidX&&!hidY)continue;
 const txt=e.textContent.trim();if(!txt||txt.length>160&&e.children.length>3&&!hidY)continue;
 const cx=hidX&&e.scrollWidth>e.clientWidth+1,cy=hidY&&e.scrollHeight>e.clientHeight+1&&!/auto|scroll/.test(s.overflowY);
 if(!cx&&!cy)continue;
 /* свідоме обрізання: сховані дії свайпу (.swipe-row) і обгортка таблиці з власною прокруткою; текст усередині перевіряється окремо */
 if(cx&&!cy&&(e.matches('.swipe-row,.swipe-in')||[...e.children].some(k=>/auto|scroll/.test(getComputedStyle(k).overflowX))))continue;
 const ell=s.textOverflow==='ellipsis'||parseInt(s.webkitLineClamp)>0,ttl=!!(e.title||e.closest('[title]'));
 if(cx&&ell&&ttl)continue;if(cy&&!cx&&parseInt(s.webkitLineClamp)>0&&ttl)continue;
 out.clip.push({el:name(e),dir:(cx?'x ':'')+(cy?'y':''),sw:e.scrollWidth,cw:e.clientWidth,sh:e.scrollHeight,ch:e.clientHeight,ellipsis:ell,title:ttl,text:txt.slice(0,40)})}
// 4. межі колонок: картки сторінки з лівими/правими краями, що майже, але не точно збігаються (1 < d <= 40)
const xs=[];for(const c of cards){const r=R(c);xs.push({x:r.l,s:'L',c:name(c),t:r.t},{x:r.r,s:'R',c:name(c),t:r.t})}
for(let i=0;i<xs.length;i++)for(let j=i+1;j<xs.length;j++){const a=xs[i],b=xs[j];if(a.s!==b.s||a.c===b.c)continue;const d=Math.abs(a.x-b.x);if(d>1&&d<=40)out.edges.push({edge:a.s,d,a:a.c+'@'+a.x,b:b.c+'@'+b.x})}
// 6. рядки KPI «назва число»: між найширшою назвою і найближчим числом стовпчика не більше 48 px (порожнеча між назвою і числом теж дефект)
for(const rs of document.querySelectorAll('.dv-kpis .kpi-rows')){if(!vis(rs))continue;const cols={};for(const r of rs.querySelectorAll(':scope>.kpi-row')){if(!vis(r)||r.children.length<2)continue;const a=r.children[0],b=r.children[r.children.length-1],rg=document.createRange();rg.selectNodeContents(a);const ar=rg.getBoundingClientRect();rg.selectNodeContents(b);const br=rg.getBoundingClientRect();const k=Math.round(r.getBoundingClientRect().left);(cols[k]=cols[k]||[]).push([ar.right,br.left,a.textContent.trim()])}
 for(const k in cols){const c=cols[k],gap=Math.min(...c.map(x=>x[1]))-Math.max(...c.map(x=>x[0]));if(gap>48)out.kpigap.push({card:name(rs.closest('.dv-kpi')||rs),gap:Math.round(gap),labels:c.map(x=>x[2]).join('|')})}}
// 5. порожнеча: вміст займає менше 50% внутрішньої висоти картки. Не рахується картка, висоту якої задає вищий сусід у ряду:
//    власна висота (без розтягування) менша, а картка-сусід з тим самим верхом і висотою сама по собі заввишки з ряд (допуск 6 px)
const natH=el=>{const o=[el.style.alignSelf,el.style.height,el.style.minHeight];el.style.alignSelf='start';el.style.height='auto';el.style.minHeight='0';const hh=el.getBoundingClientRect().height;el.style.alignSelf=o[0];el.style.height=o[1];el.style.minHeight=o[2];return hh};
const stretched=(c,cr)=>{if(natH(c)>=cr.height-2)return false;for(const sb of cards){if(sb===c||!vis(sb)||sb.contains(c)||c.contains(sb))continue;const r=sb.getBoundingClientRect();if(Math.abs(r.top-cr.top)<=2&&Math.abs(r.height-cr.height)<=2&&natH(sb)>=cr.height-6)return true}return false};
for(const c of cards){const cr=c.getBoundingClientRect(),s=getComputedStyle(c);const inner=cr.height-parseFloat(s.paddingTop)-parseFloat(s.paddingBottom)-2;if(inner<40)continue;
 let top=1e9,bot=-1e9;const w=document.createTreeWalker(c,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){if(!n.textContent.trim()||!vis(n.parentElement))continue;const rg=document.createRange();rg.selectNodeContents(n);const r=rg.getBoundingClientRect();if(!r.height)continue;top=Math.min(top,r.top);bot=Math.max(bot,r.bottom)}
 for(const g of c.querySelectorAll('svg,canvas,img,[class*=bar],[class*=ring]')){if(!vis(g))continue;const r=g.getBoundingClientRect();if(r.height<2)continue;top=Math.min(top,r.top);bot=Math.max(bot,r.bottom)}
 if(bot<top)continue;const used=Math.min(bot,cr.bottom)-Math.max(top,cr.top);const ratio=used/inner;if(ratio<0.5&&stretched(c,cr))continue;if(ratio<0.5)out.empty.push({card:name(c),cardH:Math.round(cr.height),contentH:Math.round(used),pct:Math.round(ratio*100)})}
return out}"""


def goto(page, tab):
    desk = page.viewport_size['width'] >= 1024
    if desk:
        loc = page.locator('.side .side-item', has_text=tab)
    else:
        loc = page.locator('.tab-bar .tab-btn', has_text=tab)
        if not loc.count():
            loc = page.locator(f'[aria-label="{tab}"]')
    if not loc.count():
        return False
    loc.first.click()
    page.wait_for_timeout(500)
    preview_helpers.settle(page)
    page.wait_for_timeout(300)
    return True


preview_helpers = _load('cf_helpers', REPO / 'spec' / 'helpers.py')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--fixture', default='dense', choices=['dense', 'owner', 'demo'])
    ap.add_argument('--only')
    ap.add_argument('--widths')
    ap.add_argument('--sizes', help='довільні розміри WxH через кому, напр. 1280x720,1280x800; замість SIZES')
    a = ap.parse_args()
    if a.sizes:
        sizes = [tuple(int(v) for v in x.lower().split('x')) for x in a.sizes.split(',') if x.strip()]
    else:
        sizes = [s for s in SIZES if not a.widths or str(s[0]) in a.widths.split(',')]
    if not sizes:
        raise SystemExit('layout_gate: жодного розміру не обрано')
    tabs = [t for t in TABS if not a.only or t == a.only]
    OUT.mkdir(parents=True, exist_ok=True)
    from playwright.sync_api import sync_playwright
    srv = preview.start()
    report, total = {}, 0
    try:
        with sync_playwright() as pw:
            br = pw.chromium.launch(headless=True, args=['--mute-audio'])
            try:
                for w, hgt in sizes:
                    ctx = br.new_context(viewport={'width': w, 'height': hgt}, device_scale_factor=1, reduced_motion='reduce')
                    page = ctx.new_page()
                    page.clock.set_fixed_time(TODAY + 'T12:00:00')
                    patches = fixture_patches(a.fixture) if a.fixture != 'demo' else []

                    def fix(route, _req=None, patches=patches):
                        r = route.fetch()
                        body = r.text()
                        for old, new in patches:
                            if body.count(old) != 1:
                                raise RuntimeError('fixture patch not found: ' + old[:50])
                            body = body.replace(old, new)
                        route.fulfill(response=r, body=body)
                    page.route('**/index.html', fix)
                    errs = []
                    page.on('pageerror', lambda e: errs.append(str(e)[:120]))
                    page.goto(srv.url)
                    page.wait_for_selector('.side' if w >= 1024 else '.tab-bar', timeout=20000)
                    page.wait_for_timeout(600)
                    preview_helpers.settle(page)
                    for tab in tabs:
                        key = f'{tab}@{w}x{hgt}'
                        if not goto(page, tab):
                            report[key] = {'skip': 'no nav'}
                            continue
                        m = page.evaluate(MEASURE)
                        m['errors'] = errs[:]
                        shot = OUT / f'{a.fixture}-{tab}-{w}.png'
                        page.screenshot(path=str(shot), full_page=False)
                        m['shot'] = str(shot)
                        report[key] = m
                        n = sum(len(m[k]) for k in ('overflow', 'rows', 'clip', 'edges', 'empty', 'kpigap'))
                        total += n
                        pg = m['page']
                        print(f"{key:28} cards={pg['cards']:2} overflow={len(m['overflow'])} rows={len(m['rows'])} clip={len(m['clip'])} "
                              f"edges={len(m['edges'])} empty={len(m['empty'])} kpigap={len(m['kpigap'])} hscroll={pg['sw'] > pg['vw']} doc={pg['sh']}/{pg['vh']}")
                    ctx.close()
            finally:
                br.close()
    finally:
        srv.stop()
    (OUT / f'report-{a.fixture}.json').write_text(json.dumps(report, ensure_ascii=False, indent=1), encoding='utf-8')
    print(f'TOTAL findings: {total}; details: {OUT / ("report-" + a.fixture + ".json")}')
    return 1 if total else 0


if __name__ == '__main__':
    sys.exit(main())
