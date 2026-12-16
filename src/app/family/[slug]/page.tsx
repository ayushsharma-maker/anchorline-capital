import { notFound } from "next/navigation";
import { Lock } from "lucide-react";
import { getFamily, getPortfolio, getShellStatus, getStats, getTrades, START_CAPITAL } from "@/lib/data";
import { AppShell } from "@/components/shell";
import { AnimatedNumber, Bar, Item, Stagger } from "@/components/motion";
import { EquityChart } from "@/components/charts";
import { TradeTable } from "@/components/interactive";
import { Chip, Empty, SectionTitle } from "@/components/ui";
import { pct, tone, usd } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Family view — Anchorline Capital", robots: { index: false } };

export default async function FamilyPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const family = await getFamily(slug);
  if (!family) notFound();
  const [{ shell }, p, stats, trades] = await Promise.all([getShellStatus(), getPortfolio(), getStats(), getTrades()]);
  const share = family.ownershipPct; // null until Anchorline configures it — never assumed
  const k = share == null ? null : share / 100;
  const ret = p.connected ? ((p.equity - START_CAPITAL) / START_CAPITAL) * 100 : 0;
  const famStart = k == null ? null : START_CAPITAL * k;
  const famNow = k == null ? null : p.equity * k;
  const famPl = famNow != null && famStart != null ? famNow - famStart : null;
  const history = k == null ? p.history : p.history.map((h) => ({ t: h.t, equity: h.equity * k }));
  const closed = trades.filter((t) => t.status === "closed");
  const recent = trades.slice(0, 25);

  const story = (() => {
    const parts: string[] = [];
    if (!p.connected) return "Live portfolio figures are not available right now.";
    parts.push(`The pilot portfolio is ${ret >= 0 ? "up" : "down"} ${Math.abs(ret).toFixed(2)}% since it started with $100,000.`);
    if (stats.closed) parts.push(`${stats.closed} trade${stats.closed > 1 ? "s have" : " has"} been completed so far, ${stats.wins} of them at a profit.`);
    if (p.positions.length) parts.push(`Right now the money is spread across ${p.positions.length} compan${p.positions.length > 1 ? "ies" : "y"}, with no single one allowed to exceed 10% of the total.`);
    else parts.push("Right now everything is held as cash while the system waits for a clear opportunity.");
    parts.push("Every purchase is triggered by a specific news event and sold within three trading days.");
    return parts.join(" ");
  })();

  return (
    <AppShell status={shell}>
      <Stagger className="grid gap-4 lg:grid-cols-12">
        <Item className="card-paper relative overflow-hidden p-6 sm:p-8 lg:col-span-7">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] opacity-60">
            <Lock className="h-3 w-3" /> Private view · {family.name}
            {family.contactName ? ` · ${family.contactName}` : ""}
          </div>
          {k != null ? (
            <>
              <div className="mt-5 text-sm opacity-70">Your family&apos;s share is worth</div>
              <div className="num mt-1 text-[44px] font-medium leading-none tracking-tight sm:text-[56px]">{p.connected ? <AnimatedNumber value={famNow!} format="usd" /> : "—"}</div>
              <div className="mt-4 flex flex-wrap gap-2 text-sm">
                <span className="rounded-full bg-black px-3 py-1 text-white">
                  <span className="num">{share!.toFixed(2)}%</span> ownership
                </span>
                <span className={`rounded-full px-3 py-1 ${famPl! >= 0 ? "bg-lime text-lime-ink" : "bg-loss/20 text-[#a32020]"}`}>
                  <span className="num">
                    {usd(famPl!)} ({pct(ret)})
                  </span>
                </span>
                <span className="rounded-full bg-black/10 px-3 py-1">
                  started at <span className="num">{usd(famStart!, 0)}</span>
                </span>
              </div>
            </>
          ) : (
            <>
              <div className="mt-5 text-sm opacity-70">Your family&apos;s return so far</div>
              <div className={`num mt-1 text-[44px] font-medium leading-none tracking-tight sm:text-[56px]`}>{p.connected ? <AnimatedNumber value={ret} format="pct" /> : "—"}</div>
              <div className="mt-4 rounded-2xl bg-black/5 p-3 text-[13px] leading-relaxed opacity-80">
                Your family&apos;s ownership percentage has not been entered by Anchorline yet, so we show the return (which is the same for every family) rather than a dollar amount. Once it is set, this page shows the exact value of your share.
              </div>
            </>
          )}
        </Item>
        <Item className="card p-6 lg:col-span-5">
          <div className="eyebrow">In plain words</div>
          <p className="mt-3 text-[15px] leading-relaxed text-soft">{story}</p>
          <div className="mt-5 flex flex-wrap gap-2">
            <Chip variant="lime">Practice money only</Chip>
            <Chip variant="outline">Real market prices</Chip>
            <Chip variant="violet">AI-explained trades</Chip>
          </div>
        </Item>
        <Item className="card p-5 sm:p-6 lg:col-span-12">
          <SectionTitle eyebrow="Performance" title={k != null ? "How your share has grown" : "How the pilot portfolio has grown"} />
          <EquityChart data={history} baseline={famStart ?? START_CAPITAL} height={260} />
        </Item>
        <Item className="card p-5 sm:p-6 lg:col-span-12">
          <SectionTitle eyebrow="What you own right now" title="Holdings" right={<Chip variant="outline">{p.positions.length} companies</Chip>} />
          {p.positions.length ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {p.positions.map((x) => (
                <div key={x.symbol} className="rounded-2xl border border-line bg-panel-2/50 p-4 transition-colors hover:border-line-2">
                  <div className="flex items-baseline justify-between">
                    <span className="text-lg font-medium">{x.symbol}</span>
                    <span className={`num text-sm ${tone(x.pl)}`}>{pct(x.plPct)}</span>
                  </div>
                  <div className="num mt-1 text-sm text-soft">
                    {k != null ? `${usd(x.value * k)} of your share` : `${x.weightPct.toFixed(1)}% of the portfolio`}
                  </div>
                  <div className="my-3">
                    <Bar value={x.weightPct} max={10} />
                  </div>
                  {x.rationale && <p className="line-clamp-3 text-[13px] leading-relaxed text-mute">Why: {x.rationale}</p>}
                  {x.exitBy && <div className="mt-2 text-[11px] text-mute">Will be sold by {x.exitBy}</div>}
                </div>
              ))}
            </div>
          ) : (
            <Empty title="Everything is in cash right now" body="The system only buys when a specific piece of news gives a clear reason." />
          )}
        </Item>
        <Item className="card p-5 sm:p-6 lg:col-span-12">
          <SectionTitle eyebrow={k != null ? "Your share of each trade" : "Trades in the pilot portfolio"} title="Transactions" right={<span className="text-xs text-mute">{closed.length} completed · tap a row for the full story</span>} />
          {recent.length ? <TradeTable trades={recent} scale={k ?? 1} plain /> : <Empty title="No transactions yet" />}
        </Item>
      </Stagger>
      <p className="mt-6 text-center text-[11px] text-mute">This page shows only {family.name}&apos;s share. Other families&apos; details are private and never shown here.</p>
    </AppShell>
  );
}
