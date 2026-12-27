// P1280: Athena for a whole team. The real migration and its undo, in a small database in memory.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PGlite } from '@electric-sql/pglite'

const file = p => readFileSync(new URL(`../supabase/${p}`, import.meta.url), 'utf8')
const T = '10000000-0000-4000-8000-000000000001', U = '10000000-0000-4000-8000-000000000002', who = n => `20000000-0000-4000-8000-00000000000${n}`
test('everyone on the team has Athena, new ones too, and loses her when they leave', async () => {
  const db = await PGlite.create()
  await db.exec(`create role anon; create role authenticated; create role service_role; create schema auth;
    create function auth.uid() returns uuid language sql as 'select null::uuid';
    create function raven_only() returns void language plpgsql as 'begin if current_setting(''t.no'', true) = ''1'' then raise exception ''Not allowed''; end if; end';
    create table profiles (id uuid primary key, role text default 'agent', is_active boolean default true);
    create table agent_teams (id uuid primary key, kind text default 'house', active boolean default true);
    create table agent_team_members (agent_id uuid primary key references profiles(id) on delete cascade, team_id uuid not null references agent_teams(id));
    create table athena_people (agent_id uuid primary key references profiles(id) on delete cascade, is_on boolean not null default false, voice_ok boolean not null default false, voice_on boolean not null default false, cap_cents int not null default 500, updated_at timestamptz default now(), updated_by uuid);
    insert into agent_teams (id) values ('${T}'), ('${U}');
    insert into profiles (id) select ('20000000-0000-4000-8000-00000000000' || n)::uuid from generate_series(1, 7) n;
    update profiles set is_active = false where id = '${who(7)}';
    insert into agent_team_members values ('${who(1)}', '${T}'), ('${who(2)}', '${T}'), ('${who(7)}', '${T}');
    insert into athena_people (agent_id, is_on) values ('${who(2)}', false), ('${who(5)}', true);`)
  await db.exec(file('migrations/404_p1280_athena_new_agents.sql'))
  const on = async () => (await db.query('select right(agent_id::text, 1) n from athena_people where is_on order by 1')).rows.map(r => r.n).join('')
  const set = async v => (await db.query('select athena_team_set($1, $2) r', [T, v])).rows[0].r
  assert.equal(await on(), '5')
  await db.exec(`insert into agent_team_members values ('${who(3)}', '${T}')`); assert.equal(await on(), '5', 'nothing happens while the team is off')
  assert.equal((await set(true)).people, 2); assert.equal(await on(), '135', 'an admin had turned 2 off, 7 is inactive')
  await db.exec(`insert into agent_team_members values ('${who(4)}', '${T}'), ('${who(5)}', '${T}'), ('${who(6)}', '${U}')`); assert.equal(await on(), '1345')
  assert.deepEqual((await db.query(`select voice_ok, cap_cents from athena_people where agent_id = '${who(4)}'`)).rows[0], { voice_ok: false, cap_cents: 500 })
  await db.exec(`update agent_team_members set team_id = '${U}' where agent_id = '${who(3)}'; delete from agent_team_members where agent_id in ('${who(4)}', '${who(5)}')`)
  assert.equal(await on(), '15', '3 and 4 left; 5 has her from an admin')
  await db.exec(`insert into agent_team_members values ('${who(4)}', '${T}')`); assert.equal(await on(), '145', 'back on the team, back on')
  await db.exec(`delete from profiles where id = '${who(4)}'`); assert.equal(await on(), '15')
  await set(true); await set(false); assert.equal(await on(), '5')
  await db.exec(`set t.no = '1'`); await assert.rejects(set(true), /Not allowed/); await db.exec(`set t.no = '0'`)
  await set(true); await db.exec(file('undo/404_undo.sql')); assert.equal(await on(), '5')
  await db.exec(`insert into agent_team_members values ('${who(5)}', '${T}')`)
  await db.exec(file('migrations/404_p1280_athena_new_agents.sql')); assert.equal(await on(), '5')
})
