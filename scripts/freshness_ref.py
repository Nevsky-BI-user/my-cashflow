"""Еталон «свіжості» ручного рахунку: скільки днів без операцій і звірок.

Правило (одне для застосунку і бота):
- рахунок Monobank або неактивний: свіжість не рахується (None);
- остання дія = найпізніше з balance_updated_at і created_at операцій цього рахунку;
- days = різниця календарних днів (Київ) між днем останньої дії і сьогодні, не менше 0;
- stale = days >= 4 і на рахунку є операція, внесена за останні 60 днів (за Києвом);
- nudge (лише бот) = stale і (days - 4) кратне 3: нагадування на 4-й, 7-й, 10-й день.

Запуск: python scripts/freshness_ref.py            друкує таблицю векторів
        python scripts/freshness_ref.py --write    перезаписує spec/fixtures/freshness.json
"""
import json
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

KYIV = ZoneInfo('Europe/Kyiv')
STALE_DAYS = 4
ACTIVE_WINDOW = 60
NUDGE_EVERY = 3


def kyiv_day(iso):
    if not iso:
        return None
    try:
        dt = datetime.fromisoformat(str(iso).replace('Z', '+00:00'))
    except ValueError:
        return None
    return dt.astimezone(KYIV).date()


def freshness(account, txs, today):
    if account.get('mono_account_id') or account.get('active') is False:
        return None
    t = date.fromisoformat(today)
    own = [x for x in txs if x.get('account_id') is not None and str(x['account_id']) == str(account['id'])]
    moments = []
    for iso in [account.get('balance_updated_at')] + [x.get('created_at') for x in own]:
        if not iso:
            continue
        try:
            moments.append(datetime.fromisoformat(str(iso).replace('Z', '+00:00')))
        except ValueError:
            pass
    if not moments:
        return None
    last_day = max(moments).astimezone(KYIV).date()
    days = max(0, (t - last_day).days)
    floor = t - timedelta(days=ACTIVE_WINDOW)
    active = any((kyiv_day(x.get('created_at')) or date.min) >= floor for x in own)
    stale = days >= STALE_DAYS and active
    return {'days': days, 'stale': stale, 'nudge': stale and (days - STALE_DAYS) % NUDGE_EVERY == 0,
            'lastDay': last_day.isoformat()}


def tx(acc, iso):
    return {'account_id': acc, 'created_at': iso}


TODAY = '2026-12-05'
CASES = [
    ('mono: не рахується', {'id': 3, 'mono_account_id': 'm1', 'balance_updated_at': '2026-12-05T08:00:00Z'}, [tx(3, '2026-12-05T07:00:00Z')]),
    ('неактивний: не рахується', {'id': 9, 'active': False, 'balance_updated_at': '2026-10-21T08:00:00Z'}, [tx(9, '2026-11-24T10:00:00Z')]),
    ('без мітки і без операцій: не рахується', {'id': 8}, []),
    ('операція сьогодні', {'id': 1, 'balance_updated_at': '2026-10-21T08:00:00Z'}, [tx(1, '2026-12-05T06:30:00Z')]),
    ('3 дні: ще свіжий', {'id': 1, 'balance_updated_at': '2026-10-21T08:00:00Z'}, [tx(1, '2026-12-02T10:00:00Z')]),
    ('4 дні: застарів, нагадати', {'id': 1, 'balance_updated_at': '2026-10-21T08:00:00Z'}, [tx(1, '2026-12-01T10:00:00Z')]),
    ('5 днів: застарів, без нагадування', {'id': 1, 'balance_updated_at': '2026-10-21T08:00:00Z'}, [tx(1, '2026-11-30T10:00:00Z')]),
    ('7 днів: застарів, нагадати', {'id': 1, 'balance_updated_at': '2026-10-21T08:00:00Z'}, [tx(1, '2026-11-28T10:00:00Z')]),
    ('11 днів: застарів, без нагадування', {'id': 1, 'balance_updated_at': '2026-10-21T08:00:00Z'}, [tx(1, '2026-11-24T10:00:00Z'), tx(1, '2026-11-01T10:00:00Z')]),
    ('звірка пізніша за операції', {'id': 1, 'balance_updated_at': '2026-12-04T18:00:00Z'}, [tx(1, '2026-11-24T10:00:00Z')]),
    ('без операцій, лише давня мітка: не нагадує', {'id': 5, 'balance_updated_at': '2026-10-21T08:00:00Z'}, []),
    ('остання операція 70 днів тому: рахунок спить', {'id': 7, 'balance_updated_at': '2026-09-01T08:00:00Z'}, [tx(7, '2026-09-26T10:00:00Z')]),
    ('чужі операції не рахуються', {'id': 2, 'balance_updated_at': '2026-11-20T08:00:00Z'}, [tx(1, '2026-12-05T06:30:00Z')]),
    ('північ за Києвом: 22:30 UTC це вже наступний день', {'id': 1, 'balance_updated_at': '2026-10-21T08:00:00Z'}, [tx(1, '2026-11-30T22:30:00Z')]),
    ('мітка в майбутньому: 0 днів', {'id': 1, 'balance_updated_at': '2026-12-06T08:00:00Z'}, [tx(1, '2026-12-01T10:00:00Z')]),
    ('id рядком і числом', {'id': '4', 'balance_updated_at': '2026-10-21T08:00:00Z'}, [tx(4, '2026-11-27T10:00:00Z')]),
]


def build():
    return {'today': TODAY, 'staleDays': STALE_DAYS, 'activeWindowDays': ACTIVE_WINDOW, 'nudgeEveryDays': NUDGE_EVERY,
            'cases': [{'name': n, 'account': a, 'txs': t, 'expected': freshness(a, t, TODAY)} for n, a, t in CASES]}


if __name__ == '__main__':
    data = build()
    for c in data['cases']:
        print(f"{c['name']:55} {c['expected']}")
    if '--write' in sys.argv:
        out = Path(__file__).resolve().parent.parent / 'spec' / 'fixtures' / 'freshness.json'
        out.write_text(json.dumps(data, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        print('записано', out)
