import { ExternalLink } from "lucide-react";
import { pct, tone } from "@/lib/format";

export function SectionTitle({ id, eyebrow, title, right }: { id?: string; eyebrow?: string; title: string; right?: React.ReactNode }) {
  return (
    <div id={id} className="mb-4 flex scroll-mt-28 flex-wrap items-end justify-between gap-3">
      <div>
        {eyebrow && <div className="eyebrow mb-1.5">{eyebrow}</div>}
        <h2 className="text-xl font-medium tracking-tight sm:text-2xl">{title}</h2>
      </div>
      {right}
    </div>
  );
}

export function Delta({ value, className = "" }: { value: number; className?: string }) {
  return <span className={`num ${tone(value)} ${className}`}>{pct(value)}</span>;
}

export function Chip({ children, variant = "default" }: { children: React.ReactNode; variant?: "default" | "lime" | "violet" | "loss" | "warn" | "outline" }) {
  const v = {
    default: "bg-panel-3 text-soft",
    lime: "bg-lime/15 text-lime",
    violet: "bg-violet/15 text-violet",
    loss: "bg-loss/15 text-loss",
    warn: "bg-warn/15 text-warn",
    outline: "border border-line-2 text-soft",
  }[variant];
  return <span className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${v}`}>{children}</span>;
}

export function StatusChip({ status }: { status: string }) {
  const map: Record<string, [string, "lime" | "violet" | "loss" | "warn" | "default" | "outline"]> = {
    open: ["Open", "lime"],
    pending_entry: ["Buying…", "violet"],
    pending_exit: ["Selling…", "violet"],
    closed: ["Closed", "default"],
    executed: ["Executed", "lime"],
    rejected: ["Blocked by risk", "loss"],
    hold: ["No trade", "outline"],
    failed: ["Failed", "warn"],
    proposed: ["Proposed", "violet"],
    sent: ["Sent", "lime"],
    applied: ["Applied", "lime"],
    ignored: ["Ignored", "outline"],
    no_change: ["No change", "outline"],
    ok: ["OK", "lime"],
    error: ["Error", "loss"],
    skipped: ["Skipped", "outline"],
    running: ["Running", "violet"],
  };
  const [label, v] = map[status] ?? [status, "default"];
  return <Chip variant={v}>{label}</Chip>;
}

export function SourceLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="group inline-flex items-start gap-1.5 text-soft transition-colors hover:text-lime">
      <span className="underline decoration-line-2 underline-offset-4 group-hover:decoration-lime/60">{children}</span>
      <ExternalLink className="mt-[3px] h-3 w-3 shrink-0 opacity-60" />
    </a>
  );
}

export function Empty({ title, body }: { title: string; body?: string }) {
  return (
    <div className="rounded-2xl border border-dashed border-line-2 p-8 text-center">
      <div className="text-sm text-soft">{title}</div>
      {body && <div className="mx-auto mt-1 max-w-md text-xs text-mute">{body}</div>}
    </div>
  );
}

export function SetupNotice({ items }: { items: { ok: boolean; label: string; help: string }[] }) {
  const missing = items.filter((i) => !i.ok);
  if (!missing.length) return null;
  return (
    <div className="card mb-6 border-warn/30 p-5">
      <div className="flex items-center gap-2 text-sm font-medium text-warn">Connection status — figures below are only shown when they come from the live broker</div>
      <ul className="mt-3 grid gap-2 text-sm sm:grid-cols-3">
        {items.map((i) => (
          <li key={i.label} className="flex items-start gap-2">
            <span className={`mt-1.5 h-2 w-2 shrink-0 rounded-full ${i.ok ? "bg-lime" : "bg-warn"}`} />
            <span>
              <span className="text-fg">{i.label}</span> <span className="text-mute">— {i.ok ? "connected" : i.help}</span>
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
