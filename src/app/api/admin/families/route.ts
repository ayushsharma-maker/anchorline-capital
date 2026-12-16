import { NextResponse } from "next/server";
import { z } from "zod";
import { isAdmin } from "@/lib/auth";
import { q } from "@/lib/db";
import { logEvent } from "@/lib/log";

export const dynamic = "force-dynamic";

const Body = z.object({
  families: z.array(z.object({ id: z.number().int(), name: z.string().min(1).max(80), contact_name: z.string().max(80).nullable().optional(), ownership_pct: z.number().min(0).max(100).nullable() })),
});

export async function POST(req: Request) {
  if (!isAdmin(req)) return NextResponse.json({ error: "Admin key required" }, { status: 401 });
  const parsed = Body.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const total = parsed.data.families.reduce((s, f) => s + (f.ownership_pct ?? 0), 0);
  if (total > 100.0001) return NextResponse.json({ error: `Ownership adds up to ${total.toFixed(2)}% — must not exceed 100%` }, { status: 400 });
  for (const f of parsed.data.families) {
    await q(`update families set name=$2, contact_name=$3, ownership_pct=$4, updated_at=now() where id=$1`, [f.id, f.name, f.contact_name ?? null, f.ownership_pct]);
  }
  await logEvent("families", `Family ownership allocation updated (total ${total.toFixed(2)}%)`);
  return NextResponse.json({ ok: true, total });
}
