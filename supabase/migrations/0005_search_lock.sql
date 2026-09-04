-- Job Sifter — one search at a time, per account (phase 3, addendum)
--
-- Run after 0001. Reuses `public.lock_to_owner` from that file.
--
-- WHY THIS EXISTS. An account holds ONE last search and the scores that belong
-- to it. Two devices searching at once therefore fight: the second overwrites
-- the first's run and prunes its scores, and the first device shows a page that
-- has already been replaced underneath it. That is not theoretical — it cost a
-- real run of 129 scored postings, and the person who lost them had no warning
-- and no way to tell what had happened.
--
-- So a search takes a lock, and the other device is told what is running rather
-- than silently trampling it.
--
-- IT IS A COORDINATION LOCK, NOT A SECURITY BOUNDARY. It stops one person's two
-- devices from racing each other. It is not protecting anything from anybody —
-- there is only ever one person behind an account, and RLS is what keeps
-- accounts apart.
--
-- THE HEARTBEAT IS THE IMPORTANT PART. A lock with no expiry is worse than no
-- lock: close the tab mid-scoring and the account would be unusable forever,
-- with nothing on screen explaining why. So the holder must keep saying it is
-- alive, and a lock that has gone quiet can be taken over.

create table if not exists public.search_lock (
  user_id    uuid        primary key references auth.users (id) on delete cascade,
  -- Which browser holds it. A device recognises its own lock and carries on
  -- rather than blocking itself after a reload.
  device_id  text        not null,
  -- 'fetching' while Adzuna is being called, 'scoring' while Gemini is.
  -- The waiting device says which, because "wait" without a reason is the kind
  -- of message people learn to ignore.
  phase      text        not null default 'fetching',
  done       integer     not null default 0,
  total      integer     not null default 0,
  started_at timestamptz not null default now(),
  -- Refreshed by the holder. Once it goes stale the lock can be taken.
  beat_at    timestamptz not null default now()
);
select public.lock_to_owner('search_lock');

/*
 * How long a lock survives without a heartbeat.
 *
 * Generous on purpose: scoring paces itself under Gemini's rate limit, so a
 * single posting can take five seconds and a tab throttled in the background
 * can be slower still. Ninety seconds is far longer than any gap a live device
 * should leave, and short enough that a closed tab frees the account before
 * anybody gives up on it.
 */
create or replace function public.acquire_search_lock(
  p_device text,
  p_phase  text default 'fetching',
  p_total  integer default 0
)
returns public.search_lock
language plpgsql
security invoker
set search_path = ''
as $$
declare
  result public.search_lock;
begin
  insert into public.search_lock as l (user_id, device_id, phase, done, total, started_at, beat_at)
  values ((select auth.uid()), p_device, p_phase, 0, p_total, now(), now())
  on conflict (user_id) do update
    set device_id  = excluded.device_id,
        phase      = excluded.phase,
        done       = 0,
        total      = excluded.total,
        started_at = now(),
        beat_at    = now()
    -- Granted only to the device that already holds it, or when the previous
    -- holder has stopped saying it is alive.
    where l.device_id = excluded.device_id
       or l.beat_at < now() - interval '90 seconds'
  returning * into result;

  -- Nothing returned means the conflict clause refused: somebody else holds a
  -- live lock. Hand back their row so the caller can say what is running.
  if result is null then
    select * into result from public.search_lock where user_id = (select auth.uid());
  end if;

  return result;
end;
$$;

/** Keeps a held lock alive and reports progress. Silently does nothing if the
 *  lock has since been taken by another device — the caller notices by asking. */
create or replace function public.beat_search_lock(
  p_device text,
  p_phase  text,
  p_done   integer,
  p_total  integer
)
returns void
language sql
security invoker
set search_path = ''
as $$
  update public.search_lock
     set beat_at = now(), phase = p_phase, done = p_done, total = p_total
   where user_id = (select auth.uid()) and device_id = p_device;
$$;

/** Releases the lock, but only if this device still holds it. */
create or replace function public.release_search_lock(p_device text)
returns void
language sql
security invoker
set search_path = ''
as $$
  delete from public.search_lock
   where user_id = (select auth.uid()) and device_id = p_device;
$$;

grant execute on function public.acquire_search_lock(text, text, integer) to authenticated;
grant execute on function public.beat_search_lock(text, text, integer, integer) to authenticated;
grant execute on function public.release_search_lock(text) to authenticated;

do $$
begin
  if not (select relrowsecurity from pg_class where oid = 'public.search_lock'::regclass) then
    raise exception 'Row level security is OFF on search_lock. Do not use this database.';
  end if;
  raise notice 'search_lock ready — RLS on, 90s heartbeat before a stale lock can be taken.';
end $$;
