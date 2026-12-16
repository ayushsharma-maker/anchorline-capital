/** Fast, deterministic first-pass triage of headlines before anything is sent to the AI. */
const RULES: { re: RegExp; category: string; score: number }[] = [
  { re: /\b(bankrupt|chapter 11|delist|going concern)\b/i, category: "distress", score: 85 },
  { re: /\b(fda (approv|clear)|approval|approves|cleared by|breakthrough designation|phase (2|3|ii|iii)|topline)\b/i, category: "regulatory/clinical", score: 75 },
  { re: /\b(to acquire|acquisition|acquires|merger|buyout|takeover|tender offer|definitive agreement|to be acquired)\b/i, category: "m&a", score: 75 },
  { re: /\b(raises?|lifts?|boosts?|cuts?|lowers?|reaffirms?|withdraws?) (its )?(full[- ]year |fy|annual |q\d )?(guidance|outlook|forecast)\b/i, category: "guidance", score: 75 },
  { re: /\b(earnings|eps|revenue|results|quarterly|q[1-4]\b|beats|misses|tops estimates)\b/i, category: "earnings", score: 60 },
  { re: /\b(upgrade[sd]?|downgrade[sd]?|price target|initiates coverage|overweight|underweight|outperform)\b/i, category: "analyst", score: 50 },
  { re: /\b(buyback|repurchase|special dividend|dividend (increase|hike))\b/i, category: "capital return", score: 55 },
  { re: /\b(offering|dilut|convertible notes|at-the-market)\b/i, category: "financing", score: 55 },
  { re: /\b(contract|awarded|partnership|collaboration|agreement with|order from|deal with)\b/i, category: "contract", score: 50 },
  { re: /\b(ceo|cfo|chief executive|resign|steps down|appoint)\b/i, category: "management", score: 40 },
  { re: /\b(lawsuit|investigation|probe|recall|sec charges|subpoena|class action)\b/i, category: "legal", score: 45 },
  { re: /\b(fomc|interest rate|federal funds|cpi|inflation|payroll|unemployment|gdp)\b/i, category: "macro", score: 50 },
];

const NOISE = /\b(class action lawsuit.*(deadline|reminder|investors who)|shareholder alert|investor alert|law firm|rosen law|pomerantz|levi & korsinsky|bragar|faruqi|announces investigation on behalf|webinar|to present at|to participate in|conference call (notice|schedule)|will report|to announce|schedule[sd]? (to|for) release)\b/i;

export function classifyHeadline(text: string): { category: string; importance: number; noise: boolean } {
  if (NOISE.test(text)) return { category: "noise", importance: 5, noise: true };
  let best = { category: "general", importance: 20 };
  for (const r of RULES) if (r.re.test(text) && r.score > best.importance) best = { category: r.category, importance: r.score };
  return { ...best, noise: false };
}

/** SEC 8-K item numbers → importance. */
export const SEC_ITEMS: Record<string, { label: string; score: number; category: string }> = {
  "1.01": { label: "Material agreement", score: 55, category: "contract" },
  "1.02": { label: "Termination of material agreement", score: 55, category: "contract" },
  "1.03": { label: "Bankruptcy or receivership", score: 90, category: "distress" },
  "2.01": { label: "Completed acquisition or disposition", score: 60, category: "m&a" },
  "2.02": { label: "Results of operations", score: 65, category: "earnings" },
  "2.05": { label: "Exit or restructuring costs", score: 50, category: "restructuring" },
  "2.06": { label: "Material impairment", score: 55, category: "distress" },
  "3.01": { label: "Delisting notice", score: 70, category: "distress" },
  "4.02": { label: "Non-reliance on prior financials", score: 75, category: "distress" },
  "5.02": { label: "Officer/director change", score: 40, category: "management" },
  "7.01": { label: "Regulation FD disclosure", score: 35, category: "disclosure" },
  "8.01": { label: "Other events", score: 30, category: "general" },
};

export function extractTickers(text: string): string[] {
  const out = new Set<string>();
  const re = /\((?:NYSE American|NYSE Arca|NYSE|NASDAQ|Nasdaq|NasdaqGS|NasdaqGM|NasdaqCM|AMEX|Cboe|CBOE|BATS)\s*:\s*([A-Z]{1,5}(?:\.[A-Z])?)\)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) out.add(m[1]);
  return Array.from(out);
}
