-- Prove row level security actually works. Run this after 0001, and again any
-- time a table is added.
--
-- WHY THIS FILE EXISTS. The SQL editor connects as the table owner, and an
-- owner BYPASSES row level security — so eyeballing "select * from profiles"
-- there tells you nothing at all, and tells it to you reassuringly. The only
-- meaningful test is to become a signed-in user and try to read somebody
-- else's row, which is what this does.
--
-- IT CHANGES NOTHING. Everything runs inside a transaction that is rolled back
-- at the end, including the deliberate write attempt.
--
-- WHAT PASSING LOOKS LIKE: the final notice reads "RLS verified". A failure
-- raises an exception naming the table that leaked.
--
-- Needs two accounts to exist. Create them first under Authentication → Users.

begin;

do $$
declare
  me       uuid;
  other    uuid;
  leaked   integer;
  visible  integer;
  wrote    boolean := false;
  t        text;
begin
  select id into me    from auth.users order by created_at limit 1;
  select id into other from auth.users where id <> me order by created_at limit 1;

  if me is null or other is null then
    raise exception
      'Need two accounts to test with — found %. Create them under Authentication → Users, then run this again.',
      (select count(*) from auth.users);
  end if;

  -- Make sure there is something on the other account worth failing to read.
  -- Without a row present, "returns nothing" would prove nothing.
  insert into public.profiles (user_id, summary)
  values (other, 'CANARY — this row must never be visible to another account')
  on conflict (user_id) do update set summary = excluded.summary;

  -- Become a signed-in user, exactly as a browser is. Until this line every
  -- query has been running as the owner, which ignores RLS entirely.
  perform set_config('role', 'authenticated', true);
  perform set_config(
    'request.jwt.claims',
    json_build_object('sub', me, 'role', 'authenticated')::text,
    true
  );

  -- 1 · Reading someone else's row by id returns NOTHING, and is not an error.
  --     An error would be a worse answer: it confirms the row exists.
  foreach t in array array[
    'profiles', 'settings', 'saved_jobs', 'applied_jobs', 'hidden_jobs', 'seen_jobs'
  ]
  loop
    execute format('select count(*) from public.%I where user_id = $1', t)
      into leaked using other;
    if leaked <> 0 then
      raise exception
        'LEAK: public.% returned % of another account''s rows. Do not use this database.',
        t, leaked;
    end if;
  end loop;

  -- 2 · An unfiltered select returns only your own rows. A policy that only
  --     works when the query happens to filter by user_id is not a policy.
  select count(*) into visible from public.profiles;
  select count(*) into leaked  from public.profiles where user_id <> me;
  if leaked <> 0 then
    raise exception
      'LEAK: an unfiltered select on public.profiles returned % rows belonging to other accounts.',
      leaked;
  end if;

  -- 3 · Writing a row onto someone else's account is refused by WITH CHECK.
  --     Read protection without write protection would let anyone overwrite
  --     another person's profile.
  begin
    insert into public.saved_jobs (user_id, job_id, job)
    values (other, 'rls-probe', '{}'::jsonb);
    wrote := true;
  exception
    when insufficient_privilege or check_violation then
      wrote := false;
  end;

  if wrote then
    raise exception
      'LEAK: an account was able to write a row onto another account. WITH CHECK is missing or wrong.';
  end if;

  perform set_config('role', 'postgres', true);

  raise notice
    'RLS verified — % own row(s) visible, 0 rows of the other account readable, cross-account write refused.',
    visible;
end $$;

-- Nothing above is kept: the canary row and the write attempt both go with it.
rollback;
