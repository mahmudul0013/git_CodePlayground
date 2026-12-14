"""
Day change and Today's P&L across markets that open at different times (valuation.py).

Each holding shows (and Today's P&L counts) its move since its previous close: a market that has not opened yet today keeps
its last trading day's move until it opens, marked day_prev. No holding drops to 0 because another market opened first
(a Frankfurt listing opens at 08:00, an hour before Stockholm). A holding valued at an export older than the newest trading
day (Nordnet funds) has no day change. Quotes without a session date (older callers) behave as before.

    python tests/valuation_day_test.py
"""
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
import valuation  # noqa: E402

PASS = FAIL = 0


def ok(name, cond, info=None):
    global PASS, FAIL
    PASS, FAIL = PASS + bool(cond), FAIL + (not cond)
    print(('PASS ' if cond else 'FAIL ') + name + ('' if info is None else f'  {info}'))


def payload(export_date):
    return {
        'sources': {'holdings': {'file': f'Innehav Tabell Export, accno 1, {export_date}.csv'}},
        'insights': {'overview': {'cash_balance': 0, 'net_deposits': 9000}},
        'assets': [
            {'isin': 'SE1', 'name': 'Swedish stock', 'held': True, 'ccy': 'SEK', 'price': 100.0, 'value': 1000.0, 'unrealized': 0, 'day_pct': 1.0},
            {'isin': 'US1', 'name': 'US stock', 'held': True, 'ccy': 'USD', 'price': 50.0, 'value': 5000.0, 'unrealized': 0, 'day_pct': 2.0},
            {'isin': 'DE1', 'name': 'Frankfurt ETF', 'held': True, 'ccy': 'EUR', 'price': 10.0, 'value': 1000.0, 'unrealized': 0, 'day_pct': 0.2},
            {'isin': 'FUND', 'name': 'Nordnet fund', 'held': True, 'ccy': 'SEK', 'price': 200.0, 'value': 2000.0, 'unrealized': 0, 'day_pct': 0.5},
        ],
    }


def quotes(se, us, de):
    q = {'SE1': {'price': 101.0, 'currency': 'SEK', 'change_pct': 1.0, 'symbol': 'AAA.ST', 'session': se},
         'US1': {'price': 51.0, 'currency': 'USD', 'change_pct': 2.0, 'symbol': 'BBB', 'session': us},
         'DE1': {'price': 10.1, 'currency': 'EUR', 'change_pct': 1.0, 'symbol': 'CCC.F', 'session': de},
         # a Yahoo fund quote is never used for a price, so its date must not decide the newest trading day either
         'FUND': {'price': 201.0, 'currency': 'SEK', 'change_pct': 0.5, 'symbol': '0P0000XYZ', 'session': '2026-12-20'}}
    for x in q.values():
        if not x['session']:
            del x['session']
    return q


pnl = lambda value, pct: value - value / (1 + pct / 100)
total = lambda s: abs(sum(a['day_pnl'] for a in s['assets'].values()) - s['totals']['day_pnl']) < 0.02

# Tuesday 08:30: only the Frankfurt listing has opened; every other holding keeps Monday's move
s = valuation.snapshot(payload('2026-12-14'), quotes('2026-12-14', '2026-12-14', '2026-12-15'))
A, T = s['assets'], s['totals']
ok('the newest trading day is the Frankfurt one, not the 0P fund quote', T['day_session'] == '2026-12-15', T['day_session'])
ok('an early market does not zero the others', A['SE1']['day_pct'] == 1.0 and A['US1']['day_pct'] == 2.0, (A['SE1']['day_pct'], A['US1']['day_pct']))
ok('they are marked as their last close', A['SE1']['day_prev'] and A['US1']['day_prev'] and not A['DE1']['day_prev'] and T['day_prev'] == 2, T['day_prev'])
ok('the last close carries its date', A['US1']['day_asof'] == '2026-12-14', A['US1']['day_asof'])
ok("a fund from Monday's export now has no day change", A['FUND']['day_pct'] is None and A['FUND']['day_pnl'] == 0.0, A['FUND'])
ok("Today's P&L = Monday's close moves + Frankfurt's move today",
   abs(T['day_pnl'] - round(pnl(1010.0, 1.0) + pnl(5100.0, 2.0) + pnl(1010.0, 1.0), 2)) < 0.02, T['day_pnl'])
ok("the holdings' day P&L adds up to the total", total(s))

# Tuesday 10:00: Stockholm and Frankfurt open, the US still on Monday's close
s = valuation.snapshot(payload('2026-12-14'), quotes('2026-12-15', '2026-12-14', '2026-12-15'))
A, T = s['assets'], s['totals']
ok('a US stock before the US open shows its last close, counted', A['US1']['day_pct'] == 2.0 and A['US1']['day_prev']
   and abs(A['US1']['day_pnl'] - round(pnl(5100.0, 2.0), 2)) < 0.01, A['US1'])
ok('only the US stock is at its last close', T['day_prev'] == 1 and not A['SE1']['day_prev'], T['day_prev'])
ok('values are not changed by the day rule', A['US1']['value'] == 5100.0 and A['SE1']['value'] == 1010.0 and T['holdings'] == 9120.0, T['holdings'])

# Tuesday 16:00: every market trades today
s = valuation.snapshot(payload('2026-12-14'), quotes('2026-12-15', '2026-12-15', '2026-12-15'))
ok('after the US open nothing is at its last close', s['totals']['day_prev'] == 0 and total(s))

# Tuesday 23:00 / Wednesday 07:00: all on Tuesday's close, nothing marked
s = valuation.snapshot(payload('2026-12-15'), quotes('2026-12-15', '2026-12-15', '2026-12-15'))
ok("overnight the last day's full result shows", s['totals']['day_prev'] == 0 and s['assets']['US1']['day_pct'] == 2.0)
ok("a fund from today's export keeps its change", s['assets']['FUND']['day_pct'] == 0.5 and not s['assets']['FUND']['day_prev'])

# quotes without a session (older callers): unchanged behaviour
s = valuation.snapshot(payload('2026-11-22'), quotes(None, None, None))
ok('without session dates every change counts as before', s['totals']['day_session'] is None and s['totals']['day_prev'] == 0
   and s['assets']['US1']['day_pct'] == 2.0 and s['assets']['FUND']['day_pct'] == 0.5)

# Yahoo down: no live price, everything at the export and its own day changes
s = valuation.snapshot(payload('2026-12-11'), {})
ok("no live prices: the export's day changes are used", s['assets']['SE1']['day_pct'] == 1.0 and s['assets']['FUND']['day_pct'] == 0.5
   and s['totals']['live_positions'] == 0)

print(f'{PASS}/{PASS + FAIL} passed')
sys.exit(1 if FAIL else 0)
