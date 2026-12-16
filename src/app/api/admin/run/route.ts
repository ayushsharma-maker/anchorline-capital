import { NextResponse } from "next/server";
import { isAdmin } from "@/lib/auth";
import { runTick } from "@/lib/tick";
import { sendDailyReport } from "@/lib/email/report";
import { processInbox } from "@/lib/email/instructions";
import { ingestNews } from "@/lib/news/ingest";
import { nyNow } from "@/lib/market";
import { brokerSelfTest, aiDryRun } from "@/lib/selftest";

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
      case "report-test":
        // Sends the report to the system's own mailbox only (not the squad), for testing.
        return NextResponse.json(await sendDailyReport(nyNow().date, true, process.env.MAIL_ADDRESS));
      case "inbox":
        return NextResponse.json(await processInbox());
      case "news":
        return NextResponse.json(await ingestNews(24));
      case "selftest":
        return NextResponse.json(await brokerSelfTest({ orderRoundTrip: true }));
      case "selftest-readonly":
        return NextResponse.json(await brokerSelfTest({ orderRoundTrip: false }));
      case "ai-dryrun":
        return NextResponse.json(await aiDryRun());
      default:
        return NextResponse.json({ error: "unknown action" }, { status: 400 });
    }
  } catch (e) {
    return NextResponse.json({ error: (e as Error).message }, { status: 500 });
  }
}
