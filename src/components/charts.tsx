"use client";

import { useReducedMotion } from "motion/react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

const LIME = "#d4ff3a";
const VIOLET = "#8f7cf8";
const LINE = "#262830";
const MUTE = "#8b909c";
const PALETTE = [LIME, VIOLET, "#5fd3c6", "#ffb547", "#ff8fb1", "#7fb0ff", "#c9a2ff", "#a3e08a"];

const tooltipStyle = {
  background: "#1a1b20",
  border: "1px solid #33363f",
  borderRadius: 14,
  color: "#f3f4ef",
  fontSize: 12,
  boxShadow: "0 12px 40px rgba(0,0,0,.45)",
};

const shortDate = (t: number) => new Date(t).toLocaleDateString("en-IN", { day: "2-digit", month: "short", timeZone: "Asia/Kolkata" });

export function EquityChart({ data, baseline, height = 260, light = false }: { data: { t: number; equity: number }[]; baseline: number; height?: number; light?: boolean }) {
  const reduce = useReducedMotion();
  if (data.length < 2) return <ChartEmpty height={height} text="The growth chart fills in as the broker records portfolio values during market hours." />;
  const min = Math.min(baseline, ...data.map((d) => d.equity));
  const max = Math.max(baseline, ...data.map((d) => d.equity));
  const pad = Math.max(50, (max - min) * 0.15);
  const up = data[data.length - 1].equity >= baseline;
  const stroke = light ? (up ? "#4a6b00" : "#c43c3c") : up ? LIME : "#ff6f6f";
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <AreaChart data={data} margin={{ top: 8, right: 8, bottom: 0, left: 0 }}>
          <defs>
            <linearGradient id={`eq-${light ? "l" : "d"}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={stroke} stopOpacity={0.35} />
              <stop offset="100%" stopColor={stroke} stopOpacity={0} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke={light ? "#dcdcd5" : LINE} vertical={false} strokeDasharray="3 6" />
          <XAxis dataKey="t" tickFormatter={shortDate} stroke={MUTE} tickLine={false} axisLine={false} fontSize={11} minTickGap={40} />
          <YAxis
            domain={[min - pad, max + pad]}
            tickFormatter={(v) => `$${(v / 1000).toFixed(1)}k`}
            stroke={MUTE}
            tickLine={false}
            axisLine={false}
            fontSize={11}
            width={56}
          />
          <ReferenceLine y={baseline} stroke={light ? "#9a9a92" : "#4a4d57"} strokeDasharray="4 4" label={{ value: "Start $100k", fill: MUTE, fontSize: 10, position: "insideTopLeft" }} />
          <Tooltip
            contentStyle={tooltipStyle}
            labelFormatter={(t) => new Date(Number(t)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata", day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" }) + " IST"}
            formatter={(v) => [`$${Number(v).toLocaleString("en-US", { maximumFractionDigits: 2 })}`, "Portfolio value"]}
          />
          <Area type="monotone" dataKey="equity" stroke={stroke} strokeWidth={2.2} fill={`url(#eq-${light ? "l" : "d"})`} isAnimationActive={!reduce} animationDuration={1600} animationEasing="ease-out" />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  );
}

export function TrustChart({ series, height = 240 }: { series: { name: string; points: { at: string; reliability: number }[] }[]; height?: number }) {
  const reduce = useReducedMotion();
  const times = Array.from(new Set(series.flatMap((s) => s.points.map((p) => p.at)))).sort();
  if (!times.length) return <ChartEmpty height={height} text="Trust history appears after the first trades close." />;
  // step-forward fill so every series has a value at every event
  const rows = times.map((at) => {
    const row: Record<string, number | string> = { at };
    for (const s of series) {
      const last = [...s.points].filter((p) => p.at <= at).pop();
      if (last) row[s.name] = Math.round(last.reliability * 1000) / 10;
    }
    return row;
  });
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <LineChart data={rows} margin={{ top: 8, right: 12, bottom: 0, left: -8 }}>
          <CartesianGrid stroke={LINE} vertical={false} strokeDasharray="3 6" />
          <XAxis dataKey="at" tickFormatter={(a) => shortDate(Date.parse(a))} stroke={MUTE} tickLine={false} axisLine={false} fontSize={11} minTickGap={40} />
          <YAxis domain={[30, 100]} tickFormatter={(v) => `${v}%`} stroke={MUTE} tickLine={false} axisLine={false} fontSize={11} />
          <Tooltip contentStyle={tooltipStyle} labelFormatter={(a) => new Date(String(a)).toLocaleString("en-IN", { timeZone: "Asia/Kolkata" })} formatter={(v, n) => [`${v}%`, n]} />
          {series.map((s, i) => (
            <Line key={s.name} type="stepAfter" dataKey={s.name} stroke={PALETTE[i % PALETTE.length]} strokeWidth={2} dot={false} isAnimationActive={!reduce} animationDuration={1400} connectNulls />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  );
}

export function CostChart({ data, height = 200 }: { data: { day: string; cost: number; calls: number }[]; height?: number }) {
  const reduce = useReducedMotion();
  if (!data.length) return <ChartEmpty height={height} text="No AI calls recorded yet." />;
  const rows = [...data].reverse();
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer>
        <BarChart data={rows} margin={{ top: 8, right: 8, bottom: 0, left: -6 }}>
          <CartesianGrid stroke={LINE} vertical={false} strokeDasharray="3 6" />
          <XAxis dataKey="day" tickFormatter={(d) => String(d).slice(5)} stroke={MUTE} tickLine={false} axisLine={false} fontSize={11} />
          <YAxis tickFormatter={(v) => `$${Number(v).toFixed(3)}`} stroke={MUTE} tickLine={false} axisLine={false} fontSize={11} width={60} />
          <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "rgba(255,255,255,0.03)" }} formatter={(v, n) => (n === "cost" ? [`$${Number(v).toFixed(4)}`, "AI cost"] : [v, n])} />
          <Bar dataKey="cost" radius={[8, 8, 3, 3]} fill={VIOLET} isAnimationActive={!reduce} animationDuration={1100} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function AllocationDonut({ slices, height = 220, centerLabel, centerValue }: { slices: { name: string; value: number }[]; height?: number; centerLabel: string; centerValue: string }) {
  const reduce = useReducedMotion();
  const data = slices.filter((s) => s.value > 0);
  return (
    <div style={{ height }} className="relative w-full">
      <ResponsiveContainer>
        <PieChart>
          <Pie data={data} dataKey="value" nameKey="name" innerRadius="68%" outerRadius="92%" paddingAngle={2.5} stroke="none" isAnimationActive={!reduce} animationDuration={1200} cornerRadius={6}>
            {data.map((s, i) => (
              <Cell key={s.name} fill={s.name === "Cash" ? "#33363f" : PALETTE[i % PALETTE.length]} />
            ))}
          </Pie>
          <Tooltip contentStyle={tooltipStyle} formatter={(v, n) => [`$${Number(v).toLocaleString("en-US", { maximumFractionDigits: 0 })}`, n]} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
        <div className="eyebrow">{centerLabel}</div>
        <div className="num text-xl mt-1">{centerValue}</div>
      </div>
    </div>
  );
}

export function ChartEmpty({ height, text }: { height: number; text: string }) {
  return (
    <div style={{ height }} className="grid-lines relative flex w-full items-center justify-center overflow-hidden rounded-2xl border border-line/70">
      <div className="absolute inset-0 bg-gradient-to-b from-panel/40 to-panel" />
      <p className="relative max-w-xs text-center text-sm text-mute">{text}</p>
    </div>
  );
}
