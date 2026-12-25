// P1259: makes the copy the same shape as live, from live's catalogs. No row of live's data is read: the only things asked for are
// table, rule and function definitions, bucket names and the job list.
import { readFileSync } from 'node:fs'
import { COPY, LIVE, change, q, read } from './db.mjs'
import { statements } from './ddl.mjs'

const SHAPE = readFileSync(new URL('./shape.sql', import.meta.url), 'utf8')
const HEAD = `set search_path = public, extensions; set statement_timeout = '150s';\n`
export const shapeOf = ref => read(ref, `${SHAPE} select kind, name, def from shape order by kind, name`)
export const jobsOf = ref => read(ref, `select jobname, schedule, command from cron.job order by jobname`)

// ── our own corner of the copy ── kept out of "public", so the copy's public side stays exactly like live's
const CORNER = String.raw`
create schema if not exists copy;
revoke all on schema copy from public, anon, authenticated;
grant usage on schema copy to service_role;
create table if not exists copy.about (one boolean primary key default true check (one), what text not null default 'Ohvara test copy. Made-up people only.', built_at timestamptz, filled_at timestamptz);
insert into copy.about default values on conflict do nothing;
-- everything the copy tried to send to the outside world. Nothing in here ever left.
create table if not exists copy.caught (id bigint generated always as identity primary key, at timestamptz not null default now(), kind text not null, sent_by text, to_whom text, said text, method text, url text, body jsonb, answered jsonb);
-- database changes tried here, so "live and the copy differ" can say why
create table if not exists copy.tried (id bigint generated always as identity primary key, file text not null, hash text not null, who text, at timestamptz not null default now(), result text not null, kept boolean not null default false);
create table if not exists copy.turn (one boolean primary key default true check (one), who text, what text, at timestamptz);
create table if not exists copy.todo (id int primary key, phase int not null, sql text not null, err text);
alter role authenticator set pgrst.db_schemas = 'public, graphql_public, copy';   -- only the functions' own key gets in; strangers and signed-in people are refused
grant select, insert, delete on copy.caught to service_role; grant select on copy.about to service_role;
-- the sign-in server hands its emails and codes to these two instead of sending them
create or replace function copy.hold_email(event jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  insert into copy.caught (kind, sent_by, to_whom, said, body) values ('email', 'sign-in', coalesce(nullif(event -> 'email_data' ->> 'email_action_type', '') || ' to ', '') || (event -> 'user' ->> 'email'),
    'Code ' || coalesce(event -> 'email_data' ->> 'token', '') || ', link code ' || coalesce(event -> 'email_data' ->> 'token_hash', ''), event -> 'email_data');
  return '{}'::jsonb;
end $$;
create or replace function copy.hold_text(event jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  insert into copy.caught (kind, sent_by, to_whom, said) values ('text', 'sign-in', event -> 'user' ->> 'phone', 'Code ' || (event -> 'sms' ->> 'otp'));
  return '{}'::jsonb;
end $$;
revoke all on function copy.hold_email(jsonb), copy.hold_text(jsonb) from public, anon, authenticated;
grant usage on schema copy to supabase_auth_admin; grant execute on function copy.hold_email(jsonb), copy.hold_text(jsonb) to supabase_auth_admin;
alter table copy.caught enable row level security; alter table copy.about enable row level security; alter table copy.tried enable row level security; alter table copy.turn enable row level security; alter table copy.todo enable row level security;
`

const WIPE = `
do $$ declare r record; begin
  if to_regclass('cron.job') is not null then for r in execute 'select jobid from cron.job' loop execute 'select cron.unschedule(' || r.jobid || ')'; end loop; end if;
  delete from auth.users;
  perform set_config('storage.allow_delete_query', 'true', true);
  delete from storage.objects;
  for r in select schemaname s, tablename t, policyname p from pg_policies where schemaname in ('storage', 'realtime') loop execute format('drop policy %I on %I.%I', r.p, r.s, r.t); end loop;
  alter role authenticator reset pgrst.db_pre_request;
end $$;`
// a few dozen at a time: dropping everything at once runs out of room for locks
const DROP = `
do $$ declare r record; begin
  for r in select format('drop %s if exists %s cascade', case c.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' else 'table' end, c.oid::regclass) as s
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm', 'r', 'p', 'S')
     and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype in ('e', 'i')) order by c.relkind = 'S', c.relkind <> 'v' limit 45 loop execute r.s; end loop;
end $$;
select count(*)::int as left from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm', 'r', 'p', 'S') and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype in ('e', 'i'))`
const DROP_REST = `
do $$ declare r record; begin
  for r in select format('drop function if exists %s cascade', p.oid::regprocedure) as s from pg_proc p where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e') loop execute r.s; end loop;
  for r in select format('drop type if exists %s cascade', t.oid::regtype) as s from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype in ('e', 'd') loop execute r.s; end loop;
end $$;`

const RUN = phases => `${HEAD}
do $run$ declare r record; p int; was int; now_ int; begin
  perform set_config('check_function_bodies', 'off', true);
  foreach p in array array[${phases}] loop
    loop
      select count(*) into was from copy.todo where phase = p; exit when was = 0;
      for r in select id, sql from copy.todo where phase = p order by id loop
        begin execute r.sql; delete from copy.todo where id = r.id; exception when others then update copy.todo set err = sqlerrm where id = r.id; end;
      end loop;
      select count(*) into now_ from copy.todo where phase = p; exit when now_ in (0, was);   -- 0 = all in; the same = nothing more will go in
    end loop;
  end loop;
end $run$;
select phase, left(regexp_replace(sql, '\\s+', ' ', 'g'), 160) as sql, err from copy.todo where phase in (${phases}) order by id limit 30`

export const corner = () => change(CORNER)
export async function build({ say = console.log, shape = shapeOf(LIVE), jobs = jobsOf(LIVE) } = {}) {
  say(`Read live's shape: ${shape.length} tables, columns, rules and functions. No rows of data.`)
  change(CORNER); change(WIPE)
  for (let left = 1; left > 0;) [{ left }] = change(DROP)
  change(DROP_REST + ' delete from copy.todo; delete from copy.tried where kept; update copy.about set built_at = null, filled_at = null;')
  const list = statements(shape)
  for (let i = 0, id = 0; i < list.length;) {
    const part = []; let size = 0
    while (i < list.length && size < 7e5) { const [phase, s] = list[i++]; part.push({ id: ++id, phase, sql: s }); size += s.length + 40 }
    change(`insert into copy.todo (id, phase, sql) select x.id, x.phase, x.sql from jsonb_to_recordset(${q(JSON.stringify(part))}::jsonb) as x(id int, phase int, sql text)`)
  }
  const stuck = []
  for (const p of ['1, 2, 3', '4', '5, 6', '7, 8', '9', '10', '11, 12']) { stuck.push(...change(RUN(p))); say(`  step ${p} in`) }
  // every job is here and switched off: they'd use up the month's free allowance, which live shares. A test runs the one it needs by hand.
  change(`select cron.alter_job(cron.schedule(x.jobname, x.schedule, x.command), active => false) from jsonb_to_recordset(${q(JSON.stringify(jobs).replaceAll(LIVE, COPY))}::jsonb) as x(jobname text, schedule text, command text)`)
  // the word live's timers use to prove who they are: a different one here, made inside the copy and never seen
  change(`select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), n) from unnest(array['fulfillment_cron_secret', 'resend_inbound_secret']) n where not exists (select 1 from vault.secrets s where s.name = n);
    update copy.about set built_at = now(); notify pgrst, 'reload config'; notify pgrst, 'reload schema'`)
  return stuck
}
