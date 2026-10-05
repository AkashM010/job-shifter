-- Job Sifter — start one account completely fresh.
--
-- ============================================================================
-- THIS CANNOT BE UNDONE.
--
-- The free plan has no point-in-time recovery. Once this runs, the rows are
-- gone — there is no backup to restore from and no support ticket that brings
-- them back. A run of 129 scored postings was lost on this project once
-- already, and that is why every destructive step below is scoped, counted
-- before it happens, and counted again afterwards.
-- ============================================================================
--
-- WHAT IT DELETES, for ONE account:
--   last_run      the stored search
--   job_scores    every AI fit score
--   saved_jobs    jobs you saved
--   applied_jobs  jobs you marked applied
--   hidden_jobs   jobs you hid
--   seen_jobs     the history that powers "hide jobs I have already seen"
--   search_lock   any lock left behind by a device that closed mid-search
--   profiles      the resume-derived profile, INCLUDING the stored resume text
--   settings      the search form and the account's own Adzuna credentials
--
-- WHAT SURVIVES: the login itself, and nothing else. Afterwards the account is
-- indistinguishable from one created a minute ago.
--
-- WHY profiles AND settings ARE RESET RATHER THAN DELETED. Every account must
-- have exactly one row in each. They are created by a trigger when the account
-- is made, and that trigger fires once and never again — so deleting the rows
-- would leave an account that nothing recreates them for, which `status.sql`
-- reports as FAIL and the app reads as a half-made account. Setting every
-- column back to its default produces the same state a brand-new account has,
-- which is the thing actually being asked for.
--
-- WHY SCOPED TO ONE EMAIL. This project has more than one account on it. An
-- unscoped `delete from saved_jobs` would wipe every friend's data as well as
-- your own, silently and irreversibly. The email below is the only safety
-- there is, so the script refuses to run without it.

do $$
declare
  -- ===== EDIT THIS ONE LINE =====
  target_email text := 'akashmondal121@gmail.com';
  -- ==============================

  uid uuid;
  before_counts text;
  after_counts text;
begin
  if target_email is null or target_email = 'PUT_YOUR_EMAIL_HERE' then
    raise exception
      'Set target_email to the address of the account you want to reset. Refusing to delete anything until you do.';
  end if;

  select id into uid from auth.users where lower(email) = lower(target_email);

  if uid is null then
    raise exception
      'No account found for %. Check the spelling against Authentication -> Users. Nothing was deleted.',
      target_email;
  end if;

  -- What is about to be lost, named out loud before it goes.
  select format(
    'saved %s · applied %s · hidden %s · seen %s · scored %s · last_run %s · lock %s',
    (select count(*) from public.saved_jobs   where user_id = uid),
    (select count(*) from public.applied_jobs where user_id = uid),
    (select count(*) from public.hidden_jobs  where user_id = uid),
    (select count(*) from public.seen_jobs    where user_id = uid),
    (select count(*) from public.job_scores   where user_id = uid),
    (select count(*) from public.last_run     where user_id = uid),
    (select count(*) from public.search_lock  where user_id = uid)
  ) into before_counts;

  raise notice 'BEFORE (%): %', target_email, before_counts;

  delete from public.last_run     where user_id = uid;
  delete from public.job_scores   where user_id = uid;
  delete from public.saved_jobs   where user_id = uid;
  delete from public.applied_jobs where user_id = uid;
  delete from public.hidden_jobs  where user_id = uid;
  delete from public.seen_jobs    where user_id = uid;
  delete from public.search_lock  where user_id = uid;

  -- Back to the column defaults in 0001_phase3.sql — the exact state the
  -- new-account trigger leaves behind. The resume text goes with it.
  update public.profiles set
    summary           = '',
    years_experience  = 0,
    seniority         = '',
    job_titles        = '{}',
    skills            = '{}',
    locations         = '{}',
    remote_preference = 'unstated',
    source            = 'manual',
    resume_text       = '',
    updated_at        = now()
  where user_id = uid;

  update public.settings set
    form           = '{}'::jsonb,
    adzuna_app_id  = null,
    adzuna_app_key = null,
    updated_at     = now()
  where user_id = uid;

  select format(
    'saved %s · applied %s · hidden %s · seen %s · scored %s · last_run %s · lock %s',
    (select count(*) from public.saved_jobs   where user_id = uid),
    (select count(*) from public.applied_jobs where user_id = uid),
    (select count(*) from public.hidden_jobs  where user_id = uid),
    (select count(*) from public.seen_jobs    where user_id = uid),
    (select count(*) from public.job_scores   where user_id = uid),
    (select count(*) from public.last_run     where user_id = uid),
    (select count(*) from public.search_lock  where user_id = uid)
  ) into after_counts;

  raise notice 'AFTER  (%): %', target_email, after_counts;

  raise notice 'Profile emptied: resume %s chars, % titles, % skills. Adzuna key present: %.',
    (select length(resume_text) from public.profiles where user_id = uid),
    (select cardinality(job_titles) from public.profiles where user_id = uid),
    (select cardinality(skills) from public.profiles where user_id = uid),
    (select adzuna_app_key is not null from public.settings where user_id = uid);
end $$;

-- ──────────────────────────────────────────────────────────────────────────
-- Then read the result. The editor hides `raise notice`, so run this after to
-- see the state as rows you can actually look at.
-- ──────────────────────────────────────────────────────────────────────────
select
  u.email,
  (select count(*) from public.saved_jobs   j where j.user_id = u.id) as saved,
  (select count(*) from public.applied_jobs j where j.user_id = u.id) as applied,
  (select count(*) from public.hidden_jobs  j where j.user_id = u.id) as hidden,
  (select count(*) from public.seen_jobs    j where j.user_id = u.id) as seen,
  (select count(*) from public.job_scores   j where j.user_id = u.id) as scored,
  (select count(*) from public.last_run     r where r.user_id = u.id) as last_run,
  (select length(p.resume_text) from public.profiles p where p.user_id = u.id) as resume_chars,
  (select cardinality(p.job_titles) from public.profiles p where p.user_id = u.id) as titles,
  (select (s.adzuna_app_key is not null) from public.settings s where s.user_id = u.id) as own_adzuna_key
from auth.users u
order by u.email;
