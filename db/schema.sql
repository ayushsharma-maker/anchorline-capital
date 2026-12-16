-- ANCHORLINE CAPITAL — database schema (Postgres / Neon)
-- Idempotent: safe to run more than once.

create table if not exists sources (
  id            serial primary key,
  key           text unique not null,          -- e.g. 'sec-8k', 'alpaca-benzinga'
  name          text not null,
  kind          text not null,                 -- filing | newswire | news | macro
  url           text not null,
  description   text,
  prior_score   numeric not null,              -- starting trust, 0..1
  alpha         numeric not null,              -- Beta-distribution successes (incl. prior)
  beta          numeric not null,              -- Beta-distribution failures (incl. prior)
  reliability   numeric not null,              -- alpha / (alpha + beta)
  wins          int not null default 0,
  losses        int not null default 0,
  items_seen    int not null default 0,
  last_fetch_at timestamptz,
  last_error    text,
  enabled       boolean not null default true
);

create table if not exists source_score_history (
  id          serial primary key,
  source_id   int not null references sources(id),
  at          timestamptz not null default now(),
  reliability numeric not null,
  delta       numeric not null default 0,
  reason      text not null,
  trade_id    int
);

create table if not exists news_items (
  id           serial primary key,
  source_id    int not null references sources(id),
  external_id  text not null,
  headline     text not null,
  summary      text,
  url          text not null,
  tickers      text[] not null default '{}',
  sector       text,
  category     text,                          -- earnings | m&a | fda | guidance | macro | ...
  importance   int not null default 0,        -- 0..100 heuristic
  actionable   boolean not null default false,
  published_at timestamptz not null,
  fetched_at   timestamptz not null default now(),
  analyzed_at  timestamptz,
  unique (source_id, external_id)
);
create index if not exists news_items_published_idx on news_items (published_at desc);

create table if not exists llm_calls (
  id          serial primary key,
  at          timestamptz not null default now(),
  purpose     text not null,                  -- decision | email | report
  model       text not null,
  input_tokens  int not null default 0,
  output_tokens int not null default 0,
  cost_usd    numeric not null default 0,
  ok          boolean not null default true,
  error       text
);

create table if not exists decisions (
  id           serial primary key,
  created_at   timestamptz not null default now(),
  run_id       int,
  ticker       text not null,
  action       text not null,                 -- buy | sell | hold
  sentiment    numeric,                       -- -1..1
  relevance    numeric,                       -- 0..1
  impact       numeric,                       -- 0..1
  confidence   numeric,                       -- model confidence 0..1
  adj_confidence numeric,                     -- confidence weighted by source trust
  horizon_days int,
  rationale    text not null,
  news_ids     int[] not null default '{}',
  source_ids   int[] not null default '{}',
  model        text,
  llm_call_id  int,
  risk_passed  boolean,
  risk_checks  jsonb,
  status       text not null default 'proposed', -- proposed | executed | rejected | hold | failed
  status_reason text,
  trade_id     int
);
create index if not exists decisions_created_idx on decisions (created_at desc);

create table if not exists trades (
  id              serial primary key,
  decision_id     int references decisions(id),
  ticker          text not null,
  qty             numeric not null,
  status          text not null default 'pending_entry', -- pending_entry | open | pending_exit | closed | cancelled
  entry_client_id text unique not null,
  entry_order_id  text,
  entry_price     numeric,
  entry_at        timestamptz,
  entry_trade_date date,
  exit_due_date   date,                         -- planned exit (horizon)
  exit_hard_date  date,                         -- hard 3-trading-day limit
  exit_client_id  text unique,
  exit_order_id   text,
  exit_price      numeric,
  exit_at         timestamptz,
  exit_reason     text,
  pnl             numeric,
  pnl_pct         numeric,
  stop_loss_pct   numeric,
  take_profit_pct numeric,
  news_ids        int[] not null default '{}',
  source_ids      int[] not null default '{}',
  learned         boolean not null default false,
  created_at      timestamptz not null default now()
);

create table if not exists rules (
  key        text primary key,
  value      jsonb not null,
  updated_at timestamptz not null default now()
);

create table if not exists rule_changes (
  id          serial primary key,
  at          timestamptz not null default now(),
  key         text not null,
  old_value   jsonb,
  new_value   jsonb,
  email_id    int,
  summary     text not null
);

create table if not exists emails (
  id           serial primary key,
  direction    text not null,                 -- in | out
  message_id   text unique,
  report_date  date,                          -- for daily reports (idempotency)
  kind         text,                          -- daily_report | ack | instruction | unrelated | ...
  from_addr    text,
  to_addr      text,
  subject      text,
  body         text,
  received_at  timestamptz,
  created_at   timestamptz not null default now(),
  status       text,                          -- sent | failed | applied | ignored | no_change
  notes        text
);
create unique index if not exists emails_daily_report_uniq on emails (report_date) where kind = 'daily_report' and status = 'sent';

create table if not exists runs (
  id          serial primary key,
  job         text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  status      text not null default 'running',   -- running | ok | error | skipped
  summary     text,
  details     jsonb
);
create index if not exists runs_started_idx on runs (started_at desc);

create table if not exists events (
  id      serial primary key,
  at      timestamptz not null default now(),
  level   text not null default 'info',     -- info | warn | error | trade
  kind    text not null,
  message text not null,
  data    jsonb
);
create index if not exists events_at_idx on events (at desc);

create table if not exists equity_snapshots (
  id     serial primary key,
  at     timestamptz not null default now(),
  equity numeric not null,
  cash   numeric not null,
  long_value numeric not null
);

create table if not exists families (
  id            serial primary key,
  slug          text unique not null,
  name          text not null,
  contact_name  text,
  ownership_pct numeric,                     -- NULL until Anchorline configures it
  updated_at    timestamptz not null default now()
);

-- Lease lock so two overlapping scheduler ticks can never trade at the same time
create table if not exists locks (
  name       text primary key,
  holder     text,
  expires_at timestamptz not null default now()
);
