import "server-only";
import { GoogleGenAI, ThinkingLevel } from "@google/genai";
import { q, q1 } from "./db";

// Verified working with structured JSON output on the v1beta API (scripts/check-gemini.mjs).
export const PRIMARY_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
// Google returns transient 503 "high demand" errors, so keep several verified Flash fallbacks.
const FALLBACKS = ["gemini-3.5-flash", "gemini-flash-latest", "gemini-3-flash-preview"];

// USD per 1M tokens. Defaults are Gemini Flash list prices; override via env if pricing changes.
const PRICE_IN = parseFloat(process.env.GEMINI_PRICE_IN_PER_M || "0.30");
const PRICE_OUT = parseFloat(process.env.GEMINI_PRICE_OUT_PER_M || "2.50");

export function geminiConfigured() {
  return Boolean(process.env.GEMINI_API_KEY);
}

let client: GoogleGenAI | null = null;
function ai() {
  if (!client) {
    if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not configured");
    // SDK v3 defaults to the v1 API, which does not serve the Flash models used here; pin v1beta.
    // 45 s timeout per call so one hung model cannot stall a trading cycle (it falls back instead).
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY, httpOptions: { apiVersion: "v1beta", timeout: 42_000 } });
  }
  return client;
}

/** Ask Gemini for JSON matching `schema`. Tries the primary model, then fallbacks. Logs tokens and cost. */
export async function generateJson<T>(opts: {
  purpose: string;
  system: string;
  prompt: string;
  schema: Record<string, unknown>;
  temperature?: number;
}): Promise<{ data: T; model: string; callId: number; costUsd: number }> {
  // Google's per-model capacity changes hour to hour, so try the model that most recently worked first.
  const base = [PRIMARY_MODEL, ...FALLBACKS.filter((m) => m !== PRIMARY_MODEL)];
  const recent = await q1<{ model: string }>(`select model from llm_calls where ok and at > now() - interval '6 hours' order by at desc limit 1`).catch(() => null);
  const ordered = recent && base.includes(recent.model) ? [recent.model, ...base.filter((m) => m !== recent.model)] : base;
  // Free-tier quotas are per model per day and reset at midnight Pacific (08:00 UTC). A model that has
  // already returned a quota 429 since then is skipped, so failed calls do not burn the other models' quota.
  const exhausted = await q<{ model: string }>(
    `select distinct model from llm_calls where not ok and error ~* '429|quota|RESOURCE_EXHAUSTED'
       and at > date_trunc('day', now() at time zone 'America/Los_Angeles') at time zone 'America/Los_Angeles'`,
  ).catch(() => [] as { model: string }[]);
  const skip = new Set(exhausted.map((r) => r.model));
  const models = ordered.filter((m) => !skip.has(m));
  if (!models.length) throw new Error("All Gemini models have used today's free-tier quota (resets 08:00 UTC)");
  let lastErr: unknown;
  for (const model of models) {
    try {
      const res = await ai().models.generateContent({
        model,
        contents: opts.prompt,
        config: {
          systemInstruction: opts.system,
          responseMimeType: "application/json",
          responseJsonSchema: opts.schema,
          temperature: opts.temperature ?? 0.2,
          // Low thinking keeps latency in seconds; heavy thinking was hitting Google's 90 s deadline.
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          abortSignal: AbortSignal.timeout(40_000),
        },
      });
      const text = res.text ?? "";
      const data = JSON.parse(text) as T;
      const inTok = res.usageMetadata?.promptTokenCount ?? 0;
      const outTok = (res.usageMetadata?.candidatesTokenCount ?? 0) + (res.usageMetadata?.thoughtsTokenCount ?? 0);
      const cost = (inTok * PRICE_IN + outTok * PRICE_OUT) / 1_000_000;
      const row = await q1<{ id: number }>(
        `insert into llm_calls (purpose, model, input_tokens, output_tokens, cost_usd, ok) values ($1,$2,$3,$4,$5,true) returning id`,
        [opts.purpose, model, inTok, outTok, cost],
      );
      return { data, model, callId: row!.id, costUsd: cost };
    } catch (e) {
      lastErr = e;
      const msg = e instanceof Error ? e.message : String(e);
      await q1(`insert into llm_calls (purpose, model, ok, error) values ($1,$2,false,$3)`, [opts.purpose, model, msg.slice(0, 400)]);
      // Only fall through to the next model for model-availability / overload errors.
      if (!/not found|404|unsupported|overloaded|503|unavailable|429|quota|RESOURCE_EXHAUSTED|deprecated|JSON|timeout|timed out|abort|fetch failed|504|500|DEADLINE|INTERNAL/i.test(msg)) break;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
