-- Job Sifter — phase 3 schema (PRD §16)
--
-- Run once in the Supabase SQL editor, then run 0002_verify_rls.sql to prove it
-- worked. See SUPABASE.md for the rest of the setup, including turning public
-- signup OFF, which is the entire access control story: with no signup there is
-- no allowlist table and no invite codes, so there is nothing to get wrong.
--
-- ROW LEVEL SECURITY IS CREATED WITH EACH TABLE, NEVER AFTERWARDS.
--   Every browser carries the same anon key. Without RLS, any signed-in user
--   can select every other user's resume text and profile — the exact failure
--   this whole design exists to avoid.
--   The enable + policy for a table therefore sit immediately under its
--   `create table`, in the same block, so a script that fails halfway leaves
--   locked tables rather than open ones. A table with RLS on and no policy
--   denies everyone, so even the instant between the two fails closed.
--
-- WHAT IS DELIBERATELY ABSENT
--   No name, email, phone, address or link column exists anywhere below.
--   Those are extracted in the browser only so they can be stripped out, and
--   nothing in the app reads them afterwards, so a column for them would be
--   the only genuinely sensitive data here and would buy nothing.
--   No Gemini key column either (PRD §08) — that key stays in its owner's
--   browser and is spent by their browser.
--   Both omissions are the promise. Adding either column later is a decision
--   with a reason, never a convenience during a migration.

-- Two separate things, both needed, applied identically to every table so none
-- can be given a subtly different rule by hand.
--
--   RLS  decides WHICH ROWS a role may touch.
--   GRANT decides whether the table is reachable through the Data API at all.
--
-- ORDER MATTERS AND IS DELIBERATE: restrict first, then expose. Granting before
-- enabling RLS would leave an instant in which the table is reachable and
-- unprotected. This way there is never such an instant.
--
-- WHY THE GRANTS ARE HERE AT ALL. Supabase stopped granting new public tables
-- to the API roles automatically — opt-in from 28 April 2026, the default for
-- new projects from 30 May 2026, and forced on existing projects from
-- 30 October 2026. A project created today therefore starts with tables that
-- RLS protects perfectly and that the app cannot read at all, which surfaces as
-- an empty account rather than an error. Granting explicitly makes this file
-- correct on either side of that change and on any project setting.
--
-- `authenticated` only. `anon` is revoked, because nothing in this app queries
-- a table before sign-in, and a role that never needs access should not have
-- it. `service_role` is never mentioned anywhere in this project: it bypasses
-- RLS entirely and nothing here needs that power.
--
-- `(select auth.uid())` rather than a bare call so Postgres evaluates it once
-- per statement instead of once per row.
create or replace function public.lock_to_owner(table_name text)
returns void
language plpgsql
as $$
begin
  execute format('alter table public.%I enable row level security', table_name);
  execute format('drop policy if exists own_rows on public.%I', table_name);
  execute format(
    'create policy own_rows on public.%I
       for all
       to authenticated
       using (user_id = (select auth.uid()))
       with check (user_id = (select auth.uid()))',
    table_name
  );
  execute format('revoke all on public.%I from anon', table_name);
  execute format('grant select, insert, update, delete on public.%I to authenticated', table_name);
end;
$$;

-- Profile -------------------------------------------------------------------

create table if not exists public.profiles (
  user_id           uuid primary key references auth.users (id) on delete cascade,
  summary           text        not null default '',
  years_experience  integer     not null default 0,
  seniority         text        not null default '',
  job_titles        text[]      not null default '{}',
  skills            text[]      not null default '{}',
  locations         text[]      not null default '{}',
  remote_preference text        not null default 'unstated',
  -- 'ai' or 'manual', so the UI can stay honest about where the profile came from.
  source            text        not null default 'manual',
  -- The resume body with the contact block already removed, exactly as it was
  -- sent to the model. Stored so phase 4 tailoring has something to work from
  -- and so a second device does not need the file again. The upload screen
  -- says so in as many words. This is the most sensitive column in the
  -- database, which is why RLS on this table is not optional.
  resume_text       text        not null default '',
  updated_at        timestamptz not null default now()
);
select public.lock_to_owner('profiles');

-- Settings ------------------------------------------------------------------

create table if not exists public.settings (
  user_id        uuid primary key references auth.users (id) on delete cascade,
  -- The search form and dealbreakers, whole. A jsonb blob because these are
  -- read and written as one object by one client and never queried by field.
  form           jsonb       not null default '{}'::jsonb,
  -- A user's OWN Adzuna application credentials, optional. Null means they
  -- draw on the shared pool. Adzuna is called from the server, so unlike the
  -- Gemini key these cannot live in the browser — see SUPABASE.md. A credential
  -- in a table is precisely what RLS is for.
  adzuna_app_id  text,
  adzuna_app_key text,
  updated_at     timestamptz not null default now()
);
select public.lock_to_owner('settings');

-- Job lists -----------------------------------------------------------------
-- The posting itself is kept alongside the id so Saved, Applied and Hidden can
-- render without re-running the search that found them — the same reason the
-- browser store keeps it.

create table if not exists public.saved_jobs (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  job_id     text        not null,
  job        jsonb       not null,
  created_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
select public.lock_to_owner('saved_jobs');

create table if not exists public.applied_jobs (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  job_id     text        not null,
  job        jsonb       not null,
  applied_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
select public.lock_to_owner('applied_jobs');

create table if not exists public.hidden_jobs (
  user_id    uuid        not null references auth.users (id) on delete cascade,
  job_id     text        not null,
  job        jsonb       not null,
  hidden_at  timestamptz not null default now(),
  primary key (user_id, job_id)
);
select public.lock_to_owner('hidden_jobs');

-- Search history is ids and nothing else: enough to answer "have I seen this
-- before", and a copy of nothing.
create table if not exists public.seen_jobs (
  user_id uuid        not null references auth.users (id) on delete cascade,
  job_id  text        not null,
  seen_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
select public.lock_to_owner('seen_jobs');

create index if not exists applied_jobs_recent on public.applied_jobs (user_id, applied_at desc);
create index if not exists hidden_jobs_recent  on public.hidden_jobs  (user_id, hidden_at desc);

-- New accounts --------------------------------------------------------------
-- A signed-in user with no rows yet is the normal first-run state, so give
-- every new account its two singleton rows rather than making every read handle
-- "not there yet".

create or replace function public.seed_account()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (user_id) values (new.id) on conflict do nothing;
  insert into public.settings (user_id) values (new.id) on conflict do nothing;
  return new;
end;
$$;

drop trigger if exists seed_account_on_signup on auth.users;
create trigger seed_account_on_signup
  after insert on auth.users
  for each row execute function public.seed_account();

-- Accounts created by hand in the dashboard BEFORE this file ran will not have
-- fired the trigger, so backfill them once.
insert into public.profiles (user_id) select id from auth.users on conflict do nothing;
insert into public.settings (user_id) select id from auth.users on conflict do nothing;

-- Last line of defence ------------------------------------------------------
-- If any table above somehow ended up without RLS — a hand-edited run, a future
-- table added without `lock_to_owner` — refuse to finish quietly. A schema that
-- is 90% locked is the dangerous kind, because it looks done.

do $$
declare open_tables text;
begin
  select string_agg(c.relname, ', ')
    into open_tables
    from pg_class c
    join pg_namespace n on n.oid = c.relnamespace
   where n.nspname = 'public'
     and c.relkind = 'r'
     and c.relname in ('profiles','settings','saved_jobs','applied_jobs','hidden_jobs','seen_jobs')
     and not c.relrowsecurity;

  if open_tables is not null then
    raise exception 'Row level security is OFF on: %. Do not use this database.', open_tables;
  end if;
end $$;

-- And refuse just as loudly if a table is protected but unreachable. That
-- failure is quieter and therefore worse: every query succeeds and returns
-- nothing, so the app shows an empty account and no error anywhere.
do $$
declare unreachable text;
begin
  select string_agg(t.name, ', ')
    into unreachable
    from (values ('profiles'),('settings'),('saved_jobs'),('applied_jobs'),('hidden_jobs'),('seen_jobs'))
         as t(name)
   where not has_table_privilege('authenticated', format('public.%I', t.name), 'SELECT');

  if unreachable is not null then
    raise exception
      'The authenticated role cannot read: %. The app would show an empty account with no error.',
      unreachable;
  end if;

  raise notice 'Schema ready — 6 tables, RLS on all of them, readable only by their owner.';
end $$;
