import { describe, expect, it } from "vitest";
import { updateBeta, outcomeWeight } from "@/lib/learning";
import { trustAdjusted } from "@/lib/decide";
import { classifyHeadline, extractTickers } from "@/lib/news/classify";

describe("learning engine", () => {
  it("raises trust after a win and lowers it after a loss", () => {
    const a = 6.5, b = 3.5, r0 = a / (a + b);
    const w = updateBeta(a, b, 2.4);
    expect(w.result).toBe("win");
    expect(w.alpha / (w.alpha + w.beta)).toBeGreaterThan(r0);
    const l = updateBeta(a, b, -3);
    expect(l.result).toBe("loss");
    expect(l.alpha / (l.alpha + l.beta)).toBeLessThan(r0);
  });
  it("weights bigger moves more, capped", () => {
    expect(outcomeWeight(4)).toBeGreaterThan(outcomeWeight(0.5));
    expect(outcomeWeight(50)).toBe(1.5);
  });
  it("a source that keeps being wrong ends up counting for less", () => {
    let a = 6, b = 4;
    for (let i = 0; i < 5; i++) ({ alpha: a, beta: b } = updateBeta(a, b, -2));
    expect(a / (a + b)).toBeLessThan(0.45);
    expect(trustAdjusted(0.8, [a / (a + b)])).toBeLessThan(trustAdjusted(0.8, [0.8]));
  });
});

describe("news triage", () => {
  it("classifies catalysts and filters law-firm noise", () => {
    expect(classifyHeadline("Acme to acquire Beta in $2B deal").category).toBe("m&a");
    expect(classifyHeadline("Acme raises full-year guidance").category).toBe("guidance");
    expect(classifyHeadline("SHAREHOLDER ALERT: Rosen Law Firm announces investigation").noise).toBe(true);
  });
  it("extracts exchange tickers from press releases", () => {
    expect(extractTickers("Acme Corp. (NASDAQ: ACME) and Beta Inc (NYSE: BTA) today announced")).toEqual(["ACME", "BTA"]);
  });
});
