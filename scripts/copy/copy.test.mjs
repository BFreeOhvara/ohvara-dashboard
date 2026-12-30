// P1259: the guard that keeps heavy work off live, and the comparison that says whether the copy still matches. No network, no database.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { CORNER } from './build.mjs'
import { COPY, LIVE, onlyOnCopy, refOf, rowsIn, sql } from './db.mjs'
import { column, statements } from './ddl.mjs'
import { NO_AGENT, plainAgent, seesSample, WHO, allowed } from './look.mjs'
import { compare, flat, shorter } from './same.mjs'
import { madeUp } from './people.mjs'
import { wanted } from './switches.mjs'

const jwt = ref => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ iss: 'supabase', ref, role: 'service_role' })).toString('base64url')}.x`
const url = ref => `https://${ref}.supabase.co`

test('knows which project an address or key belongs to', () => {
  for (const ref of [LIVE, COPY]) for (const t of [ref, url(ref), `${url(ref)}/rest/v1/leads?x=1`, `db.${ref}.supabase.co`, `postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres`, `postgresql://postgres.${ref}:pw@aws-0-us-east-2.pooler.supabase.com:6543/postgres`, `https://${ref}.functions.supabase.co/athena`, jwt(ref)]) assert.equal(refOf(t), ref, t)
})
test('says it can\'t tell when it can\'t', () => {
  for (const t of ['', null, undefined, 'localhost', 'http://127.0.0.1:54321', 'https://api.ohvara.com', 'sb_secret_abc', `https://${COPY}.supabase.co.evil.com`, `https://evil.com/?x=${url(COPY)}`, `https://evil.com/${COPY}.supabase.co`, `https://${COPY}.supabase.co@evil.com`, 'eyJnope', 'postgresql://postgres:pw@aws-0-us-east-2.pooler.supabase.com:6543/postgres']) assert.equal(refOf(t), '', String(t))
})
test('heavy work runs on the copy and nowhere else', () => {
  onlyOnCopy('x', url(COPY), jwt(COPY))
  assert.throws(() => onlyOnCopy('The robot', url(LIVE)), /only runs on the test copy.*LIVE Ohvara.*nothing ran/)
  assert.throws(() => onlyOnCopy('The robot', url(COPY), jwt(LIVE)), /LIVE Ohvara/)      // the copy's address with live's key
  assert.throws(() => onlyOnCopy('The robot', jwt(COPY), url('avgvmzshujwphneykuvu')), /another project/)
  for (const t of ['https://portal.ohvara.com', '', undefined, 'sb_secret_abc']) assert.throws(() => onlyOnCopy('The robot', t), /can't place/)
  assert.throws(() => onlyOnCopy('The robot'), /say what it's connected to/)
})
test('nothing here can write to live', () => assert.rejects(sql(LIVE, 'select 1', { write: true }), /LIVE Ohvara/))

// The real scripts, started the way someone would by mistake: with live's address.
const start = (cmd, args, env) => { const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20e3, env: { ...process.env, SUPABASE_URL: url(LIVE), VITE_SUPABASE_URL: url(LIVE), SUPABASE_SERVICE_ROLE_KEY: 'x', SUPABASE_SERVICE_ROLE: 'x', SETUP_PASSWORD: 'x', ...env } }); return r.error ? null : `${r.status} ${r.stdout}${r.stderr}` }
for (const s of ['scripts/security/door-check.mjs', 'scripts/test-multi-rep-distribution.mjs', 'scripts/setup-accounts.mjs']) test(`${s} refuses live`, () => { const said = start(process.execPath, [s]); assert.match(said, /only runs on the test copy/); assert.doesNotMatch(said, /^0/) })
for (const s of ['scripts/seed_leads.py', 'scripts/seed_sample_leads.py']) test(`${s} refuses live`, t => { const said = start('python', [s]); if (!said) return t.skip('no Python here'); assert.match(said, /only runs on the test copy/); assert.doesNotMatch(said, /^0/) })
test('the stranger test refuses any database without the copy\'s corner', async () => {
  const { PGlite } = await import('@electric-sql/pglite'), db = await PGlite.create()
  await assert.rejects(db.exec(readFileSync('scripts/security/stranger-test.sql', 'utf8')), /only runs on the test copy/)
  await db.close()
})

test('the same rule written with other brackets is the same rule; other logic is not', () => {
  assert.equal(flat('CHECK (((a >= 1) AND (a <= 3)) AND (b = 2))'), flat('CHECK ((a >= 1) AND (a <= 3) AND (b = 2))'))
  assert.equal(flat('(((x = 1) OR (x = 2)) OR (x = 3))'), flat('((x = 1) OR (x = 2) OR (x = 3))'))
  assert.notEqual(flat('((a OR b) AND c)'), flat('(a OR (b AND c))'))
  assert.notEqual(flat('(NOT (a AND b))'), flat('((NOT a) AND b)'))
  assert.notEqual(flat("(a = 'x AND (y)')"), flat("(a = 'x AND y')"))
})
test('finds what is missing, extra and different', () => {
  const a = [{ kind: 'policy', name: 'leads.own', def: 'using ((a AND b) AND c)' }, { kind: 'grant', name: 'leads', def: 'anon:SELECT' }, { kind: 'table', name: 'x', def: 'rls' }], b = [{ kind: 'policy', name: 'leads.own', def: 'using (a AND b AND c)' }, { kind: 'grant', name: 'leads', def: '' }, { kind: 'table', name: 'y', def: 'rls' }]
  assert.deepEqual(compare(a, b), ['different: grant leads', 'only on live: table x', 'only on the copy: table y']); assert.deepEqual(compare(a, a), [])
})
test('a new table is said once, not once for each column; a hole in an old table still shows', () => {
  assert.deepEqual(shorter(['only on live: column asks.id', 'only on live: constraint asks.asks_pkey', 'only on live: grant asks', 'only on live: index asks_at_idx', 'only on live: policy public.asks.own', 'only on live: table asks', 'only on live: column leads.extra', 'only on the copy: policy public.leads.zz', 'only on live: function f(a int)', 'only on live: function grant f(a int)']),
    ['only on live: table asks', 'only on live: column leads.extra', 'only on the copy: policy public.leads.zz', 'only on live: function f(a int)'])
})
test('reads a column back into its parts', () => {
  assert.deepEqual(column("003 text default 'not null'::text not null"), { type: 'text', made: '', fallback: "'not null'::text", must: ' not null' })
  assert.deepEqual(column('001 bigint generated always as identity not null'), { type: 'bigint', made: ' generated always as identity', fallback: '', must: ' not null' })
  assert.equal(column('002 numeric(12,2) generated always as (round(a, 2)) stored').made, ' generated always as (round(a, 2)) stored')
  assert.deepEqual(column('004 timestamp with time zone'), { type: 'timestamp with time zone', made: '', fallback: '', must: '' })
})
test('live\'s own address never gets onto the copy', () => {
  const s = statements([{ kind: 'function', name: 'post()', def: `create function post() returns text language sql as $$ select '${url(LIVE)}/functions/v1/x' $$\n/* owner postgres */` }]).map(x => x[1]).join()
  assert.ok(s.includes(url(COPY)) && !s.includes(LIVE) && !s.includes('owner postgres'))
})
test('phone numbers and emails in settings become made-up ones that look the same', () => {
  const s = madeUp('{"a":"(800) 432-9876","b":"+18004329876","c":"800-432-9876","mail":"claims@realcarrier.com","id":"2026122512"}')
  assert.match(s, /\(800\) 555-01\d\d/); assert.match(s, /"\+180055501\d\d"/); assert.match(s, /800-555-01\d\d/); assert.match(s, /someone\d+@example\.com/)
})
test('only true/false and numbers are taken from live\'s settings, never words or a person\'s row', () => {
  const c = (name, def) => ({ kind: 'column', name, def: `001 ${def}` })
  const w = wanted([c('app_settings.id', 'integer not null'), c('app_settings.open', 'boolean default false not null'), c('app_settings.cap', 'numeric(12,2)'), c('app_settings.link', 'text'), c('app_settings.more', 'jsonb'), c('agent_lead_settings.agent_id', 'uuid not null'), c('agent_lead_settings.active', 'boolean'), c('save_teams.team_id', 'uuid not null'), c('save_teams.is_on', 'boolean'), { kind: 'constraint', name: 'save_teams.save_teams_pkey', def: 'PRIMARY KEY (team_id)' }, c('leads.is_sample', 'boolean')])
  assert.deepEqual(w, [{ t: 'app_settings', cols: ['open', 'cap'], who: null }, { t: 'save_teams', cols: ['is_on'], who: 'team_id' }])
})
test('an answer it cannot read is an error, never "nothing found"', () => {
  assert.deepEqual(rowsIn('{ "boundary": "x", "rows": [{"a":1}], "warning": "w" }'), [{ a: 1 }]); assert.deepEqual(rowsIn('[{"a":1}]'), [{ a: 1 }]); assert.deepEqual(rowsIn('{"rows":[]}'), [])
  for (const s of ['', 'OK', '{"message":"done"}', '{broken']) assert.equal(rowsIn(s), null, s)
})

// A real practice run on a small database in memory, with the same SQL the copy runs.
test('a practice run tells the truth', async () => {
  const { PGlite, EXTENSIONS, SUPABASE_STANDIN } = await import('../run-sql-tests.mjs'), here = f => readFileSync(new URL(f, import.meta.url), 'utf8')
  const db = await PGlite.create({ extensions: EXTENSIONS }), run = async (a, b = null) => (await db.query('select copy.practice($1, $2) as r', [a, b])).rows[0].r
  await db.exec(SUPABASE_STANDIN + 'create role supabase_auth_admin; create role recruit;' + CORNER + `create view copy.shape as ${here('./shape.sql')} select kind, name, def from shape;` + here('./lab.sql') + `
    create table profiles (id uuid primary key, email text, role text); insert into profiles values (gen_random_uuid(), 'full@ohvara.internal', 'agent'), (gen_random_uuid(), 'empty@ohvara.internal', 'agent');
    create table clients (id int primary key, owner uuid, name text, sold date); alter table clients enable row level security; create policy own on clients for select to authenticated using (owner = auth.uid());
    insert into clients select 1, id, 'Ann', '2026-01-01' from profiles where email like 'full%';
    create function private(p text) returns boolean language sql immutable as $f$ select p ~ '\\d{3}[-. ]\\d{2}' /* kept */ -- a note
    $f$;
    create function ring() returns trigger language plpgsql as $f$ begin perform net.http_post('https://${COPY}.supabase.co/functions/v1/lead-workflow-sms?x=1', '{}'::jsonb); return new; end $f$; create trigger ring after update on clients for each row execute function ring();`)
  const before = (await db.query('select copy.shape_now() || copy.rows_now() as x')).rows[0].x

  let r = await run(`create or replace function private(p text) returns boolean language sql immutable as $f$ select p ~ '\\d{3}[-.]\\d{2}' /* kept */ -- a note\n$f$`)
  assert.deepEqual(r.shape, ['function private(p text)'], 'a space taken out inside quotes is a change'); assert.deepEqual(r.untried, ['private'], 'and it says nobody tried it')
  r = await run(`create or replace function private(p text) returns boolean language sql immutable as $f$   select p ~ '\\d{3}[-. ]\\d{2}'  /* kept */ $f$`)
  assert.deepEqual(r.shape, [], 'a comment or spacing between words is not')
  r = await run('create policy all_of_it on clients for select to authenticated using (true)', 'drop policy all_of_it on clients')
  assert.deepEqual(r.answers, ['empty > table clients'], 'it says who sees more'); assert.deepEqual(r.undone, { shape: [], rows: [], answers: [] })
  r = await run(`update clients set sold = '2026-02-02'`)
  assert.deepEqual(r.calls, [`https://${COPY}.supabase.co/functions/v1/lead-workflow-sms x1`], 'it says what would be sent'); assert.deepEqual(r.rows, ['clients'])
  r = await run(`select cron.schedule('nightly', '* * * * *', 'select 1'); select vault.create_secret('x', 'word')`, 'select 1')
  assert.deepEqual(r.undone.shape, ['stored secret word (new)', 'timer nightly (new)'], 'an undo that forgets a timer or a secret is caught')
  r = await run('create table broken (id nope)'); assert.equal(r.failed, 'putting it in'); assert.match(r.why, /nope/)
  assert.deepEqual((await db.query('select copy.shape_now() || copy.rows_now() as x')).rows[0].x, before, 'and nothing is ever left behind')
  await db.close()
})
test('finds a real phone number or email however it is written, and nothing in ids', async () => {
  const { PGlite, EXTENSIONS, SUPABASE_STANDIN } = await import('../run-sql-tests.mjs'), db = await PGlite.create({ extensions: EXTENSIONS })
  await db.exec(SUPABASE_STANDIN + 'create role supabase_auth_admin; create role recruit;' + CORNER + readFileSync(new URL('./proof.sql', import.meta.url), 'utf8') + 'create table people (id text, about jsonb)')
  const found = async () => (await db.query(`select coalesce(sum(times), 0)::int n from copy.not_made_up() where place = 'public.people'`)).rows[0].n
  for (const ok of ['+15125550123', '(512) 555-0101', '512.555.0199', 'ann@example.com', 'full@ohvara.internal', '11182822-4512-4444-8778-128224512444', 'f0a5124447788b1c2d3e4f5a6b7c8d9e', '99900038']) await db.query('insert into people values ($1, $2)', [ok, JSON.stringify({ x: ok })])
  assert.equal(await found(), 0)
  for (const bad of ['+15124447788', '5124447788', '15124447788', '(512) 444-7788', '512-444-7788', '512.444.7788', '512 444 7788', '+1 512 444 7788', 'someone@gmail.com', 'brayden@ohvara.internal']) { await db.query('delete from people'); await db.query('insert into people values ($1, null)', [bad]); assert.equal(await found(), 1, bad) }
  await db.close()
})
// P1271: the look signed in Casey as the leader, and she only ever sees sample info
test('the one look at live: the leader sees real pages, and a leader is never passed off as an agent', () => {
  const p = (id, x) => ({ id, role: 'agent', is_demo: true, is_test: false, is_active: true, deleted_at: null, ...x }), casey = p('7e570000-0000-4000-8000-000000000002'), made = p('b', { is_test: true }), leads = [casey.id]
  assert.equal(WHO.leader.id, casey.id); assert.equal(seesSample(casey), false); assert.equal(seesSample(made), true)
  assert.equal(plainAgent([casey, made], leads), null); assert.match(NO_AGENT, /no made-up plain agent/)
  assert.equal(plainAgent([casey, made, p('a')], leads).id, 'a')
  // P1288: a look-only account is nobody's test account, however it's marked
  const looks = p('g', { is_test: true, ghost: true, ghost_real_at: '2026-12-31T00:00:00Z' }); assert.deepEqual([allowed(looks), allowed(casey), allowed(null), allowed(p('r', { is_demo: false }))], [false, true, false, false]); assert.equal(plainAgent([looks], []), null)
  for (const x of [{ is_test: true }, { is_demo: false }, { is_active: false }, { deleted_at: '2026-12-01' }, { role: 'fulfillment' }]) assert.equal(plainAgent([p('a', x)], leads), null, JSON.stringify(x))   // not made up = a real person: never
})
