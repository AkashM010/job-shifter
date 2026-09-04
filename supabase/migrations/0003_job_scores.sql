-- Job Sifter — fit scores follow the account (phase 3, addendum)
--
-- Run after 0001. It reuses `public.lock_to_owner` from that file, so if this
-- errors with "function does not exist", run 0001 first.
--
-- WHY SCORES SYNC AND SEARCH RESULTS DO NOT.
--   A search result is a snapshot of a feed at a moment; re-running it costs
--   one Adzuna call and returns something fresher, so copying it between
--   devices buys little.
--   A fit score is the expensive half. Two hundred postings is two hundred
--   Gemini requests and about a quarter of an hour of waiting, and the answer
--   does not go stale the way a listing does. Losing it because you opened the
--   tool on a phone means paying for it twice.
--
-- KEYED BY POSTING, NOT BY SEARCH.
--   A score for one posting is valid whichever search surfaced it, so keying on
--   the job id means a later search for a different title still shows the score
--   it already paid for, and never asks the model the same question twice.

create table if not exists public.job_scores (
  user_id   uuid        not null references auth.users (id) on delete cascade,
  job_id    text        not null,
  -- The whole ScreenResult: fit, reason, strengths, gaps, degree verdict,
  -- yearsRequired, judgedOn, and which model answered.
  score     jsonb       not null,
  /*
   * The masked profile text this score was judged against.
   *
   * Per row rather than one value for the account, because after editing a
   * profile you re-score some postings and not others — and a single shared
   * fingerprint would have to either call the new scores stale or call the old
   * ones current. Both are lies. Per row, each score answers for itself.
   */
  profile_fingerprint text not null default '',
  scored_at timestamptz not null default now(),
  primary key (user_id, job_id)
);
select public.lock_to_owner('job_scores');

create index if not exists job_scores_recent on public.job_scores (user_id, scored_at desc);

do $$
begin
  if not (select relrowsecurity from pg_class
           where oid = 'public.job_scores'::regclass) then
    raise exception 'Row level security is OFF on job_scores. Do not use this database.';
  end if;
  if not has_table_privilege('authenticated', 'public.job_scores', 'SELECT') then
    raise exception 'The authenticated role cannot read job_scores.';
  end if;
  raise notice 'job_scores ready — RLS on, readable only by its owner.';
end $$;
