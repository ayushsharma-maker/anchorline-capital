/**
 * HARD-CODED RISK VALIDATION LAYER.
 * Pure function: every proposed entry passes through here before an order is sent.
 * The AI can only *propose*; it cannot skip or override any of these checks.
 */
import type { Rules } from "./rules";

export const MAJOR_EXCHANGES = ["NYSE", "NASDAQ", "ARCA", "AMEX", "BATS"];
export const SLIPPAGE_BUFFER = 0.03; // size as if price were 3% higher, so fills never breach the cap

export type RiskInput = {
  rules: Rules;
  isPaperAccount: boolean;
  accountBlocked: boolean;
  market: { isOpen: boolean; minutesToClose: number; nyDate: string; nyMinutes: number };
  decision: {
    ticker: string;
    action: string;
    adjConfidence: number;
    sector?: string | null;
    newsIds: number[];
    newsUrls: string[];
  };
  equity: number;
  cash: number;
  pendingBuyNotional: number; // cash already committed to unfilled buy orders
  heldTickers: string[]; // positions + pending orders
  openPositionCount: number;
  newPositionsToday: number;
  newPositionsThisCycle: number;
  price: number | null;
  volume: number | null;
  asset: { tradable: boolean; exchange: string; status: string } | null;
};

export type RiskCheck = { name: string; passed: boolean; detail: string };
export type RiskResult = { passed: boolean; qty: number; notional: number; checks: RiskCheck[] };

export function sizePosition(equity: number, cash: number, pendingBuy: number, price: number, rules: Rules, adjConfidence: number) {
  const capNotional = (equity * rules.max_position_pct) / 100;
  const scale = Math.min(1, Math.max(0.5, 0.5 + adjConfidence * 0.5));
  const reserve = (equity * rules.min_cash_pct) / 100;
  const spendableCash = Math.max(0, cash - pendingBuy - reserve);
  const target = Math.min(capNotional * scale, spendableCash);
  const qty = Math.floor(target / (price * (1 + SLIPPAGE_BUFFER)));
  return { qty: Math.max(0, qty), notional: Math.max(0, qty) * price, capNotional, reserve, spendableCash };
}

export function validateEntry(i: RiskInput): RiskResult {
  const r = i.rules;
  const checks: RiskCheck[] = [];
  const add = (name: string, passed: boolean, detail: string) => checks.push({ name, passed, detail });
  const t = i.decision.ticker.toUpperCase();

  add("paper_account_only", i.isPaperAccount, i.isPaperAccount ? "Alpaca paper account confirmed" : "Account is not a paper account — trading refused");
  add("account_active", !i.accountBlocked, i.accountBlocked ? "Broker reports account/trading blocked" : "Account active");
  add("trading_enabled", r.trading_enabled, r.trading_enabled ? "New entries allowed" : "New entries paused by the investment head");
  add("long_only", i.decision.action === "buy", i.decision.action === "buy" ? "Long entry" : `Action '${i.decision.action}' does not open a position (no short selling)`);
  add("market_open", i.market.isOpen && i.market.minutesToClose > 15, i.market.isOpen ? `${i.market.minutesToClose} min to close` : "Market closed");
  const pilotOver = i.market.nyDate > r.pilot_end_date || (i.market.nyDate === r.pilot_end_date && i.market.nyMinutes > 14 * 60 + 30);
  add("within_pilot_window", !pilotOver, pilotOver ? `No new entries after 14:30 ET on ${r.pilot_end_date}` : `Pilot runs to ${r.pilot_end_date}`);
  const hasNews = i.decision.newsIds.length > 0 && i.decision.newsUrls.every((u) => /^https?:\/\//.test(u));
  add("linked_news_event", hasNews, hasNews ? `${i.decision.newsIds.length} source item(s) with links` : "No verifiable news event linked");
  add("confidence", i.decision.adjConfidence >= r.min_confidence, `trust-adjusted ${i.decision.adjConfidence.toFixed(2)} vs minimum ${r.min_confidence}`);
  const blocked = r.blocked_tickers.includes(t);
  add("ticker_not_blocked", !blocked, blocked ? `${t} is on the blocked list` : "Not blocked");
  const allowedOk = r.allowed_tickers.length === 0 || r.allowed_tickers.includes(t);
  add("ticker_allowed", allowedOk, allowedOk ? "Allowed" : `${t} is not on the allowed list`);
  const sector = (i.decision.sector || "").toLowerCase();
  const sectorBlocked = r.blocked_sectors.some((s) => sector && (sector.includes(s.toLowerCase()) || s.toLowerCase().includes(sector)));
  add("sector_not_blocked", !sectorBlocked, sectorBlocked ? `Sector '${i.decision.sector}' is blocked` : `Sector: ${i.decision.sector || "n/a"}`);
  const assetOk = Boolean(i.asset && i.asset.tradable && i.asset.status === "active" && MAJOR_EXCHANGES.includes(i.asset.exchange));
  add("tradable_listed_stock", assetOk, i.asset ? `${i.asset.exchange}, tradable=${i.asset.tradable}` : "Asset not found at broker");
  add("min_price", (i.price ?? 0) >= r.min_price, `price ${i.price ?? "n/a"} vs min ${r.min_price}`);
  add("liquidity", (i.volume ?? 0) >= r.min_avg_volume, `volume ${i.volume ?? "n/a"} vs min ${r.min_avg_volume}`);
  const dup = i.heldTickers.includes(t);
  add("no_duplicate_position", !dup, dup ? `Already holding or ordering ${t}` : "No existing position or order");
  add("max_open_positions", i.openPositionCount < r.max_open_positions, `${i.openPositionCount} open vs max ${r.max_open_positions}`);
  add("daily_entry_limit", i.newPositionsToday < r.max_new_positions_per_day, `${i.newPositionsToday} today vs max ${r.max_new_positions_per_day}`);
  add("cycle_entry_limit", i.newPositionsThisCycle < r.max_new_positions_per_cycle, `${i.newPositionsThisCycle} this cycle vs max ${r.max_new_positions_per_cycle}`);

  let qty = 0;
  let notional = 0;
  if (i.price && i.price > 0) {
    const s = sizePosition(i.equity, i.cash, i.pendingBuyNotional, i.price, r, i.decision.adjConfidence);
    qty = s.qty;
    notional = s.notional;
    const worst = qty * i.price * (1 + SLIPPAGE_BUFFER);
    add("position_cap", worst <= s.capNotional + 1e-6, `$${worst.toFixed(0)} (with slippage) vs cap $${s.capNotional.toFixed(0)} (${r.max_position_pct}% of equity)`);
    const cashAfter = i.cash - i.pendingBuyNotional - worst;
    add("cash_never_negative", cashAfter >= s.reserve && cashAfter >= 0, `cash after order ≈ $${cashAfter.toFixed(0)}, reserve $${s.reserve.toFixed(0)}`);
    add("min_quantity", qty >= 1, `${qty} share(s)`);
  } else {
    add("price_available", false, "No live price");
  }
  return { passed: checks.every((c) => c.passed), qty, notional, checks };
}
