/**
 * P1158 number bank: nothing is bought without the confirm step (buying on + the confirmed total matches the live price),
 * admins only, at most 5 a request, retire needs a confirm and only touches bank numbers.
 * Run: node --test supabase/functions/number-bank/logic.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, Refused, type Store } from './logic.ts'

const ID = 'b1158000-0000-4000-8000-000000000001'
const env = { voiceUrl: 'https://x/help-voice', smsUrl: 'https://x/sms', configured: true }

function fakes(o: { role?: string; buy_live?: boolean; price?: number | null; pool?: string } = {}) {
  const calls: string[] = []
  const saved: unknown[] = []
  const retired: string[] = []
  const store: Store = {
    caller: async () => ({ id: 'admin-1', role: o.role ?? 'admin', active: true }),
    settings: async () => ({ buy_live: o.buy_live ?? true, monthly_cents: 115 }),
    trust: async () => ({ profile: 'BU1', shaken: 'BU2', cnam: 'BU3' }),
    saveTrust: async () => {},
    priceSeen: async () => {},
    saved: async (...a) => { saved.push(a); return { number_id: ID } },
    number: async () => ({ id: ID, phone: '+12145550001', twilio_sid: 'PN' + '1'.repeat(32), pool: o.pool ?? 'bank', status: 'active' }),
    retired: async id => { retired.push(id) },
    registration: async () => {},
  }
  const twilio = async (method: string, path: string, params?: Record<string, string | string[]>) => {
    calls.push(`${method} ${path} ${JSON.stringify(params ?? {})}`)
    if (method === 'GET') return { status: 200, data: { available_phone_numbers: [
      { phone_number: '+12145550101', locality: 'Dallas', region: 'TX' }, { phone_number: '+12145550102', locality: 'Dallas', region: 'TX' }] } }
    if (method === 'POST') return { status: 201, data: { sid: 'PN' + 'a'.repeat(32), phone_number: params?.PhoneNumber } }
    return { status: 204, data: {} }
  }
  const hub = async () => ({ status: 201, data: {} })
  const pricing = async () => (o.price === undefined ? 115 : o.price)
  return { store, twilio, hub, pricing, calls, saved, retired }
}
const run = (f: ReturnType<typeof fakes>, body: unknown) => handle(f.store, f.twilio, f.hub, f.pricing, env, 'jwt', body)
const refusal = async (p: Promise<unknown>) => { try { await p } catch (e) { if (e instanceof Refused) return e } assert.fail('expected a refusal') }
const posts = (f: ReturnType<typeof fakes>) => f.calls.filter(c => c.startsWith('POST'))

test('agents can\'t search or buy', async () => {
  const f = fakes({ role: 'agent' })
  assert.equal((await refusal(run(f, { action: 'search', area_code: '214' })))!.status, 403)
})

test('search shows the numbers and the monthly cost', async () => {
  const f = fakes({ price: 115 })
  const r: any = await run(f, { action: 'search', area_code: '214' })
  assert.equal(r.monthly_cents, 115)
  assert.equal(r.numbers.length, 2)
  assert.ok(f.calls[0].includes('AreaCode=214'))
})

test('buying is off: nothing is bought', async () => {
  const f = fakes({ buy_live: false })
  const e = await refusal(run(f, { action: 'buy', area_code: '214', count: 2, expect_cents: 230 }))
  assert.equal(e!.code, 'buy_off')
  assert.equal(posts(f).length, 0)
})

test('no confirmed total, or a stale one: nothing is bought, the real total comes back', async () => {
  const f = fakes({ price: 120 })
  const e1 = await refusal(run(f, { action: 'buy', area_code: '214', count: 2 }))
  assert.equal(e1!.code, 'confirm_cost')
  const e2 = await refusal(run(f, { action: 'buy', area_code: '214', count: 2, expect_cents: 230 }))
  assert.equal(e2!.code, 'confirm_cost')
  assert.equal(e2!.extra.total_cents, 240)
  assert.equal(posts(f).length, 0)
})

test('confirmed: buys each number pointed at help-voice, saves and registers it', async () => {
  const f = fakes({ price: 115 })
  const r: any = await run(f, { action: 'buy', area_code: '214', count: 2, expect_cents: 230 })
  assert.equal(r.bought.length, 2)
  assert.equal(posts(f).length, 2)
  assert.ok(posts(f)[0].includes('"VoiceUrl":"https://x/help-voice"') && posts(f)[0].includes('"SmsUrl":"https://x/sms"'))
  assert.deepEqual((f.saved[0] as unknown[]).slice(2, 4), ['TX', 115])
})

test('at most 5 numbers a request', async () => {
  const f = fakes()
  assert.equal((await refusal(run(f, { action: 'buy', state: 'TX', count: 6, expect_cents: 690 })))!.status, 400)
  assert.equal(posts(f).length, 0)
})

test('retire needs a confirm and only releases bank numbers', async () => {
  const f = fakes()
  assert.equal((await refusal(run(f, { action: 'retire', number_id: ID })))!.code, 'confirm')
  const g = fakes({ pool: 'main' })
  assert.equal((await refusal(run(g, { action: 'retire', number_id: ID, confirm: true })))!.status, 409)
  await run(f, { action: 'retire', number_id: ID, confirm: true })
  assert.ok(f.calls.some(c => c.startsWith('DELETE /IncomingPhoneNumbers/PN')))
  assert.deepEqual(f.retired, [ID])
})
