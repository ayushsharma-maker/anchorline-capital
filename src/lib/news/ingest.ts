import "server-only";
import { XMLParser } from "fast-xml-parser";
import { q } from "../db";
import { alpacaConfigured, getNews } from "../alpaca";
import { SOURCES, PRIOR_WEIGHT } from "./sources";
import { classifyHeadline, extractTickers, SEC_ITEMS } from "./classify";

const UA = process.env.SEC_USER_AGENT || "AnchorlineCapital-ResearchBot/1.0 (paper-trading pilot; ops@anchorline-capital.invalid)";
const parser = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: "@_", textNodeName: "#text" });

type Item = {
  external_id: string;
  headline: string;
  summary?: string;
  url: string;
  tickers: string[];
  published_at: string;
  category?: string;
  importance?: number;
};

/** Make sure every source exists in the database (prior trust is only applied once). */
export async function ensureSources() {
  for (const s of SOURCES) {
    const a = s.prior * PRIOR_WEIGHT;
    const b = (1 - s.prior) * PRIOR_WEIGHT;
    await q(
      `insert into sources (key, name, kind, url, description, prior_score, alpha, beta, reliability)
       values ($1,$2,$3,$4,$5,$6,$7,$8,$6)
       on conflict (key) do update set name = excluded.name, url = excluded.url, description = excluded.description, kind = excluded.kind`,
      [s.key, s.name, s.kind, s.url, s.description, s.prior, a, b],
    );
  }
  const rows = await q<{ id: number; key: string }>(`select id, key from sources`);
  const seeded = await q(`select 1 from source_score_history limit 1`);
  if (!seeded.length) {
    for (const s of SOURCES) {
      const id = rows.find((r) => r.key === s.key)!.id;
      await q(`insert into source_score_history (source_id, reliability, delta, reason) values ($1,$2,0,'Initial trust assigned at launch')`, [id, s.prior]);
    }
  }
  return Object.fromEntries(rows.map((r) => [r.key, r.id])) as Record<string, number>;
}

async function fetchText(url: string) {
  const res = await fetch(url, { headers: { "user-agent": UA, accept: "application/xml,text/xml,application/json,*/*" }, cache: "no-store", signal: AbortSignal.timeout(15000) });
  if (!res.ok) throw new Error(`${res.status} from ${new URL(url).host}`);
  return res.text();
}

let tickerMap: { at: number; map: Map<number, string> } | null = null;
async function cikToTicker() {
  if (tickerMap && Date.now() - tickerMap.at < 24 * 3600_000) return tickerMap.map;
  const raw = JSON.parse(await fetchText("https://www.sec.gov/files/company_tickers.json")) as Record<string, { cik_str: number; ticker: string }>;
  const map = new Map<number, string>();
  for (const v of Object.values(raw)) if (!map.has(v.cik_str)) map.set(v.cik_str, v.ticker.toUpperCase());
  tickerMap = { at: Date.now(), map };
  return map;
}

const arr = <T>(x: T | T[] | undefined): T[] => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const txt = (x: unknown): string => (typeof x === "string" ? x : x && typeof x === "object" && "#text" in x ? String((x as { "#text": unknown })["#text"]) : String(x ?? ""));
const strip = (s: string) => s.replace(/<[^>]+>/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/\s+/g, " ").trim();

async function fetchSec(): Promise<Item[]> {
  const xml = await fetchText("https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K&company=&dateb=&owner=include&start=0&count=100&output=atom");
  const feed = parser.parse(xml).feed;
  const map = await cikToTicker();
  const out: Item[] = [];
  for (const e of arr(feed?.entry)) {
    const title = txt(e.title);
    const m = title.match(/^8-K(?:\/A)? - (.+?) \((\d{10})\)/);
    if (!m) continue;
    const ticker = map.get(parseInt(m[2], 10));
    if (!ticker) continue; // not a listed company
    const summary = strip(txt(e.summary));
    const items = Array.from(summary.matchAll(/Item (\d\.\d\d)/g)).map((x) => x[1]);
    const meaningful = items.filter((i) => SEC_ITEMS[i]);
    if (!meaningful.length) continue;
    const best = meaningful.map((i) => SEC_ITEMS[i]).sort((a, b) => b.score - a.score)[0];
    const href = arr(e.link).map((l: Record<string, string>) => l["@_href"]).find(Boolean) as string;
    out.push({
      external_id: txt(e.id),
      headline: `${m[1]} (${ticker}) files 8-K: ${meaningful.map((i) => `Item ${i} ${SEC_ITEMS[i].label}`).join("; ")}`,
      summary,
      url: href,
      tickers: [ticker],
      published_at: new Date(txt(e.updated)).toISOString(),
      category: best.category,
      importance: best.score,
    });
  }
  return out;
}

async function fetchRss(url: string, opts: { requireTicker: boolean }): Promise<Item[]> {
  const xml = await fetchText(url);
  const ch = parser.parse(xml).rss?.channel;
  const out: Item[] = [];
  for (const it of arr(ch?.item)) {
    const title = strip(txt(it.title));
    const desc = strip(txt(it.description));
    const tickers = extractTickers(`${title} ${desc}`);
    if (opts.requireTicker && !tickers.length) continue;
    const link = txt(it.link).split("?feedref")[0];
    out.push({
      external_id: txt(it.guid) || link,
      headline: title,
      summary: desc.slice(0, 800),
      url: link,
      tickers,
      published_at: new Date(txt(it.pubDate) || Date.now()).toISOString(),
    });
  }
  return out;
}

async function fetchAlpacaNews(): Promise<Item[]> {
  if (!alpacaConfigured()) return [];
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const news = await getNews(since, 50);
  return news
    .filter((n) => n.symbols?.length)
    .map((n) => ({
      external_id: String(n.id),
      headline: n.headline,
      summary: strip(n.summary || "").slice(0, 800),
      url: n.url,
      tickers: n.symbols.filter((s) => /^[A-Z]{1,5}(\.[A-Z])?$/.test(s)).slice(0, 6),
      published_at: new Date(n.created_at).toISOString(),
    }));
}

const FETCHERS: Record<string, () => Promise<Item[]>> = {
  "sec-8k": fetchSec,
  "alpaca-benzinga": fetchAlpacaNews,
  prnewswire: () => fetchRss("https://www.prnewswire.com/rss/news-releases-list.rss", { requireTicker: true }),
  "businesswire-ma": () => fetchRss("https://feed.businesswire.com/rss/home/?rss=G1QFDERJXkJeEFtRWA==", { requireTicker: false }),
  "fed-press": () => fetchRss("https://www.federalreserve.gov/feeds/press_all.xml", { requireTicker: false }),
  bls: () => fetchRss("https://www.bls.gov/feed/bls_latest.rss", { requireTicker: false }),
};

export type IngestResult = { source: string; fetched: number; inserted: number; error?: string };

export async function ingestNews(maxAgeHours = 24): Promise<IngestResult[]> {
  const ids = await ensureSources();
  const cutoff = Date.now() - maxAgeHours * 3600_000;
  const results = await Promise.all(
    Object.entries(FETCHERS).map(async ([key, fn]): Promise<IngestResult> => {
      try {
        const items = (await fn()).filter((i) => Date.parse(i.published_at) >= cutoff - 48 * 3600_000);
        let inserted = 0;
        const kind = SOURCES.find((s) => s.key === key)!.kind;
        for (const it of items) {
          const cls = classifyHeadline(`${it.headline} ${it.summary ?? ""}`);
          const category = it.category ?? (kind === "macro" ? "macro" : cls.category);
          const importance = it.importance ?? (kind === "macro" ? Math.max(cls.importance, 40) : cls.importance);
          const fresh = Date.parse(it.published_at) >= cutoff;
          const actionable = kind !== "macro" && !cls.noise && it.tickers.length > 0 && importance >= 45 && fresh;
          const r = await q(
            `insert into news_items (source_id, external_id, headline, summary, url, tickers, category, importance, actionable, published_at)
             values ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict (source_id, external_id) do nothing returning id`,
            [ids[key], it.external_id.slice(0, 300), it.headline.slice(0, 500), it.summary ?? null, it.url, it.tickers, category, importance, actionable, it.published_at],
          );
          inserted += r.length;
        }
        await q(`update sources set last_fetch_at = now(), last_error = null, items_seen = items_seen + $2 where key = $1`, [key, inserted]);
        return { source: key, fetched: items.length, inserted };
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        await q(`update sources set last_error = $2 where key = $1`, [key, msg.slice(0, 300)]);
        return { source: key, fetched: 0, inserted: 0, error: msg };
      }
    }),
  );
  return results;
}
