import "server-only";
import { GoogleGenAI } from "@google/genai";
import { q1 } from "./db";

export const PRIMARY_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const FALLBACKS = ["gemini-flash-latest", "gemini-3.5-flash", "gemini-2.5-flash"];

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
    client = new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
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
  const models = [PRIMARY_MODEL, ...FALLBACKS.filter((m) => m !== PRIMARY_MODEL)];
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
      if (!/not found|404|unsupported|overloaded|503|unavailable|429|quota|RESOURCE_EXHAUSTED|deprecated|JSON/i.test(msg)) break;
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error(String(lastErr));
}
