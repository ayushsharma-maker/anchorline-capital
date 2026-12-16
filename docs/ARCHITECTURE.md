# Architecture

```
            ┌───────────────────────── Scheduler ─────────────────────────┐
            │ GitHub Actions */10 min  ·  Vercel Cron (report 13:00 UTC,  │
            │ backup ticks 14:45 & 20:35 UTC)  — Bearer CRON_SECRET       │
            └──────────────────────────────┬──────────────────────────────┘
                                           ▼
                                 /api/cron/tick  (runTick)
                                           │  lease lock "tick"
   ┌───────────────┬───────────────┬───────┴──────┬────────────────┬───────────────┐
   ▼               ▼               ▼              ▼                ▼               ▼
 Inbox          Daily report    Order sync     News ingest      AI decisions     Exit manager
 (IMAP)         (SMTP)          (Alpaca)       (6 sources)      (Gemini JSON)    (rules)
   │               │               │              │                │               │
   │ Gemini →      │               │              │                ▼               │
   │ rule changes  │               │              │          RISK LAYER (pure)     │
   │ (bounded)     │               │              │                │               │
   ▼               ▼               ▼              ▼                ▼               ▼
 ┌──────────────────────────────── Neon Postgres ──────────────────────────────────┐
 │ sources · source_score_history · news_items · decisions · trades · llm_calls    │
 │ rules · rule_changes · emails · runs · events · equity_snapshots · families     │
 └─────────────────────────────────────────────────────────────────────────────────┘
                                           ▲
                         Server components (no secrets in browser)
                 /karthik      /family/[slug]      /owner      /  (role selector)
```

## Modules (`src/lib`)

| File | Responsibility |
|---|---|
| `tick.ts` | One autonomous cycle; orchestrates every step, records a `runs` row, isolates step failures. |
| `alpaca.ts` | Alpaca REST client. **Base URL hard-coded to `paper-api.alpaca.markets`**; refuses non-`PA` accounts; retries 429/5xx; idempotent order submit. |
| `market.ts` | NY time, Alpaca clock & trading calendar (weekends/holidays/early closes), N-th trading day maths. |
| `news/sources.ts` | The six sources followed and their prior trust. |
| `news/ingest.ts` | Fetch/parse SEC Atom, RSS, Alpaca news; CIK→ticker mapping; de-dupe; importance & actionable flag. |
| `news/classify.ts` | Deterministic headline triage (catalyst categories, law-firm/PR noise filter, ticker extraction). |
| `decide.ts` | Gemini prompt + JSON schema, output validation/clamping, trust-adjusted confidence. |
| `risk.ts` | **Hard-coded risk validation** — pure function, unit-tested. AI output cannot bypass it. |
| `trader.ts` | Order sync, decisions → risk → orders, exit manager, equity snapshots. |
| `learning.ts` | Beta-distribution source-trust updates after each closed trade, with history. |
| `rules.ts` | Rule defaults (from the brief), hard bounds, validated change + audit log. |
| `email/*` | SMTP/IMAP mailbox, daily report builder, instruction interpreter + acknowledgement. |
| `gemini.ts` | Gemini client (v1beta API, low thinking, 40 s timeout per call) with a 4-model Flash fallback chain that tries the most recently successful model first; logs tokens & estimated cost per call. |
| `data.ts` | Read models for the dashboards. |

## Safety properties

- **Never live money:** trading base URL is a constant; account number must start with `PA`.
- **Never bypass risk:** the only path to `submitMarketOrder("buy")` is after `validateEntry(...).passed`.
- **Never negative cash:** sizing uses `cash − pending buys − reserve` with a 3% slippage buffer; long-only, no margin.
- **No duplicate orders:** deterministic `client_order_id`, broker lookup before submit, DB lease lock, per-ticker duplicate check.
- **Real liquidity data:** prices come from Alpaca's free IEX snapshot feed, but IEX sees only ~2–3% of US volume, so the liquidity rule uses the consolidated (all-exchange) 10-day average volume from historical SIP daily bars (`getAvgVolumes`).
- **Recover from failures:** each step is isolated; Alpaca calls retry; Gemini falls back across models; unprocessed emails are retried next cycle; broker state is reconciled every cycle.
- **Spoof resistance:** instruction emails are accepted only from the configured address and rejected if SPF and DKIM both fail.
- **Bounded email control:** email changes are clamped to `HARD_BOUNDS`; out-of-range requests are refused and reported back.

## Holding-period rule

Entry day counts as trading day 1. `exit_hard_date` = 3rd trading day (Alpaca calendar), and the position is sold
on that day at the latest. The AI also states a horizon (0–2 days); the planned exit happens ~25 minutes before the
close on that day unless stop-loss / take-profit / negative news trigger earlier. On the pilot's last day all positions
are closed ~45 minutes before the close.

## Learning rule

Reliability = α / (α + β). Prior = 10 pseudo-trades at the source's starting trust. After a closed trade with return r%:
win (r > 0.05%) → α += w, loss (r < −0.05%) → β += w, where w = min(1.5, 0.5 + |r|/2); flat → small update to both.
Decisions use `adj_confidence = confidence × (0.5 + 0.5 × max source reliability)`.
