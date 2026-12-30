/**
 * Node unit tests for a look-only account's "set a new password" email (P1288). The database and the mail are stand-ins.
 * Run: node --test supabase/functions/look-only-mail/core.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, words, sha256Hex, LIVES_MS, type Account, type Deps } from './core.ts'

const A: Account = { id: 'a1', email: 'old@example.internal', username: 'looker' }
function world(over: { waiting?: Account[]; mail?: boolean; slow?: boolean } = {}) {
  const w = { now: 1_800_000_000_000, waiting: over.waiting ?? [{ ...A }], rows: new Map<string, { user_id: string; expires_at: string }>(), sent: [] as { to: string; subject: string; html: string; text: string }[], signIns: [] as string[], moved: [] as string[] }
  const d: Deps = {
    server: async r => r.headers.get('x-ohvara-cron') === 'word',
    waiting: async id => w.waiting.filter(a => !id || a.id === id),
    move: async (id, to) => { w.moved.push(to); w.waiting.find(a => a.id === id)!.email = to },
    keep: async (id, hash, until) => { for (const [k, v] of w.rows) if (v.user_id === id) w.rows.delete(k); w.rows.set(hash, { user_id: id, expires_at: until }) },
    find: async hash => w.rows.get(hash) ?? null,
    oneSignIn: async email => { w.signIns.push(email); return `once-${w.signIns.length}` },
    tooMany: async () => !!over.slow,
    mail: async (to, m) => { if (over.mail === false) return false; w.sent.push({ to, ...m }); return true },
    base: 'https://portal.example', now: () => w.now,
  }
  return { w, d }
}
const ask = (body: unknown, word = '') => new Request('https://x/functions/v1/look-only-mail', { method: 'POST', headers: word ? { 'x-ohvara-cron': word } : {}, body: JSON.stringify(body) })
const said = async (r: Response) => [r.status, await r.json()]
const keyIn = (text: string) => text.match(/reset-password\?k=([\w-]+)/)![1]

test('only the server can send it', async () => {
  const { w, d } = world()
  for (const word of ['', 'wrong']) assert.deepEqual(await said(await handle(ask({ action: 'send', to: 'me@example.com' }, word), d)), [403, { error: 'Not allowed' }])
  assert.deepEqual([w.sent.length, w.rows.size, w.moved.length], [0, 0, 0])
  assert.equal((await handle(ask({ action: 'send' }, 'word'), d)).status, 400)
  assert.equal((await handle(ask({ action: 'send', to: 'x@y.internal' }, 'word'), d)).status, 400, 'nobody reads that inbox')
})

test('the email: one address, one link, and only the scrambled link is kept', async () => {
  const { w, d } = world()
  assert.deepEqual(await said(await handle(ask({ action: 'send', to: ' Me@Example.com ' }, 'word'), d)), [200, { ok: true }])
  assert.deepEqual([w.sent.length, w.sent[0].to, w.moved], [1, 'me@example.com', ['me@example.com']])
  const k = keyIn(w.sent[0].text)
  assert.ok(w.sent[0].html.includes(`https://portal.example/reset-password?k=${k}`))
  assert.deepEqual([...w.rows.keys()], [await sha256Hex(k)])
  assert.equal(Date.parse([...w.rows.values()][0].expires_at) - w.now, LIVES_MS)
})

test('the link opens again and again until the password is in, for 7 days', async () => {
  const { w, d } = world(); await handle(ask({ action: 'send', to: 'me@example.com' }, 'word'), d); const k = keyIn(w.sent[0].text)
  assert.deepEqual(await said(await handle(ask({ action: 'open', k }), d)), [200, { token: 'once-1' }])
  w.now += LIVES_MS - 1000
  assert.deepEqual(await said(await handle(ask({ action: 'open', k }), d)), [200, { token: 'once-2' }], 'a mail program that opened it first took nothing away')
  w.now += 2000
  assert.deepEqual(await said(await handle(ask({ action: 'open', k }), d)), [400, { error: 'gone' }])
})
test('once the password is in, the link is dead', async () => {
  const { w, d } = world(); await handle(ask({ action: 'send', to: 'me@example.com' }, 'word'), d); const k = keyIn(w.sent[0].text)
  w.waiting = []
  assert.deepEqual(await said(await handle(ask({ action: 'open', k }), d)), [400, { error: 'gone' }]); assert.deepEqual(w.signIns, [])
})
test('a second email makes the first one’s link stop', async () => {
  const { w, d } = world(); for (const _ of [1, 2]) await handle(ask({ action: 'send', to: 'me@example.com' }, 'word'), d)
  assert.equal(w.moved.length, 1, 'the address is there already')
  assert.equal((await handle(ask({ action: 'open', k: keyIn(w.sent[0].text) }), d)).status, 400)
  assert.equal((await handle(ask({ action: 'open', k: keyIn(w.sent[1].text) }), d)).status, 200)
})
test('a made-up link, somebody else’s link and too many tries get nothing', async () => {
  const { w, d } = world()
  for (const k of ['', 'short', 'x'.repeat(32), '../../etc/passwd-and-more-of-it', null, 7]) assert.deepEqual(await said(await handle(ask({ action: 'open', k }), d)), [400, { error: 'gone' }])
  const theirs = 'somebody-elses-confirm-link-0001'; w.rows.set(await sha256Hex(theirs), { user_id: 'someone', expires_at: new Date(w.now + 1e6).toISOString() })
  assert.equal((await handle(ask({ action: 'open', k: theirs }), d)).status, 400, 'a confirm link of an ordinary account never signs anybody in here')
  assert.equal((await handle(ask({ action: 'open', k: 'x'.repeat(32) }), world({ slow: true }).d)).status, 429)
  assert.deepEqual(w.signIns, [])
})
test('no account waiting, or two: it stops instead of guessing', async () => {
  for (const waiting of [[], [{ ...A }, { ...A, id: 'a2' }]]) { const { w, d } = world({ waiting }); assert.equal((await handle(ask({ action: 'send', to: 'me@example.com' }, 'word'), d)).status, 409); assert.equal(w.sent.length, 0) }
})
test('an email that didn’t go out says so', async () => {
  assert.equal((await handle(ask({ action: 'send', to: 'me@example.com' }, 'word'), world({ mail: false }).d)).status, 502)
})
test('anything else is refused', async () => {
  const { d } = world()
  assert.equal((await handle(new Request('https://x/', { method: 'GET' }), d)).status, 405); assert.equal((await handle(new Request('https://x/', { method: 'OPTIONS' }), d)).status, 200)
  assert.equal((await handle(ask({ action: 'reset' }, 'word'), d)).status, 400); assert.equal((await handle(ask({}), d)).status, 400)
})
test('its words are plain and say how to sign in later', () => {
  const m = words('https://p/reset-password?k=1', 'https://p', 'looker'), all = `${m.subject} ${m.text}`
  assert.match(m.text, /sign in with the username looker and your new password/); assert.match(m.html, /username looker/); assert.match(m.text, /works for 7 days/)
  assert.doesNotMatch(all, /—|ghost|admin|leader/i)
  assert.match(words('l', 'b', null).text, /sign in with this email/); assert.ok(!words('l"><script>', 'b', '<b>').html.includes('<script>'))
})
