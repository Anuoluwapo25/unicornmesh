-- UnicornMesh off-chain metadata (optional).
-- Solana is the source of truth for balances, approvals and payments.
-- These tables only hold descriptive metadata and an activity index.

create table if not exists grants (
  grant        text primary key,          -- grant PDA (base58)
  name         text not null,
  description  text,
  repo_url     text,
  funder       text not null,
  created_at   timestamptz default now()
);

create table if not exists milestone_evidence (
  id             bigserial primary key,
  milestone      text not null,           -- milestone PDA
  grant          text not null,
  links          text[] not null,
  note           text,
  evidence_hash  text not null,           -- hex sha256, must equal the on-chain evidence_hash
  submitted_by   text not null,
  created_at     timestamptz default now()
);
create index if not exists milestone_evidence_milestone_idx on milestone_evidence (milestone);

create table if not exists activity (
  id          bigserial primary key,
  kind        text not null,              -- submit | approve | changes | reject
  grant       text not null,
  milestone   text,
  actor       text not null,
  signature   text not null,              -- verify on-chain before trusting
  created_at  timestamptz default now()
);
create index if not exists activity_grant_idx on activity (grant);

-- Public read. Anonymous insert is allowed for the MVP because every row is
-- verifiable against chain state (hash / signature). Tighten with wallet-signed
-- auth (e.g. Sign-In With Solana) before production.
alter table grants enable row level security;
alter table milestone_evidence enable row level security;
alter table activity enable row level security;
create policy "public read grants" on grants for select using (true);
create policy "public read evidence" on milestone_evidence for select using (true);
create policy "public read activity" on activity for select using (true);
create policy "anon insert grants" on grants for insert with check (true);
create policy "anon upsert grants" on grants for update using (true);
create policy "anon insert evidence" on milestone_evidence for insert with check (true);
create policy "anon insert activity" on activity for insert with check (true);
