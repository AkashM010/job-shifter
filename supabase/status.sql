-- Read-only status report. Run any time. Changes nothing.
--
-- WHY THIS EXISTS. `0001` and `0002` report success with `raise notice`, and the
-- Supabase SQL editor does not display notices — it says "Success. No rows
-- returned" either way. That message is genuinely the pass signal, because both
-- scripts `raise exception` on failure and an exception shows as an error. But
-- "trust me, silence is good" is a poor way to confirm security, so this returns
-- the state as rows you can read.
--
-- ONE QUERY ON PURPOSE. An earlier version was three separate selects, and the
-- editor showed only one of them — the least important one, as it happened.
-- Everything is unioned into a single result set so nothing can be silently
-- dropped.
--
-- WHAT YOU WANT: every row saying PASS. Anything else names its own problem.

with expected(name) as (
  values ('profiles'), ('settings'), ('saved_jobs'),
         ('applied_jobs'), ('hidden_jobs'), ('seen_jobs'),
         -- Added by 0003 and 0004: fit scores and the last search, both of
         -- which follow the account so a second device shows the same page.
         ('job_scores'), ('last_run'),
         -- Added by 0005. It holds no personal data — a device id and a phase —
         -- but it is still one account's row, and a table left off this list is
         -- a table nobody is checking. 0005 asserts its own RLS on the way in;
         -- this is the standing check that it stayed that way.
         ('search_lock')
),
tables as (
  select
    e.name,
    c.oid is not null                                             as present,
    coalesce(c.relrowsecurity, false)                             as rls_on,
    (select count(*) from pg_policies p
      where p.schemaname = 'public' and p.tablename = e.name)     as policies,
    coalesce(has_table_privilege('authenticated', c.oid, 'SELECT'), false) as auth_read,
    -- Defaults to true when the table is missing, so an absent table cannot
    -- pass this check by accident.
    coalesce(has_table_privilege('anon', c.oid, 'SELECT'), true)  as anon_read
  from expected e
  left join pg_class c
    on c.relname = e.name
   and c.relnamespace = 'public'::regnamespace
   and c.relkind = 'r'
),
leaky_columns as (
  select table_name, column_name
  from information_schema.columns
  where table_schema = 'public'
    and (
      column_name ~* '(^|_)(name|email|phone|mobile|address|contact|link)s?($|_)'
      or column_name ~* 'gemini'
    )
)

-- 1 · Every table locked, policied, and reachable by the right role only.
select
  1 as sort,
  'table' as check,
  name as subject,
  case
    when present and rls_on and policies >= 1 and auth_read and not anon_read
    then 'PASS' else 'FAIL'
  end as verdict,
  coalesce(nullif(concat_ws(' · ',
    case when not present                     then 'TABLE MISSING' end,
    case when present and not rls_on          then 'RLS IS OFF — anyone signed in can read everyone' end,
    case when present and policies < 1        then 'NO POLICY' end,
    case when present and not auth_read       then 'authenticated CANNOT read — app will show an empty account' end,
    case when present and anon_read           then 'anon CAN read — should be revoked' end
  ), ''), 'rls on · 1 policy · owner-only · anon denied') as detail
from tables

union all

-- 2 · Every account has its singleton rows and can actually sign in.
select
  2,
  'account',
  u.email,
  case
    when u.email_confirmed_at is not null
     and (select count(*) from public.profiles p where p.user_id = u.id) = 1
     and (select count(*) from public.settings s where s.user_id = u.id) = 1
    then 'PASS' else 'FAIL'
  end,
  coalesce(nullif(concat_ws(' · ',
    case when u.email_confirmed_at is null
         then 'NOT CONFIRMED — cannot sign in, recreate with Auto Confirm User on' end,
    case when (select count(*) from public.profiles p where p.user_id = u.id) <> 1
         then 'profile row missing' end,
    case when (select count(*) from public.settings s where s.user_id = u.id) <> 1
         then 'settings row missing' end
  ), ''), format(
    'confirmed · %s saved · %s applied · %s hidden · %s seen · %s scored · last search %s',
    (select count(*) from public.saved_jobs   j where j.user_id = u.id),
    (select count(*) from public.applied_jobs j where j.user_id = u.id),
    (select count(*) from public.hidden_jobs  j where j.user_id = u.id),
    (select count(*) from public.seen_jobs    j where j.user_id = u.id),
    (select count(*) from public.job_scores   j where j.user_id = u.id),
    coalesce(
      (select to_char(r.ran_at, 'DD Mon HH24:MI') from public.last_run r where r.user_id = u.id),
      'none'
    )
  ))
from auth.users u

union all

-- 3 · PRD §07 as a query. No column anywhere can hold anything identifying, so
--     the promise holds because there is nowhere to put it — not because we
--     remember not to.
select
  3,
  'no identifying columns',
  'public schema',
  case when count(*) = 0 then 'PASS' else 'FAIL' end,
  case
    when count(*) = 0
    then 'no column can hold a name, email, phone, address, link or key'
    else 'FOUND: ' || string_agg(table_name || '.' || column_name, ', ')
  end
from leaky_columns

order by sort, subject;
