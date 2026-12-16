import "server-only";
import * as alpaca from "./alpaca";
import { marketState, nthTradingDay, nyNow } from "./market";
import { getRules } from "./rules";
import { validateEntry } from "./risk";
import { logEvent } from "./log";

type Check = { name: string; ok: boolean; detail: string };

/** Broker diagnostics. Safe: the only order is an unfillable $1 limit order that is cancelled immediately. */
export async function brokerSelfTest(opts: { orderRoundTrip: boolean }) {
  const checks: Check[] = [];
  const run = async (name: string, fn: () => Promise<string>) => {
    try {
      checks.push({ name, ok: true, detail: await fn() });
    } catch (e) {
      checks.push({ name, ok: false, detail: (e as Error).message.slice(0, 300) });
    }
  };
  const acct = await alpaca.assertPaperAccount();
  checks.push({ name: "paper_account", ok: true, detail: `${acct.account_number} ${acct.status} cash=$${acct.cash} equity=$${acct.equity}` });

  await run("market_clock", async () => {
    const m = await marketState();
    return `open=${m.isOpen} ny=${m.nyDate} ${Math.floor(m.nyMinutes / 60)}:${String(m.nyMinutes % 60).padStart(2, "0")} tradingDay=${m.isTradingDay} closeMin=${m.closeMinutes} next_open=${m.nextOpen}`;
  });
  await run("holding_limit_maths", async () => {
    const d = nyNow().date;
    const out: string[] = [];
    for (const start of [d, "2026-12-18", "2026-12-23", "2026-12-24"]) out.push(`${start}→day3=${await nthTradingDay(start, 2)}`);
    return out.join(" · ");
  });
  await run("snapshots", async () => {
    const s = await alpaca.getSnapshots(["AAPL", "MSFT", "NVDA"]);
    const av = await alpaca.getAvgVolumes(["AAPL", "MSFT", "NVDA"]);
    return Object.entries(s).map(([k, v]) => `${k} $${v.latestTrade?.p} avg10dVol=${av[k]?.toLocaleString("en-US")}`).join(" · ");
  });
  await run("asset_lookup", async () => {
    const a = await alpaca.getAsset("AAPL");
    return `${a.symbol} ${a.exchange} tradable=${a.tradable} status=${a.status}`;
  });
  await run("positions_and_orders", async () => {
    const [p, o] = await Promise.all([alpaca.getPositions(), alpaca.listOrders("all", 20)]);
    return `${p.length} positions, ${o.length} recent orders`;
  });
  await run("portfolio_history", async () => {
    const h = await alpaca.getPortfolioHistory("1W", "15Min");
    return `${h.timestamp.length} points, base=${h.base_value}`;
  });
  await run("risk_dry_run_live_account", async () => {
    const rules = await getRules();
    const m = await marketState();
    const snap = (await alpaca.getSnapshots(["MSFT"])).MSFT;
    const msftVol = (await alpaca.getAvgVolumes(["MSFT"])).MSFT ?? null;
    const asset = await alpaca.getAsset("MSFT");
    const r = validateEntry({
      rules,
      isPaperAccount: acct.account_number.startsWith("PA"),
      accountBlocked: acct.trading_blocked || acct.account_blocked,
      market: { ...m, isOpen: true, minutesToClose: 200 }, // pretend open for the dry run only
      decision: { ticker: "MSFT", action: "buy", adjConfidence: 0.7, sector: "Technology", newsIds: [1], newsUrls: ["https://example.com/news"] },
      equity: parseFloat(acct.equity),
      cash: parseFloat(acct.cash),
      pendingBuyNotional: 0,
      heldTickers: [],
      openPositionCount: 0,
      newPositionsToday: 0,
      newPositionsThisCycle: 0,
      price: snap?.latestTrade?.p ?? null,
      volume: msftVol,
      asset: { tradable: asset.tradable, exchange: asset.exchange, status: asset.status },
    });
    const failed = r.checks.filter((c) => !c.passed).map((c) => c.name);
    if (!r.passed) throw new Error(`risk dry run failed: ${failed.join(",")}`);
    return `passed qty=${r.qty} notional=$${r.notional.toFixed(0)} (${((r.notional / parseFloat(acct.equity)) * 100).toFixed(2)}% of equity, cap ${rules.max_position_pct}%)`;
  });
  if (opts.orderRoundTrip) {
    await run("order_roundtrip_idempotent", async () => {
      const cid = `al-selftest-${Date.now().toString(36)}`;
      const first = await alpaca.submitTestLimitOrder({ symbol: "F", client_order_id: cid, limit_price: 1 });
      const again = await alpaca.submitTestLimitOrder({ symbol: "F", client_order_id: cid, limit_price: 1 });
      if (!again.duplicate || again.order.id !== first.order.id) throw new Error("duplicate order was not prevented");
      await alpaca.cancelOrder(first.order.id);
      let status = "";
      for (let i = 0; i < 8; i++) {
        await new Promise((r) => setTimeout(r, 700));
        status = (await alpaca.getOrderByClientIdSafe(cid))?.status ?? "missing";
        if (status === "canceled") break;
      }
      if (status !== "canceled") throw new Error(`order not cancelled (status ${status})`);
      return `placed (${first.order.status}) → resubmit with same client id returned the same order, no duplicate → cancelled`;
    });
  }
  const ok = checks.every((c) => c.ok);
  await logEvent("selftest", `Broker self-test ${ok ? "passed" : "FAILED"} (${checks.filter((c) => c.ok).length}/${checks.length})`, checks, ok ? "info" : "error");
  return { ok, checks };
}

/**
 * AI dry run: sends current actionable news to Gemini and runs each BUY through the risk layer,
 * WITHOUT placing orders, saving decisions or marking news as analysed. Only the AI call cost is logged.
 */
export async function aiDryRun() {
  const { loadCandidateNews, analyzeCandidates, trustAdjusted } = await import("./decide");
  const { q } = await import("./db");
  const rules = await getRules();
  const news = await loadCandidateNews({ ...rules, news_max_age_hours: 24 }, 25);
  if (!news.length) return { ok: false, note: "no actionable news to analyse" };
  const tickers = Array.from(new Set(news.flatMap((n) => n.tickers))).slice(0, 40);
  const snaps = await alpaca.getSnapshots(tickers).catch(() => ({}) as Record<string, alpaca.Snapshot>);
  const avgVol = await alpaca.getAvgVolumes(tickers).catch(() => ({}) as Record<string, number>);
  const liquid = news
    .map((n) => ({ ...n, tickers: n.tickers.filter((t) => (snaps[t]?.latestTrade?.p ?? 0) >= rules.min_price && (avgVol[t] ?? 0) >= rules.min_avg_volume) }))
    .filter((n) => n.tickers.length);
  const order: string[] = [];
  for (const n of liquid) for (const t of n.tickers) if (!order.includes(t) && order.length < 6) order.push(t);
  const batch = liquid.map((n) => ({ ...n, tickers: n.tickers.filter((t) => order.includes(t)) })).filter((n) => n.tickers.length);
  const macro = await q<{ headline: string; published_at: string }>(
    `select n.headline, n.published_at::text from news_items n join sources s on s.id=n.source_id where s.kind='macro' order by n.published_at desc limit 3`,
  );
  const t0 = Date.now();
  const ai = await analyzeCandidates({ rules, news: batch, macro, snapshots: snaps, heldTickers: [] });
  const acct = await alpaca.getAccount();
  const m = await marketState();
  const results = [];
  for (const d of ai.decisions) {
    const used = batch.filter((n) => d.news_ids.includes(n.id));
    const adj = trustAdjusted(d.confidence, used.map((n) => parseFloat(String(n.reliability))));
    let risk: string | null = null;
    if (d.action === "buy") {
      const asset = await alpaca.getAsset(d.ticker).catch(() => null);
      const r = validateEntry({
        rules,
        isPaperAccount: acct.account_number.startsWith("PA"),
        accountBlocked: false,
        market: { ...m, isOpen: true, minutesToClose: 200 },
        decision: { ticker: d.ticker, action: d.action, adjConfidence: adj, sector: d.sector, newsIds: d.news_ids, newsUrls: used.map((n) => n.url) },
        equity: parseFloat(acct.equity),
        cash: parseFloat(acct.cash),
        pendingBuyNotional: 0,
        heldTickers: [],
        openPositionCount: 0,
        newPositionsToday: 0,
        newPositionsThisCycle: 0,
        price: snaps[d.ticker]?.latestTrade?.p ?? null,
        volume: avgVol[d.ticker] ?? null,
        asset: asset ? { tradable: asset.tradable, exchange: asset.exchange, status: asset.status } : null,
      });
      risk = r.passed ? `PASS — would buy ${r.qty} sh (~$${r.notional.toFixed(0)})` : `BLOCKED — ${r.checks.filter((c) => !c.passed).map((c) => c.name).join(", ")}`;
    }
    results.push({ ticker: d.ticker, action: d.action, sector: d.sector, sentiment: d.sentiment, confidence: d.confidence, adj: Number(adj.toFixed(3)), horizon: d.horizon_days, news_ids: d.news_ids, rationale: d.rationale, risk });
  }
  return { ok: true, model: ai.model, seconds: (Date.now() - t0) / 1000, costUsd: ai.costUsd, newsSent: batch.length, tickers: order.length, decisions: results };
}
