import "server-only";
import { q, num } from "./db";
import { generateJson } from "./gemini";
import type { Rules } from "./rules";
import type { Snapshot } from "./alpaca";

export type NewsRow = {
  id: number;
  headline: string;
  summary: string | null;
  url: string;
  tickers: string[];
  category: string | null;
  importance: number;
  published_at: string;
  source_id: number;
  source_name: string;
  reliability: string;
};

export type AiDecision = {
  ticker: string;
  action: "buy" | "sell" | "hold";
  sector: string;
  sentiment: number;
  relevance: number;
  impact: number;
  confidence: number;
  horizon_days: number;
  rationale: string;
  news_ids: number[];
};

const SCHEMA = {
  type: "object",
  properties: {
    decisions: {
      type: "array",
      items: {
        type: "object",
        properties: {
          ticker: { type: "string" },
          action: { type: "string", enum: ["buy", "sell", "hold"] },
          sector: { type: "string", description: "GICS-style sector, e.g. Technology, Health Care, Energy" },
          sentiment: { type: "number", description: "-1 very negative .. +1 very positive for the stock" },
          relevance: { type: "number", description: "0..1 how directly the news concerns this company" },
          impact: { type: "number", description: "0..1 expected size of price impact over the horizon" },
          confidence: { type: "number", description: "0..1 confidence the recommended action makes money over the horizon" },
          horizon_days: { type: "integer", description: "0 = exit same day, 1 = next trading day, 2 = two trading days" },
          rationale: { type: "string", description: "2-4 plain sentences: what happened, why it should move the price, what could go wrong. Cite the headline." },
          news_ids: { type: "array", items: { type: "integer" }, description: "ids of the news items this decision is based on" },
        },
        required: ["ticker", "action", "sector", "sentiment", "relevance", "impact", "confidence", "horizon_days", "rationale", "news_ids"],
      },
    },
  },
  required: ["decisions"],
};

const SYSTEM = `You are the news analyst for Anchorline Capital, a family office running a $100,000 US-equity PAPER-TRADING pilot.
Your job: read fresh, company-specific news and decide for each ticker whether the news is a specific, tradeable catalyst.

Rules you must follow:
- Long-only. "buy" opens a new position; "sell" means exit an EXISTING holding early because of negative news; otherwise "hold" (= do nothing).
- Only recommend "buy" when a specific, fresh, material event (earnings beat with raised guidance, FDA approval, acquisition target, major contract, etc.) is likely to push the price UP within 0-2 trading days and the move is not obviously already fully priced in (check today's change).
- Be selective. A trade without a good reason is worse than no trade. Routine announcements, law-firm "investigations", conference attendance, small private companies and vague PR should be "hold".
- Acquirers in large deals, dilutive offerings, misses, guidance cuts, downgrades => not buys.
- Confidence must be calibrated: 0.5 = coin flip. Above 0.75 only for clear, high-quality catalysts from reliable sources.
- Consider the source reliability score given for each item: low-trust sources deserve lower confidence.
- Only cite news_ids you were given. Write rationales a committee member can verify.`;

export async function analyzeCandidates(opts: {
  rules: Rules;
  news: NewsRow[];
  macro: { headline: string; published_at: string }[];
  snapshots: Record<string, Snapshot>;
  heldTickers: string[];
}): Promise<{ decisions: AiDecision[]; model: string; callId: number; costUsd: number }> {
  const byTicker = new Map<string, NewsRow[]>();
  for (const n of opts.news) for (const t of n.tickers) {
    if (!byTicker.has(t)) byTicker.set(t, []);
    byTicker.get(t)!.push(n);
  }
  const blocks: string[] = [];
  for (const [ticker, items] of byTicker) {
    const s = opts.snapshots[ticker];
    const last = s?.latestTrade?.p ?? s?.dailyBar?.c;
    const prev = s?.prevDailyBar?.c;
    const chg = last && prev ? (((last - prev) / prev) * 100).toFixed(2) + "%" : "n/a";
    blocks.push(
      `### ${ticker}${opts.heldTickers.includes(ticker) ? " (CURRENTLY HELD)" : ""}  last=$${last ?? "n/a"}  change_today=${chg}\n` +
        items
          .slice(0, 4)
          .map(
            (n) =>
              `- [news_id ${n.id}] (${n.source_name}, trust ${(num(n.reliability) * 100).toFixed(0)}%, ${n.category}, ${n.published_at}) ${n.headline}${n.summary ? ` — ${n.summary.slice(0, 350)}` : ""}`,
          )
          .join("\n"),
    );
  }
  const prompt = `Current pilot rules: max ${opts.rules.max_position_pct}% per stock, positions must close within ${opts.rules.max_hold_trading_days} trading days.
${opts.rules.extra_instructions.length ? `Standing instructions from the investment head (MUST follow):\n${opts.rules.extra_instructions.map((x) => `- ${x}`).join("\n")}\n` : ""}${opts.rules.blocked_sectors.length ? `Do not buy these sectors: ${opts.rules.blocked_sectors.join(", ")}\n` : ""}
Macro context (latest official releases):
${opts.macro.map((m) => `- ${m.published_at.slice(0, 16)} ${m.headline}`).join("\n") || "- none"}

Fresh company news grouped by ticker:
${blocks.join("\n\n")}

Return exactly one decision per ticker above.`;
  const r = await generateJson<{ decisions: AiDecision[] }>({ purpose: "decision", system: SYSTEM, prompt, schema: SCHEMA });
  const validIds = new Set(opts.news.map((n) => n.id));
  const decisions = (r.data.decisions || [])
    .filter((d) => byTicker.has(d.ticker?.toUpperCase()))
    .map((d) => ({
      ...d,
      ticker: d.ticker.toUpperCase(),
      sentiment: clamp(d.sentiment, -1, 1),
      relevance: clamp(d.relevance, 0, 1),
      impact: clamp(d.impact, 0, 1),
      confidence: clamp(d.confidence, 0, 1),
      horizon_days: Math.round(clamp(d.horizon_days, 0, 2)),
      news_ids: (d.news_ids || []).filter((id) => validIds.has(id) && byTicker.get(d.ticker.toUpperCase())!.some((n) => n.id === id)),
    }))
    .map((d) => ({ ...d, news_ids: d.news_ids.length ? d.news_ids : byTicker.get(d.ticker)!.map((n) => n.id).slice(0, 3) }));
  return { decisions, model: r.model, callId: r.callId, costUsd: r.costUsd };
}

function clamp(n: number, lo: number, hi: number) {
  const x = Number(n);
  return Number.isFinite(x) ? Math.min(hi, Math.max(lo, x)) : lo;
}

/** Confidence weighted by how much we trust the sources behind it. */
export function trustAdjusted(confidence: number, reliabilities: number[]) {
  const rel = reliabilities.length ? Math.max(...reliabilities) : 0.5;
  return confidence * (0.5 + 0.5 * rel);
}

export async function loadCandidateNews(rules: Rules, limit = 30): Promise<NewsRow[]> {
  return q<NewsRow>(
    `select n.id, n.headline, n.summary, n.url, n.tickers, n.category, n.importance, n.published_at, n.source_id, s.name as source_name, s.reliability
       from news_items n join sources s on s.id = n.source_id
      where n.actionable and n.analyzed_at is null and s.enabled
        and n.published_at > now() - ($1 || ' hours')::interval
      order by n.importance desc, n.published_at desc
      limit $2`,
    [String(rules.news_max_age_hours), limit],
  );
}
