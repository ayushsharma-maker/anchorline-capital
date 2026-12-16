import "server-only";
import { q, q1 } from "./db";

/**
 * Pilot rules. Defaults come from the Anchorline brief. Karthik can change them by email;
 * every change is validated against HARD_BOUNDS (which an email can never exceed) and recorded.
 */
export type Rules = {
  trading_enabled: boolean;
  max_position_pct: number; // max % of equity in one stock
  max_hold_trading_days: number; // positions must close within N trading days
  min_cash_pct: number; // cash buffer that must always remain
  min_confidence: number; // trust-adjusted confidence needed to buy
  max_new_positions_per_cycle: number;
  max_new_positions_per_day: number;
  max_open_positions: number;
  stop_loss_pct: number;
  take_profit_pct: number;
  min_price: number;
  min_avg_volume: number;
  blocked_tickers: string[];
  allowed_tickers: string[]; // empty = any
  blocked_sectors: string[];
  news_max_age_hours: number;
  pilot_end_date: string; // ISO date; all positions are closed by the close of this day
  extra_instructions: string[]; // free-text constraints from Karthik, passed to the AI and shown on the dashboard
};

export const DEFAULT_RULES: Rules = {
  trading_enabled: true,
  max_position_pct: 10,
  max_hold_trading_days: 3,
  min_cash_pct: 5,
  min_confidence: 0.6,
  max_new_positions_per_cycle: 4,
  max_new_positions_per_day: 12,
  max_open_positions: 12,
  stop_loss_pct: 3,
  take_profit_pct: 5,
  min_price: 5,
  min_avg_volume: 500000,
  blocked_tickers: [],
  allowed_tickers: [],
  blocked_sectors: [],
  news_max_age_hours: 18,
  pilot_end_date: "2026-12-18",
  extra_instructions: [],
};

/**
 * Absolute limits hard-coded in the risk layer. Karthik may tighten or loosen pilot conditions by email,
 * but never beyond these bounds. Independently of any rule, the risk layer always forbids: negative cash,
 * short selling, margin use, live-money trading and buying without a linked news event.
 */
export const HARD_BOUNDS: Record<string, [number, number]> = {
  max_position_pct: [0.5, 25],
  max_hold_trading_days: [1, 10],
  min_cash_pct: [0, 100],
  min_confidence: [0.3, 0.99],
  max_new_positions_per_cycle: [0, 10],
  max_new_positions_per_day: [0, 40],
  max_open_positions: [0, 30],
  stop_loss_pct: [0.5, 25],
  take_profit_pct: [0.5, 50],
  min_price: [1, 1000],
  min_avg_volume: [0, 50_000_000],
  news_max_age_hours: [1, 72],
};

export const RULE_DESCRIPTIONS: Record<keyof Rules, string> = {
  trading_enabled: "Whether the system may open new positions (exits always continue)",
  max_position_pct: "Maximum share of portfolio equity in a single stock (%)",
  max_hold_trading_days: "Positions must be sold within this many trading days",
  min_cash_pct: "Cash that must always remain uninvested (% of equity)",
  min_confidence: "Minimum trust-adjusted AI confidence (0-1) needed to open a position",
  max_new_positions_per_cycle: "Maximum new positions per 10-minute cycle",
  max_new_positions_per_day: "Maximum new positions per trading day",
  max_open_positions: "Maximum positions held at once",
  stop_loss_pct: "Close a position if it falls this % below entry",
  take_profit_pct: "Close a position if it rises this % above entry",
  min_price: "Only trade stocks priced at or above this ($)",
  min_avg_volume: "Only trade stocks whose 10-day average daily volume (all US exchanges) is at least this many shares",
  blocked_tickers: "Tickers the system must never buy",
  allowed_tickers: "If set, the system may only buy these tickers",
  blocked_sectors: "Sectors/industries the system must not buy",
  news_max_age_hours: "Only act on news newer than this many hours",
  pilot_end_date: "All positions are closed before the close on this date",
  extra_instructions: "Other standing instructions from the investment head",
};

export async function getRules(): Promise<Rules> {
  const rows = await q<{ key: string; value: unknown }>(`select key, value from rules`);
  const r: Record<string, unknown> = { ...DEFAULT_RULES };
  for (const row of rows) if (row.key in DEFAULT_RULES) r[row.key] = row.value;
  return r as Rules;
}

export function clampRule(key: keyof Rules, value: unknown): { ok: boolean; value?: unknown; error?: string } {
  const def = DEFAULT_RULES[key];
  if (def === undefined) return { ok: false, error: `Unknown rule ${key}` };
  if (typeof def === "boolean") {
    if (typeof value === "boolean") return { ok: true, value };
    if (value === "true" || value === "false") return { ok: true, value: value === "true" };
    return { ok: false, error: `${key} must be true/false` };
  }
  if (typeof def === "number") {
    const n = typeof value === "number" ? value : parseFloat(String(value));
    if (!Number.isFinite(n)) return { ok: false, error: `${key} must be a number` };
    const [lo, hi] = HARD_BOUNDS[key] ?? [-Infinity, Infinity];
    if (n < lo || n > hi) return { ok: false, error: `${key}=${n} is outside the hard-coded safety bounds [${lo}, ${hi}]` };
    return { ok: true, value: n };
  }
  if (Array.isArray(def)) {
    if (!Array.isArray(value)) return { ok: false, error: `${key} must be a list` };
    const list = value.map((v) => String(v).trim()).filter(Boolean);
    const norm = key.endsWith("tickers") ? list.map((s) => s.toUpperCase()) : list;
    return { ok: true, value: Array.from(new Set(norm)).slice(0, 100) };
  }
  if (typeof def === "string") {
    if (key === "pilot_end_date" && !/^\d{4}-\d{2}-\d{2}$/.test(String(value))) return { ok: false, error: "pilot_end_date must be YYYY-MM-DD" };
    return { ok: true, value: String(value) };
  }
  return { ok: false, error: "Unsupported rule type" };
}

export async function setRule(key: keyof Rules, value: unknown, summary: string, emailId: number | null) {
  const check = clampRule(key, value);
  if (!check.ok) throw new Error(check.error);
  const current = await getRules();
  const old = current[key];
  if (JSON.stringify(old) === JSON.stringify(check.value)) return { changed: false, old, value: check.value };
  await q(
    `insert into rules (key, value, updated_at) values ($1, $2, now())
       on conflict (key) do update set value = excluded.value, updated_at = now()`,
    [key, JSON.stringify(check.value)],
  );
  await q(`insert into rule_changes (key, old_value, new_value, email_id, summary) values ($1, $2, $3, $4, $5)`, [
    key,
    JSON.stringify(old),
    JSON.stringify(check.value),
    emailId,
    summary,
  ]);
  return { changed: true, old, value: check.value };
}

export async function lastRuleChange() {
  return q1<{ at: string; key: string; summary: string }>(`select at, key, summary from rule_changes order by at desc limit 1`);
}
