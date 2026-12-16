"use client";

import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Check, ChevronDown, KeyRound, Loader2, Mail, Play, RefreshCw, ShieldCheck, ShieldX, X, Zap } from "lucide-react";
import type { DecisionView, TradeView } from "@/lib/data";
import { istTime, pct, tone, usd } from "@/lib/format";
import { Chip, SourceLink, StatusChip } from "./ui";
import { useToast } from "./toast";

const EASE = [0.16, 1, 0.3, 1] as const;

/* ---------------- Modal ---------------- */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: React.ReactNode; children: React.ReactNode }) {
  const reduce = useReducedMotion();
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => {
      window.removeEventListener("keydown", k);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);
  return (
    <AnimatePresence>
      {open && (
        <motion.div className="fixed inset-0 z-[90] flex items-end justify-center p-0 sm:items-center sm:p-6" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
          <motion.div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
          <motion.div
            role="dialog"
            aria-modal="true"
            className="scrollbar-thin relative max-h-[88vh] w-full max-w-2xl overflow-y-auto rounded-t-[28px] border border-line-2 bg-panel p-6 shadow-2xl sm:rounded-[28px]"
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 40, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.45, ease: EASE }}
          >
            <div className="mb-4 flex items-start justify-between gap-4">
              <div className="text-lg font-medium">{title}</div>
              <button onClick={onClose} aria-label="Close" className="rounded-full p-1.5 text-mute transition-colors hover:bg-panel-3 hover:text-fg">
                <X className="h-5 w-5" />
              </button>
            </div>
            {children}
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* ---------------- Tabs ---------------- */
export function Tabs({ tabs }: { tabs: { id: string; label: string; badge?: string | number; content: React.ReactNode }[] }) {
  const [active, setActive] = useState(tabs[0].id);
  const reduce = useReducedMotion();
  const current = tabs.find((t) => t.id === active)!;
  return (
    <div>
      <div className="scrollbar-thin -mx-1 mb-5 flex gap-1 overflow-x-auto px-1" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            role="tab"
            aria-selected={t.id === active}
            onClick={() => setActive(t.id)}
            className={`relative whitespace-nowrap rounded-full px-4 py-2 text-[13px] transition-colors ${t.id === active ? "text-fg" : "text-mute hover:text-soft"}`}
          >
            {t.id === active && <motion.span layoutId="tab-bg" className="absolute inset-0 rounded-full border border-line-2 bg-panel-2" transition={{ type: "spring", stiffness: 400, damping: 34 }} />}
            <span className="relative">{t.label}</span>
            {t.badge !== undefined && <span className="num relative ml-2 rounded-full bg-panel-3 px-1.5 py-0.5 text-[10px] text-soft">{t.badge}</span>}
          </button>
        ))}
      </div>
      <AnimatePresence mode="wait">
        <motion.div key={active} initial={reduce ? { opacity: 0 } : { opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -6 }} transition={{ duration: 0.35, ease: EASE }}>
          {current.content}
        </motion.div>
      </AnimatePresence>
    </div>
  );
}

/* ---------------- Trades ---------------- */
export function TradeTable({ trades, scale = 1, showReason = true, plain = false }: { trades: TradeView[]; scale?: number; showReason?: boolean; plain?: boolean }) {
  const [sel, setSel] = useState<TradeView | null>(null);
  return (
    <>
      <div className="scrollbar-thin overflow-x-auto">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="eyebrow text-left">
              <th className="pb-3 pr-3 font-normal">Stock</th>
              <th className="pb-3 pr-3 font-normal">Status</th>
              <th className="pb-3 pr-3 text-right font-normal">{scale === 1 ? "Shares" : "Your shares"}</th>
              <th className="pb-3 pr-3 text-right font-normal">Bought at</th>
              <th className="pb-3 pr-3 text-right font-normal">Sold at</th>
              <th className="pb-3 pr-3 text-right font-normal">{scale === 1 ? "Profit / loss" : "Your profit / loss"}</th>
              {showReason && <th className="pb-3 font-normal">{plain ? "Why" : "Reason"}</th>}
            </tr>
          </thead>
          <tbody>
            {trades.map((t, i) => (
              <motion.tr
                key={t.id}
                initial={{ opacity: 0, y: 6 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ delay: Math.min(i * 0.025, 0.5), duration: 0.4 }}
                onClick={() => setSel(t)}
                className="cursor-pointer border-t border-line/70 transition-colors hover:bg-panel-2/60"
              >
                <td className="py-3 pr-3">
                  <div className="font-medium">{t.ticker}</div>
                  <div className="text-[11px] text-mute">{istTime(t.entryAt ?? t.createdAt)}</div>
                </td>
                <td className="py-3 pr-3">
                  <StatusChip status={t.status} />
                </td>
                <td className="num py-3 pr-3 text-right">{(t.qty * scale).toLocaleString("en-US", { maximumFractionDigits: scale === 1 ? 0 : 3 })}</td>
                <td className="num py-3 pr-3 text-right">{t.entryPrice ? usd(t.entryPrice) : "—"}</td>
                <td className="num py-3 pr-3 text-right">{t.exitPrice ? usd(t.exitPrice) : t.exitHardDate ? <span className="text-mute">by {t.exitHardDate}</span> : "—"}</td>
                <td className={`num py-3 pr-3 text-right ${tone(t.pnl ?? 0)}`}>
                  {t.pnl != null ? (
                    <>
                      {usd(t.pnl * scale)} <span className="text-[11px] opacity-80">({pct(t.pnlPct ?? 0)})</span>
                    </>
                  ) : (
                    "—"
                  )}
                </td>
                {showReason && <td className="max-w-[340px] py-3 text-[13px] text-soft"><span className="line-clamp-2">{t.rationale}</span></td>}
              </motion.tr>
            ))}
          </tbody>
        </table>
      </div>
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel ? <span>{sel.ticker} · trade #{sel.id}</span> : ""}>
        {sel && <TradeDetail t={sel} scale={scale} />}
      </Modal>
    </>
  );
}

function TradeDetail({ t, scale }: { t: TradeView; scale: number }) {
  return (
    <div className="space-y-5 text-sm">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label="Status" value={<StatusChip status={t.status} />} />
        <Stat label={scale === 1 ? "Shares" : "Your shares"} value={<span className="num">{(t.qty * scale).toFixed(scale === 1 ? 0 : 3)}</span>} />
        <Stat label="Bought" value={<span className="num">{t.entryPrice ? usd(t.entryPrice) : "pending"}</span>} />
        <Stat label="Sold" value={<span className="num">{t.exitPrice ? usd(t.exitPrice) : "—"}</span>} />
      </div>
      {t.pnl != null && (
        <div className={`rounded-2xl p-4 ${t.pnl >= 0 ? "bg-lime/10" : "bg-loss/10"}`}>
          <div className="eyebrow">Result</div>
          <div className={`num mt-1 text-2xl ${tone(t.pnl)}`}>
            {usd(t.pnl * scale)} <span className="text-base">({pct(t.pnlPct ?? 0)})</span>
          </div>
          {t.exitReason && <div className="mt-1 text-soft">{t.exitReason}</div>}
        </div>
      )}
      <div>
        <div className="eyebrow mb-2">Why the AI bought it</div>
        <p className="leading-relaxed text-soft">{t.rationale || "—"}</p>
        {t.confidence > 0 && <div className="mt-2 text-xs text-mute">Trust-adjusted confidence {(t.confidence * 100).toFixed(0)}%</div>}
      </div>
      <div>
        <div className="eyebrow mb-2">News it came from</div>
        <ul className="space-y-2">
          {t.news.map((n) => (
            <li key={n.id} className="rounded-xl border border-line p-3">
              <SourceLink href={n.url}>{n.headline}</SourceLink>
              <div className="mt-1 text-[11px] text-mute">{n.source}</div>
            </li>
          ))}
        </ul>
      </div>
      <div className="grid grid-cols-2 gap-3 text-xs text-mute">
        <div>Bought: {istTime(t.entryAt)}</div>
        <div>Sold: {istTime(t.exitAt)}</div>
        {t.exitHardDate && <div>Holding limit: sell by {t.exitHardDate}</div>}
      </div>
    </div>
  );
}

function Stat({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div className="rounded-xl bg-panel-2 p-3">
      <div className="eyebrow">{label}</div>
      <div className="mt-1">{value}</div>
    </div>
  );
}

/* ---------------- Decisions ---------------- */
export function DecisionList({ decisions }: { decisions: DecisionView[] }) {
  const [sel, setSel] = useState<DecisionView | null>(null);
  const [filter, setFilter] = useState<"all" | "executed" | "rejected" | "hold">("all");
  const list = decisions.filter((d) => filter === "all" || d.status === filter);
  return (
    <>
      <div className="mb-4 flex flex-wrap gap-2">
        {(["all", "executed", "rejected", "hold"] as const).map((f) => (
          <button key={f} onClick={() => setFilter(f)} className={`rounded-full px-3 py-1 text-xs transition-colors ${filter === f ? "bg-fg text-ink" : "border border-line text-soft hover:border-line-2"}`}>
            {f === "all" ? "All" : f === "executed" ? "Traded" : f === "rejected" ? "Blocked by risk" : "No trade"}
            <span className="num ml-1.5 opacity-60">{f === "all" ? decisions.length : decisions.filter((d) => d.status === f).length}</span>
          </button>
        ))}
      </div>
      <ul className="space-y-2">
        {list.slice(0, 80).map((d, i) => (
          <motion.li
            key={d.id}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: Math.min(i * 0.02, 0.4) }}
            onClick={() => setSel(d)}
            className="group cursor-pointer rounded-2xl border border-line bg-panel-2/40 p-4 transition-all hover:-translate-y-0.5 hover:border-line-2 hover:bg-panel-2"
          >
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{d.ticker}</span>
              <Chip variant={d.action === "buy" ? "lime" : d.action === "sell" ? "loss" : "outline"}>{d.action.toUpperCase()}</Chip>
              <StatusChip status={d.status} />
              <span className="num ml-auto text-xs text-mute">conf {(d.adjConfidence * 100).toFixed(0)}% · {istTime(d.createdAt)}</span>
            </div>
            <p className="mt-2 line-clamp-2 text-[13px] leading-relaxed text-soft">{d.rationale}</p>
            {d.statusReason && d.status !== "executed" && <p className="mt-1 line-clamp-1 text-[12px] text-mute">{d.statusReason}</p>}
          </motion.li>
        ))}
      </ul>
      <Modal open={!!sel} onClose={() => setSel(null)} title={sel ? <span>{sel.ticker} · AI decision #{sel.id}</span> : ""}>
        {sel && (
          <div className="space-y-5 text-sm">
            <div className="flex flex-wrap gap-2">
              <Chip variant={sel.action === "buy" ? "lime" : sel.action === "sell" ? "loss" : "outline"}>{sel.action.toUpperCase()}</Chip>
              <StatusChip status={sel.status} />
              {sel.model && <Chip variant="violet">{sel.model}</Chip>}
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <Stat label="Sentiment" value={<span className={`num ${tone(sel.sentiment)}`}>{sel.sentiment.toFixed(2)}</span>} />
              <Stat label="Relevance" value={<span className="num">{(sel.relevance * 100).toFixed(0)}%</span>} />
              <Stat label="Impact" value={<span className="num">{(sel.impact * 100).toFixed(0)}%</span>} />
              <Stat label="Confidence" value={<span className="num">{(sel.confidence * 100).toFixed(0)}% → {(sel.adjConfidence * 100).toFixed(0)}%</span>} />
            </div>
            <div>
              <div className="eyebrow mb-2">Written explanation</div>
              <p className="leading-relaxed text-soft">{sel.rationale}</p>
              <div className="mt-2 text-xs text-mute">Planned holding: {sel.horizon === 0 ? "same day" : `${sel.horizon} trading day(s)`}</div>
            </div>
            <div>
              <div className="eyebrow mb-2">Sources</div>
              <ul className="space-y-2">
                {sel.news.map((n) => (
                  <li key={n.id} className="rounded-xl border border-line p-3">
                    <SourceLink href={n.url}>{n.headline}</SourceLink>
                    <div className="mt-1 text-[11px] text-mute">
                      {n.source} · trust {(n.reliability * 100).toFixed(0)}%
                    </div>
                  </li>
                ))}
              </ul>
            </div>
            {sel.riskChecks && (
              <div>
                <div className="eyebrow mb-2">Risk validation ({sel.riskChecks.filter((c) => c.passed).length}/{sel.riskChecks.length} passed)</div>
                <ul className="grid gap-1.5 sm:grid-cols-2">
                  {sel.riskChecks.map((c) => (
                    <li key={c.name} className="flex items-start gap-2 rounded-lg bg-panel-2 px-3 py-2 text-xs">
                      {c.passed ? <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-lime" /> : <ShieldX className="mt-0.5 h-3.5 w-3.5 shrink-0 text-loss" />}
                      <span>
                        <span className="text-fg">{c.name.replace(/_/g, " ")}</span>
                        <span className="block text-mute">{c.detail}</span>
                      </span>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {sel.statusReason && <div className="rounded-xl bg-panel-2 p-3 text-xs text-soft">{sel.statusReason}</div>}
          </div>
        )}
      </Modal>
    </>
  );
}

/* ---------------- Expandable row ---------------- */
export function Expandable({ head, children }: { head: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="rounded-2xl border border-line">
      <button onClick={() => setOpen((o) => !o)} className="flex w-full items-center gap-3 p-4 text-left">
        <div className="min-w-0 flex-1">{head}</div>
        <motion.span animate={{ rotate: open ? 180 : 0 }}>
          <ChevronDown className="h-4 w-4 text-mute" />
        </motion.span>
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.35, ease: EASE }} className="overflow-hidden">
            <div className="border-t border-line p-4">{children}</div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

/* ---------------- Admin controls (Karthik) ---------------- */
function useAdminKey() {
  const [key, setKey] = useState("");
  useEffect(() => setKey(sessionStorage.getItem("al-admin") || ""), []);
  const save = (k: string) => {
    sessionStorage.setItem("al-admin", k);
    setKey(k);
  };
  return [key, save] as const;
}

export function AdminPanel() {
  const [key, setKey] = useAdminKey();
  const [draft, setDraft] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const toast = useToast();
  const router = useRouter();

  async function run(action: string, label: string) {
    setBusy(action);
    setDone(null);
    try {
      const res = await fetch("/api/admin/run", { method: "POST", headers: { "content-type": "application/json", "x-admin-key": key }, body: JSON.stringify({ action }) });
      const j = await res.json();
      if (!res.ok || j.error) throw new Error(j.error || `HTTP ${res.status}`);
      setDone(action);
      toast({ tone: "ok", title: `${label} complete`, body: j.summary || (j.sent ? "Report sent" : j.note) || "Done" });
      router.refresh();
    } catch (e) {
      toast({ tone: "error", title: `${label} failed`, body: (e as Error).message });
    } finally {
      setBusy(null);
      setTimeout(() => setDone(null), 2500);
    }
  }

  if (!key)
    return (
      <form
        onSubmit={(e) => {
          e.preventDefault();
          setKey(draft.trim());
        }}
        className="flex flex-wrap items-center gap-2"
      >
        <KeyRound className="h-4 w-4 text-mute" />
        <input type="password" value={draft} onChange={(e) => setDraft(e.target.value)} placeholder="Admin key for manual controls" className="min-w-0 flex-1 rounded-full border border-line bg-panel-2 px-4 py-2 text-sm outline-none transition-colors focus:border-lime/60" />
        <button className="rounded-full bg-fg px-4 py-2 text-sm text-ink transition-transform hover:scale-[1.03]">Unlock</button>
      </form>
    );

  const actions = [
    { id: "tick", label: "Run trading cycle now", icon: Play },
    { id: "news", label: "Scan news", icon: RefreshCw },
    { id: "inbox", label: "Check inbox", icon: Mail },
    { id: "report", label: "Send report now", icon: Zap },
  ];
  return (
    <div className="flex flex-wrap gap-2">
      {actions.map((a) => {
        const Icon = a.icon;
        const isBusy = busy === a.id;
        const isDone = done === a.id;
        return (
          <motion.button
            key={a.id}
            whileTap={{ scale: 0.96 }}
            disabled={!!busy}
            onClick={() => run(a.id, a.label)}
            className={`relative flex items-center gap-2 overflow-hidden rounded-full px-4 py-2 text-[13px] transition-colors disabled:opacity-60 ${a.id === "tick" ? "bg-lime text-lime-ink" : "border border-line-2 text-soft hover:text-fg"}`}
          >
            <AnimatePresence mode="wait" initial={false}>
              <motion.span key={isBusy ? "b" : isDone ? "d" : "i"} initial={{ opacity: 0, scale: 0.6 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0, scale: 0.6 }}>
                {isBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : isDone ? <Check className="h-4 w-4" /> : <Icon className="h-4 w-4" />}
              </motion.span>
            </AnimatePresence>
            {isBusy ? (a.id === "tick" ? "Executing…" : "Working…") : a.label}
          </motion.button>
        );
      })}
      <button onClick={() => setKey("")} className="rounded-full px-3 py-2 text-xs text-mute hover:text-fg">
        Lock
      </button>
    </div>
  );
}

export function FamilyEditor({ families }: { families: { id: number; name: string; contactName: string | null; ownershipPct: number | null; slug: string }[] }) {
  const [key] = useAdminKey();
  const [rows, setRows] = useState(families);
  const [saving, setSaving] = useState(false);
  const toast = useToast();
  const router = useRouter();
  const total = rows.reduce((s, r) => s + (r.ownershipPct ?? 0), 0);
  async function save() {
    setSaving(true);
    try {
      const res = await fetch("/api/admin/families", {
        method: "POST",
        headers: { "content-type": "application/json", "x-admin-key": key },
        body: JSON.stringify({ families: rows.map((r) => ({ id: r.id, name: r.name, contact_name: r.contactName, ownership_pct: r.ownershipPct })) }),
      });
      const j = await res.json();
      if (!res.ok) throw new Error(j.error);
      toast({ tone: "ok", title: "Family allocation saved", body: `Total allocated: ${total.toFixed(2)}%` });
      router.refresh();
    } catch (e) {
      toast({ tone: "error", title: "Could not save", body: (e as Error).message });
    } finally {
      setSaving(false);
    }
  }
  return (
    <div>
      <div className="scrollbar-thin overflow-x-auto">
        <table className="w-full min-w-[560px] text-sm">
          <thead>
            <tr className="eyebrow text-left">
              <th className="pb-2 font-normal">Family</th>
              <th className="pb-2 font-normal">Point of contact</th>
              <th className="pb-2 text-right font-normal">Ownership %</th>
              <th className="pb-2 text-right font-normal">Private link</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r, i) => (
              <tr key={r.id} className="border-t border-line/70">
                <td className="py-2 pr-2">
                  <input disabled={!key} value={r.name} onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1 outline-none focus:border-line-2 disabled:opacity-90" />
                </td>
                <td className="py-2 pr-2">
                  <input disabled={!key} value={r.contactName ?? ""} placeholder="—" onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, contactName: e.target.value || null } : x)))} className="w-full rounded-lg border border-transparent bg-transparent px-2 py-1 outline-none focus:border-line-2" />
                </td>
                <td className="py-2 text-right">
                  <input
                    disabled={!key}
                    type="number"
                    step="0.01"
                    min="0"
                    max="100"
                    value={r.ownershipPct ?? ""}
                    placeholder="not set"
                    onChange={(e) => setRows(rows.map((x, j) => (j === i ? { ...x, ownershipPct: e.target.value === "" ? null : Number(e.target.value) } : x)))}
                    className="num w-24 rounded-lg border border-line bg-panel-2 px-2 py-1 text-right outline-none focus:border-lime/60"
                  />
                </td>
                <td className="py-2 text-right">
                  <a href={`/family/${r.slug}`} className="text-xs text-violet hover:underline">
                    open
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <span className={`num text-sm ${total > 100 ? "text-loss" : "text-soft"}`}>Allocated: {total.toFixed(2)}% of 100%</span>
        {key ? (
          <button onClick={save} disabled={saving || total > 100} className="flex items-center gap-2 rounded-full bg-lime px-4 py-2 text-sm text-lime-ink disabled:opacity-50">
            {saving && <Loader2 className="h-4 w-4 animate-spin" />} Save allocation
          </button>
        ) : (
          <span className="text-xs text-mute">Unlock manual controls above to edit</span>
        )}
      </div>
    </div>
  );
}
