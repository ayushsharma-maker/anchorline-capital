import "server-only";
import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

let _sql: NeonQueryFunction<false, false> | null = null;

export function sql() {
  if (!_sql) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not configured");
    _sql = neon(url);
  }
  return _sql;
}

/** Convenience: run a parameterised query and return rows. */
export async function q<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T[]> {
  const rows = await sql().query(text, params);
  return rows as T[];
}

export async function q1<T = Record<string, unknown>>(text: string, params: unknown[] = []): Promise<T | null> {
  const rows = await q<T>(text, params);
  return rows[0] ?? null;
}

/** Lease lock (works over stateless HTTP connections). Returns true if acquired. */
export async function acquireLock(name: string, holder: string, seconds: number): Promise<boolean> {
  await q(`insert into locks (name, holder, expires_at) values ($1, null, now() - interval '1 second') on conflict (name) do nothing`, [name]);
  const rows = await q(
    `update locks set holder = $2, expires_at = now() + ($3 || ' seconds')::interval
       where name = $1 and (expires_at < now() or holder = $2) returning name`,
    [name, holder, String(seconds)],
  );
  return rows.length > 0;
}

export async function releaseLock(name: string, holder: string) {
  await q(`update locks set expires_at = now() - interval '1 second' where name = $1 and holder = $2`, [name, holder]);
}

export function num(v: unknown): number {
  if (v === null || v === undefined) return 0;
  const n = typeof v === "number" ? v : parseFloat(String(v));
  return Number.isFinite(n) ? n : 0;
}
