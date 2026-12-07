"""
Today's P&L counts only the latest trading day (valuation.py).

Each live quote carries the exchange-local date of its price ('session'). The latest session among the quotes is "today";
a holding whose market has not opened in it yet (a US stock before 15:30 Stockholm time) counts 0 %, and so does a Nordnet
export change older than that day (funds). Quotes without a session (older callers) keep the old behaviour.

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
        'insights': {'overview': {'cash_balance': 0, 'net_deposits': 8000}},
        'assets': [
            {'isin': 'SE1', 'name': 'Swedish stock', 'held': True, 'ccy': 'SEK', 'price': 100.0, 'value': 1000.0, 'unrealized': 0, 'day_pct': 1.0},
            {'isin': 'US1', 'name': 'US stock', 'held': True, 'ccy': 'USD', 'price': 50.0, 'value': 5000.0, 'unrealized': 0, 'day_pct': 2.0},
            {'isin': 'FUND', 'name': 'Nordnet fund', 'held': True, 'ccy': 'SEK', 'price': 200.0, 'value': 2000.0, 'unrealized': 0, 'day_pct': 0.5},
        ],
    }


def quotes(se_session, us_session):
    q = {'SE1': {'price': 101.0, 'currency': 'SEK', 'change_pct': 1.0, 'symbol': 'AAA.ST'},
         'US1': {'price': 51.0, 'currency': 'USD', 'change_pct': 2.0, 'symbol': 'BBB'}}
    if se_session:
        q['SE1']['session'] = se_session
    if us_session:
        q['US1']['session'] = us_session
    return q


pnl = lambda value, pct: value - value / (1 + pct / 100)

# Monday 10:00: Stockholm open (Monday), the US still shows Friday's session
s = valuation.snapshot(payload('2026-12-07'), quotes('2026-12-07', '2026-12-04'))
A, T = s['assets'], s['totals']
ok('the latest trading day is today', T['day_session'] == '2026-12-07', T['day_session'])
ok("a Swedish stock counts today's move", A['SE1']['day_open'] and A['SE1']['day_pct'] == 1.0)
ok('a US stock before the US open counts 0 %, its last move is kept apart', not A['US1']['day_open'] and A['US1']['day_pct'] == 0.0
   and A['US1']['day_pnl'] == 0.0 and A['US1']['day_last'] == 2.0, A['US1'])
ok("a fund from today's export keeps its change", A['FUND']['day_open'] and A['FUND']['day_pct'] == 0.5)
ok('one holding waits for its market', T['day_waiting'] == 1, T['day_waiting'])
ok("Today's P&L = the Swedish stock + the fund only",
   abs(T['day_pnl'] - round(pnl(1010.0, 1.0) + pnl(2000.0, 0.5), 2)) < 0.02, T['day_pnl'])
ok("the holdings' day P&L adds up to the total", abs(sum(a['day_pnl'] for a in A.values()) - T['day_pnl']) < 0.02)
ok('values are not changed by the rule', A['US1']['value'] == 5100.0 and A['SE1']['value'] == 1010.0)

# Monday 16:00: both markets trade today
s = valuation.snapshot(payload('2026-12-07'), quotes('2026-12-07', '2026-12-07'))
ok('after the US open every holding counts', s['totals']['day_waiting'] == 0 and s['assets']['US1']['day_pct'] == 2.0)

# Monday 08:00: no market open yet, the latest day is Friday: Friday's full result is shown
s = valuation.snapshot(payload('2026-12-04'), quotes('2026-12-04', '2026-12-04'))
ok("before any market opens, the last trading day's moves all count", s['totals']['day_session'] == '2026-12-04'
   and s['totals']['day_waiting'] == 0 and s['assets']['US1']['day_pct'] == 2.0 and s['assets']['SE1']['day_pct'] == 1.0)

# an old export: the fund's change is from another day
s = valuation.snapshot(payload('2026-11-22'), quotes('2026-12-07', '2026-12-07'))
ok("a fund change from an older export counts 0 %", s['assets']['FUND']['day_pct'] == 0.0 and s['assets']['FUND']['day_last'] == 0.5
   and not s['assets']['FUND']['day_open'], s['assets']['FUND'])

# quotes without a session (older callers): unchanged behaviour
s = valuation.snapshot(payload('2026-11-22'), quotes(None, None))
ok('without session dates every change counts as before', s['totals']['day_session'] is None and s['totals']['day_waiting'] == 0
   and s['assets']['US1']['day_pct'] == 2.0 and s['assets']['FUND']['day_pct'] == 0.5)

print(f'{PASS}/{PASS + FAIL} passed')
sys.exit(1 if FAIL else 0)
