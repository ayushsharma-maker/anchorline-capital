import "server-only";
import { acquireLock, releaseLock } from "./db";
import { startRun, finishRun, logEvent } from "./log";
import { alpacaConfigured, assertPaperAccount } from "./alpaca";
import { marketState } from "./market";
import { getRules } from "./rules";
import { ingestNews } from "./news/ingest";
import { syncOrders, manageExits, runDecisions, snapshotEquity } from "./trader";
import { processInbox } from "./email/instructions";
import { sendDailyReport } from "./email/report";
import { mailConfigured } from "./email/mailbox";

/**
 * One autonomous cycle. Called every ~10 minutes by the scheduler (GitHub Actions) and daily by Vercel Cron.
 * Safe to call at any time: it checks the market clock itself, uses a lease lock to prevent overlap,
 * and every order uses a deterministic client_order_id so retries can never duplicate an order.
 */
export async function runTick(trigger: string) {
  const holder = `${trigger}-${Date.now()}`;
  if (!(await acquireLock("tick", holder, 280))) return { skipped: true, reason: "another cycle is running" };
  const runId = await startRun(`tick:${trigger}`);
  const steps: Record<string, unknown> = {};
  const errors: string[] = [];
  const step = async <T>(name: string, fn: () => Promise<T>) => {
    try {
      const r = await fn();
      steps[name] = r instanceof Map ? Object.fromEntries(r) : r;
      return r;
    } catch (e) {
      const msg = (e as Error).message;
      errors.push(`${name}: ${msg}`);
      await logEvent(name, `Step failed: ${msg}`, null, "error");
      return null;
    }
  };
  try {
    if (!alpacaConfigured()) {
      await finishRun(runId, "skipped", "Alpaca paper keys not configured");
      return { skipped: true, reason: "Alpaca not configured" };
    }
    await assertPaperAccount();
    const rules = await getRules();
    const m = await marketState();
    steps.market = { open: m.isOpen, nyDate: m.nyDate, nyTime: `${Math.floor(m.nyMinutes / 60)}:${String(m.nyMinutes % 60).padStart(2, "0")}`, tradingDay: m.isTradingDay };

    if (mailConfigured()) await step("inbox", processInbox);
    const rulesNow = await getRules(); // may have changed from email

    // Pre-market report: weekdays, 07:30–09:29 ET (≈ 6:00–7:59 pm IST)
    const weekday = new Date(m.nyDate + "T12:00:00Z").getUTCDay();
    if (weekday >= 1 && weekday <= 5 && m.nyMinutes >= 450 && m.nyMinutes < 570 && mailConfigured()) {
      await step("report", () => sendDailyReport(m.nyDate));
    }

    await step("sync", syncOrders);
    await step("news", () => ingestNews(rulesNow.news_max_age_hours));

    if (m.isOpen) {
      // 1) decisions first so negative-news sell signals feed the exit manager
      const dec = await step("decisions", () => runDecisions(rulesNow, m, runId));
      await step("exits", () => manageExits(rulesNow, m, dec?.sellSignals ?? new Map()));
      await step("sync_after", syncOrders);
      await step("snapshot", snapshotEquity);
    } else {
      steps.trading = "market closed — no orders placed";
    }
    void rules;
    const summary = errors.length ? `Completed with ${errors.length} error(s): ${errors.join(" | ").slice(0, 400)}` : m.isOpen ? "Cycle complete (market open)" : "Cycle complete (market closed)";
    await finishRun(runId, errors.length ? "error" : "ok", summary, steps);
    return { ok: errors.length === 0, summary, steps };
  } catch (e) {
    await finishRun(runId, "error", (e as Error).message, steps);
    await logEvent("tick", (e as Error).message, null, "error");
    return { ok: false, error: (e as Error).message };
  } finally {
    await releaseLock("tick", holder);
  }
}
