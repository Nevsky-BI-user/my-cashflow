"""PNG-значки з icon-512.svg: 180 (apple-touch-icon), 192 і 512 (manifest).

Рендер у headless Chromium (Playwright), без звуку. Тло під значком: темний колір поля значка,
тож у PNG немає прозорих кутів (iOS інакше заливає їх чорним чи білим).

Запуск: python scripts/make_icons.py
"""
from pathlib import Path
from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
SVG = (ROOT / 'icon-512.svg').read_text(encoding='utf-8')
# колір нижньої частини градієнта поля значка (#101F2A), щоб кути зливалися з полем
BG = '#101F2A'
SIZES = (180, 192, 512)


def main():
    with sync_playwright() as p:
        browser = p.chromium.launch(headless=True, args=['--mute-audio'])
        page = browser.new_page()
        for size in SIZES:
            page.set_viewport_size({'width': size, 'height': size})
            # svg на всю площу; поле значка заповнює квадрат повністю, щоб не було прозорих кутів
            html = ('<!doctype html><html><head><style>html,body{margin:0;padding:0;background:' + BG + '}'
                    'svg{display:block;width:' + str(size) + 'px;height:' + str(size) + 'px}</style></head><body>'
                    + SVG.replace('<rect x="1" y="1" width="62" height="62" rx="17"', '<rect x="0" y="0" width="64" height="64" rx="0"')
                    .replace('<rect x="1.5" y="1.5" width="61" height="61" rx="16.5" stroke="#FFFFFF" stroke-opacity=".13"/>', '')
                    + '</body></html>')
            page.set_content(html)
            out = ROOT / f'icon-{size}.png'
            page.screenshot(path=str(out), clip={'x': 0, 'y': 0, 'width': size, 'height': size}, omit_background=False)
            print('записано', out.name)
        browser.close()


if __name__ == '__main__':
    main()
