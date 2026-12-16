import "server-only";

/**
 * Alpaca client — PAPER TRADING ONLY.
 * The trading base URL is hard-coded to the paper endpoint and cannot be overridden by
 * configuration, so this build can never route an order to a live-money account.
 */
const PAPER_BASE = "https://paper-api.alpaca.markets";
const DATA_BASE = "https://data.alpaca.markets";

export function alpacaConfigured() {
  return Boolean(process.env.ALPACA_KEY_ID && process.env.ALPACA_SECRET_KEY);
}

function headers() {
  const id = process.env.ALPACA_KEY_ID;
  const secret = process.env.ALPACA_SECRET_KEY;
  if (!id || !secret) throw new Error("Alpaca paper keys are not configured");
  return { "APCA-API-KEY-ID": id, "APCA-API-SECRET-KEY": secret, "content-type": "application/json" };
}

async function call<T>(base: string, path: string, init: RequestInit = {}, retries = 2): Promise<T> {
  let lastErr: unknown;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(base + path, { ...init, headers: { ...headers(), ...(init.headers || {}) }, cache: "no-store" });
      if (res.status === 429 || res.status >= 500) {
        lastErr = new Error(`Alpaca ${res.status} on ${path}`);
        await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
        continue;
      }
      const text = await res.text();
      if (!res.ok) throw new AlpacaError(res.status, `Alpaca ${res.status} on ${path}: ${text.slice(0, 300)}`);
      return (text ? JSON.parse(text) : null) as T;
    } catch (e) {
      if (e instanceof AlpacaError) throw e;
      lastErr = e;
      await new Promise((r) => setTimeout(r, 600 * (attempt + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}

export class AlpacaError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

const trade = <T>(path: string, init?: RequestInit) => call<T>(PAPER_BASE, path, init);
const data = <T>(path: string) => call<T>(DATA_BASE, path);

export type Account = {
  account_number: string;
  status: string;
  cash: string;
  equity: string;
  last_equity: string;
  buying_power: string;
  long_market_value: string;
  portfolio_value: string;
  currency: string;
  trading_blocked: boolean;
  account_blocked: boolean;
  pattern_day_trader: boolean;
  daytrade_count: number;
};
export type Position = {
  symbol: string;
  qty: string;
  avg_entry_price: string;
  current_price: string;
  market_value: string;
  cost_basis: string;
  unrealized_pl: string;
  unrealized_plpc: string;
  change_today: string;
  side: string;
};
export type Order = {
  id: string;
  client_order_id: string;
  symbol: string;
  side: "buy" | "sell";
  qty: string | null;
  filled_qty: string;
  filled_avg_price: string | null;
  status: string;
  type: string;
  submitted_at: string;
  filled_at: string | null;
  created_at: string;
};
export type Clock = { timestamp: string; is_open: boolean; next_open: string; next_close: string };
export type CalendarDay = { date: string; open: string; close: string };
export type Asset = { symbol: string; name: string; exchange: string; tradable: boolean; fractionable: boolean; status: string; shortable: boolean };

export const getAccount = () => trade<Account>("/v2/account");
export const getPositions = () => trade<Position[]>("/v2/positions");
export const getClock = () => trade<Clock>("/v2/clock");
export const getCalendar = (start: string, end: string) => trade<CalendarDay[]>(`/v2/calendar?start=${start}&end=${end}`);
export const getAsset = (symbol: string) => trade<Asset>(`/v2/assets/${encodeURIComponent(symbol)}`);
export const listOrders = (status: "open" | "closed" | "all" = "all", limit = 200) =>
  trade<Order[]>(`/v2/orders?status=${status}&limit=${limit}&direction=desc&nested=false`);
export const getOrderByClientId = (cid: string) =>
  trade<Order>(`/v2/orders:by_client_order_id?client_order_id=${encodeURIComponent(cid)}`);
export const cancelOrder = (id: string) => trade<null>(`/v2/orders/${id}`, { method: "DELETE" });

export async function getOrderByClientIdSafe(cid: string): Promise<Order | null> {
  try {
    return await getOrderByClientId(cid);
  } catch (e) {
    if (e instanceof AlpacaError && e.status === 404) return null;
    throw e;
  }
}

export async function submitMarketOrder(o: { symbol: string; qty: number; side: "buy" | "sell"; client_order_id: string }) {
  // Idempotency: if an order with this client id already exists, return it instead of placing a duplicate.
  const existing = await getOrderByClientIdSafe(o.client_order_id);
  if (existing) return existing;
  return trade<Order>("/v2/orders", {
    method: "POST",
    body: JSON.stringify({
      symbol: o.symbol,
      qty: String(o.qty),
      side: o.side,
      type: "market",
      time_in_force: "day",
      client_order_id: o.client_order_id,
    }),
  });
}

export type PortfolioHistory = { timestamp: number[]; equity: (number | null)[]; profit_loss: (number | null)[]; base_value: number };
export const getPortfolioHistory = (period = "1M", timeframe = "1D") =>
  trade<PortfolioHistory>(`/v2/account/portfolio/history?period=${period}&timeframe=${timeframe}&extended_hours=false`);

export type Snapshot = {
  latestTrade?: { p: number; t: string };
  latestQuote?: { ap: number; bp: number };
  dailyBar?: { o: number; h: number; l: number; c: number; v: number };
  prevDailyBar?: { o: number; h: number; l: number; c: number; v: number };
};
export async function getSnapshots(symbols: string[]): Promise<Record<string, Snapshot>> {
  if (!symbols.length) return {};
  const out: Record<string, Snapshot> = {};
  for (let i = 0; i < symbols.length; i += 50) {
    const chunk = symbols.slice(i, i + 50).map(encodeURIComponent).join(",");
    const r = await data<Record<string, Snapshot>>(`/v2/stocks/snapshots?symbols=${chunk}&feed=iex`);
    Object.assign(out, r);
  }
  return out;
}

/**
 * True consolidated (all-exchange) average daily volume over the last `days` COMPLETED sessions.
 * Snapshots on the free plan use the IEX feed, which only sees ~2–3% of US volume, so they badly
 * understate liquidity. Historical SIP bars are free once they are more than 15 minutes old.
 */
export async function getAvgVolumes(symbols: string[], days = 10): Promise<Record<string, number>> {
  const out: Record<string, number> = {};
  if (!symbols.length) return out;
  const end = new Date(Date.now() - 20 * 60_000).toISOString();
  const start = new Date(Date.now() - (days * 2 + 10) * 86_400_000).toISOString().slice(0, 10);
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const bars: Record<string, { t: string; v: number }[]> = {};
  for (let i = 0; i < symbols.length; i += 50) {
    const chunk = symbols.slice(i, i + 50).map(encodeURIComponent).join(",");
    let token = "";
    for (let page = 0; page < 10; page++) {
      const r = await data<{ bars: Record<string, { t: string; v: number }[]> | null; next_page_token: string | null }>(
        `/v2/stocks/bars?symbols=${chunk}&timeframe=1Day&start=${start}&end=${end}&feed=sip&adjustment=split&limit=10000${token ? `&page_token=${token}` : ""}`,
      );
      for (const [s, b] of Object.entries(r.bars ?? {})) (bars[s] ??= []).push(...b);
      if (!r.next_page_token) break;
      token = encodeURIComponent(r.next_page_token);
    }
  }
  for (const [s, b] of Object.entries(bars)) {
    // Drop today's partial bar (session still in progress) so the average uses completed days only.
    const done = b.filter((x) => new Date(x.t).toLocaleDateString("en-CA", { timeZone: "America/New_York" }) !== today).slice(-days);
    if (done.length) out[s] = Math.round(done.reduce((a, x) => a + x.v, 0) / done.length);
  }
  return out;
}

export type AlpacaNews = {
  id: number;
  headline: string;
  summary: string;
  author: string;
  created_at: string;
  updated_at: string;
  url: string;
  symbols: string[];
  source: string;
};
export async function getNews(sinceIso: string, limit = 50): Promise<AlpacaNews[]> {
  const r = await data<{ news: AlpacaNews[] }>(
    `/v1beta1/news?start=${encodeURIComponent(sinceIso)}&limit=${limit}&sort=desc&include_content=false&exclude_contentless=false`,
  );
  return r.news || [];
}

/** Guard: refuse to trade unless the account is a paper account (paper account numbers start with "PA"). */
export async function assertPaperAccount(): Promise<Account> {
  const acct = await getAccount();
  if (!acct.account_number?.startsWith("PA")) {
    throw new Error(`Refusing to trade: account ${acct.account_number} does not look like a paper account`);
  }
  return acct;
}

/** Self-test only: a limit order that cannot fill (verifies order permissions and idempotency, then is cancelled). */
export async function submitTestLimitOrder(o: { symbol: string; client_order_id: string; limit_price: number }) {
  const existing = await getOrderByClientIdSafe(o.client_order_id);
  if (existing) return { order: existing, duplicate: true };
  const order = await trade<Order>("/v2/orders", {
    method: "POST",
    body: JSON.stringify({ symbol: o.symbol, qty: "1", side: "buy", type: "limit", limit_price: String(o.limit_price), time_in_force: "day", client_order_id: o.client_order_id }),
  });
  return { order, duplicate: false };
}
