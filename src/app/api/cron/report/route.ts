import { NextResponse } from "next/server";
import { isCron } from "@/lib/auth";
import { sendDailyReport } from "@/lib/email/report";
import { nyNow } from "@/lib/market";
import { logEvent } from "@/lib/log";

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/** Backup trigger for the pre-market report (Vercel Cron, weekdays 13:00 UTC = 8:00 ET). Idempotent per day. */
export async function GET(req: Request) {
  if (!isCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  try {
    return NextResponse.json(await sendDailyReport(nyNow().date));
  } catch (e) {
    await logEvent("email", `Report failed: ${(e as Error).message}`, null, "error");
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
