-- Job Sifter — the last search follows the account (phase 3, addendum)
--
-- Run after 0001. It reuses `public.lock_to_owner` from that file, so if this
-- errors with "function does not exist", run 0001 first.
--
-- WHAT THIS IS FOR. Opening the tool on a phone should show the same page as
-- the laptop it was left on: the same postings, in the same order, with the
-- same fit scores, the same Saved / Applied / Hidden marks, and the same
-- rejected pile explaining what was filtered and why. Job ids are stable, so
-- everything else already lines up — the postings themselves were the missing
-- half.
--
-- ONE ROW PER PERSON, NOT A HISTORY.
--   This is "the last search", not "every search". A second row would be a
--   feature nobody asked for and a table that grows without a bound.
--   `seen_jobs` is what remembers the past; this remembers the present.
--
-- WHY THE WHOLE RESPONSE, INCLUDING THE REJECTED PILE.
--   PRD §04: without the rejected list a short result set reads as a broken
--   tool rather than a strict one. Syncing the kept postings and dropping the
--   rejected ones would give the phone a shorter list and no explanation for
--   it — precisely the failure that section exists to prevent.

create table if not exists public.last_run (
  user_id uuid        primary key references auth.users (id) on delete cascade,
  -- The StoredRun: the search response, the titles that produced it, when it
  -- ran, the profile fingerprint, and the history snapshot it was filtered
  -- against. Stored whole because it is read and written as one thing.
  run     jsonb       not null,
  -- Mirrored out of the blob so a client can compare ages without downloading
  -- a megabyte to find out it already has the newer copy.
  ran_at  timestamptz not null default now(),
  saved_at timestamptz not null default now()
);
select public.lock_to_owner('last_run');

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.last_run'::regclass) then
    raise exception 'Row level security is OFF on last_run. Do not use this database.';
  end if;
  if not has_table_privilege('authenticated', 'public.last_run', 'SELECT') then
    raise exception 'The authenticated role cannot read last_run.';
  end if;
  raise notice 'last_run ready — RLS on, readable only by its owner.';
end $$;
