# Component map

```
app/
├─ layout.tsx                    fonts (Outfit, JetBrains Mono), theme
├─ page.tsx  (/)                 Role selector · live KPIs · Logo · SystemPulse
├─ karthik/page.tsx              Investment Head
│   ├─ SetupNotice               honest connection status
│   ├─ Hero (card-lime)          AnimatedNumber equity, P/L today/since start
│   ├─ EquityChart               broker portfolio history (draws progressively)
│   ├─ Kpi ×4                    trades→20 progress, win rate, AI cost today, decisions
│   ├─ AdminPanel                manual cycle/news/inbox/report with executing→done states + toasts
│   └─ Tabs
│       ├─ Positions & risk      positions table, weight bars, Risk monitor
│       ├─ All trades            TradeTable → Modal(TradeDetail: reason, news links, result)
│       ├─ AI decisions          DecisionList (filters) → Modal(scores, sources, risk checks)
│       ├─ News intelligence     scanning feed with tickers, category, sector, trust
│       ├─ Source trust          TrustChart + Expandable per source (history, wins/losses)
│       ├─ Rules & email         rule-change log, rules in force, email Expandables
│       └─ Costs & operations    CostChart, execution log, activity, FamilyEditor
├─ family/page.tsx               → redirect to representative family
├─ family/[slug]/page.tsx        Family representative (private slug)
│   ├─ Hero (card-paper)         family share value or return-only if unset
│   ├─ Plain-words story
│   ├─ EquityChart (scaled to family share)
│   ├─ Holdings cards (why, sell-by date)
│   └─ TradeTable (scale = ownership %)
├─ owner/page.tsx                Mr Anand
│   ├─ Start vs now vs total P/L
│   ├─ EquityChart · "What the AI did" (card-paper)
│   ├─ AllocationDonut + holdings · Risk overview · best/worst
│   └─ Closed trades (TradeTable)
└─ */loading.tsx                 DashboardSkeleton (shimmer)

components/
├─ shell.tsx        AppShell, Logo, RoleSwitcher (layoutId pill), SystemPulse (AI pulse)
├─ motion.tsx       Stagger/Item (staggered entrances), FadeIn, AnimatedNumber, Bar — all honour prefers-reduced-motion
├─ charts.tsx       EquityChart, TrustChart, CostChart, AllocationDonut, ChartEmpty
├─ interactive.tsx  Modal, Tabs, TradeTable, DecisionList, Expandable, AdminPanel, FamilyEditor
├─ toast.tsx        ToastProvider/useToast (animated, aria-live)
├─ ui.tsx           SectionTitle, Delta, Chip, StatusChip, SourceLink, Empty, SetupNotice
└─ skeleton.tsx     DashboardSkeleton
```

Design tokens live in `app/globals.css` (`@theme`): charcoal surfaces (`base/panel/panel-2/3`), lime `#d4ff3a`
accent, violet `#8f7cf8` secondary, paper `#f2f2ee` light cards, mono numerals with tabular figures.
