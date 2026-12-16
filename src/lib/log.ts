import "server-only";
import { q, q1 } from "./db";

export async function logEvent(kind: string, message: string, data?: unknown, level: "info" | "warn" | "error" | "trade" = "info") {
  try {
    await q(`insert into events (level, kind, message, data) values ($1, $2, $3, $4)`, [level, kind, message, data ? JSON.stringify(data) : null]);
  } catch (e) {
    console.error("logEvent failed", e);
  }
}

export async function startRun(job: string): Promise<number> {
  const r = await q1<{ id: number }>(`insert into runs (job) values ($1) returning id`, [job]);
  return r!.id;
}

export async function finishRun(id: number, status: "ok" | "error" | "skipped", summary: string, details?: unknown) {
  await q(`update runs set finished_at = now(), status = $2, summary = $3, details = $4 where id = $1`, [
    id,
    status,
    summary,
    details ? JSON.stringify(details) : null,
  ]);
}
