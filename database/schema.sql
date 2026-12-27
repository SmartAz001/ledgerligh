create extension if not exists pgcrypto;

create table if not exists public.wallet_records (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  label text not null check (char_length(label) between 1 and 100),
  network text not null check (network in ('Bitcoin', 'Ethereum', 'Litecoin', 'Dogecoin', 'Other / unknown')),
  address text not null default '' check (char_length(address) <= 180),
  source text not null check (char_length(source) between 1 and 160),
  "authorization" text not null check (char_length("authorization") between 1 and 160),
  claim text not null default 'Unclaimed' check (claim in ('Unclaimed', 'Claim received', 'Identity review', 'Authority review', 'Resolved', 'On hold')),
  contact_ref text not null default '' check (char_length(contact_ref) <= 160),
  notes text not null default '' check (char_length(notes) <= 1000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists wallet_records_owner_updated_idx
  on public.wallet_records (owner_id, updated_at desc);

create table if not exists public.activity_events (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  action text not null check (action in ('Added', 'Updated', 'Deleted')),
  label text not null check (char_length(label) <= 160),
  record_id uuid,
  created_at timestamptz not null default now()
);

create index if not exists activity_events_owner_created_idx
  on public.activity_events (owner_id, created_at desc);

create or replace function public.set_wallet_record_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists wallet_records_updated_at on public.wallet_records;
create trigger wallet_records_updated_at
before update on public.wallet_records
for each row execute function public.set_wallet_record_updated_at();

alter table public.wallet_records enable row level security;
alter table public.activity_events enable row level security;

revoke all on table public.wallet_records from anon, authenticated;
revoke all on table public.activity_events from anon, authenticated;

grant select, insert, update, delete on table public.wallet_records to authenticated;
grant select, insert on table public.activity_events to authenticated;

drop policy if exists wallet_records_select_own on public.wallet_records;
create policy wallet_records_select_own on public.wallet_records
  for select to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists wallet_records_insert_own on public.wallet_records;
create policy wallet_records_insert_own on public.wallet_records
  for insert to authenticated with check ((select auth.uid()) = owner_id);

drop policy if exists wallet_records_update_own on public.wallet_records;
create policy wallet_records_update_own on public.wallet_records
  for update to authenticated
  using ((select auth.uid()) = owner_id)
  with check ((select auth.uid()) = owner_id);

drop policy if exists wallet_records_delete_own on public.wallet_records;
create policy wallet_records_delete_own on public.wallet_records
  for delete to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists activity_events_select_own on public.activity_events;
create policy activity_events_select_own on public.activity_events
  for select to authenticated using ((select auth.uid()) = owner_id);

drop policy if exists activity_events_insert_own on public.activity_events;
create policy activity_events_insert_own on public.activity_events
  for insert to authenticated with check ((select auth.uid()) = owner_id);

-- This project's DDL event trigger runs as postgres and does not need API callers to execute it.
revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
