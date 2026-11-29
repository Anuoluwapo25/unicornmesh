-- UnicornMesh off-chain metadata (optional).
-- Solana is the source of truth for balances, approvals and payments.
-- These tables only hold descriptive metadata and an activity index.

create table if not exists grants (
  grant_address text primary key,          -- grant PDA (base58)
  name         text not null,
  description  text,
  repo_url     text,
  funder       text not null,
  created_at   timestamptz default now()
);

create table if not exists milestone_evidence (
  id             bigserial primary key,
  milestone      text not null,           -- milestone PDA
  grant_address  text not null,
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
  grant_address  text not null,
  milestone   text,
  actor       text not null,
  signature   text not null,              -- verify on-chain before trusting
  created_at  timestamptz default now()
);
create index if not exists activity_grant_idx on activity (grant_address);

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

-- PatchBond checker reports. The full signed report lives here; only its
-- SHA-256 is on-chain, so anyone can verify a row against the bond account.
create table if not exists patchbond_reports (
  bond          text primary key,          -- bond PDA (base58)
  repo          text not null,             -- owner/name
  pr_number     int  not null,
  pr_url        text,
  contributor   text,                      -- wallet
  verdict       text not null,             -- pass | slop | unsure
  report_hash   text not null,             -- hex sha256 of report_json, must equal the on-chain hash
  report_json   text not null,             -- canonical JSON exactly as hashed
  signature     text not null,             -- checker ed25519 signature (hex)
  checker       text not null,
  created_at    timestamptz default now()
);
create index if not exists patchbond_reports_repo_idx on patchbond_reports (repo);
create index if not exists patchbond_reports_contributor_idx on patchbond_reports (contributor);
alter table patchbond_reports enable row level security;
create policy "public read reports" on patchbond_reports for select using (true);
-- Writes come only from the checker server with the service role key (bypasses RLS).

-- Live updates in the app.
alter publication supabase_realtime add table activity;
alter publication supabase_realtime add table patchbond_reports;
