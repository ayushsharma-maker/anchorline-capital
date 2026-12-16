import "server-only";
import { q, q1, num } from "../db";
import * as alpaca from "../alpaca";
import { getRules } from "../rules";
import { sendMail, mailConfigured } from "./mailbox";
import { logEvent } from "../log";

const START = 100_000;
const usd = (n: number) => (n < 0 ? "-" : "") + "$" + Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const pct = (n: number) => (n >= 0 ? "+" : "") + n.toFixed(2) + "%";
const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export async function buildDailyReport(reportDate: string) {
  const since = (await q1<{ at: string }>(`select created_at as at from emails where kind='daily_report' and status='sent' order by created_at desc limit 1`))?.at
    ?? new Date(Date.now() - 24 * 3600_000).toISOString();
  const rules = await getRules();
  const acct = await alpaca.getAccount();
  const positions = await alpaca.getPositions();
  const equity = num(acct.equity);
  const lastEq = num(acct.last_equity);

  const buys = await q<{ id: number; ticker: string; qty: string; entry_price: string | null; rationale: string; adj_confidence: string; urls: string[]; headlines: string[]; exit_hard_date: string | null; status: string }>(
    `select t.id, t.ticker, t.qty, t.entry_price, d.rationale, d.adj_confidence, t.exit_hard_date::text, t.status,
            array(select url from news_items where id = any(t.news_ids)) as urls,
            array(select headline from news_items where id = any(t.news_ids)) as headlines
       from trades t join decisions d on d.id = t.decision_id
      where t.created_at > $1 and t.status <> 'cancelled' order by t.created_at`,
    [since],
  );
  const sells = await q<{ id: number; ticker: string; qty: string; entry_price: string; exit_price: string; pnl: string; pnl_pct: string; exit_reason: string }>(
    `select id, ticker, qty, entry_price, exit_price, pnl, pnl_pct, exit_reason from trades where status='closed' and exit_at > $1 order by exit_at`,
    [since],
  );
  const stats = await q1<{ n: number; wins: number; realized: string }>(
    `select count(*)::int as n, count(*) filter (where pnl > 0)::int as wins, coalesce(sum(pnl),0) as realized from trades where status='closed'`,
  );
  const why = await q<{ status: string; c: number }>(`select status, count(*)::int as c from decisions where created_at > $1 group by status`, [since]);
  const topReject = await q<{ ticker: string; status_reason: string }>(
    `select ticker, status_reason from decisions where created_at > $1 and status in ('rejected','hold') order by adj_confidence desc nulls last limit 3`,
    [since],
  );
  const newsCount = (await q1<{ c: number }>(`select count(*)::int as c from news_items where fetched_at > $1`, [since]))?.c ?? 0;
  const ruleChanges = await q<{ key: string; summary: string; new_value: unknown }>(`select key, summary, new_value from rule_changes where at > $1 order by at`, [since]);
  const cost = await q1<{ c: string; n: number }>(`select coalesce(sum(cost_usd),0) as c, count(*)::int as n from llm_calls where at > $1`, [since]);
  const openTrades = await q<{ ticker: string; exit_hard_date: string }>(`select ticker, exit_hard_date::text from trades where status in ('open','pending_exit')`);

  const dash = process.env.PUBLIC_URL || "https://anchorline-capital-blush.vercel.app";
  const decided = Object.fromEntries(why.map((w) => [w.status, w.c]));
  const quietReason = !buys.length && !sells.length
    ? newsCount === 0
      ? "No new market-moving news reached the system in this period (or the market was closed)."
      : `The system read ${newsCount} new news items and assessed ${Object.values(decided).reduce((a, b) => a + b, 0)} tickers, but none met the bar for a trade: ${decided.hold ?? 0} were judged not to be strong catalysts and ${decided.rejected ?? 0} were blocked by the risk rules.${topReject.length ? ` Closest calls: ${topReject.map((r) => `${r.ticker} (${r.status_reason?.slice(0, 90)})`).join("; ")}.` : ""} A trade without a good reason is worse than no trade.`
    : null;

  const subject = `Anchorline AI Desk — pre-market report ${reportDate}: ${buys.length} buy(s), ${sells.length} sell(s), portfolio ${usd(equity)} (${pct(((equity - START) / START) * 100)})`;

  const text = [
    `ANCHORLINE CAPITAL — AI paper-trading pilot`,
    `Pre-market report for ${reportDate} (US market opens 9:30 am ET / 8:00 pm IST)`,
    ``,
    `PORTFOLIO`,
    `  Value: ${usd(equity)} | since start: ${usd(equity - START)} (${pct(((equity - START) / START) * 100)}) | last session: ${usd(equity - lastEq)}`,
    `  Cash: ${usd(num(acct.cash))} | Open positions: ${positions.length}`,
    ``,
    `BOUGHT SINCE LAST REPORT`,
    ...(buys.length
      ? buys.flatMap((b) => [
          `  • ${b.ticker}: ${num(b.qty)} sh${b.entry_price ? ` @ ${usd(num(b.entry_price))}` : " (order pending)"} — confidence ${(num(b.adj_confidence) * 100).toFixed(0)}%`,
          `    Why: ${b.rationale}`,
          ...b.urls.slice(0, 2).map((u, i) => `    News: ${b.headlines[i]?.slice(0, 110)} — ${u}`),
        ])
      : ["  None"]),
    ``,
    `SOLD SINCE LAST REPORT (outcomes of earlier trades)`,
    ...(sells.length
      ? sells.map((s) => `  • ${s.ticker}: ${num(s.qty)} sh, ${usd(num(s.entry_price))} → ${usd(num(s.exit_price))} = ${usd(num(s.pnl))} (${pct(num(s.pnl_pct))}). Reason: ${s.exit_reason}`)
      : ["  None"]),
    ``,
    ...(quietReason ? [`WHY NO TRADES`, `  ${quietReason}`, ``] : []),
    `STILL OPEN`,
    ...(positions.length
      ? positions.map((p) => {
          const t = openTrades.find((o) => o.ticker === p.symbol);
          return `  • ${p.symbol}: ${num(p.qty)} sh, entry ${usd(num(p.avg_entry_price))}, now ${usd(num(p.current_price))} (${pct(num(p.unrealized_plpc) * 100)})${t ? `, must exit by ${t.exit_hard_date}` : ""}`;
        })
      : ["  None — fully in cash"]),
    ``,
    `TRACK RECORD`,
    `  Completed trades: ${stats?.n ?? 0} | winners: ${stats?.wins ?? 0} | realised P/L: ${usd(num(stats?.realized))}`,
    ``,
    ...(ruleChanges.length ? [`RULE CHANGES APPLIED`, ...ruleChanges.map((r) => `  • ${r.key} → ${JSON.stringify(r.new_value)} (${r.summary.slice(0, 120)})`), ``] : []),
    `RULES IN FORCE: max ${rules.max_position_pct}% per stock, exit within ${rules.max_hold_trading_days} trading days, stop-loss ${rules.stop_loss_pct}%, take-profit ${rules.take_profit_pct}%, cash reserve ${rules.min_cash_pct}%, new entries ${rules.trading_enabled ? "ON" : "PAUSED"}.`,
    `AI running cost this period: ${usd(num(cost?.c))} (${cost?.n ?? 0} model calls, estimated from token usage).`,
    ``,
    `Full detail, every decision and its sources: ${dash}`,
    `Paper trading only — no real money. Not investment advice.`,
  ].join("\n");

  const html = `<div style="font-family:Helvetica,Arial,sans-serif;max-width:640px;color:#111"><div style="background:#0d0e10;color:#fff;padding:20px 24px;border-radius:14px"><div style="color:#d4ff3a;font-size:12px;letter-spacing:.12em">ANCHORLINE CAPITAL · AI DESK</div><div style="font-size:22px;margin-top:6px">Pre-market report · ${esc(reportDate)}</div><div style="font-size:30px;margin-top:12px">${usd(equity)} <span style="font-size:15px;color:${equity >= START ? "#d4ff3a" : "#ff7a7a"}">${pct(((equity - START) / START) * 100)} since start</span></div></div><pre style="white-space:pre-wrap;font-family:Menlo,Consolas,monospace;font-size:12.5px;line-height:1.55;background:#f6f6f4;padding:18px;border-radius:12px">${esc(text)}</pre></div>`;
  return { subject, text, html };
}

export async function sendDailyReport(reportDate: string, force = false, toOverride?: string) {
  if (!mailConfigured()) return { sent: false, note: "mailbox not configured" };
  if (!force) {
    const done = await q1(`select 1 from emails where kind='daily_report' and status='sent' and report_date=$1`, [reportDate]);
    if (done) return { sent: false, note: "already sent today" };
  }
  const to = toOverride || process.env.REPORT_TO || "squad_1@pg27.mesaschool.co";
  const { subject, text, html } = await buildDailyReport(reportDate);
  try {
    const id = await sendMail({ to, subject, text, html });
    await q(
      `insert into emails (direction, message_id, report_date, kind, from_addr, to_addr, subject, body, status) values ('out',$1,$2,'daily_report',$3,$4,$5,$6,'sent')`,
      [id, force ? null : reportDate, process.env.MAIL_ADDRESS, to, subject, text],
    );
    await logEvent("email", `Daily report sent to ${to}`);
    return { sent: true };
  } catch (e) {
    await q(`insert into emails (direction, kind, from_addr, to_addr, subject, body, status, notes) values ('out','daily_report',$1,$2,$3,$4,'failed',$5)`, [
      process.env.MAIL_ADDRESS, to, subject, text, (e as Error).message.slice(0, 300),
    ]);
    throw e;
  }
}
