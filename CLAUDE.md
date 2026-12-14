# Trading Dashboard (testTrading)

Personal portfolio dashboard for the owner's Nordnet account (SEK; Swedish, EU and US holdings), styled after TradingView. Multi-user: login, invites, one data folder per profile. No frameworks: plain HTML + CSS + vanilla JS, Chart.js 4 (CDN), Python standard library only (no pip).

## Where the knowledge lives
| File | Holds |
|---|---|
| this file | overview, run commands, data and number rules, working rules |
| `.claude/skills/trading-analytics/SKILL.md` | detailed state: every module, domain gotchas, strategy rules, results, open ideas. **Read it before any code change** |
| `README.md` | user guide: setup, uploads, multi-user, how every number is defined, project structure, API routes |
| `DesignGuide.md` · `WishList.md` | visual spec · feature requirements |
| `git log` | what changed when |

## Run
```powershell
python server.py                  # http://localhost:8000 (Portfolio) · /analytics.html (Analytics)
python server.py --port 9000      # another port
.\start-dashboard.bat             # nordnet_sync once, then the auto-restart server loop · stop-dashboard.bat
python nordnet_sync.py            # rebuild portfolio_baseline.json from the 2 newest holdings exports
```
Stop only the dashboard (`pkill` doesn't exist on Windows; `taskkill /IM python.exe /F` kills every Python process):
`Get-CimInstance Win32_Process -Filter "Name='python.exe'" | ? CommandLine -match server.py | % { Stop-Process -Id $_.ProcessId -Force }`

## Server PC (where users log in)
- The live dashboard runs on a **separate server PC**, from the clone `C:\SourceRepo\git_CodePlayground` (branch `TestTrading`, shell: cmd). Its `data\` folder holds the real accounts and uploads, separate from this folder's `data\`. Never touch it from here.
- Update it after every push: the exact cmd commands are in the trading-analytics skill, section "Server PC update (git pull)". In short: stop → discard the two cache files → `git pull --ff-only origin TestTrading` → check the commit → start. `data\` is git-ignored, so a pull never touches it. Never `git stash -a` or `git clean -x` there.

## Data: source of truth
- **Holdings:** the newest `Innehav Tabell Export, accno N, YYYY-MM-DD.csv` (stocks, ETFs and funds in one file; newest = date in the name, then mtime). Headers contain non-breaking spaces. No type column: `isFundName()` in `app.js` splits off the funds.
- **Ledger:** the newest `transactions-and-notes-export*.csv` (UTF-16, tab separated, Swedish headers; sells `SÅLT` with Å, buys `KÖPT`).
- **Per user:** uploads live in `data/profiles/<uid>/` (git-ignored; `TV_DATA_DIR` overrides). The owner's own export CSVs are committed on purpose (personal repo).
- **Live prices:** Yahoo Finance v8 chart API through the `server.py` proxy (`/yahoo/*`), no API key. `HAS_PROXY` is protocol-based, never hostname-based (LAN clients would hit CORS).

## Rules for numbers
- **One source of truth:** only `valuation.py` combines live prices with the export (same currency, 0.5–2x the export price, never `0P` funds). No other module prices anything; the browser never prices.
- Cost basis = the Nordnet export (`Avkast. SEK`), not the ledger average cost.
- Yahoo symbols come from `symbols.py` (ISIN + the export's Market column → the listing on that venue, in the export currency). `TICKER_MAP` in `app.js` only labels rows. Fix a wrong symbol by hand in `symbol_cache.json` (`"source": "manual"`).
- Never use Yahoo `meta.chartPreviousClose` for the day change. Compare prices across listings in SEK, never raw.
- After any number-related change, `python tests/consistency_test.py` must pass. Other tests in `tests/`: advisor rules, assistant, NAV maths, symbols, valuation day, HTTPS.

## Working rules (learned from the owner)
1. **Verify before changing trading rules** (`advisor.py`, `strategy.py`, `strategy_bt.py`, Plan tab). First run a scratchpad-only test against the current rule per category: 10 years of Yahoo adjusted closes, equal-weight baskets, 0.3% cost per switch. Pass = better return per unit of volatility, worst fall not deeper, at most 2x the switches, and better in BOTH 2017–22 and 2023–26. Report a table and a verdict per category, flag passes within noise, then wait for approval.
2. **Fold, don't hide.** When the UI gets crowded, keep information where it is and make it foldable: a summary line with the key facts, open/closed state remembered. Never tooltip-only, never moved to the page bottom. Scroll boxes, not "Show all" buttons.
3. **Test UI in headless Chrome** (puppeteer-core in the scratchpad, never in the project) at 1400 / 1024 / 768 / 390 px: no sideways scrolling, no page errors.
4. **Keep the Portfolio page working.** Match the compact existing style; comment only a non-obvious why. Charts: fixed categorical colours `--s1..--s8`, green/red only for gain/loss, no dual axes, a tooltip on every chart.
5. **Advice is position management, not a forecast.** Thresholds were tuned on the same data as the back-test, so present any edge as small.
6. **Privacy:** money values go through the privacy toggle (wrap new ones in `<span class="pv">`). Never print or commit the Nordnet session token from `.env`.

## Subagents: choose the model per task
The owner asked for this (2026-12-08): every subagent call names its model by the work, even when that model costs more than the session's own model. Don't leave the model field empty.

| The subagent's job | Model |
|---|---|
| Search the code, read files, summarize logs or exports (Explore or general-purpose) | `haiku` |
| Clearly specified coding: a UI change, a test, a refactor with a known plan | `sonnet` |
| Design decisions, hard bugs, reviews, anything touching numbers (`valuation.py`, cost basis, P&L) or trading rules (`advisor.py`, `strategy*.py`, back-tests) | `opus` |

- When unsure between two models, choose the stronger one. List each subagent's model in the plan before starting them.
- Forks always run on the session's model, and any model given to them is ignored. For parallel workers that need a different model, use general-purpose with a model.
- The `next-trading` agent is fixed to `opus` in its own file.

## Design tokens
Dark theme by default, light theme via `data-theme="light"` (`theme.js`); the same tokens are in `style.css`, `analytics.css` and `auth.css`. Dark: background `#131722`, surface `#1E2130`, border `#2A2E39`, text `#D1D4DC` / dim `#787B86`, accent `#2962FF`, green `#26A69A`, red `#EF5350`, gold `#F7C948` (last-buy tags). Full spec: `DesignGuide.md`.

## End of a session
- Update `SKILL.md` (state, "Current results", "Ideas not done yet"), and this file if run commands or rules changed.
- Commit and push to **`TestTrading`** (owner's rule). Bigger work may use a feature branch, merged into `TestTrading` when done (`single-source-valuation` is fully contained in it as of 2026-12-08).
