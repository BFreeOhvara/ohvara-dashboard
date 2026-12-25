// P1259: the guard that keeps heavy work off live, and the comparison that says whether the copy still matches. No network, no database.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'
import { COPY, LIVE, onlyOnCopy, refOf, sql } from './db.mjs'
import { column, statements } from './ddl.mjs'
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
  const s = statements([{ kind: 'function', name: 'post()', def: `create function post() returns text language sql as $$ select '${url(LIVE)}/functions/v1/x' $$\n-- owner postgres` }]).map(x => x[1]).join()
  assert.ok(s.includes(url(COPY)) && !s.includes(LIVE) && !s.includes('-- owner'))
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
