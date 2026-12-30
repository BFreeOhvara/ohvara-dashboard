// P1288 — an account that only looks (profiles.ghost) saves, sends, calls and charges nothing. The database's side of it is tested in
// supabase/tests/p1288_ghost.sql; here: every server function that acts for the person signed in asks first, and no later migration brings
// back one of the database functions without its first line.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const FN = new URL('../supabase/functions/', import.meta.url), MIG = new URL('../supabase/migrations/', import.meta.url)

// ── server functions ──
// Not wrapped in lookOnly(), and why that's fine. A new one that reads who is signed in needs the wrapper, or a line here.
const WHY = {
  'account-email': 'its own email and password: that has to work',
  athena: 'answers it, and refuses to do anything for it, in athena/core.js',
  'claim-invite': 'only for an account with no portal yet; one with a portal gets nothing from it',
  'app-review-logins': 'admins only', 'eterna-door': 'admins, or a door key', 'fetch-secrets': 'names for anybody, everything else admins only',
  'fulfillment-recording': 'admins only', 'fulfillment-stripe-balance': 'admins only', 'indeed-scraper': 'admins only', 'maps-scraper': 'admins only',
  'meta-ads': 'admins only', 'number-bank': 'admins only', 'payment-intake': 'admins only', 'stripe-pay-commission': 'admins only',
}
const code = dir => readdirSync(new URL(`${dir}/`, FN)).filter(f => /\.(ts|js)$/.test(f) && !/\.test\./.test(f)).map(f => readFileSync(new URL(`${dir}/${f}`, FN), 'utf8')).join('\n')
const dirs = readdirSync(FN, { withFileTypes: true }).filter(d => d.isDirectory() && d.name !== '_shared' && existsSync(new URL(`${d.name}/index.ts`, FN))).map(d => d.name)

test('every server function that reads who is signed in asks whether they only look, or says why not', () => {
  const asks = dirs.filter(d => /auth\.getUser\(|getClaims\(|personOf\(/.test(code(d)))
  assert.ok(asks.length > 25, 'the search still finds them')
  for (const d of asks) {
    const has = /Deno\.serve\(lookOnly\(/.test(code(d))
    assert.ok(has || WHY[d], `${d}: put lookOnly() around its handler (supabase/functions/_shared/ghost.ts), or a line in WHY`)
    assert.ok(!(has && WHY[d]), `${d} has it, so its line in WHY can go`)
  }
  for (const d of Object.keys(WHY)) assert.ok(asks.includes(d), `${d} doesn't read who is signed in any more: its line in WHY can go`)
})
test('what stays open for it are looks: nothing that saves, sends, calls or charges', () => {
  const open = Object.fromEntries(dirs.flatMap(d => { const m = code(d).match(/b => \[([^\]]*)\]\.includes\(b\?\.action\)\)\)/); return m ? [[d, m[1].replace(/['\s]/g, '').split(',')]] : [] }))
  assert.deepEqual(open, {
    'agent-billing': ['inbound_get', 'overview'], 'dialer-call': ['pending', 'next_up'], 'lead-spend': ['signup_quote'], 'recruit-call': ['view'],
    'recruit-path': ['look', 'form_pic', 'leader_file', 'agent_look', 'file', 'back_file'], 'send-agent-invite': ['status'], 'team-numbers': ['status'],
  })
})

// The wrapper itself, run here with a made-up answer from the database.
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const key = p => `Bearer x.${b64(p)}.y`
const ID = 'a1288000-0000-4000-8000-0000000000ee'
const load = async () => {
  const js = read('../supabase/functions/_shared/ghost.ts').replace(/^import .*$/m, '').replace(/^type Ask.*$/m, '').replace(/: ReturnType<typeof createClient> \| null/, '').replace(/ask: Ask/, 'ask').replaceAll('q: Ask', 'q')
    .replace(/\(db as any\)/, 'db').replace(/authorization: string \| null\): string \| null/, 'authorization)').replace(/id: string, /, 'id, ').replace(/\): Promise<boolean>/, ')').replace(/\(e as Error\)/g, 'e')
    .replace(/body: unknown, status: number/, 'body, status').replace(/handler: \(req: Request\) => Response \| Promise<Response>, open\?: \(body: any\) => boolean/, 'handler, open').replace(/req: Request\): Promise<Response>/, 'req)').replaceAll('_KEY\')!', '_KEY\')').replaceAll('_URL\')!', '_URL\')')
  return import(`data:text/javascript;base64,${Buffer.from(js).toString('base64')}`)
}
const post = (headers, body) => new Request('http://x/', { method: 'POST', headers, body: JSON.stringify(body) })

test('the wrapper: refused with the sentence, looks go through, everybody else as before', async () => {
  const { lookOnly, LOOK_ONLY, personOf } = await load()
  assert.equal(LOOK_ONLY, 'This is real information, so nothing is saved from here.')
  let ran = 0, asked = 0
  const h = async req => { ran++; return Response.json({ got: (await req.json()).action }) }
  const q = yes => async () => { asked++; return { data: { ghost: yes }, error: null } }
  const me = { Authorization: key({ role: 'authenticated', sub: ID }) }

  let r = await lookOnly(h, undefined, q(true))(post(me, { action: 'send' }))
  assert.deepEqual([r.status, await r.json(), ran], [403, { error: LOOK_ONLY, code: 'ghost' }, 0])
  r = await lookOnly(h, b => ['view'].includes(b?.action), q(true))(post(me, { action: 'view' }))
  assert.deepEqual([r.status, await r.json(), ran], [200, { got: 'view' }, 1], 'a look goes through, body and all')
  r = await lookOnly(h, b => ['view'].includes(b?.action), q(true))(post(me, { action: 'send' }))
  assert.deepEqual([r.status, ran], [403, 1])
  r = await lookOnly(h, b => ['view'].includes(b?.action), q(true))(new Request('http://x/', { method: 'POST', headers: me, body: 'not json' }))
  assert.deepEqual([r.status, ran], [403, 1], 'a body nobody can read is no look')
  r = await lookOnly(h, undefined, q(false))(post(me, { action: 'send' }))
  assert.deepEqual([r.status, ran], [200, 2], 'anybody else: nothing changed')

  asked = 0
  for (const a of [undefined, 'Bearer sb_secret_abc', key({ role: 'service_role' }), key({ role: 'anon' }), 'Bearer a.b.c'])
    await lookOnly(h, undefined, q(true))(post(a ? { Authorization: a } : {}, { action: 'tick' }))
  assert.deepEqual([asked, ran], [0, 7], 'the server\'s own keys and timers are never asked about')
  assert.equal(personOf(key({ role: 'authenticated', sub: 'x' })), null)
  r = await lookOnly(() => new Response('ok'), undefined, q(true))(new Request('http://x/', { method: 'OPTIONS', headers: me }))
  assert.equal(r.status, 200, 'the browser\'s own check before a call')
})
test('no answer from the database is never a yes: the handler doesn\'t run', async () => {
  const { lookOnly, looksOnly } = await load(), me = { Authorization: key({ role: 'authenticated', sub: ID }) }
  let n = 0, ran = 0
  const down = async () => { n++; return { data: null, error: { code: '57014' } } }, err = console.error
  console.error = () => {}
  const r = await lookOnly(() => { ran++; return new Response('ok') }, undefined, down)(post(me, {}))
  console.error = err
  assert.deepEqual([r.status, n, ran], [503, 2, 0], 'asked twice, then it says so')
  let k = 0
  assert.equal(await looksOnly(ID, async () => (k++ ? { data: { ghost: false }, error: null } : { data: null, error: { code: '57014' } })), false, 'the second try counts')
  assert.equal(await looksOnly(ID, async () => ({ data: null, error: { code: '42703' } })), false, 'a database from before 414 has nobody like that')
})

// ── the database, from here on ──
const GUARD = /ghost_(guard|own)\(\)/
test('a later migration that writes one of these functions again keeps its first line', () => {
  const files = readdirSync(MIG).filter(f => /^\d+.*\.sql$/.test(f)).sort((a, b) => parseInt(a) - parseInt(b)), at = files.findIndex(f => /^\d+_p1288_ghost\.sql$/.test(f))
  assert.ok(at > 0)
  const sql = read(`../supabase/migrations/${files[at]}`)
  const names = new Set([...sql.split('-- 5. The guard')[1].split('-- 6. ')[0].matchAll(/([a-z_0-9]+)\(/g)].map(m => m[1]))
  assert.ok(names.size > 300 && names.has('book_appointment') === sql.includes('book_appointment('), `${names.size} names`)
  for (const f of files.slice(at + 1)) {
    const t = read(`../supabase/migrations/${f}`)
    for (const m of t.matchAll(/create or replace function (?:public\.)?([a-z_0-9]+)\s*\(([\s\S]*?)(\$[a-z_]*\$)([\s\S]*?)\3/gi)) {
      if (!names.has(m[1])) continue
      assert.match(m[4], GUARD, `${f}: ${m[1]} lost "declare ghost_ boolean := public.ghost_guard();"`)
    }
  }
})
