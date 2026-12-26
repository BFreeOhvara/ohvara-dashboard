/**
 * P1279 — an admin's one-tap test call (mocked Twilio and stores, nothing rings).
 * Run: node --test supabase/functions/fulfillment-call/ownerTest.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle } from './core.ts'
import { robotState } from './ownerTest.ts'

const BOSS = '11111111-1111-4111-8111-111111111111', CALL = '66666666-6666-4666-8666-666666666666'
const ROBOT = '+15125550190', CELL = '+15125550110', FROM = '+15125550120', HURL = 'https://x.supabase.co/functions/v1/help-voice'
const TALKS = [{ phone_number: ROBOT, voice_url: 'https://twimlets.com/echo' }]

function world(o: any = {}) {
  const twilio: any[] = [], saved: any[] = [], began: any[] = []
  const store: any = { userFromJwt: async (j: string) => (j === 'boss' ? BOSS : null), role: async () => o.role ?? 'admin', voiceLive: async () => o.live ?? true }
  const agents: any = {
    store: { role: store.role, voiceLive: store.voiceLive, saveAgentCall: async (id: string, p: any) => { saved.push([id, p]) } },
    env: { from: null, helpUrl: HURL, configured: true },
    owner: {
      target: async (...a: any[]) => { began.push(['target', ...a]); return o.target ?? { ok: true, robot: ROBOT } },
      begin: async (...a: any[]) => { began.push(['begin', ...a]); return o.begin ?? { ok: true, run_id: 'run', call_id: CALL, from: FROM, agent_phone: CELL, client_phone: ROBOT, name: 'Robot Tester' } },
    },
  }
  const phone: any = async (method: string, path: string, params: any) => {
    twilio.push({ method, path, params })
    if (method === 'GET') return o.lookup ?? { status: 200, data: { incoming_phone_numbers: o.numbers ?? TALKS } }
    return o.ring ?? { status: 201, data: { sid: 'CAcell' } }
  }
  const run = async (body: any, jwt = 'boss') => {
    const r = await handle(new Request('https://x/f', { method: 'POST', headers: { Authorization: `Bearer ${jwt}` }, body: JSON.stringify(body) }), store, phone, { configured: true } as any, undefined, agents)
    return { status: r.status, body: await r.json() }
  }
  return { run, twilio, saved, began, rang: () => twilio.filter(c => c.method === 'POST') }
}
const GO = { action: 'test_call', test: 'real_call' }

test('the tap rings only the phone and number the database gives, for 5 minutes at most', async () => {
  const w = world(), r = await w.run({ ...GO, phone: '+15125550999', to: '+15125550999', lead_id: CALL })
  assert.deepEqual(r, { status: 200, body: { ok: true, run_id: 'run' } })
  assert.equal(w.rang().length, 1)
  const p = w.rang()[0].params
  assert.equal(p.To, CELL); assert.equal(p.From, FROM); assert.equal(p.TimeLimit, '300')
  assert.equal(p.Url, `${HURL}?event=ds_bridge&dc=${CALL}`)
  assert.deepEqual(w.saved, [[CALL, { agent_call_sid: 'CAcell' }]])
})
test('looking whether it could go rings nobody and starts nothing', async () => {
  const w = world()
  assert.deepEqual((await w.run({ action: 'test_ready', test: 'real_call' })).body, { ok: true })
  assert.equal(w.rang().length, 0); assert.ok(!w.began.some(b => b[0] === 'begin'))
})
test('a second tap gets the same call back', async () => {
  const w = world({ begin: { ok: true, already: true, run_id: 'run', call_id: CALL } })
  assert.deepEqual((await w.run(GO)).body, { ok: true, already: true, run_id: 'run' })
  assert.equal(w.rang().length, 0)
})
test('nobody but an admin, signed in, for a test that exists', async () => {
  for (const role of ['agent', 'fulfillment', 'recruit']) { const w = world({ role }); assert.equal((await w.run(GO)).status, 403); assert.equal(w.twilio.length + w.began.length, 0) }
  assert.equal((await world().run(GO, 'nobody')).status, 401)
  assert.equal((await world().run({ action: 'test_call', test: 'other' })).status, 400)
  assert.equal((await world({ target: { ok: false, reason: 'not_admin' } }).run(GO)).status, 403)
})
test('no call unless the robot\'s number is ours today and answers by itself', async () => {
  const cases: [any, string][] = [
    [{ numbers: [] }, 'not_ours'], [{ numbers: [{ phone_number: '+15125550191', voice_url: 'https://a' }] }, 'not_ours'], [{ numbers: [{ phone_number: ROBOT, voice_url: '' }] }, 'silent'],
    [{ numbers: [{ phone_number: ROBOT, voice_url: HURL }] }, 'silent'], [{ numbers: [{ phone_number: ROBOT, voice_url: 'https://a', trunk_sid: 'TK1' }] }, 'silent'], [{ lookup: { status: 500, data: {} } }, 'unknown'],
  ]
  for (const [o, code] of cases) { const w = world(o), r = await w.run(GO); assert.equal(r.body.code, code); assert.ok(r.body.error.length > 20); assert.equal(w.rang().length, 0); assert.ok(!w.began.some(b => b[0] === 'begin')) }
  assert.equal(await robotState(async () => { throw new Error('down') }, ROBOT, HURL), 'unknown')
})
test('refusals are said in words, and nothing rings', async () => {
  for (const reason of ['not_set_up', 'cell_changed', 'no_robot']) { const w = world({ target: { ok: false, reason } }), r = await w.run(GO); assert.equal(r.status, 409); assert.equal(r.body.code, reason); assert.equal(w.twilio.length, 0) }
  for (const reason of ['busy', 'outside_hours', 'no_number']) { const w = world({ begin: { ok: false, reason } }), r = await w.run(GO); assert.equal(r.body.code, reason); assert.equal(w.rang().length, 0) }
  assert.equal((await world({ live: false }).run(GO)).body.code, 'voice_off')
})
test('a number that changed between the check and the call is never called', async () => {
  const w = world({ begin: { ok: true, run_id: 'run', call_id: CALL, from: FROM, agent_phone: CELL, client_phone: '+15125550777' } })
  assert.equal((await w.run(GO)).body.code, 'no_robot'); assert.equal(w.rang().length, 0); assert.equal(w.saved[0][1].status, 'ended')
})
test('a phone that can\'t be rung closes the call', async () => {
  const w = world({ ring: { status: 400, data: {} } }), r = await w.run(GO)
  assert.equal(r.status, 502); assert.equal(w.saved[0][1].end_reason, 'ring_failed')
})
