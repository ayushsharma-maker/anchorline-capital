// Applies db/schema.sql and seeds the 14 family records (ownership left unset).
import { readFileSync } from "node:fs";
import { randomBytes } from "node:crypto";
import { neon } from "@neondatabase/serverless";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL missing (run with: node --env-file=.env.local scripts/migrate.mjs)");
const sql = neon(url);
const schema = readFileSync(new URL("../db/schema.sql", import.meta.url), "utf8");
const statements = schema.split(/;\s*\n/).map((s) => s.replace(/--.*$/gm, "").trim()).filter(Boolean);
for (const s of statements) await sql.query(s);
console.log(`Applied ${statements.length} statements`);

const [{ c }] = await sql.query("select count(*)::int as c from families");
if (c === 0) {
  for (let i = 1; i <= 14; i++) {
    const slug = `f${String(i).padStart(2, "0")}-${randomBytes(4).toString("hex")}`;
    await sql.query("insert into families (slug, name) values ($1, $2)", [slug, `Family ${String(i).padStart(2, "0")}`]);
  }
  console.log("Seeded 14 family records (ownership % not set — configure in Karthik's dashboard)");
}
