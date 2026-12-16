import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { runTick } from "@/lib/tick";
import { sendDailyReport } from "@/lib/email/report";
import { processInbox } from "@/lib/email/instructions";
import { ingestNews } from "@/lib/news/ingest";
import { nyNow } from "@/lib/market";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "Admin key required" }, { status: 401 });
  const { action } = (await req.json().catch(() => ({}))) as { action?: string };
  try {
    switch (action) {
      case "tick":
        return NextResponse.json(await runTick("manual"));
      case "report":
        return NextResponse.json(await sendDailyReport(nyNow().date, true));
      case "inbox":
        return NextResponse.json(await processInbox());
      case "news":
        return NextResponse.json(await ingestNews(24));
      default:
        return NextResponse.json({ error: "unknown action" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
