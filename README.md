# Anchorline Capital — Autonomous AI Paper-Trading Desk

MESA School of Business · AI End-Term Build · *Term 2 End-term Build: Anchorline Capital*

An autonomous, news-driven US-equity **paper-trading** system for a family office. It reads regulator filings,
company press releases, market news and official economic releases; asks **Gemini Flash** for structured
buy / sell / hold decisions with a written reason; passes every proposal through a **hard-coded risk layer**;
places orders on an **Alpaca paper account** ($100,000 of pretend money — never live money); exits every position
within three trading days; learns which news sources to trust; emails a pre-market report every trading day;
and follows changes to its rules sent by email from the investment head.

> Paper trading only. No real money is connected. This is a learning exercise and not investment advice.

## Live links

| | |
|---|---|
| Live dashboard | see the deployment URL in the GitHub repo "About" box |
| Role selector | `/` |
| Karthik — Investment Head | `/karthik` |
| Family representative (one family, private link) | `/family` → redirects to `/family/<private-slug>` |
| Mr Anand — Owner | `/owner` |
| Health check (no secrets) | `/api/health` |

## What it does, end to end

1. **Every 10 minutes** (GitHub Actions → `/api/cron/tick`, with Vercel Cron as a backup) the system wakes up.
2. **Inbox:** reads the system mailbox; emails from `squad_1@pg27.mesaschool.co` are interpreted by Gemini into
   rule changes, validated against hard bounds, applied, logged, and acknowledged by reply. Everything else is ignored and logged.
3. **Pre-market report** (weekdays, 7:30–9:30 am ET ≈ 6–8 pm IST): buys, sells, reasons with news links, outcomes of
   earlier trades, open positions, rule changes, AI cost — and on a quiet day, *why* nothing was done.
4. **News ingestion** from six sources (SEC 8-K filings, Benzinga via Alpaca, PR Newswire, Business Wire M&A,
   Federal Reserve, BLS). Items are de-duplicated, tagged by ticker/category/importance, and marked actionable.
5. **AI decisions** (market hours only): fresh actionable news is grouped by ticker with live prices and source-trust
   scores and sent to Gemini, which returns schema-validated JSON per ticker: action, sentiment, relevance, impact,
   confidence, horizon, sector, rationale and the news IDs it used.
6. **Risk layer** (`src/lib/risk.ts`, pure and unit-tested): paper-account check, long-only, market open, linked news
   source, trust-adjusted confidence, blocked tickers/sectors, listed & liquid stock, no duplicates, position limits,
   ≤10% per stock (with 3% slippage buffer), cash reserve and **cash can never go negative**.
7. **Execution:** market orders with deterministic `client_order_id`s (idempotent — a retry can never duplicate an order),
   lease lock so overlapping runs cannot trade twice.
8. **Exits:** stop-loss, take-profit, negative-news sell signal, planned horizon, hard 3-trading-day limit (holiday-aware
   via Alpaca's calendar), and flat by the pilot's last day.
9. **Learning:** when a trade closes, every source behind it moves up (win) or down (loss) in trust — a Beta-distribution
   update weighted by the size of the move — and the history is kept and charted.

## Stack

Next.js 15 (App Router) · TypeScript · Tailwind CSS v4 · Motion · Recharts · Gemini (`@google/genai`, structured JSON) ·
Alpaca Trading & Market Data REST API (paper) · Neon Postgres (`@neondatabase/serverless`) · Nodemailer (SMTP) + ImapFlow (IMAP) ·
Vercel · GitHub Actions · Vitest.

## Run locally

```bash
npm install
cp .env.example .env.local   # fill in values
npm run db:migrate           # creates tables, seeds 14 family records (ownership unset)
npm run dev
npm test                     # risk / learning / news-triage unit tests
```

## Configuration (environment variables — server-side only)

See `.env.example`. Secrets live only in `.env.local` (git-ignored) and in Vercel's encrypted environment settings.
Email uses a revocable **Google App Password** over TLS — never the account password, never hard-coded.

## Documentation

- [Architecture](docs/ARCHITECTURE.md)
- [API reference](docs/API.md)
- [Component map](docs/COMPONENT_MAP.md)
- [Submission checklist](docs/SUBMISSION_CHECKLIST.md)

## Honest limits

- Family ownership percentages are **not assumed**. Until Anchorline enters them (Karthik → Costs & operations → Family ownership),
  the family view shows returns only, not dollar values.
- AI cost is *estimated* from Gemini's reported token counts × list price.
- Market data uses Alpaca's free IEX feed; prices can differ slightly from the consolidated tape.
- GitHub Actions schedules can run a few minutes late; the cycle is idempotent, so a late or doubled run is harmless.
