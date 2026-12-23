import { assert, assertEquals } from 'jsr:@std/assert'
import { handle, ics, confirmMail, nudgeMail, originOk, whenText, zoneOk, type Deps, type Mail } from './core.ts'

const T = 'a'.repeat(64)
const mk = (over: Partial<Deps> = {}, rows: Record<string, unknown> = {}) => {
  const calls: [string, Record<string, unknown>][] = []
  const sent: Mail[] = []
  const deps: Deps = {
    rpc: async (fn, args) => { calls.push([fn, args]); return fn in rows ? (rows[fn] as { data: unknown; error: null }) : { data: { ok: true }, error: null } },
    send: async m => { sent.push(m); return true },
    overLimit: async () => false, isCron: async () => false, site: 'https://saintimperialgroup.com', log: () => {}, ...over,
  }
  return { deps, calls, sent }
}
const booked = { data: { ok: true, id: 'c1', at: '2026-12-19T20:30:00Z', minutes: 15, moved: false, first: 'Maria', email: 'maria@example.com', team: 'Saint Imperial' }, error: null }

Deno.test('a bad link never reaches the database', async () => {
  const { deps, calls } = mk()
  assertEquals((await handle(deps, { action: 'view', t: 'nope' }, '1.1.1.1')).body.code, 'bad_token')
  assertEquals((await handle(deps, { action: 'drop', t: T }, '1.1.1.1')).status, 400)
  assertEquals(calls.length, 0)
})

Deno.test('book: books, emails the confirmation with an .ics and the move/cancel link, marks it sent', async () => {
  const { deps, calls, sent } = mk({}, { recruit_call_book: booked })
  const r = await handle(deps, { action: 'book', t: T, at: '2026-12-19T20:30:00.000Z', tz: 'America/New_York' }, '1.1.1.1')
  assertEquals(r.body, { ok: true, at: '2026-12-19T20:30:00Z', minutes: 15, moved: false, emailed: true })
  assertEquals(calls[0], ['recruit_call_book', { p_token: T, p_at: '2026-12-19T20:30:00.000Z', p_tz: 'America/New_York' }])
  assertEquals(calls[1], ['recruit_call_mail_mark', { p_id: 'c1', p_kind: 'confirm', p_sent: true }])
  assertEquals(sent[0].to, 'maria@example.com')
  assert(sent[0].subject.startsWith('Your call is booked: Saturday, December 19 at 3:30 PM EST'))
  assert(sent[0].text.includes(`https://saintimperialgroup.com/call?t=${T}`))
  assert(sent[0].ics?.includes('DTSTART:20261219T203000Z') && sent[0].ics.includes('DTEND:20261219T204500Z'))
})

Deno.test('book: a taken time comes back as the database says it; email down → not marked (the sweep retries)', async () => {
  const taken = mk({}, { recruit_call_book: { data: null, error: { message: 'That time was just taken. Pick another.', hint: 'taken' } } })
  assertEquals((await handle(taken.deps, { action: 'book', t: T, at: '2026-12-19T20:30:00Z' }, null)).body, { error: 'That time was just taken. Pick another.', code: 'taken' })
  const down = mk({ send: async () => false }, { recruit_call_book: booked })
  assertEquals((await handle(down.deps, { action: 'book', t: T, at: '2026-12-19T20:30:00Z' }, null)).body.emailed, false)
  assertEquals(down.calls.length, 1)
  assertEquals((await handle(down.deps, { action: 'book', t: T, at: 'soon' }, null)).body.error, 'Pick a time.')
})

Deno.test('limits: too many tries', async () => {
  const { deps } = mk({ overLimit: async b => b === 'recruit-call-change' })
  assertEquals((await handle(deps, { action: 'book', t: T, at: '2026-12-19T20:30:00Z' }, '1.1.1.1')).body.code, 'limit')
})

Deno.test('sweep: only for pg_cron; sends reminders, gives back failures', async () => {
  const due = { data: [{ id: 'c1', kind: 'remind', at: '2026-12-19T20:30:00Z', minutes: 15, tz: null, first: 'Maria', email: 'm@x.co', token: T, team: 'Saint Imperial' },
                       { id: 'c2', kind: 'confirm', at: '2026-12-20T20:30:00Z', minutes: 15, tz: null, first: 'Sam', email: 'fail@x.co', token: T, team: 'Saint Imperial' }], error: null }
  assertEquals((await handle(mk({}, { recruit_call_mail_take: due }).deps, { action: 'sweep' }, null)).status, 401)
  const { deps, calls, sent } = mk({ isCron: async () => true, send: async m => m.to !== 'fail@x.co' }, { recruit_call_mail_take: due })
  assertEquals((await handle(deps, { action: 'sweep' }, null)).body, { ok: true, due: 2, sent: 1 })
  assertEquals(calls[2], ['recruit_call_mail_mark', { p_id: 'c2', p_kind: 'confirm', p_sent: false }])
  void sent
})

Deno.test('times and the calendar file', () => {
  assertEquals(whenText('2026-12-19T20:30:00Z', 'America/Chicago'), 'Saturday, December 19 at 2:30 PM CST')
  assertEquals(whenText('2026-12-19T20:30:00Z', 'Not/AZone'), 'Saturday, December 19 at 2:30 PM CST')
  assertEquals(zoneOk('America/Los_Angeles'), 'America/Los_Angeles')
  assertEquals(zoneOk('x'.repeat(80)), null)
  const f = ics({ id: 'c1', at: '2026-12-19T20:30:00Z', minutes: 15, team: 'Saint Imperial' }, 'https://s/call?t=1', new Date('2026-12-18T00:00:00Z'))
  assert(f.includes('\r\nUID:c1@saintimperialgroup.com\r\n') && f.includes('SUMMARY:Call with Saint Imperial'))
  assert(confirmMail({ id: 'c1', at: '2026-12-19T20:30:00Z', minutes: 15, first: '<b>', email: 'a@b.co', token: T }, 'https://s', true).html.includes('&lt;b&gt;'))
})

// P1216: closed the apply dialog on "pick your call time" without booking.
const open = { data: { ok: true, first: 'Maria', team: 'Saint Imperial', closed: false, call: null, slots: [] }, error: null }
const app = async () => ({ first: 'Maria', email: 'maria@example.com' })
Deno.test('nudge: no call yet → one "pick your call time" email with their link', async () => {
  const { deps, sent } = mk({ app }, { recruit_call_view: open })
  const r = await handle(deps, { action: 'nudge', t: T }, '1.1.1.1')
  assertEquals(r.body, { ok: true, sent: true })
  assertEquals(sent.length, 1)
  assertEquals(sent[0].to, 'maria@example.com')
  assert(sent[0].text.includes(`https://saintimperialgroup.com/call?t=${T}`))
  assert(sent[0].html.includes('Pick my call time'))
})
Deno.test('nudge: never when they have a call, the application is closed, or one went out today', async () => {
  for (const view of [{ ...open.data, call: { at: '2026-12-20T15:00:00Z' } }, { ...open.data, closed: true }]) {
    const { deps, sent } = mk({ app }, { recruit_call_view: { data: view, error: null } })
    assertEquals((await handle(deps, { action: 'nudge', t: T }, '1.1.1.1')).body, { ok: true, sent: false })
    assertEquals(sent.length, 0)
  }
  const buckets: string[] = []
  const { deps, sent } = mk({ app, overLimit: async b => { buckets.push(b); return b === 'recruit-call-nudge' } }, { recruit_call_view: open })
  assertEquals((await handle(deps, { action: 'nudge', t: T }, '1.1.1.1')).body, { ok: true, sent: false })
  assertEquals(sent.length, 0)
  assertEquals(buckets, ['recruit-call-change', 'recruit-call-nudge'])
})
Deno.test('nudge: a bad link is refused before the database', async () => {
  const { deps, calls } = mk({ app })
  assertEquals((await handle(deps, { action: 'nudge', t: 'x' }, '1.1.1.1')).body.code, 'bad_token')
  assertEquals(calls.length, 0)
})
Deno.test('nudgeMail: plain words, no team → Saint Imperial Group', () => {
  const m = nudgeMail({ first: 'Jo', email: 'jo@example.com', token: T }, 'https://saintimperialgroup.com/')
  assertEquals(m.subject, 'One step left: pick your call time')
  assert(m.text.includes('Thanks for applying to Saint Imperial Group.'))
})

// P1225: a Team Leader already met them and canceled the call.
Deno.test('sweep: canceled because they already met: one email, no link to pick another time', async () => {
  const met = { data: [{ id: 'c9', kind: 'met', at: '2026-12-19T20:30:00Z', minutes: 15, tz: null, first: 'Dre', email: 'dre@x.co', token: T, team: 'Saint Imperial', leader: 'Nate' }], error: null }
  const { deps, sent } = mk({ isCron: async () => true }, { recruit_call_mail_take: { data: [], error: null }, recruit_call_mail_cancels: met })
  assertEquals((await handle(deps, { action: 'sweep' }, null)).body, { ok: true, due: 1, sent: 1 })
  const m = (sent as { to: string; html: string; text: string; ics?: string }[])[0]
  assertEquals(m.to, 'dre@x.co')
  assert(m.text.includes('already met Nate') && !m.html.includes('/call?t=') && !!m.ics?.includes('METHOD:CANCEL'))
  const down = mk({ isCron: async () => true, send: async () => false }, { recruit_call_mail_take: { data: [], error: null }, recruit_call_mail_cancels: met })
  await handle(down.deps, { action: 'sweep' }, null)
  assertEquals(down.calls.at(-1), ['recruit_call_mail_mark', { p_id: 'c9', p_kind: 'met', p_sent: false }])
})

Deno.test('P1232: the portal and the phone app may book; strangers may not', () => {
  for (const o of ['https://portal.ohvara.com', 'https://ohvara-dashboard.vercel.app', 'https://localhost', 'capacitor://localhost', 'ohvara://localhost', 'https://saintimperialgroup.com', 'http://localhost:5173']) {
    if (!originOk(o)) throw new Error(`refused ${o}`)
  }
  for (const o of ['https://evil.com', 'https://portal.ohvara.com.evil.com', 'http://portal.ohvara.com', 'https://xportal.ohvara.com', 'https://localhost.evil.com', 'null']) {
    if (originOk(o)) throw new Error(`allowed ${o}`)
  }
})
