import "server-only";
import { q, num } from "./db";
import { logEvent } from "./log";

/**
 * Source-trust learning. Each source's reliability is the mean of a Beta(alpha, beta) distribution.
 * A winning trade adds to alpha for every source that contributed to it; a losing trade adds to beta.
 * Bigger moves count more (weight 0.5 to 1.5). The prior counts as 10 pseudo-trades, so trust moves
 * gradually rather than swinging on a single result.
 */
export function outcomeWeight(pnlPct: number) {
  return Math.min(1.5, 0.5 + Math.abs(pnlPct) / 2);
}

export function updateBeta(alpha: number, beta: number, pnlPct: number) {
  const w = outcomeWeight(pnlPct);
  if (pnlPct > 0.05) return { alpha: alpha + w, beta, result: "win" as const, w };
  if (pnlPct < -0.05) return { alpha, beta: beta + w, result: "loss" as const, w };
  return { alpha: alpha + 0.25, beta: beta + 0.25, result: "flat" as const, w: 0.25 };
}

export async function learnFromTrade(tradeId: number) {
  const [t] = await q<{ id: number; ticker: string; pnl_pct: string; source_ids: number[]; learned: boolean }>(
    `select id, ticker, pnl_pct, source_ids, learned from trades where id = $1 and status = 'closed'`,
    [tradeId],
  );
  if (!t || t.learned) return;
  const pnlPct = num(t.pnl_pct);
  for (const sid of Array.from(new Set(t.source_ids))) {
    const [s] = await q<{ alpha: string; beta: string; reliability: string; name: string }>(`select alpha, beta, reliability, name from sources where id = $1`, [sid]);
    if (!s) continue;
    const u = updateBeta(num(s.alpha), num(s.beta), pnlPct);
    const rel = u.alpha / (u.alpha + u.beta);
    const delta = rel - num(s.reliability);
    await q(
      `update sources set alpha = $2, beta = $3, reliability = $4,
         wins = wins + $5, losses = losses + $6 where id = $1`,
      [sid, u.alpha, u.beta, rel, u.result === "win" ? 1 : 0, u.result === "loss" ? 1 : 0],
    );
    await q(`insert into source_score_history (source_id, reliability, delta, reason, trade_id) values ($1,$2,$3,$4,$5)`, [
      sid,
      rel,
      delta,
      `Trade #${t.id} ${t.ticker} ${pnlPct >= 0 ? "+" : ""}${pnlPct.toFixed(2)}% (${u.result})`,
      t.id,
    ]);
    await logEvent("learning", `${s.name}: trust ${(num(s.reliability) * 100).toFixed(1)}% → ${(rel * 100).toFixed(1)}% after ${t.ticker} ${u.result}`);
  }
  await q(`update trades set learned = true where id = $1`, [tradeId]);
}
