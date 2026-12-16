import { NextResponse } from "next/server";
import { q1 } from "@/lib/db";
import { alpacaConfigured, getAccount } from "@/lib/alpaca";
import { geminiConfigured } from "@/lib/gemini";
import { mailConfigured } from "@/lib/email/mailbox";

export const dynamic = "force-dynamic";

/** Public health check — reports which integrations are connected, never any secret values. */
export async function GET() {
  const out: Record<string, unknown> = { at: new Date().toISOString() };
  try {
    await q1("select 1");
    out.database = "ok";
  } catch (e) {
    out.database = `error: ${(e as Error).message}`;
  }
  out.gemini = geminiConfigured() ? "configured" : "missing key";
  out.mailbox = mailConfigured() ? "configured" : "missing credentials";
  if (alpacaConfigured()) {
    try {
      const a = await getAccount();
      out.alpaca = { status: a.status, paper: a.account_number.startsWith("PA") };
    } catch (e) {
      out.alpaca = `error: ${(e as Error).message}`;
    }
  } else out.alpaca = "missing keys";
  const last = await q1<{ finished_at: string; status: string }>(`select finished_at, status from runs where status in ('ok','error') order by finished_at desc limit 1`).catch(() => null);
  out.lastRun = last;
  return NextResponse.json(out);
}
