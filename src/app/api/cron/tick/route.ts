import { NextResponse } from "next/server";
import { isCron } from "@/lib/auth";
import { runTick } from "@/lib/tick";

export const dynamic = "force-dynamic";
export const maxDuration = 300;

async function handle(req: Request) {
  if (!isCron(req)) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const trigger = new URL(req.url).searchParams.get("trigger") || "scheduler";
  const result = await runTick(trigger);
  return NextResponse.json(result);
}
export const GET = handle;
export const POST = handle;
