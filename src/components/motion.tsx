"use client";

import { animate, motion, useInView, useMotionValue, useReducedMotion, useTransform, type Variants } from "motion/react";
import { useEffect, useRef, useState } from "react";

const EASE = [0.16, 1, 0.3, 1] as const;

export function Stagger({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  const variants: Variants = {
    hidden: {},
    show: { transition: { staggerChildren: reduce ? 0 : 0.06, delayChildren: reduce ? 0 : delay } },
  };
  return (
    <motion.div className={className} variants={variants} initial="hidden" animate="show">
      {children}
    </motion.div>
  );
}

export function Item({ children, className, as = "div" }: { children: React.ReactNode; className?: string; as?: "div" | "section" | "li" }) {
  const reduce = useReducedMotion();
  const variants: Variants = {
    hidden: reduce ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.985, filter: "blur(4px)" },
    show: { opacity: 1, y: 0, scale: 1, filter: "blur(0px)", transition: { duration: reduce ? 0.01 : 0.7, ease: EASE } },
  };
  const C = motion[as];
  return (
    <C className={className} variants={variants}>
      {children}
    </C>
  );
}

export function FadeIn({ children, className, delay = 0 }: { children: React.ReactNode; className?: string; delay?: number }) {
  const reduce = useReducedMotion();
  return (
    <motion.div
      className={className}
      initial={reduce ? { opacity: 0 } : { opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, ease: EASE, delay }}
    >
      {children}
    </motion.div>
  );
}

/** Counts up to a figure once it scrolls into view. */
export function AnimatedNumber({ value, format, className }: { value: number; format: "usd" | "usd0" | "pct" | "int" | "dec2"; className?: string }) {
  const reduce = useReducedMotion();
  const ref = useRef<HTMLSpanElement>(null);
  const inView = useInView(ref, { once: true });
  const mv = useMotionValue(reduce ? value : 0);
  const text = useTransform(mv, (v) => fmt(v, format));
  const [, force] = useState(0);
  useEffect(() => {
    if (!inView) return;
    if (reduce) {
      mv.set(value);
      force((x) => x + 1);
      return;
    }
    const c = animate(mv, value, { duration: 1.3, ease: EASE });
    return () => c.stop();
  }, [inView, value, reduce, mv]);
  return (
    <motion.span ref={ref} className={className}>
      {text}
    </motion.span>
  );
}

function fmt(v: number, f: string) {
  switch (f) {
    case "usd":
      return (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    case "usd0":
      return (v < 0 ? "-$" : "$") + Math.abs(v).toLocaleString("en-US", { maximumFractionDigits: 0 });
    case "pct":
      return (v > 0 ? "+" : "") + v.toFixed(2) + "%";
    case "dec2":
      return v.toFixed(2);
    default:
      return Math.round(v).toLocaleString("en-US");
  }
}

export function Bar({ value, max = 100, className = "bg-lime" }: { value: number; max?: number; className?: string }) {
  const reduce = useReducedMotion();
  const w = Math.max(0, Math.min(100, (value / max) * 100));
  return (
    <div className="h-1.5 w-full rounded-full bg-panel-3 overflow-hidden">
      <motion.div
        className={`h-full rounded-full ${className}`}
        initial={{ width: reduce ? `${w}%` : 0 }}
        whileInView={{ width: `${w}%` }}
        viewport={{ once: true }}
        transition={{ duration: 1.1, ease: EASE }}
      />
    </div>
  );
}
