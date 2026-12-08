-- =====================================================================
-- 015: Sesizări anonime din formularul public
-- =====================================================================
alter table public.feedback_items alter column author_id drop not null;
alter table public.feedback_items add column if not exists is_public boolean not null default false;

-- evidența trimiterilor (doar amprenta IP), pentru limitarea abuzului
create table public.public_submissions (
  id bigint generated always as identity primary key,
  ip_hash text not null,
  created_at timestamptz not null default now()
);
create index public_submissions_idx on public.public_submissions (ip_hash, created_at desc);
alter table public.public_submissions enable row level security;
revoke all on public.public_submissions from anon, authenticated;
