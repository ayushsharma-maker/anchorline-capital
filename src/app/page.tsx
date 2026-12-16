import Link from "next/link";
import { ArrowUpRight, Briefcase, Crown, Users } from "lucide-react";
import { getFamilies, getPortfolio, getShellStatus, getStats, START_CAPITAL } from "@/lib/data";
import { Logo, SystemPulse } from "@/components/shell";
import { AnimatedNumber, Item, Stagger } from "@/components/motion";
import { pct, tone } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function Home() {
  const [{ shell }, p, stats, families] = await Promise.all([getShellStatus(), getPortfolio(), getStats(), getFamilies()]);
  const rep = families[0];
  const ret = p.connected ? ((p.equity - START_CAPITAL) / START_CAPITAL) * 100 : 0;
  const roles = [
    {
      href: "/karthik",
      icon: Briefcase,
      who: "Karthik",
      role: "Investment Head",
      body: "Every trade and its reason, the news behind it, source trust, risk limits, daily AI cost, emails and rule changes.",
      cls: "card-lime",
    },
    {
      href: rep ? `/family/${rep.slug}` : "/family",
      icon: Users,
      who: rep?.name ?? "Family view",
      role: "Family point of contact",
      body: "Your family's share of the portfolio, what it is worth, what it holds and why — in plain language.",
      cls: "card-paper",
    },
    {
      href: "/owner",
      icon: Crown,
      who: "Mr Anand",
      role: "Owner",
      body: "The headline: starting capital versus today, total profit or loss, growth, holdings and a summary of AI activity.",
      cls: "card",
    },
  ];
  return (
    <div className="mx-auto flex min-h-screen max-w-[1280px] flex-col px-5 py-6 sm:px-8">
      <header className="flex flex-wrap items-center justify-between gap-4">
        <Logo />
        <SystemPulse s={shell} />
      </header>

      <Stagger className="mt-14 grid gap-10 lg:mt-20 lg:grid-cols-[1.1fr_1fr] lg:items-end">
        <Item>
          <div className="eyebrow">Family office · Coimbatore · US equities pilot</div>
          <h1 className="mt-4 text-[42px] font-light leading-[1.02] tracking-[-0.03em] sm:text-[64px]">
            News in.
            <br />
            <span className="text-lime">Reasoned</span> trades out.
          </h1>
          <p className="mt-5 max-w-lg text-[15px] leading-relaxed text-soft">
            An autonomous AI desk that reads filings and market news before every US open, trades a $100,000 Alpaca paper portfolio under hard risk limits, explains every decision and learns which sources to trust.
          </p>
        </Item>
        <Item className="card grid grid-cols-2 gap-px overflow-hidden p-0">
          {[
            { label: "Portfolio value", node: p.connected ? <AnimatedNumber value={p.equity} format="usd0" /> : <span className="text-mute">not connected</span> },
            { label: "Since start", node: p.connected ? <span className={tone(ret)}><AnimatedNumber value={ret} format="pct" /></span> : <span className="text-mute">—</span> },
            { label: "Completed trades", node: <AnimatedNumber value={stats.closed} format="int" /> },
            { label: "News items read", node: <AnimatedNumber value={stats.newsTotal} format="int" /> },
          ].map((k) => (
            <div key={k.label} className="bg-panel p-5 sm:p-6">
              <div className="eyebrow">{k.label}</div>
              <div className="num mt-2 text-2xl sm:text-3xl">{k.node}</div>
            </div>
          ))}
        </Item>
      </Stagger>

      <div className="mt-14">
        <div className="eyebrow mb-4">Choose your view</div>
        <Stagger className="grid gap-4 md:grid-cols-3" delay={0.2}>
          {roles.map((r) => {
            const Icon = r.icon;
            return (
              <Item key={r.href}>
                <Link href={r.href} className={`${r.cls} group relative flex h-full min-h-[260px] flex-col justify-between overflow-hidden p-6 transition-transform duration-500 hover:-translate-y-1`}>
                  <div className="flex items-start justify-between">
                    <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${r.cls === "card" ? "bg-panel-3" : "bg-black/10"}`}>
                      <Icon className="h-5 w-5" />
                    </span>
                    <span className={`flex h-10 w-10 items-center justify-center rounded-full transition-transform duration-500 group-hover:rotate-45 ${r.cls === "card" ? "bg-lime text-lime-ink" : "bg-black text-white"}`}>
                      <ArrowUpRight className="h-4 w-4" />
                    </span>
                  </div>
                  <div>
                    <div className={`text-[11px] uppercase tracking-[0.16em] ${r.cls === "card" ? "text-mute" : "opacity-60"}`}>{r.role}</div>
                    <div className="mt-1 text-2xl font-medium tracking-tight">{r.who}</div>
                    <p className={`mt-2 text-[13px] leading-relaxed ${r.cls === "card" ? "text-soft" : "opacity-75"}`}>{r.body}</p>
                  </div>
                </Link>
              </Item>
            );
          })}
        </Stagger>
      </div>

      <footer className="mt-auto pt-16 text-[12px] text-mute">
        Paper trading only, at real market prices with no real money. Pilot window 14–18 Dec 2026. {p.connected && <>Today&apos;s change {pct(p.lastEquity ? ((p.equity - p.lastEquity) / p.lastEquity) * 100 : 0)}.</>} Not investment advice.
      </footer>
    </div>
  );
}
