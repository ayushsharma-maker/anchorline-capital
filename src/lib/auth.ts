import "server-only";
import { timingSafeEqual } from "node:crypto";

function safeEq(a: string, b: string) {
  const A = Buffer.from(a);
  const B = Buffer.from(b);
  return A.length === B.length && timingSafeEqual(A, B);
}

/** Scheduler auth: Vercel Cron / GitHub Actions send `Authorization: Bearer <CRON_SECRET>`. */
export function isCron(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const h = req.headers.get("authorization") || "";
  return safeEq(h, `Bearer ${secret}`);
}

/** Admin auth for manual actions from Karthik's dashboard. */
export function isAdmin(req: Request) {
  const key = process.env.ADMIN_KEY;
  if (!key) return false;
  const h = req.headers.get("x-admin-key") || "";
  return safeEq(h, key) || isCron(req);
}
