"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { motion, useReducedMotion } from "motion/react";
import { Anchor, Briefcase, Crown, Users } from "lucide-react";
import { ToastProvider } from "./toast";
import { relTime, istTime } from "@/lib/format";

export type ShellStatus = {
  alpaca: boolean;
  gemini: boolean;
  mail: boolean;
  lastOk: string | null;
  lastRunStatus: string | null;
  marketOpen: boolean | null;
};

const ROLES = [
  { href: "/karthik", label: "Investment Head", short: "Karthik", icon: Briefcase },
  { href: "/family", label: "Family View", short: "Family", icon: Users },
  { href: "/owner", label: "Owner", short: "Mr Anand", icon: Crown },
];

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <Link href="/" className="group flex items-center gap-2.5">
      <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-lime text-lime-ink transition-transform duration-500 group-hover:rotate-[-8deg]">
        <Anchor className="h-[18px] w-[18px]" strokeWidth={2.4} />
      </span>
      {!compact && (
        <span className="leading-none">
          <span className="block text-[15px] font-semibold tracking-tight">Anchorline</span>
          <span className="block text-[10px] uppercase tracking-[0.22em] text-mute">Capital · AI Desk</span>
        </span>
      )}
    </Link>
  );
}

export function RoleSwitcher() {
  const path = usePathname();
  const reduce = useReducedMotion();
  return (
    <nav className="flex items-center gap-1 rounded-full border border-line bg-panel/80 p-1 backdrop-blur" aria-label="Choose dashboard">
      {ROLES.map((r) => {
        const active = path.startsWith(r.href);
        const Icon = r.icon;
        return (
          <Link key={r.href} href={r.href} className={`relative flex items-center gap-2 rounded-full px-3 py-1.5 text-[13px] transition-colors sm:px-4 ${active ? "text-lime-ink" : "text-soft hover:text-fg"}`}>
            {active && <motion.span layoutId="role-pill" className="absolute inset-0 rounded-full bg-lime" transition={reduce ? { duration: 0 } : { type: "spring", stiffness: 380, damping: 32 }} />}
            <Icon className="relative h-3.5 w-3.5" />
            <span className="relative hidden sm:inline">{r.label}</span>
            <span className="relative sm:hidden">{r.short}</span>
          </Link>
        );
      })}
    </nav>
  );
}

export function SystemPulse({ s }: { s: ShellStatus }) {
  const live = s.alpaca && s.gemini;
  return (
    <div className="flex items-center gap-3 rounded-full border border-line bg-panel/80 py-1.5 pl-3 pr-4 text-[12px] backdrop-blur">
      <span className={`pulse-dot h-2 w-2 rounded-full ${live ? "bg-lime text-lime" : "bg-warn text-warn"}`} />
      <span className="text-soft">
        {live ? (s.marketOpen ? "AI desk trading · market open" : "AI desk on standby · market closed") : "Setup incomplete"}
      </span>
      <span className="hidden text-mute md:inline" title={istTime(s.lastOk)}>
        · last run {relTime(s.lastOk)}
      </span>
    </div>
  );
}

export function AppShell({ status, children, nav }: { status: ShellStatus; children: React.ReactNode; nav?: { id: string; label: string }[] }) {
  return (
    <ToastProvider>
      <div className="mx-auto max-w-[1440px] px-4 pb-20 sm:px-6 lg:px-8">
        <header className="sticky top-0 z-40 -mx-4 mb-6 flex flex-wrap items-center justify-between gap-3 border-b border-line/60 bg-base/75 px-4 py-3 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
          <Logo />
          <RoleSwitcher />
          <SystemPulse s={status} />
        </header>
        {nav && nav.length > 0 && (
          <div className="scrollbar-thin -mx-1 mb-6 flex gap-2 overflow-x-auto px-1 pb-1">
            {nav.map((n) => (
              <a key={n.id} href={`#${n.id}`} className="whitespace-nowrap rounded-full border border-line px-3.5 py-1.5 text-[12px] text-soft transition-colors hover:border-lime/50 hover:text-fg">
                {n.label}
              </a>
            ))}
          </div>
        )}
        <motion.main initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.4 }}>
          {children}
        </motion.main>
        <footer className="mt-16 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-6 text-[12px] text-mute">
          <span>Anchorline Capital · Alpaca paper trading only — no real money · Not investment advice</span>
          <span>
            Broker {s(status.alpaca)} · Gemini {s(status.gemini)} · Mailbox {s(status.mail)}
          </span>
        </footer>
      </div>
    </ToastProvider>
  );
}

const s = (b: boolean) => (b ? "connected" : "not connected");
