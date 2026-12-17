import "server-only";
import { q, q1, num } from "./db";
import * as alpaca from "./alpaca";
import { logEvent } from "./log";
import { learnFromTrade } from "./learning";
import { nthTradingDay, type MarketState } from "./market";
import type { Rules } from "./rules";
import { validateEntry } from "./risk";
import { analyzeCandidates, loadCandidateNews, trustAdjusted, type AiDecision } from "./decide";
import { geminiConfigured } from "./gemini";

type TradeRow = {
  id: number;
  ticker: string;
  qty: string;
  status: string;
  entry_client_id: string;
  entry_price: string | null;
  entry_trade_date: string | null;
  exit_due_date: string | null;
  exit_hard_date: string | null;
  exit_client_id: string | null;
  stop_loss_pct: string;
  take_profit_pct: string;
  decision_id: number;
};

const iso = (d: unknown) => (d instanceof Date ? d.toISOString().slice(0, 10) : String(d ?? "").slice(0, 10));

/** Reconcile our trade records with the broker's actual orders and fills. */
export async function syncOrders() {
  const out: string[] = [];
  const pending = await q<TradeRow & { horizon_days: number }>(
    `select t.*, coalesce(d.horizon_days, 1) as horizon_days from trades t left join decisions d on d.id = t.decision_id where t.status in ('pending_entry','pending_exit')`,
  );
  for (const t of pending) {
    if (t.status === "pending_entry") {
      const o = await alpaca.getOrderByClientIdSafe(t.entry_client_id);
      if (!o) continue;
      if (o.status === "filled") {
        const fillDate = new Date(o.filled_at!).toLocaleDateString("en-CA", { timeZone: "America/New_York" });
        const [rules] = await q<{ value: number }>(`select value from rules where key = 'max_hold_trading_days'`);
        const maxHold = Number(rules?.value ?? 3);
        const hard = await nthTradingDay(fillDate, maxHold - 1);
        const due = await nthTradingDay(fillDate, Math.min(t.horizon_days, maxHold - 1));
        await q(
          `update trades set status='open', entry_order_id=$2, entry_price=$3, entry_at=$4, entry_trade_date=$5, exit_due_date=$6, exit_hard_date=$7, qty=$8 where id=$1`,
          [t.id, o.id, o.filled_avg_price, o.filled_at, fillDate, due, hard, o.filled_qty],
        );
        await logEvent("fill", `Bought ${o.filled_qty} ${t.ticker} @ $${num(o.filled_avg_price).toFixed(2)} (must exit by ${hard})`, { tradeId: t.id }, "trade");
        out.push(`filled entry ${t.ticker}`);
      } else if (["canceled", "expired", "rejected"].includes(o.status)) {
        if (num(o.filled_qty) > 0) {
          // partial fill then cancel: keep the filled part
          await q(`update trades set status='open', entry_order_id=$2, entry_price=$3, entry_at=$4, qty=$5 where id=$1`, [t.id, o.id, o.filled_avg_price, o.filled_at ?? o.submitted_at, o.filled_qty]);
        } else {
          await q(`update trades set status='cancelled', exit_reason=$2 where id=$1`, [t.id, `Entry order ${o.status}`]);
          await q(`update decisions set status='failed', status_reason=$2 where id=$1`, [t.decision_id, `Order ${o.status} by broker`]);
          await logEvent("order", `Entry order for ${t.ticker} was ${o.status}`, { tradeId: t.id }, "warn");
        }
      }
    } else if (t.status === "pending_exit" && t.exit_client_id) {
      const o = await alpaca.getOrderByClientIdSafe(t.exit_client_id);
      if (!o) continue;
      if (o.status === "filled") {
        const exitPrice = num(o.filled_avg_price);
        const entry = num(t.entry_price);
        const qty = num(t.qty);
        const pnl = (exitPrice - entry) * qty;
        const pnlPct = entry ? ((exitPrice - entry) / entry) * 100 : 0;
        await q(`update trades set status='closed', exit_order_id=$2, exit_price=$3, exit_at=$4, pnl=$5, pnl_pct=$6 where id=$1`, [t.id, o.id, exitPrice, o.filled_at, pnl, pnlPct]);
        await logEvent("fill", `Sold ${qty} ${t.ticker} @ $${exitPrice.toFixed(2)} — P/L ${pnl >= 0 ? "+" : ""}$${pnl.toFixed(2)} (${pnlPct.toFixed(2)}%)`, { tradeId: t.id }, "trade");
        await learnFromTrade(t.id);
        out.push(`closed ${t.ticker}`);
      } else if (["canceled", "expired", "rejected"].includes(o.status)) {
        await q(`update trades set status='open', exit_client_id=null where id=$1`, [t.id]); // retry next cycle
        await logEvent("order", `Exit order for ${t.ticker} was ${o.status}; will retry`, { tradeId: t.id }, "warn");
      }
    }
  }
  return out;
}

async function submitExit(t: TradeRow, qty: number, reason: string) {
  const cid = `al-x-${t.id}-${Date.now().toString(36)}`;
  await q(`update trades set status='pending_exit', exit_client_id=$2, exit_reason=$3 where id=$1 and status='open'`, [t.id, cid, reason]);
  try {
    const o = await alpaca.submitMarketOrder({ symbol: t.ticker, qty, side: "sell", client_order_id: cid });
    await q(`update trades set exit_order_id=$2 where id=$1`, [t.id, o.id]);
    await logEvent("order", `SELL ${qty} ${t.ticker} — ${reason}`, { tradeId: t.id }, "trade");
  } catch (e) {
    await q(`update trades set status='open', exit_client_id=null where id=$1`, [t.id]);
    await logEvent("order", `Exit for ${t.ticker} failed: ${(e as Error).message}`, { tradeId: t.id }, "error");
  }
}

/** Exit rules: stop-loss, take-profit, planned horizon, hard holding limit, pilot end, negative-news sells. */
export async function manageExits(rules: Rules, m: MarketState, sellSignals: Map<string, string>) {
  const out: string[] = [];
  const open = await q<TradeRow>(`select * from trades where status='open'`);
  if (!open.length) return out;
  const positions = await alpaca.getPositions();
  for (const t of open) {
    const p = positions.find((x) => x.symbol === t.ticker);
    if (!p) {
      // Position gone at broker (e.g. closed manually) — find the fill to close the record honestly.
      const orders = await alpaca.listOrders("closed", 100);
      const sell = orders.find((o) => o.symbol === t.ticker && o.side === "sell" && o.status === "filled");
      if (sell) {
        const entry = num(t.entry_price);
        const px = num(sell.filled_avg_price);
        await q(`update trades set status='closed', exit_order_id=$2, exit_price=$3, exit_at=$4, pnl=$5, pnl_pct=$6, exit_reason=coalesce(exit_reason,'Closed at broker') where id=$1`, [
          t.id, sell.id, px, sell.filled_at, (px - entry) * num(t.qty), entry ? ((px - entry) / entry) * 100 : 0,
        ]);
        await learnFromTrade(t.id);
      }
      continue;
    }
    const plpc = num(p.unrealized_plpc) * 100;
    const qty = Math.min(num(p.qty), num(t.qty));
    const today = m.nyDate;
    const hard = iso(t.exit_hard_date);
    const due = iso(t.exit_due_date);
    let reason: string | null = null;
    if (hard && today >= hard) reason = `Holding limit: day ${rules.max_hold_trading_days} of ${rules.max_hold_trading_days} trading days`;
    else if (plpc <= -num(t.stop_loss_pct)) reason = `Stop-loss hit (${plpc.toFixed(2)}%)`;
    else if (plpc >= num(t.take_profit_pct)) reason = `Take-profit hit (+${plpc.toFixed(2)}%)`;
    else if (sellSignals.has(t.ticker)) reason = `Negative news: ${sellSignals.get(t.ticker)}`;
    else if (today >= rules.pilot_end_date && m.minutesToClose <= 45) reason = "Pilot window ends today — closing all positions";
    else if (due && (today > due || (today === due && m.minutesToClose <= 25))) reason = `Planned exit: news catalyst horizon reached (P/L ${plpc.toFixed(2)}%)`;
    if (reason && m.isOpen) {
      await submitExit(t, qty, reason);
      out.push(`exit ${t.ticker}: ${reason}`);
    }
  }
  return out;
}

/** Ask the AI about fresh news, run every proposal through the risk layer, place approved paper orders. */
export async function runDecisions(rules: Rules, m: MarketState, runId: number) {
  const summary = { analyzed: 0, buys: 0, sells: 0, holds: 0, rejected: 0, sellSignals: new Map<string, string>(), costUsd: 0, note: "" };
  if (!geminiConfigured()) {
    summary.note = "Gemini key not configured";
    return summary;
  }
  const news = await loadCandidateNews(rules, 40);
  if (!news.length) {
    summary.note = "No fresh actionable news";
    return summary;
  }
  const account = await alpaca.assertPaperAccount();
  const positions = await alpaca.getPositions();
  const openOrders = await alpaca.listOrders("open", 100);
  const held = new Set([...positions.map((p) => p.symbol), ...openOrders.map((o) => o.symbol)]);
  const activeTrades = await q<{ ticker: string }>(`select ticker from trades where status in ('pending_entry','open','pending_exit')`);
  activeTrades.forEach((t) => held.add(t.ticker));

  // Liquidity / price pre-filter, so we don't spend AI tokens on untradeable tickers
  const tickers = Array.from(new Set(news.flatMap((n) => n.tickers))).slice(0, 60);
  const snaps = await alpaca.getSnapshots(tickers).catch(() => ({} as Record<string, alpaca.Snapshot>));
  // Consolidated 10-day average volume (the IEX snapshot volume is only a small slice of the market).
  const avgVol = await alpaca.getAvgVolumes(tickers).catch(() => ({} as Record<string, number>));
  const priceOf = (t: string) => snaps[t]?.latestTrade?.p ?? snaps[t]?.dailyBar?.c ?? null;
  const volOf = (t: string) => avgVol[t] ?? null;
  const eligible = news
    .map((n) => ({ ...n, tickers: n.tickers.filter((t) => held.has(t) || ((priceOf(t) ?? 0) >= rules.min_price && (volOf(t) ?? 0) >= rules.min_avg_volume)) }))
    .filter((n) => n.tickers.length);
  const skipped = news.filter((n) => !eligible.some((e) => e.id === n.id));
  if (skipped.length) await q(`update news_items set analyzed_at = now() where id = any($1)`, [skipped.map((n) => n.id)]);
  if (!eligible.length) {
    summary.note = `${news.length} news item(s) skipped: tickers below price/liquidity filters`;
    return summary;
  }
  // Keep the prompt small (fast, reliable responses): top 10 tickers by importance per cycle (one AI call)
  const order: string[] = [];
  for (const n of eligible) for (const t of n.tickers) if (!order.includes(t) && order.length < 10) order.push(t);
  const batch = eligible.map((n) => ({ ...n, tickers: n.tickers.filter((t) => order.includes(t)) })).filter((n) => n.tickers.length);
  const macro = await q<{ headline: string; published_at: string }>(
    `select n.headline, n.published_at::text from news_items n join sources s on s.id=n.source_id where s.kind='macro' order by n.published_at desc limit 5`,
  );

  const ai = await analyzeCandidates({ rules, news: batch, macro, snapshots: snaps, heldTickers: Array.from(held) });
  summary.costUsd = ai.costUsd;
  summary.analyzed = ai.decisions.length;
  await q(`update news_items set analyzed_at = now() where id = any($1)`, [batch.map((n) => n.id)]);
  for (const d of ai.decisions) if (d.sector) await q(`update news_items set sector = $2 where id = any($1) and sector is null`, [d.news_ids, d.sector]);

  const today = m.nyDate;
  const [{ c: todayCount }] = await q<{ c: number }>(
    `select count(*)::int as c from trades where status <> 'cancelled' and (created_at at time zone 'America/New_York')::date = $1::date`,
    [today],
  );
  let cycleCount = 0;
  let pendingBuy = openOrders.filter((o) => o.side === "buy").reduce((s, o) => s + num(o.qty) * (priceOf(o.symbol) ?? 0), 0);
  const cash = num(account.cash);
  const equity = num(account.equity);

  // Highest-conviction buys first
  const sorted = [...ai.decisions].sort((a, b) => b.confidence * b.impact - a.confidence * a.impact);
  for (const d of sorted) {
    const used = batch.filter((n) => d.news_ids.includes(n.id));
    const rels = used.map((n) => num(n.reliability));
    const adj = trustAdjusted(d.confidence, rels);
    const sourceIds = Array.from(new Set(used.map((n) => n.source_id)));
    const base = [runId, d.ticker, d.action, d.sentiment, d.relevance, d.impact, d.confidence, adj, d.horizon_days, d.rationale, d.news_ids, sourceIds, ai.model, ai.callId];
    if (d.action === "hold") {
      summary.holds++;
      await insertDecision(base, "hold", null, null, "No trade: the news is not a strong enough catalyst");
      continue;
    }
    if (d.action === "sell") {
      if (held.has(d.ticker) && adj >= rules.min_confidence * 0.9) {
        summary.sellSignals.set(d.ticker, d.rationale.slice(0, 140));
        summary.sells++;
        await insertDecision(base, "executed", true, null, "Early exit signal passed to the exit manager");
      } else {
        await insertDecision(base, "hold", null, null, held.has(d.ticker) ? "Sell signal below confidence threshold" : "Negative news on a stock we do not hold (long-only)");
        summary.holds++;
      }
      continue;
    }
    // BUY → hard-coded risk validation
    const asset = await alpaca.getAsset(d.ticker).catch(() => null);
    const risk = validateEntry({
      rules,
      isPaperAccount: account.account_number.startsWith("PA"),
      accountBlocked: account.trading_blocked || account.account_blocked,
      market: m,
      decision: { ticker: d.ticker, action: d.action, adjConfidence: adj, sector: d.sector, newsIds: d.news_ids, newsUrls: used.map((n) => n.url) },
      equity,
      cash,
      pendingBuyNotional: pendingBuy,
      heldTickers: Array.from(held),
      openPositionCount: held.size,
      newPositionsToday: todayCount + cycleCount,
      newPositionsThisCycle: cycleCount,
      price: priceOf(d.ticker),
      volume: volOf(d.ticker),
      asset: asset ? { tradable: asset.tradable, exchange: asset.exchange, status: asset.status } : null,
    });
    if (!risk.passed) {
      summary.rejected++;
      const failed = risk.checks.filter((c) => !c.passed).map((c) => `${c.name}: ${c.detail}`).join("; ");
      await insertDecision(base, "rejected", false, risk.checks, `Blocked by risk layer — ${failed}`);
      continue;
    }
    const decisionId = await insertDecision(base, "proposed", true, risk.checks, null);
    const cid = `al-e-${decisionId}`;
    const [trade] = await q<{ id: number }>(
      `insert into trades (decision_id, ticker, qty, entry_client_id, stop_loss_pct, take_profit_pct, news_ids, source_ids)
       values ($1,$2,$3,$4,$5,$6,$7,$8) returning id`,
      [decisionId, d.ticker, risk.qty, cid, rules.stop_loss_pct, rules.take_profit_pct, d.news_ids, sourceIds],
    );
    try {
      const o = await alpaca.submitMarketOrder({ symbol: d.ticker, qty: risk.qty, side: "buy", client_order_id: cid });
      await q(`update trades set entry_order_id = $2 where id = $1`, [trade.id, o.id]);
      await q(`update decisions set status='executed', trade_id=$2, status_reason=$3 where id=$1`, [decisionId, trade.id, `BUY ${risk.qty} shares (~$${risk.notional.toFixed(0)})`]);
      await logEvent("order", `BUY ${risk.qty} ${d.ticker} (~$${risk.notional.toFixed(0)}) — ${d.rationale.slice(0, 160)}`, { decisionId, tradeId: trade.id }, "trade");
      held.add(d.ticker);
      cycleCount++;
      summary.buys++;
      pendingBuy += risk.notional * 1.03;
    } catch (e) {
      await q(`update trades set status='cancelled', exit_reason=$2 where id=$1`, [trade.id, (e as Error).message.slice(0, 200)]);
      await q(`update decisions set status='failed', status_reason=$2 where id=$1`, [decisionId, (e as Error).message.slice(0, 300)]);
      await logEvent("order", `Order for ${d.ticker} failed: ${(e as Error).message}`, { decisionId }, "error");
    }
  }
  return summary;
}

async function insertDecision(base: unknown[], status: string, riskPassed: boolean | null, checks: unknown, reason: string | null) {
  const r = await q1<{ id: number }>(
    `insert into decisions (run_id, ticker, action, sentiment, relevance, impact, confidence, adj_confidence, horizon_days, rationale, news_ids, source_ids, model, llm_call_id, status, risk_passed, risk_checks, status_reason)
     values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18) returning id`,
    [...base, status, riskPassed, checks ? JSON.stringify(checks) : null, reason],
  );
  return r!.id;
}

export type { AiDecision };

export async function snapshotEquity() {
  const a = await alpaca.getAccount();
  const last = await q1<{ at: string }>(`select at from equity_snapshots order by at desc limit 1`);
  if (last && Date.now() - new Date(last.at).getTime() < 8 * 60_000) return;
  await q(`insert into equity_snapshots (equity, cash, long_value) values ($1,$2,$3)`, [a.equity, a.cash, a.long_market_value]);
}
