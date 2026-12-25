// P1248 — the robot's inbox: service role only, robots' mail only. Run: node --test supabase/functions/robot-inbox/core.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, linksOf, serverKeys, robotOf, wordsOf, type Api } from './core.ts'

const KEY = 'service-key-for-tests-only', NOW = Date.parse('2026-12-24T12:00:00Z'), ME = 'robot.bcdfgh.recruit@notices.ohvara.com'
const at = (min: number) => new Date(NOW - min * 60e3).toISOString()
type Row = Record<string, unknown>
const mail = (id: string, to: unknown, min: number, more: Row = {}): Row => ({ id, to, from: 'Lee <invites@ohvara.com>', subject: `S ${id}`, created_at: at(min), text: `Hi\n\nhttps://portal.ohvara.com/path#${id}`, html: null, ...more })

// A pretend Resend: the list has no words in it, just like the real one. size: how many it gives at a time.
function resend(rows: Row[], { size = 100, status = 200 } = {}) {
  const calls: string[] = []
  const api: Api = async path => {
    calls.push(path)
    if (status !== 200) return { ok: false, status, json: { message: 'secret detail' } }
    const one = /^\/emails\/receiving\/([^?]+)$/.exec(path)
    if (one) { const r = rows.find(x => x.id === one[1]); return { ok: !!r, status: r ? 200 : 404, json: { ...r, ...(r?.full as Row) } } }
    const after = new URLSearchParams(path.split('?')[1]).get('after'), from = after ? rows.findIndex(r => r.id === after) + 1 : 0
    return { ok: true, status: 200, json: { has_more: from + size < rows.length, data: rows.slice(from, from + size).map(({ text: _t, html: _h, full: _f, ...r }) => r) } }
  }
  return { api, calls }
}
const ask = (api: Api | null, body: unknown = {}, { key = KEY as string | null, method = 'POST', server = [KEY], apikey = '' } = {}) =>
  handle(new Request('https://x.supabase.co/functions/v1/robot-inbox', { method, headers: { ...(key && { Authorization: `Bearer ${key}` }), ...(apikey && { apikey }) }, ...(method === 'POST' && { body: typeof body === 'string' ? body : JSON.stringify(body) }) }), server, api, NOW)

test('nobody but the service role gets in, and Resend is never asked for them', async () => {
  const f = resend([mail('a1', [ME], 1)])
  for (const key of [null, '', 'anon-key', KEY + 'x', KEY.slice(0, -1), KEY.toUpperCase()]) assert.equal((await ask(f.api, {}, { key })).status, 401)
  for (const server of [[], [''], serverKeys(undefined, undefined), serverKeys('', '{"default":""}'), serverKeys('undefined', 'null')]) for (const key of [null, '', 'undefined', 'null']) assert.equal((await ask(f.api, {}, { key, server })).status, 401)
  assert.equal((await ask(f.api, {}, { key: null, apikey: 'anon-key' })).status, 401)
  assert.deepEqual(f.calls, [])
})

test('the server’s old-style and new-style keys both count, in either header', async () => {
  assert.deepEqual(serverKeys('old-style-service-key-000', '{"default":"new-style-service-key-000","x":5}'), ['old-style-service-key-000', 'new-style-service-key-000'])
  assert.deepEqual(serverKeys('old-style-service-key-000', 'not json'), ['old-style-service-key-000'])
  assert.equal((await ask(resend([]).api, {}, { key: null, apikey: KEY })).status, 200)
})

test('a robot email comes back with its words and its link', async () => {
  const r = await ask(resend([mail('a1', [ME], 1)]).api, { to: ME })
  assert.equal(r.status, 200)
  assert.deepEqual((await r.json()).mails, [{ to: ME, from: 'Lee <invites@ohvara.com>', subject: 'S a1', at: at(1), text: 'Hi\n\nhttps://portal.ohvara.com/path#a1', links: ['https://portal.ohvara.com/path#a1'] }])
})

test('other people’s mail is never returned, and its words are never fetched', async () => {
  const f = resend([
    mail('p1', ['lee-ab12@notices.ohvara.com'], 1), mail('p2', ['robot-ab12@notices.ohvara.com'], 1), mail('p3', ['robot.x@ohvara.com'], 1),
    mail('p4', ['robot.x@notices.ohvara.com.evil.com'], 1), mail('p5', ['xrobot.a@notices.ohvara.com'], 1), mail('p6', [ME, 'lee-ab12@notices.ohvara.com'], 1),
    mail('p7', [ME], 1, { cc: ['someone@example.com'] }), mail('p8', [ME], 1, { bcc: ['someone@example.com'] }), mail('p9', [ME], 1, { received_for: ['lee-ab12@notices.ohvara.com'] }),
    mail('p10', [], 1), mail('p11', [`"${ME}" <lee-ab12@notices.ohvara.com>`], 1), mail('ok', `Robot <${ME.toUpperCase()}>`, 2),
  ])
  const { mails } = await (await ask(f.api)).json()
  assert.deepEqual(mails.map((m: Row) => m.subject), ['S ok'])
  assert.deepEqual(f.calls.filter(c => !c.includes('?')), ['/emails/receiving/ok'])
})

test('someone else named only in the full email still stops it', async () => {
  const { mails } = await (await ask(resend([mail('a1', [ME], 1, { full: { cc: ['lee-ab12@notices.ohvara.com'] } })]).api)).json()
  assert.deepEqual(mails, [])
})

test('one address at a time: another robot’s mail is left out, and only a robot address can be asked for', async () => {
  const f = resend([mail('a1', ['robot.zzzzzz.recruit@notices.ohvara.com'], 1), mail('a2', [ME], 2)])
  assert.deepEqual((await (await ask(f.api, { to: ME })).json()).mails.map((m: Row) => m.subject), ['S a2'])
  const g = resend([])
  for (const to of ['lee-ab12@notices.ohvara.com', '', 'robot.*@notices.ohvara.com', 'robot.@notices.ohvara.com']) assert.equal((await ask(g.api, { to })).status, 400)
  assert.deepEqual(g.calls, [])
})

test('since: older mail is left out; newest first; it stops turning pages once past that time', async () => {
  const rows = [mail('a1', [ME], 1), mail('n1', ['lee-ab12@notices.ohvara.com'], 2), mail('a2', [ME], 3), mail('a3', [ME], 30), mail('a4', [ME], 60), mail('a5', [ME], 90)]
  const f = resend(rows, { size: 2 })
  assert.deepEqual((await (await ask(f.api, { since: at(10) })).json()).mails.map((m: Row) => m.subject), ['S a1', 'S a2'])
  assert.equal(f.calls.filter(c => c.includes('?')).length, 2)
  assert.equal((await ask(f.api, { since: 'yesterday-ish' })).status, 400)
  assert.deepEqual((await (await ask(resend([mail('old', [ME], 8 * 24 * 60)]).api, { since: '2020-01-01' })).json()).mails, [])
})

test('trouble is said plainly, with nothing of Resend’s answer in it', async () => {
  const r = await ask(resend([], { status: 429 }).api)
  assert.equal(r.status, 502); assert.deepEqual(await r.json(), { error: 'Resend answered 429' })
  assert.equal((await ask(null)).status, 503)
  assert.equal((await ask(resend([]).api, 'not json')).status, 400)
  assert.equal((await ask(resend([]).api, {}, { method: 'GET' })).status, 405)
})

test('links and words from an email with only html', () => {
  const html = '<style>a{}</style><p>Hi Ann,</p><p><a href="https://a.com/x?b=1&amp;c=2">Open</a> <a href=\'mailto:a@b.c\'>mail</a></p>'
  assert.deepEqual(linksOf('See https://a.com/y. Bye', html), ['https://a.com/x?b=1&c=2', 'https://a.com/y'])
  assert.equal(wordsOf(html), 'Hi Ann,\nOpen mail')
  assert.equal(robotOf({ to: [{ email: ME }] }), ME)
})
