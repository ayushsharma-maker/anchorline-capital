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
    return Object.entries(s).map(([k, v]) => `${k} $${v.latestTrade?.p} vol=${v.prevDailyBar?.v}`).join(" · ");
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
      volume: snap?.prevDailyBar?.v ?? null,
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
