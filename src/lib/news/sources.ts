/** The public news and filing sources the system chose to follow, with their starting trust. */
export type SourceDef = {
  key: string;
  name: string;
  kind: "filing" | "newswire" | "news" | "macro";
  url: string;
  prior: number; // starting reliability 0..1
  description: string;
};

export const SOURCES: SourceDef[] = [
  {
    key: "sec-8k",
    name: "SEC EDGAR — 8-K current reports",
    kind: "filing",
    url: "https://www.sec.gov/cgi-bin/browse-edgar?action=getcurrent&type=8-K",
    prior: 0.8,
    description: "Material-event filings companies must make with the US regulator. Primary source, legally binding, but terse.",
  },
  {
    key: "alpaca-benzinga",
    name: "Benzinga newswire (via Alpaca)",
    kind: "news",
    url: "https://docs.alpaca.markets/docs/news-api",
    prior: 0.65,
    description: "Real-time market news tagged with tickers: earnings, guidance, analyst actions, deals.",
  },
  {
    key: "prnewswire",
    name: "PR Newswire — company press releases",
    kind: "newswire",
    url: "https://www.prnewswire.com/news-releases/",
    prior: 0.6,
    description: "Company-issued announcements. Primary, but written by the company to look good.",
  },
  {
    key: "businesswire-ma",
    name: "Business Wire — mergers & acquisitions",
    kind: "newswire",
    url: "https://www.businesswire.com/newsroom",
    prior: 0.6,
    description: "Company-issued M&A announcements.",
  },
  {
    key: "fed-press",
    name: "Federal Reserve press releases",
    kind: "macro",
    url: "https://www.federalreserve.gov/newsevents/pressreleases.htm",
    prior: 0.85,
    description: "Monetary policy and regulatory announcements. Used as market context, not for single-stock entries.",
  },
  {
    key: "bls",
    name: "US Bureau of Labor Statistics — latest indicators",
    kind: "macro",
    url: "https://www.bls.gov/bls/newsrels.htm",
    prior: 0.85,
    description: "CPI, jobs and other official economic releases. Used as market context.",
  },
];

/** Beta prior strength: the prior counts as this many pseudo-trades. */
export const PRIOR_WEIGHT = 10;
