import { AlertTriangle, Bot, Cpu, Mail, Radar, ShieldCheck } from "lucide-react";
import {
  getActivity,
  getDailyCosts,
  getDecisions,
  getEmails,
  getFamilies,
  getNewsFeed,
  getPortfolio,
  getRulesView,
  getShellStatus,
  getSources,
  getStats,
  getTrades,
  START_CAPITAL,
} from "@/lib/data";
import { AppShell } from "@/components/shell";
import { AnimatedNumber, Bar, Item, Stagger } from "@/components/motion";
import { AllocationDonut, CostChart, EquityChart, TrustChart } from "@/components/charts";
import { AdminPanel, DecisionList, Expandable, FamilyEditor, Tabs, TradeTable } from "@/components/interactive";
import { Chip, Delta, Empty, SectionTitle, SetupNotice, SourceLink, StatusChip } from "@/components/ui";
import { istTime, pct, relTime, tone, usd } from "@/lib/format";

export const dynamic = "force-dynamic";
export const metadata = { title: "Karthik · Investment Head — Anchorline Capital" };

export default async function KarthikPage() {
  const [{ shell, status }, p, stats, trades, decisions, news, sources, rv, emails, costs, activity, families] = await Promise.all([
    getShellStatus(),
    getPortfolio(),
    getStats(),
    getTrades(),
    getDecisions(),
    getNewsFeed(100),
    getSources(),
    getRulesView(),
    getEmails(),
    getDailyCosts(),
    getActivity(),
    getFamilies(),
  ]);
  const rules = rv.rules;
  const ret = p.connected ? ((p.equity - START_CAPITAL) / START_CAPITAL) * 100 : 0;
  const dayPl = p.equity - p.lastEquity;
  const cashPct = p.equity ? (p.cash / p.equity) * 100 : 0;
  const maxW = Math.max(0, ...p.positions.map((x) => x.weightPct));
  const today = new Date().toLocaleDateString("en-CA", { timeZone: "America/New_York" });
  const costToday = costs.find((c) => c.day === today)?.cost ?? 0;
  const winRate = stats.closed ? (stats.wins / stats.closed) * 100 : 0;
  const closedTrades = trades.filter((t) => t.status === "closed");
  const nearExit = p.positions.filter((x) => x.exitBy && x.exitBy <= today);

  const overview = (
    <div className="grid gap-4 lg:grid-cols-[1.35fr_1fr]">
      <div className="card p-5 sm:p-6">
        <SectionTitle eyebrow="Live from Alpaca" title="Open positions" right={<Chip variant="outline">{p.positions.length} held</Chip>} />
        {p.positions.length ? (
          <div className="scrollbar-thin overflow-x-auto">
            <table className="w-full min-w-[620px] text-sm">
              <thead>
                <tr className="eyebrow text-left">
                  <th className="pb-3 font-normal">Stock</th>
                  <th className="pb-3 text-right font-normal">Value</th>
                  <th className="pb-3 text-right font-normal">Weight</th>
                  <th className="pb-3 text-right font-normal">P/L</th>
                  <th className="pb-3 text-right font-normal">Sell by</th>
                </tr>
              </thead>
              <tbody>
                {p.positions.map((x) => (
                  <tr key={x.symbol} className="border-t border-line/70">
                    <td className="py-3">
                      <div className="font-medium">{x.symbol}</div>
                      <div className="num text-[11px] text-mute">
                        {x.qty} @ {usd(x.entry)} → {usd(x.price)}
                      </div>
                    </td>
                    <td className="num py-3 text-right">{usd(x.value, 0)}</td>
                    <td className="py-3 text-right">
                      <div className="num">{x.weightPct.toFixed(1)}%</div>
                      <div className="ml-auto mt-1 w-20">
                        <Bar value={x.weightPct} max={rules.max_position_pct} className={x.weightPct > rules.max_position_pct ? "bg-loss" : "bg-lime"} />
                      </div>
                    </td>
                    <td className={`num py-3 text-right ${tone(x.pl)}`}>
                      {usd(x.pl)}
                      <div className="text-[11px]">{pct(x.plPct)}</div>
                    </td>
                    <td className="num py-3 text-right text-soft">{x.exitBy ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <Empty title={p.connected ? "No open positions — fully in cash" : "Broker not connected"} body={p.connected ? "The desk only buys when a specific news event passes the AI and every risk check." : undefined} />
        )}
      </div>
      <div className="card p-5 sm:p-6" id="risk">
        <SectionTitle eyebrow="Hard-coded limits" title="Risk monitor" right={rules.trading_enabled ? <Chip variant="lime">Entries ON</Chip> : <Chip variant="warn">Entries PAUSED</Chip>} />
        <div className="space-y-5">
          <RiskRow label="Largest single position" value={`${maxW.toFixed(1)}%`} limit={`cap ${rules.max_position_pct}%`} pctv={maxW} max={rules.max_position_pct} danger={maxW > rules.max_position_pct} />
          <RiskRow label="Cash available" value={`${cashPct.toFixed(1)}%`} limit={`reserve ≥ ${rules.min_cash_pct}% · never negative`} pctv={cashPct} max={100} danger={cashPct < rules.min_cash_pct} violet />
          <RiskRow label="Open positions" value={`${p.positions.length}`} limit={`max ${rules.max_open_positions}`} pctv={p.positions.length} max={rules.max_open_positions} danger={p.positions.length > rules.max_open_positions} />
          <div className="grid grid-cols-2 gap-3 text-sm">
            <Mini label="Holding limit" value={`${rules.max_hold_trading_days} trading days`} />
            <Mini label="Stop / take profit" value={`-${rules.stop_loss_pct}% / +${rules.take_profit_pct}%`} />
            <Mini label="Min AI confidence" value={`${(rules.min_confidence * 100).toFixed(0)}%`} />
            <Mini label="Pilot ends" value={rules.pilot_end_date} />
          </div>
          {nearExit.length > 0 && (
            <div className="flex items-start gap-2 rounded-xl bg-warn/10 p-3 text-xs text-warn">
              <AlertTriangle className="h-4 w-4 shrink-0" /> {nearExit.map((x) => x.symbol).join(", ")} reach the holding limit today and will be sold automatically.
            </div>
          )}
          <div className="rounded-xl bg-panel-2 p-3 text-xs leading-relaxed text-mute">
            Always enforced in code, whatever the AI or any email says: paper account only, long-only, no margin, a linked news source for every buy, no duplicate orders, cash can never go negative.
          </div>
        </div>
      </div>
    </div>
  );

  const decisionsTab = (
    <div className="card p-5 sm:p-6">
      <SectionTitle eyebrow="Gemini reasoning, audited" title="AI decisions" right={<span className="text-xs text-mute">Click any decision for its sources and risk checks</span>} />
      {decisions.length ? <DecisionList decisions={decisions} /> : <Empty title="No decisions yet" body="The AI evaluates fresh, company-specific news during US market hours (8:00 pm – 2:30 am IST)." />}
    </div>
  );

  const newsTab = (
    <div className="card scan p-5 sm:p-6">
      <SectionTitle
        eyebrow="Filings, newswires, macro"
        title="News intelligence"
        right={
          <span className="flex items-center gap-2 text-xs text-mute">
            <Radar className="h-3.5 w-3.5 text-lime" /> {stats.newsTotal} read · {stats.newsActionable} potentially actionable
          </span>
        }
      />
      {news.length ? (
        <ul className="divide-y divide-line/70">
          {news.map((n) => (
            <li key={n.id} className="grid gap-2 py-3 sm:grid-cols-[110px_1fr_auto] sm:items-start">
              <div className="text-[11px] text-mute">{istTime(n.publishedAt)}</div>
              <div className="min-w-0">
                <SourceLink href={n.url}>{n.headline}</SourceLink>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {n.tickers.slice(0, 4).map((t) => (
                    <Chip key={t} variant="outline">{t}</Chip>
                  ))}
                  {n.category && <Chip>{n.category}</Chip>}
                  {n.sector && <Chip variant="violet">{n.sector}</Chip>}
                  {n.actionable && <Chip variant="lime">actionable</Chip>}
                  {n.analyzed && <Chip variant="outline">AI-reviewed</Chip>}
                </div>
              </div>
              <div className="text-right text-[11px] text-mute">
                <div>{n.source}</div>
                <div className="num">importance {n.importance} · trust {(n.reliability * 100).toFixed(0)}%</div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <Empty title="No news ingested yet" body="The scanner runs every 10 minutes." />
      )}
    </div>
  );

  const sourcesTab = (
    <div className="grid gap-4 lg:grid-cols-[1fr_1.1fr]">
      <div className="card p-5 sm:p-6">
        <SectionTitle eyebrow="Learning engine" title="Source trust over time" />
        <TrustChart series={sources.map((s) => ({ name: s.name.split(" — ")[0].split(" (")[0], points: s.history }))} height={280} />
        <p className="mt-3 text-xs leading-relaxed text-mute">
          Each source&apos;s trust is a Beta-distribution estimate. When a trade closes, every source behind it gains (win) or loses (loss) trust, weighted by the size of the move. A source that keeps leading the desk wrong counts for less in future decisions.
        </p>
      </div>
      <div className="card p-5 sm:p-6">
        <SectionTitle eyebrow="Current scores" title="Source reliability" />
        <div className="space-y-2">
          {sources.map((s) => (
            <Expandable
              key={s.id}
              head={
                <div className="flex items-center gap-3">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm">{s.name}</div>
                    <div className="mt-1.5">
                      <Bar value={s.reliability * 100} className={s.reliability >= s.prior ? "bg-lime" : "bg-warn"} />
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="num text-lg">{(s.reliability * 100).toFixed(1)}%</div>
                    <Delta value={(s.reliability - s.prior) * 100} className="text-[11px]" />
                  </div>
                </div>
              }
            >
              <p className="text-xs text-soft">{s.description}</p>
              <div className="mt-3 grid grid-cols-3 gap-2 text-xs">
                <Mini label="Wins / losses" value={`${s.wins} / ${s.losses}`} />
                <Mini label="Items read" value={String(s.itemsSeen)} />
                <Mini label="Last fetch" value={relTime(s.lastFetchAt)} />
              </div>
              {s.lastError && <div className="mt-2 text-xs text-warn">Last error: {s.lastError}</div>}
              <ul className="mt-3 space-y-1 text-[11px] text-mute">
                {[...s.history].reverse().slice(0, 6).map((h, i) => (
                  <li key={i}>
                    {istTime(h.at)} — {(h.reliability * 100).toFixed(1)}% · {h.reason}
                  </li>
                ))}
              </ul>
              <div className="mt-2 text-[11px]">
                <SourceLink href={s.url}>Source homepage</SourceLink>
              </div>
            </Expandable>
          ))}
        </div>
      </div>
    </div>
  );

  const rulesTab = (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card p-5 sm:p-6">
        <SectionTitle eyebrow="Changed by email" title="Rule-change history" />
        {rv.changes.length ? (
          <ul className="space-y-2">
            {rv.changes.map((c) => (
              <li key={c.id} className="rounded-2xl border border-line p-4 text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <Chip variant="violet">{c.key}</Chip>
                  <span className="num text-xs text-mute">
                    {JSON.stringify(c.oldValue)} → <span className="text-lime">{JSON.stringify(c.newValue)}</span>
                  </span>
                  <span className="ml-auto text-[11px] text-mute">{istTime(c.at)}</span>
                </div>
                <p className="mt-2 text-xs text-soft">{c.summary}</p>
              </li>
            ))}
          </ul>
        ) : (
          <Empty title="No rule changes yet" body="When Karthik emails a change to the pilot's conditions, it is interpreted, checked against hard limits, applied and logged here." />
        )}
        <div className="mt-6">
          <div className="eyebrow mb-3">Rules in force</div>
          <ul className="divide-y divide-line/70 text-sm">
            {(Object.keys(rules) as (keyof typeof rules)[]).map((k) => (
              <li key={k} className="flex items-start justify-between gap-4 py-2">
                <span className="text-xs text-soft">{rv.descriptions[k]}</span>
                <span className="num shrink-0 text-right text-xs">{Array.isArray(rules[k]) ? ((rules[k] as string[]).join(", ") || "—") : String(rules[k])}</span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="card p-5 sm:p-6">
        <SectionTitle eyebrow={status.mailAddress ? `Mailbox ${status.mailAddress}` : "Mailbox not connected"} title="Email reports & instructions" />
        {emails.length ? (
          <div className="space-y-2">
            {emails.map((e) => (
              <Expandable
                key={e.id}
                head={
                  <div className="flex items-center gap-3">
                    <Mail className={`h-4 w-4 shrink-0 ${e.direction === "out" ? "text-lime" : "text-violet"}`} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm">{e.subject || "(no subject)"}</div>
                      <div className="text-[11px] text-mute">
                        {e.direction === "out" ? `to ${e.to}` : `from ${e.from}`} · {istTime(e.at)} · {e.kind.replace("_", " ")}
                      </div>
                    </div>
                    <StatusChip status={e.status} />
                  </div>
                }
              >
                {e.notes && <div className="mb-3 rounded-lg bg-panel-2 p-3 text-xs text-soft">{e.notes}</div>}
                <pre className="scrollbar-thin max-h-80 overflow-auto whitespace-pre-wrap font-mono text-[11.5px] leading-relaxed text-soft">{e.body}</pre>
              </Expandable>
            ))}
          </div>
        ) : (
          <Empty title="No emails yet" body="A pre-market report goes to squad_1@pg27.mesaschool.co every trading day between 6:00 and 8:00 pm IST, even on quiet days." />
        )}
      </div>
    </div>
  );

  const opsTab = (
    <div className="grid gap-4 lg:grid-cols-2">
      <div className="card p-5 sm:p-6">
        <SectionTitle eyebrow="Gemini token usage" title="Daily AI operating cost" right={<span className="num text-sm text-violet">{usd(stats.aiCostTotal, 4)} total</span>} />
        <CostChart data={costs} />
        <ul className="mt-4 divide-y divide-line/70 text-xs">
          {costs.slice(0, 7).map((c) => (
            <li key={c.day} className="num flex justify-between py-2 text-soft">
              <span>{c.day}</span>
              <span>
                {c.calls} calls · {c.tokens.toLocaleString()} tokens{c.failed ? ` · ${c.failed} failed` : ""} · <span className="text-fg">{usd(c.cost, 4)}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-[11px] text-mute">Estimated from tokens reported by Gemini × list price per million tokens. Hosting (Vercel), database (Neon) and broker (Alpaca paper) run on free tiers.</p>
      </div>
      <div className="card p-5 sm:p-6">
        <SectionTitle eyebrow="Autonomous scheduler" title="Execution log" right={<span className="text-xs text-mute">last success {istTime(status.lastOk)}</span>} />
        <ul className="space-y-1.5">
          {activity.runs.map((r) => (
            <li key={r.id} className="flex items-start gap-3 rounded-xl px-2 py-1.5 text-xs hover:bg-panel-2">
              <StatusChip status={r.status} />
              <div className="min-w-0 flex-1">
                <div className="truncate text-soft">{r.summary || r.job}</div>
                <div className="text-[11px] text-mute">
                  {r.job} · {istTime(r.startedAt)}
                </div>
              </div>
            </li>
          ))}
        </ul>
        <div className="eyebrow mb-2 mt-6">Activity</div>
        <ul className="space-y-1 text-xs">
          {activity.events.map((e) => (
            <li key={e.id} className="flex gap-2">
              <span className={`mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full ${e.level === "error" ? "bg-loss" : e.level === "warn" ? "bg-warn" : e.level === "trade" ? "bg-lime" : "bg-violet"}`} />
              <span className="text-soft">
                <span className="text-mute">{istTime(e.at)}</span> {e.message}
              </span>
            </li>
          ))}
        </ul>
      </div>
      <div className="card p-5 sm:p-6 lg:col-span-2">
        <SectionTitle eyebrow="Configurable — no allocation is assumed" title="Family ownership" />
        <FamilyEditor families={families} />
      </div>
    </div>
  );

  return (
    <AppShell status={shell}>
      <SetupNotice
        items={[
          { ok: status.alpaca, label: "Alpaca paper broker", help: status.alpacaError ?? "API keys not configured" },
          { ok: status.gemini, label: "Gemini Flash", help: "API key not configured" },
          { ok: status.mail, label: "System mailbox", help: "address / app password not configured" },
        ]}
      />
      <Stagger className="grid gap-4 lg:grid-cols-12">
        <Item className="card-lime relative overflow-hidden p-6 lg:col-span-5">
          <div className="text-[11px] uppercase tracking-[0.16em] opacity-60">Portfolio value · Alpaca paper</div>
          <div className="num mt-3 text-[44px] font-medium leading-none tracking-tight sm:text-[52px]">{p.connected ? <AnimatedNumber value={p.equity} format="usd" /> : "—"}</div>
          <div className="mt-4 flex flex-wrap gap-2 text-sm">
            <span className="rounded-full bg-black px-3 py-1 text-white">
              <span className="num">{p.connected ? pct(ret) : "—"}</span> since start
            </span>
            <span className="rounded-full bg-black/10 px-3 py-1">
              <span className="num">{p.connected ? usd(dayPl) : "—"}</span> today
            </span>
          </div>
          <div className="mt-6 grid grid-cols-3 gap-2 text-[12px]">
            <div>
              <div className="opacity-60">Cash</div>
              <div className="num text-base">{usd(p.cash, 0)}</div>
            </div>
            <div>
              <div className="opacity-60">Invested</div>
              <div className="num text-base">{usd(p.longValue, 0)}</div>
            </div>
            <div>
              <div className="opacity-60">Realised P/L</div>
              <div className="num text-base">{usd(stats.realized)}</div>
            </div>
          </div>
        </Item>
        <Item className="card p-5 lg:col-span-7">
          <div className="mb-2 flex items-center justify-between">
            <div className="eyebrow">Portfolio growth (hourly, from broker)</div>
            <Chip variant="outline">start $100,000</Chip>
          </div>
          <EquityChart data={p.history} baseline={START_CAPITAL} height={220} />
        </Item>
        <Kpi className="lg:col-span-3" icon={<ShieldCheck className="h-4 w-4" />} label="Completed trades" value={<AnimatedNumber value={stats.closed} format="int" />} sub={<><Bar value={stats.closed} max={20} className="bg-violet" /><span className="mt-1.5 block">{Math.min(stats.closed, 20)}/20 needed for committee review</span></>} />
        <Kpi className="lg:col-span-3" icon={<Bot className="h-4 w-4" />} label="Win rate" value={<AnimatedNumber value={winRate} format="dec2" />} unit="%" sub={`${stats.wins} winners · avg ${pct(stats.avgPct)}`} />
        <Kpi className="lg:col-span-3" icon={<Cpu className="h-4 w-4" />} label="AI cost today" value={<AnimatedNumber value={costToday} format="dec2" />} unit="$" unitFirst sub={`${usd(stats.aiCostTotal, 3)} since launch`} />
        <Kpi className="lg:col-span-3" icon={<Radar className="h-4 w-4" />} label="AI decisions" value={<AnimatedNumber value={stats.decisions} format="int" />} sub={`${stats.executed} traded · ${stats.rejected} blocked · ${stats.holds} passed`} />
        <Item className="card p-5 lg:col-span-12">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <div className="eyebrow">Manual controls (optional — the desk runs on its own every 10 minutes)</div>
              <div className="mt-1 text-xs text-mute">
                Last successful run {istTime(status.lastOk)} · last run status {status.lastRun ? <StatusChip status={status.lastRun.status} /> : "—"}
              </div>
            </div>
            <AdminPanel />
          </div>
        </Item>
      </Stagger>

      <div className="mt-8">
        <Tabs
          tabs={[
            { id: "overview", label: "Positions & risk", badge: p.positions.length, content: overview },
            {
              id: "trades",
              label: "All trades",
              badge: trades.length,
              content: (
                <div className="card p-5 sm:p-6">
                  <SectionTitle eyebrow="Entries and exits with reasons" title="Trade & order history" right={<span className="text-xs text-mute">{closedTrades.length} closed · realised {usd(stats.realized)}</span>} />
                  {trades.length ? <TradeTable trades={trades} /> : <Empty title="No trades yet" body="Every position will appear here with its reason and the news it came from." />}
                </div>
              ),
            },
            { id: "decisions", label: "AI decisions", badge: decisions.length, content: decisionsTab },
            { id: "news", label: "News intelligence", badge: news.length, content: newsTab },
            { id: "sources", label: "Source trust", content: sourcesTab },
            { id: "rules", label: "Rules & email", badge: rv.changes.length || undefined, content: rulesTab },
            { id: "ops", label: "Costs & operations", content: opsTab },
          ]}
        />
      </div>
      {p.positions.length > 0 && (
        <div className="card mt-4 p-5 sm:p-6">
          <SectionTitle eyebrow="Where the money is" title="Allocation" />
          <AllocationDonut slices={[...p.positions.map((x) => ({ name: x.symbol, value: x.value })), { name: "Cash", value: Math.max(0, p.cash) }]} centerLabel="Equity" centerValue={usd(p.equity, 0)} />
        </div>
      )}
    </AppShell>
  );
}

function Kpi({ icon, label, value, sub, unit, unitFirst, className = "" }: { icon: React.ReactNode; label: string; value: React.ReactNode; sub: React.ReactNode; unit?: string; unitFirst?: boolean; className?: string }) {
  return (
    <Item className={`card p-5 transition-colors hover:border-line-2 ${className}`}>
      <div className="flex items-center gap-2 text-mute">
        <span className="flex h-7 w-7 items-center justify-center rounded-full bg-panel-3 text-lime">{icon}</span>
        <span className="eyebrow">{label}</span>
      </div>
      <div className="num mt-4 text-3xl">
        {unitFirst && unit}
        {value}
        {!unitFirst && unit}
      </div>
      <div className="mt-2 text-xs text-mute">{sub}</div>
    </Item>
  );
}

function RiskRow({ label, value, limit, pctv, max, danger, violet }: { label: string; value: string; limit: string; pctv: number; max: number; danger: boolean; violet?: boolean }) {
  return (
    <div>
      <div className="mb-1.5 flex items-baseline justify-between text-sm">
        <span className="text-soft">{label}</span>
        <span>
          <span className={`num ${danger ? "text-loss" : ""}`}>{value}</span> <span className="text-[11px] text-mute">{limit}</span>
        </span>
      </div>
      <Bar value={pctv} max={max} className={danger ? "bg-loss" : violet ? "bg-violet" : "bg-lime"} />
    </div>
  );
}

function Mini({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-xl bg-panel-2 p-2.5">
      <div className="text-[10px] uppercase tracking-wider text-mute">{label}</div>
      <div className="num mt-0.5 text-xs">{value}</div>
    </div>
  );
}
