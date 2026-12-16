import { getDecisions, getPortfolio, getRulesView, getShellStatus, getStats, getTrades, START_CAPITAL } from "@/lib/data";
import { AppShell } from "@/components/shell";
import { AnimatedNumber, Bar, Item, Stagger } from "@/components/motion";
import { AllocationDonut, EquityChart } from "@/components/charts";
import { TradeTable } from "@/components/interactive";
import { Chip, Empty, SectionTitle, SetupNotice } from "@/components/ui";
import { pct, tone, usd } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Mr Anand · Owner — Anchorline Capital" };

export default async function OwnerPage() {
  const [{ shell, status }, p, stats, trades, decisions, rv] = await Promise.all([getShellStatus(), getPortfolio(), getStats(), getTrades(), getDecisions(200), getRulesView()]);
  const pl = p.connected ? p.equity - START_CAPITAL : 0;
  const ret = (pl / START_CAPITAL) * 100;
  const closed = trades.filter((t) => t.status === "closed");
  const best = [...closed].sort((a, b) => (b.pnl ?? 0) - (a.pnl ?? 0))[0];
  const worst = [...closed].sort((a, b) => (a.pnl ?? 0) - (b.pnl ?? 0))[0];
  const maxW = Math.max(0, ...p.positions.map((x) => x.weightPct));
  const rules = rv.rules;

  return (
    <AppShell status={shell}>
      <SetupNotice items={[{ ok: status.alpaca, label: "Alpaca paper broker", help: "not connected" }, { ok: status.gemini, label: "Gemini Flash", help: "not connected" }, { ok: status.mail, label: "Mailbox", help: "not connected" }]} />
      <Stagger className="grid gap-4 lg:grid-cols-12">
        <Item className="card relative overflow-hidden p-6 sm:p-8 lg:col-span-12">
          <div className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-lime/10 blur-3xl" />
          <div className="eyebrow">Mr Anand · portfolio summary</div>
          <div className="mt-6 grid gap-8 md:grid-cols-3">
            <div>
              <div className="text-sm text-mute">Started with</div>
              <div className="num mt-1 text-3xl text-soft">{usd(START_CAPITAL, 0)}</div>
            </div>
            <div>
              <div className="text-sm text-mute">Worth today</div>
              <div className="num mt-1 text-4xl sm:text-5xl">{p.connected ? <AnimatedNumber value={p.equity} format="usd" /> : "—"}</div>
            </div>
            <div>
              <div className="text-sm text-mute">Total profit / loss</div>
              <div className={`num mt-1 text-4xl sm:text-5xl ${tone(pl)}`}>{p.connected ? <AnimatedNumber value={pl} format="usd" /> : "—"}</div>
              <div className={`num mt-1 text-sm ${tone(ret)}`}>{p.connected ? pct(ret) : ""}</div>
            </div>
          </div>
        </Item>
        <Item className="card p-5 sm:p-6 lg:col-span-8">
          <SectionTitle eyebrow="From the broker" title="Portfolio growth" />
          <EquityChart data={p.history} baseline={START_CAPITAL} height={300} />
        </Item>
        <Item className="card-paper p-5 sm:p-6 lg:col-span-4">
          <div className="text-[11px] uppercase tracking-[0.16em] opacity-60">What the AI did</div>
          <div className="mt-4 space-y-4">
            <Line label="News items read" value={stats.newsTotal.toLocaleString()} />
            <Line label="Stocks evaluated by AI" value={stats.decisions.toLocaleString()} />
            <Line label="Trades placed" value={(stats.closed + stats.open).toLocaleString()} />
            <Line label="Blocked by risk rules" value={stats.rejected.toLocaleString()} />
            <Line label="Completed trades" value={`${stats.closed} (${stats.wins} profitable)`} />
            <Line label="AI running cost" value={usd(stats.aiCostTotal, 2)} />
          </div>
          <p className="mt-5 text-[12px] leading-relaxed opacity-70">
            The desk is selective by design: the committee would rather see no trade than a trade without a good reason. {decisions.length ? `Of the last ${decisions.length} stocks it looked at, it traded ${decisions.filter((d) => d.status === "executed" && d.action === "buy").length}.` : ""}
          </p>
        </Item>
        <Item className="card p-5 sm:p-6 lg:col-span-5">
          <SectionTitle eyebrow="Right now" title="Current holdings" right={<Chip variant="outline">{p.positions.length}</Chip>} />
          {p.positions.length ? (
            <>
              <AllocationDonut slices={[...p.positions.map((x) => ({ name: x.symbol, value: x.value })), { name: "Cash", value: Math.max(0, p.cash) }]} centerLabel="Invested" centerValue={`${((p.longValue / (p.equity || 1)) * 100).toFixed(0)}%`} />
              <ul className="mt-4 divide-y divide-line/70 text-sm">
                {p.positions.map((x) => (
                  <li key={x.symbol} className="flex items-center justify-between py-2">
                    <span className="font-medium">{x.symbol}</span>
                    <span className="num text-soft">{usd(x.value, 0)}</span>
                    <span className={`num ${tone(x.pl)}`}>{pct(x.plPct)}</span>
                  </li>
                ))}
              </ul>
            </>
          ) : (
            <Empty title="Fully in cash" body={p.connected ? `${usd(p.cash, 0)} uninvested, waiting for a strong news catalyst.` : "Broker not connected."} />
          )}
        </Item>
        <Item className="card p-5 sm:p-6 lg:col-span-7">
          <SectionTitle eyebrow="Guard-rails" title="Risk overview" />
          <div className="grid gap-5 sm:grid-cols-2">
            <Risk label="Biggest single stock" value={`${maxW.toFixed(1)}%`} note={`limit ${rules.max_position_pct}% of the portfolio`} v={maxW} max={rules.max_position_pct} />
            <Risk label="Cash in hand" value={p.connected ? usd(p.cash, 0) : "—"} note="can never go below zero" v={p.equity ? (p.cash / p.equity) * 100 : 0} max={100} />
            <Risk label="Longest a stock is held" value={`${rules.max_hold_trading_days} days`} note="every position is sold within this" v={rules.max_hold_trading_days} max={5} />
            <Risk label="Automatic stop-loss" value={`-${rules.stop_loss_pct}%`} note="a falling position is cut early" v={rules.stop_loss_pct} max={10} />
          </div>
          <p className="mt-5 text-xs leading-relaxed text-mute">
            The system never puts everything into one idea — even on the hottest day, no stock may exceed {rules.max_position_pct}% of the portfolio, so one bad decision cannot wipe it out.
          </p>
          {(best || worst) && (
            <div className="mt-5 grid grid-cols-2 gap-3 text-sm">
              {best && (
                <div className="rounded-2xl bg-lime/10 p-3">
                  <div className="eyebrow">Best trade</div>
                  <div className="mt-1">
                    {best.ticker} <span className="num text-lime">{usd(best.pnl ?? 0)}</span>
                  </div>
                </div>
              )}
              {worst && (
                <div className="rounded-2xl bg-loss/10 p-3">
                  <div className="eyebrow">Worst trade</div>
                  <div className="mt-1">
                    {worst.ticker} <span className={`num ${tone(worst.pnl ?? 0)}`}>{usd(worst.pnl ?? 0)}</span>
                  </div>
                </div>
              )}
            </div>
          )}
        </Item>
        <Item className="card p-5 sm:p-6 lg:col-span-12">
          <SectionTitle eyebrow="Bought and sold" title="Closed trades" right={<span className="num text-sm text-soft">realised {usd(stats.realized)}</span>} />
          {closed.length ? <TradeTable trades={closed} /> : <Empty title="No completed trades yet" />}
        </Item>
      </Stagger>
    </AppShell>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-baseline justify-between border-b border-black/10 pb-3">
      <span className="text-sm opacity-70">{label}</span>
      <span className="num text-lg">{value}</span>
    </div>
  );
}

function Risk({ label, value, note, v, max }: { label: string; value: string; note: string; v: number; max: number }) {
  return (
    <div>
      <div className="flex items-baseline justify-between">
        <span className="text-sm text-soft">{label}</span>
        <span className="num">{value}</span>
      </div>
      <div className="my-2">
        <Bar value={v} max={max} />
      </div>
      <div className="text-[11px] text-mute">{note}</div>
    </div>
  );
}
