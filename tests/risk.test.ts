import { describe, expect, it } from "vitest";
import { validateEntry, sizePosition, type RiskInput } from "@/lib/risk";
import { DEFAULT_RULES, clampRule } from "@/lib/rules";

const base = (): RiskInput => ({
  rules: { ...DEFAULT_RULES, pilot_end_date: "2026-12-18" },
  isPaperAccount: true,
  accountBlocked: false,
  market: { isOpen: true, minutesToClose: 200, nyDate: "2026-12-16", nyMinutes: 600 },
  decision: { ticker: "ABC", action: "buy", adjConfidence: 0.75, sector: "Technology", newsIds: [1], newsUrls: ["https://www.sec.gov/x"] },
  equity: 100_000,
  cash: 100_000,
  pendingBuyNotional: 0,
  heldTickers: [],
  openPositionCount: 0,
  newPositionsToday: 0,
  newPositionsThisCycle: 0,
  price: 50,
  volume: 2_000_000,
  asset: { tradable: true, exchange: "NASDAQ", status: "active" },
});
const failed = (r: ReturnType<typeof validateEntry>) => r.checks.filter((c) => !c.passed).map((c) => c.name);

describe("risk layer", () => {
  it("approves a clean, news-backed entry and keeps it under 10%", () => {
    const r = validateEntry(base());
    expect(r.passed).toBe(true);
    expect(r.qty * 50 * 1.03).toBeLessThanOrEqual(10_000);
    expect(r.qty).toBeGreaterThan(0);
  });
  it("never sizes above the per-stock cap even at full confidence", () => {
    const i = base();
    i.decision.adjConfidence = 1;
    const r = validateEntry(i);
    expect(r.notional).toBeLessThanOrEqual(10_000);
  });
  it("refuses a non-paper account", () => {
    expect(failed(validateEntry({ ...base(), isPaperAccount: false }))).toContain("paper_account_only");
  });
  it("refuses when cash would go negative", () => {
    const r = validateEntry({ ...base(), cash: 300, pendingBuyNotional: 0 });
    expect(r.passed).toBe(false);
    expect(failed(r)).toContain("min_quantity");
  });
  it("respects the cash reserve with pending orders", () => {
    const r = validateEntry({ ...base(), cash: 20_000, pendingBuyNotional: 15_000 });
    expect(r.qty * 50 * 1.03).toBeLessThanOrEqual(20_000 - 15_000 - 5_000 + 1e-6);
  });
  it("blocks entries without a linked news source", () => {
    const i = base();
    i.decision.newsIds = [];
    expect(failed(validateEntry(i))).toContain("linked_news_event");
  });
  it("blocks duplicates, blocked tickers, closed market, low confidence, sells", () => {
    expect(failed(validateEntry({ ...base(), heldTickers: ["ABC"] }))).toContain("no_duplicate_position");
    expect(failed(validateEntry({ ...base(), rules: { ...DEFAULT_RULES, blocked_tickers: ["ABC"] } }))).toContain("ticker_not_blocked");
    expect(failed(validateEntry({ ...base(), market: { ...base().market, isOpen: false } }))).toContain("market_open");
    const low = base();
    low.decision.adjConfidence = 0.2;
    expect(failed(validateEntry(low))).toContain("confidence");
    const sell = base();
    sell.decision.action = "sell";
    expect(failed(validateEntry(sell))).toContain("long_only");
  });
  it("stops new entries late on the pilot's last day and when paused", () => {
    expect(failed(validateEntry({ ...base(), market: { ...base().market, nyDate: "2026-12-18", nyMinutes: 15 * 60 } }))).toContain("within_pilot_window");
    expect(failed(validateEntry({ ...base(), rules: { ...DEFAULT_RULES, trading_enabled: false } }))).toContain("trading_enabled");
  });
  it("blocks sectors named by the investment head", () => {
    expect(failed(validateEntry({ ...base(), rules: { ...DEFAULT_RULES, blocked_sectors: ["technology"] } }))).toContain("sector_not_blocked");
  });
  it("blocks OTC / untradable stocks and penny stocks", () => {
    expect(failed(validateEntry({ ...base(), asset: { tradable: true, exchange: "OTC", status: "active" } }))).toContain("tradable_listed_stock");
    expect(failed(validateEntry({ ...base(), price: 2 }))).toContain("min_price");
  });
  it("sizes smaller positions at lower confidence", () => {
    const hi = sizePosition(100_000, 100_000, 0, 50, DEFAULT_RULES, 1);
    const lo = sizePosition(100_000, 100_000, 0, 50, DEFAULT_RULES, 0.4);
    expect(lo.qty).toBeLessThan(hi.qty);
  });
});

describe("email rule bounds", () => {
  it("accepts tightening and rejects values outside hard bounds", () => {
    expect(clampRule("max_position_pct", 5)).toEqual({ ok: true, value: 5 });
    expect(clampRule("max_position_pct", 60).ok).toBe(false);
    expect(clampRule("max_hold_trading_days", 0).ok).toBe(false);
    expect(clampRule("blocked_tickers", ["tsla", "TSLA"])).toEqual({ ok: true, value: ["TSLA"] });
    expect(clampRule("trading_enabled", "false")).toEqual({ ok: true, value: false });
    expect(clampRule("pilot_end_date", "18 Dec").ok).toBe(false);
  });
});
