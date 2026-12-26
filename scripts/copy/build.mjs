// P1259: makes the copy the same shape as live, from live's catalogs. No row of live's data is read: the only things asked for are
// table, rule and function definitions, bucket names and the job list.
import { readFileSync } from 'node:fs'
import { COPY, LIVE, change, q, read } from './db.mjs'
import { statements } from './ddl.mjs'

const SHAPE = readFileSync(new URL('./shape.sql', import.meta.url), 'utf8')
export const shapeOf = ref => read(ref, `${SHAPE} select kind, name, def from shape order by kind, name`)
export const jobsOf = ref => read(ref, `select jobname, schedule, command from cron.job order by jobname`)

// ── our own corner of the copy ── kept out of "public", so the copy's public side stays exactly like live's
export const CORNER = String.raw`
create schema if not exists copy;
revoke all on schema copy from public, anon, authenticated;
grant usage on schema copy to service_role;
create table if not exists copy.about (one boolean primary key default true check (one), what text not null default 'Ohvara test copy. Made-up people only.', built_at timestamptz, filled_at timestamptz);
insert into copy.about default values on conflict do nothing;
-- everything the copy tried to send to the outside world. Nothing in here ever left.
create table if not exists copy.caught (id bigint generated always as identity primary key, at timestamptz not null default now(), kind text not null, sent_by text, to_whom text, said text, method text, url text, body jsonb, answered jsonb);
-- database changes tried here, so "live and the copy differ" can say why
create table if not exists copy.tried (id bigint generated always as identity primary key, file text not null, hash text not null, who text, at timestamptz not null default now(), result text not null, kept boolean not null default false);
create table if not exists copy.turn (one boolean primary key default true check (one), who text, what text, at timestamptz);   -- whose turn it is (turn.mjs)
insert into copy.turn default values on conflict do nothing;
alter table copy.turn enable row level security;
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
alter table copy.caught enable row level security; alter table copy.about enable row level security; alter table copy.tried enable row level security; alter table copy.todo enable row level security;
`

// Two long jobs, each one call. They save as they go: doing it all at once runs out of room for locks.
const WORK = `
create or replace procedure copy.wipe() language plpgsql as $$ declare r record; n int; begin
  if to_regclass('cron.job') is not null then for r in execute 'select jobid from cron.job' loop execute 'select cron.unschedule(' || r.jobid || ')'; end loop; end if;
  for r in select schemaname s, tablename t, policyname p from pg_policies where schemaname in ('storage', 'realtime') loop execute format('drop policy %I on %I.%I', r.p, r.s, r.t); end loop;
  alter role authenticator reset pgrst.db_pre_request; drop view if exists copy.shape;
  loop
    n := 0;
    for r in select format('drop %s if exists %s cascade', case c.relkind when 'v' then 'view' when 'm' then 'materialized view' when 'S' then 'sequence' else 'table' end, c.oid::regclass) as s
      from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('v', 'm', 'r', 'p', 'S')
       and not exists (select 1 from pg_depend d where d.classid = 'pg_class'::regclass and d.objid = c.oid and d.deptype in ('e', 'i')) order by c.relkind = 'S', c.relkind <> 'v' limit 45 loop execute r.s; n := n + 1; end loop;
    commit; exit when n = 0;
  end loop;
  for r in select format('drop function if exists %s cascade', p.oid::regprocedure) as s from pg_proc p where p.pronamespace = 'public'::regnamespace and not exists (select 1 from pg_depend d where d.classid = 'pg_proc'::regclass and d.objid = p.oid and d.deptype = 'e') loop execute r.s; end loop;
  for r in select format('drop type if exists %s cascade', t.oid::regtype) as s from pg_type t where t.typnamespace = 'public'::regnamespace and t.typtype in ('e', 'd') loop execute r.s; end loop;
  delete from auth.users;   -- once the portal's own rules about removing people are gone
  perform set_config('storage.allow_delete_query', 'true', true); delete from storage.objects;
  delete from copy.todo; delete from copy.caught; update copy.tried set kept = false where kept; update copy.about set built_at = null, filled_at = null;
end $$;
create or replace procedure copy.put_in() language plpgsql as $$ declare r record; p int; was int; now_ int; begin
  perform set_config('check_function_bodies', 'off', false), set_config('search_path', 'public, extensions', false);
  for p in 1 .. 12 loop
    loop
      select count(*) into was from copy.todo where phase = p; exit when was = 0;
      for r in select id, sql from copy.todo where phase = p order by id loop
        begin execute r.sql; delete from copy.todo where id = r.id; exception when others then update copy.todo set err = sqlerrm where id = r.id; end;
      end loop;
      select count(*) into now_ from copy.todo where phase = p; exit when now_ in (0, was);   -- 0 = all in; the same = nothing more will go in
    end loop;
    commit;
  end loop;
  execute 'reset check_function_bodies'; execute 'reset search_path';
end $$;`

export const corner = () => change(CORNER)
export async function build({ say = console.log } = {}) {
  const [shape, jobs] = await Promise.all([shapeOf(LIVE), jobsOf(LIVE), change(CORNER + WORK).then(() => change('call copy.wipe()'))])
  say(`Read live's shape: ${shape.length} tables, columns, rules and functions. No rows of data.`)
  say('  Cleared the copy')
  const list = statements(shape)
  for (let i = 0, id = 0; i < list.length;) {
    const part = []; let size = 0
    while (i < list.length && size < 12e5) { const [phase, s] = list[i++]; part.push({ id: ++id, phase, sql: s }); size += s.length + 60 }
    await change(`insert into copy.todo (id, phase, sql) select x.id, x.phase, x.sql from jsonb_to_recordset(${q(JSON.stringify(part))}::jsonb) as x(id int, phase int, sql text)`)
  }
  await change('call copy.put_in()'); say('  Put the tables, rules and functions in')
  // every timer is here and switched off: they'd use up the month's free allowance, which live shares. A test runs the one it needs by hand.
  const [{ stuck }] = await change(`select cron.alter_job(cron.schedule(x.jobname, x.schedule, x.command), active => false) from jsonb_to_recordset(${q(JSON.stringify(jobs).replaceAll(LIVE, COPY))}::jsonb) as x(jobname text, schedule text, command text);
    -- the words live's timers and mail use to prove who they are: different ones here, made inside the copy and never seen
    select vault.create_secret(encode(extensions.gen_random_bytes(24), 'hex'), n) from unnest(array['fulfillment_cron_secret', 'resend_inbound_secret']) n where not exists (select 1 from vault.secrets s where s.name = n);
    update copy.about set built_at = now(); notify pgrst, 'reload config'; notify pgrst, 'reload schema';
    select coalesce(jsonb_agg(jsonb_build_object('sql', left(regexp_replace(sql, '\\s+', ' ', 'g'), 160), 'err', err)), '[]') as stuck from copy.todo`)
  return stuck
}
