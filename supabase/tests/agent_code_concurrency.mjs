/**
 * agent_code_concurrency — people whose names start the same, signing up at the same moment (P1257, migration 385).
 * One database session can't show this, so it isn't in the .sql tests.
 *
 *   1. 50 at once, same first four letters: all 50 get in, 50 different codes, nobody's earlier code changes
 *   2. the one ahead fails: the one waiting gets in with the code it would have had
 *   3. a sign-up that hangs only holds up the same three letters, not everyone
 *
 * THROWAWAY DATABASES ONLY: the accounts it makes stay. It refuses any host but localhost / 127.0.0.1 / ::1.
 * Run (every migration applied, as the postgres role, with `pg` installed or through deno):
 *   AGENT_CODE_TEST_DB_URL=postgres://postgres@127.0.0.1:55432/postgres node --test supabase/tests/agent_code_concurrency.mjs
 */
import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'

const pg = await import('pg').catch(() => import('npm:pg@8'))
const { Client } = pg.default ?? pg
const URL_ = process.env.AGENT_CODE_TEST_DB_URL || ''
const host = (() => { try { return new URL(URL_).hostname.replace(/^\[|\]$/g, '') } catch { return '' } })()
if (!['localhost', '127.0.0.1', '::1'].includes(host)) {
  throw new Error('AGENT_CODE_TEST_DB_URL must be a local throwaway database (localhost / 127.0.0.1 / ::1); refusing to run.')
}

const open = []
const connect = async () => { const c = new Client({ connectionString: URL_ }); await c.connect(); open.push(c); return c }
// Three random letters nobody has used, so the file can run twice on the same database.
const letters = () => Array.from({ length: 3 }, () => String.fromCharCode(65 + Math.floor(Math.random() * 26))).join('')
const signUp = (c, name, id = randomUUID()) => c.query(
  `insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)
   values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2,
           '{"provider":"email","providers":["email"],"role":"agent"}', jsonb_build_object('full_name', $3::text), now(), now())`,
  [id, `code_race_${id}@example.invalid`, name])
let db
const codes = async name => (await db.query('select agent_code from public.profiles where full_name = $1', [name])).rows.map(r => r.agent_code)
const waiting = async () => { for (let i = 0; i < 100; i++) { if ((await db.query(`select 1 from pg_locks where locktype = 'advisory' and not granted`)).rowCount) return; await new Promise(r => setTimeout(r, 20)) } throw new Error('nobody waited') }

before(async () => { db = await connect() })
after(async () => { for (const c of open) await c.end().catch(() => {}) })

test('50 at once with the same first four letters all get in', async () => {
  const p = letters(), all = `select id, agent_code from public.profiles where agent_code is not null order by id`
  const had = (await db.query(all)).rows
  const cs = await Promise.all(Array.from({ length: 50 }, connect))
  const got = await Promise.allSettled(cs.map(c => signUp(c, `${p}e Race`)))
  assert.deepEqual(got.filter(r => r.status === 'rejected').map(r => r.reason.message), [])
  const { rows } = await db.query(`select agent_code from public.profiles where agent_code like $1`, [`DS-${p}%`])
  assert.equal(rows.length, 50)
  assert.equal(new Set(rows.map(r => r.agent_code)).size, 50)
  const now = new Map((await db.query(all)).rows.map(r => [r.id, r.agent_code]))
  for (const r of had) assert.equal(now.get(r.id), r.agent_code)
})

test('the one ahead fails, the one waiting still gets in', async () => {
  const p = letters(), [a, b] = [await connect(), await connect()]
  await a.query('begin'); await signUp(a, `${p}e Ahead`)
  const second = signUp(b, `${p}e Waiting`)
  await waiting(); await a.query('rollback'); await second
  assert.deepEqual(await codes(`${p}e Waiting`), [`DS-${p}E`])
})

test('a sign-up that hangs only holds up the same three letters', async () => {
  const p = letters(), other = letters(), [a, b] = [await connect(), await connect()]
  await a.query('begin'); await signUp(a, `${p}e Hangs`)
  await b.query(`set statement_timeout = '3s'`)
  await signUp(b, `${other}e Someone`)
  assert.deepEqual(await codes(`${other}e Someone`), [`DS-${other}E`])
  await a.query('rollback')
})
