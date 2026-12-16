import "server-only";
import { q, q1, num } from "./db";
import * as alpaca from "./alpaca";
import { getRules, RULE_DESCRIPTIONS, type Rules } from "./rules";
import { geminiConfigured } from "./gemini";
import { mailConfigured } from "./email/mailbox";

export const START_CAPITAL = 100_000;

export type Status = { alpaca: boolean; alpacaError?: string; gemini: boolean; mail: boolean; mailAddress?: string; lastRun: { at: string; status: string; summary: string } | null; lastOk: string | null };

export type PositionView = {
  symbol: string;
  qty: number;
  entry: number;
  price: number;
  value: number;
  pl: number;
  plPct: number;
  weightPct: number;
  changeToday: number;
  tradeId: number | null;
  exitBy: string | null;
  rationale: string | null;
};

export type TradeView = {
  id: number;
  ticker: string;
  qty: number;
  status: string;
  entryPrice: number | null;
  entryAt: string | null;
  exitPrice: number | null;
  exitAt: string | null;
  exitReason: string | null;
  exitHardDate: string | null;
  pnl: number | null;
  pnlPct: number | null;
  rationale: string;
  confidence: number;
  news: { id: number; headline: string; url: string; source: string }[];
  createdAt: string;
};

export type Portfolio = {
  connected: boolean;
  equity: number;
  cash: number;
  lastEquity: number;
  longValue: number;
  positions: PositionView[];
  history: { t: number; equity: number }[];
};

const iso = (d: unknown) => (d == null ? null : d instanceof Date ? d.toISOString() : String(d));
const isoDate = (d: unknown) => (d == null ? null : d instanceof Date ? d.toISOString().slice(0, 10) : String(d).slice(0, 10));

export async function getStatus(): Promise<Status> {
  let ok = alpaca.alpacaConfigured();
  let alpacaError: string | undefined;
  if (ok) {
    try {
      await alpaca.getClock();
    } catch (e) {
      ok = false;
      alpacaError = (e as Error).message.slice(0, 160);
    }
  }
  const lastRun = await q1<{ at: string; status: string; summary: string }>(`select coalesce(finished_at, started_at) as at, status, summary from runs order by started_at desc limit 1`).catch(() => null);
  const lastOk = await q1<{ at: string }>(`select finished_at as at from runs where status = 'ok' order by finished_at desc limit 1`).catch(() => null);
  return {
    alpaca: ok,
    alpacaError,
    gemini: geminiConfigured(),
    mail: mailConfigured(),
    mailAddress: process.env.MAIL_ADDRESS,
    lastRun: lastRun ? { ...lastRun, at: iso(lastRun.at)! } : null,
    lastOk: lastOk ? iso(lastOk.at) : null,
  };
}

export async function getPortfolio(): Promise<Portfolio> {
  if (!alpaca.alpacaConfigured()) return { connected: false, equity: 0, cash: 0, lastEquity: 0, longValue: 0, positions: [], history: [] };
  try {
    const [acct, positions, hist, open] = await Promise.all([
      alpaca.getAccount(),
      alpaca.getPositions(),
      alpaca.getPortfolioHistory("1W", "15Min").catch(() => null),
      q<{ id: number; ticker: string; exit_hard_date: string; rationale: string }>(
        `select t.id, t.ticker, t.exit_hard_date, d.rationale from trades t left join decisions d on d.id=t.decision_id where t.status in ('open','pending_exit','pending_entry')`,
      ),
    ]);
    const equity = num(acct.equity);
    const history = hist
      ? hist.timestamp.map((t, i) => ({ t: t * 1000, equity: hist.equity[i] ?? NaN })).filter((p) => Number.isFinite(p.equity) && p.equity > 0)
      : [];
    return {
      connected: true,
      equity,
      cash: num(acct.cash),
      lastEquity: num(acct.last_equity),
      longValue: num(acct.long_market_value),
      history,
      positions: positions.map((p) => {
        const t = open.find((o) => o.ticker === p.symbol);
        return {
          symbol: p.symbol,
          qty: num(p.qty),
          entry: num(p.avg_entry_price),
          price: num(p.current_price),
          value: num(p.market_value),
          pl: num(p.unrealized_pl),
          plPct: num(p.unrealized_plpc) * 100,
          weightPct: equity ? (num(p.market_value) / equity) * 100 : 0,
          changeToday: num(p.change_today) * 100,
          tradeId: t?.id ?? null,
          exitBy: isoDate(t?.exit_hard_date),
          rationale: t?.rationale ?? null,
        };
      }),
    };
  } catch {
    return { connected: false, equity: 0, cash: 0, lastEquity: 0, longValue: 0, positions: [], history: [] };
  }
}

export async function getTrades(limit = 200): Promise<TradeView[]> {
  const rows = await q<Record<string, unknown>>(
    `select t.*, d.rationale, d.adj_confidence,
       coalesce((select json_agg(json_build_object('id', n.id, 'headline', n.headline, 'url', n.url, 'source', s.name))
                 from news_items n join sources s on s.id = n.source_id where n.id = any(t.news_ids)), '[]') as news
       from trades t left join decisions d on d.id = t.decision_id
      where t.status <> 'cancelled'
      order by t.created_at desc limit $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: r.id as number,
    ticker: r.ticker as string,
    qty: num(r.qty),
    status: r.status as string,
    entryPrice: r.entry_price == null ? null : num(r.entry_price),
    entryAt: iso(r.entry_at),
    exitPrice: r.exit_price == null ? null : num(r.exit_price),
    exitAt: iso(r.exit_at),
    exitReason: (r.exit_reason as string) ?? null,
    exitHardDate: isoDate(r.exit_hard_date),
    pnl: r.pnl == null ? null : num(r.pnl),
    pnlPct: r.pnl_pct == null ? null : num(r.pnl_pct),
    rationale: (r.rationale as string) ?? "",
    confidence: num(r.adj_confidence),
    news: (r.news as TradeView["news"]) ?? [],
    createdAt: iso(r.created_at)!,
  }));
}

export type DecisionView = {
  id: number;
  createdAt: string;
  ticker: string;
  action: string;
  status: string;
  statusReason: string | null;
  sentiment: number;
  relevance: number;
  impact: number;
  confidence: number;
  adjConfidence: number;
  horizon: number;
  rationale: string;
  model: string | null;
  riskChecks: { name: string; passed: boolean; detail: string }[] | null;
  news: { id: number; headline: string; url: string; source: string; reliability: number }[];
};

export async function getDecisions(limit = 120): Promise<DecisionView[]> {
  const rows = await q<Record<string, unknown>>(
    `select d.*,
       coalesce((select json_agg(json_build_object('id', n.id, 'headline', n.headline, 'url', n.url, 'source', s.name, 'reliability', s.reliability))
                 from news_items n join sources s on s.id = n.source_id where n.id = any(d.news_ids)), '[]') as news
       from decisions d order by d.created_at desc limit $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: r.id as number,
    createdAt: iso(r.created_at)!,
    ticker: r.ticker as string,
    action: r.action as string,
    status: r.status as string,
    statusReason: (r.status_reason as string) ?? null,
    sentiment: num(r.sentiment),
    relevance: num(r.relevance),
    impact: num(r.impact),
    confidence: num(r.confidence),
    adjConfidence: num(r.adj_confidence),
    horizon: num(r.horizon_days),
    rationale: r.rationale as string,
    model: (r.model as string) ?? null,
    riskChecks: (r.risk_checks as DecisionView["riskChecks"]) ?? null,
    news: ((r.news as DecisionView["news"]) ?? []).map((n) => ({ ...n, reliability: num(n.reliability) })),
  }));
}

export type NewsView = { id: number; headline: string; url: string; tickers: string[]; category: string | null; sector: string | null; importance: number; actionable: boolean; analyzed: boolean; publishedAt: string; source: string; sourceKind: string; reliability: number };

export async function getNewsFeed(limit = 80): Promise<NewsView[]> {
  const rows = await q<Record<string, unknown>>(
    `select n.*, s.name as source, s.kind as source_kind, s.reliability from news_items n join sources s on s.id = n.source_id
      where n.category is distinct from 'noise' order by n.published_at desc limit $1`,
    [limit],
  );
  return rows.map((r) => ({
    id: r.id as number,
    headline: r.headline as string,
    url: r.url as string,
    tickers: (r.tickers as string[]) ?? [],
    category: (r.category as string) ?? null,
    sector: (r.sector as string) ?? null,
    importance: num(r.importance),
    actionable: Boolean(r.actionable),
    analyzed: r.analyzed_at != null,
    publishedAt: iso(r.published_at)!,
    source: r.source as string,
    sourceKind: r.source_kind as string,
    reliability: num(r.reliability),
  }));
}

export type SourceView = { id: number; key: string; name: string; kind: string; url: string; description: string; prior: number; reliability: number; wins: number; losses: number; itemsSeen: number; lastFetchAt: string | null; lastError: string | null; history: { at: string; reliability: number; reason: string }[] };

export async function getSources(): Promise<SourceView[]> {
  const rows = await q<Record<string, unknown>>(`select * from sources order by reliability desc`);
  const hist = await q<{ source_id: number; at: string; reliability: string; reason: string }>(`select source_id, at, reliability, reason from source_score_history order by at asc`);
  return rows.map((r) => ({
    id: r.id as number,
    key: r.key as string,
    name: r.name as string,
    kind: r.kind as string,
    url: r.url as string,
    description: (r.description as string) ?? "",
    prior: num(r.prior_score),
    reliability: num(r.reliability),
    wins: num(r.wins),
    losses: num(r.losses),
    itemsSeen: num(r.items_seen),
    lastFetchAt: iso(r.last_fetch_at),
    lastError: (r.last_error as string) ?? null,
    history: hist.filter((h) => h.source_id === r.id).map((h) => ({ at: iso(h.at)!, reliability: num(h.reliability), reason: h.reason })),
  }));
}

export async function getRulesView() {
  const rules = await getRules();
  const changes = await q<Record<string, unknown>>(`select rc.*, e.subject from rule_changes rc left join emails e on e.id = rc.email_id order by rc.at desc limit 50`);
  return {
    rules,
    descriptions: RULE_DESCRIPTIONS,
    changes: changes.map((c) => ({ id: c.id as number, at: iso(c.at)!, key: c.key as string, oldValue: c.old_value, newValue: c.new_value, summary: c.summary as string, subject: (c.subject as string) ?? null })),
  };
}

export async function getEmails(limit = 40) {
  const rows = await q<Record<string, unknown>>(`select id, direction, kind, from_addr, to_addr, subject, body, status, notes, coalesce(received_at, created_at) as at from emails order by coalesce(received_at, created_at) desc limit $1`, [limit]);
  return rows.map((r) => ({ id: r.id as number, direction: r.direction as string, kind: (r.kind as string) ?? "", from: (r.from_addr as string) ?? "", to: (r.to_addr as string) ?? "", subject: (r.subject as string) ?? "", body: (r.body as string) ?? "", status: (r.status as string) ?? "", notes: (r.notes as string) ?? "", at: iso(r.at)! }));
}

export async function getDailyCosts() {
  const rows = await q<{ day: string; cost: string; calls: number; tokens: number; failed: number }>(
    `select (at at time zone 'America/New_York')::date::text as day, sum(cost_usd) as cost, count(*)::int as calls,
            sum(input_tokens + output_tokens)::int as tokens, count(*) filter (where not ok)::int as failed
       from llm_calls group by 1 order by 1 desc limit 30`,
  );
  return rows.map((r) => ({ day: r.day, cost: num(r.cost), calls: r.calls, tokens: num(r.tokens), failed: r.failed }));
}

export async function getActivity(limit = 40) {
  const events = await q<Record<string, unknown>>(`select * from events order by at desc limit $1`, [limit]);
  const runs = await q<Record<string, unknown>>(`select id, job, started_at, finished_at, status, summary from runs order by started_at desc limit 25`);
  return {
    events: events.map((e) => ({ id: e.id as number, at: iso(e.at)!, level: e.level as string, kind: e.kind as string, message: e.message as string })),
    runs: runs.map((r) => ({ id: r.id as number, job: r.job as string, startedAt: iso(r.started_at)!, finishedAt: iso(r.finished_at), status: r.status as string, summary: (r.summary as string) ?? "" })),
  };
}

export async function getStats() {
  const s = await q1<Record<string, unknown>>(
    `select count(*) filter (where status='closed')::int as closed,
            count(*) filter (where status='closed' and pnl > 0)::int as wins,
            count(*) filter (where status in ('open','pending_exit','pending_entry'))::int as open,
            coalesce(sum(pnl) filter (where status='closed'), 0) as realized,
            coalesce(avg(pnl_pct) filter (where status='closed'), 0) as avg_pct
       from trades`,
  );
  const d = await q1<Record<string, unknown>>(
    `select count(*)::int as total, count(*) filter (where status='executed')::int as executed, count(*) filter (where status='rejected')::int as rejected, count(*) filter (where status='hold')::int as holds from decisions`,
  );
  const n = await q1<{ c: number; a: number }>(`select count(*)::int as c, count(*) filter (where actionable)::int as a from news_items`);
  const cost = await q1<{ c: string }>(`select coalesce(sum(cost_usd),0) as c from llm_calls`);
  return {
    closed: num(s?.closed),
    wins: num(s?.wins),
    open: num(s?.open),
    realized: num(s?.realized),
    avgPct: num(s?.avg_pct),
    decisions: num(d?.total),
    executed: num(d?.executed),
    rejected: num(d?.rejected),
    holds: num(d?.holds),
    newsTotal: n?.c ?? 0,
    newsActionable: n?.a ?? 0,
    aiCostTotal: num(cost?.c),
  };
}

export async function getFamilies() {
  const rows = await q<Record<string, unknown>>(`select * from families order by id`);
  return rows.map((r) => ({ id: r.id as number, slug: r.slug as string, name: r.name as string, contactName: (r.contact_name as string) ?? null, ownershipPct: r.ownership_pct == null ? null : num(r.ownership_pct) }));
}

export async function getFamily(slug: string) {
  const r = await q1<Record<string, unknown>>(`select * from families where slug = $1`, [slug]);
  return r ? { id: r.id as number, slug: r.slug as string, name: r.name as string, contactName: (r.contact_name as string) ?? null, ownershipPct: r.ownership_pct == null ? null : num(r.ownership_pct) } : null;
}

export type { Rules };

export async function getShellStatus() {
  const s = await getStatus();
  let marketOpen: boolean | null = null;
  if (s.alpaca) marketOpen = await alpaca.getClock().then((c) => c.is_open).catch(() => null);
  return { status: s, shell: { alpaca: s.alpaca, gemini: s.gemini, mail: s.mail, lastOk: s.lastOk, lastRunStatus: s.lastRun?.status ?? null, marketOpen } };
}
