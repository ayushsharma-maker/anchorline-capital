# API reference

All routes are server-side Next.js route handlers. No secret is ever returned to the browser.

| Method | Route | Auth | Purpose |
|---|---|---|---|
| GET/POST | `/api/cron/tick?trigger=...` | `Authorization: Bearer $CRON_SECRET` | Run one autonomous cycle (inbox → report window → sync → news → decisions → exits → snapshot). Returns step results. |
| GET | `/api/cron/report` | `Authorization: Bearer $CRON_SECRET` | Backup trigger for the pre-market report; idempotent per NY date. |
| POST | `/api/admin/run` | header `x-admin-key: $ADMIN_KEY` | Body `{"action": "tick" \| "news" \| "inbox" \| "report" \| "selftest" \| "selftest-readonly" \| "ai-dryrun"}`. Manual controls in Karthik's dashboard. `report` force-sends a report now. `selftest` checks the broker (with a cancelled $1 test order); `selftest-readonly` places nothing; `ai-dryrun` sends current news to Gemini and runs buys through the risk layer **without** placing orders or saving decisions. |
| POST | `/api/admin/families` | header `x-admin-key` | Body `{"families":[{"id","name","contact_name","ownership_pct"}]}`. Total must be ≤ 100%. |
| GET | `/api/health` | public | Which integrations are connected (no values), last run. |

### Tick response (example)

```json
{ "ok": true, "summary": "Cycle complete (market open)",
  "steps": { "market": {"open": true, "nyDate": "2026-12-16", "nyTime": "10:20"},
             "inbox": {"checked": 1, "applied": 1, "ignored": 0, "errors": 0},
             "news": [{"source": "sec-8k", "fetched": 69, "inserted": 4}],
             "decisions": {"analyzed": 9, "buys": 2, "holds": 6, "rejected": 1},
             "exits": ["exit ABC: Take-profit hit (+5.12%)"] } }
```

### Gemini decision schema

`{ decisions: [{ ticker, action: buy|sell|hold, sector, sentiment[-1..1], relevance[0..1], impact[0..1], confidence[0..1], horizon_days[0..2], rationale, news_ids[] }] }`

### Email instruction schema

`{ is_condition_change, summary, changes: [{ rule, value_json, reason }], unsupported_requests[] }` — every change is validated with `clampRule` before it is stored.

### External APIs used

- Alpaca Trading API (paper): `/v2/account`, `/v2/positions`, `/v2/orders`, `/v2/orders:by_client_order_id`, `/v2/clock`, `/v2/calendar`, `/v2/assets/{symbol}`, `/v2/account/portfolio/history`
- Alpaca Market Data: `/v2/stocks/snapshots` (IEX), `/v1beta1/news`
- SEC EDGAR current 8-K Atom feed and `company_tickers.json`
- PR Newswire, Business Wire, Federal Reserve, BLS RSS
- Gemini `generateContent` with `responseJsonSchema`
