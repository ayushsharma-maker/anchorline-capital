# Submission checklist — Anchorline Capital

Google Form: "AI - End-sem Submission"

| Form field | Value |
|---|---|
| Email | your MESA address |
| Your Name | your name |
| Email address your system sends from and reads | the `MAIL_ADDRESS` mailbox configured below |
| Alpaca paper-trading API key ID | from app.alpaca.markets → **Paper** account → API Keys (enter it yourself) |
| Alpaca paper-trading API secret key | same page (enter it yourself) |
| Vercel link of the dashboard | https://anchorline-capital-blush.vercel.app |
| GitHub repo | https://github.com/ayushsharma-maker/anchorline-capital |

> Note: `anchorline-capital.vercel.app` (without "-blush") is **someone else's** project — do not submit that URL.

## Before submitting — must all be ✅

- [ ] `/api/health` shows `alpaca.paper: true`, `gemini: configured`, `mailbox: configured`
- [ ] GitHub Actions "anchorline-scheduler" workflow is present and its latest run is green
- [ ] Karthik → "Send report now" delivers an email to squad_1@pg27.mesaschool.co
- [ ] A test instruction email from squad_1@… is applied and acknowledged (Rules & email tab)
- [ ] During US market hours (8 pm – 2:30 am IST) the execution log shows cycles and AI decisions
- [ ] All three dashboards open in a private/incognito window
- [ ] The Alpaca keys in the form are the **paper** keys the system uses (same as in Vercel)

## What runs automatically, with nobody awake

| IST (Mon–Fri) | What happens |
|---|---|
| every 10 min, 24×7 | inbox check, news scan, broker reconciliation |
| ~6:00–8:00 pm | pre-market email report (once per day; Vercel Cron backup at 6:30 pm) |
| 8:00 pm – 2:30 am | AI decisions → risk checks → paper orders; exits (stop-loss, take-profit, horizon, 3-day limit) |
| Fri 18 Dec, ~1:45 am Sat IST | all positions closed for the end of the pilot |
