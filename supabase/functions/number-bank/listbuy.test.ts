/**
 * P1168 list buys, Twilio faked: nothing is bought with buying off or under $20 on Twilio (admins alerted via
 * bank_list_finish 'low_balance'); buys stop at the monthly cap (the rest 'cap'); an area code with nothing left gets
 * a number in its state; a failed Twilio buy is marked failed, not retried in a loop; only cron or an admin (one plan) may
 * run it; each bought number gets CNAM/webhooks and joins the texting pool like a manual buy.
 * Run: node --test supabase/functions/number-bank/listbuy.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, Refused, balanceCents, type Claim, type Store } from './logic.ts'

const PLAN = 'c1168000-0000-4000-8000-000000000001'
const env = { voiceUrl: 'https://x/help-voice', smsUrl: 'https://x/sms', configured: true }

type O = { buy_live?: boolean; balance?: string | null; cap?: number; spend?: number; items?: Claim['items']; empty?: string[]; failBuy?: boolean; role?: string }
function fakes(o: O = {}) {
  const calls: string[] = []
  const items: [string, string, string | null | undefined, string | null | undefined][] = []
  const finished: [string, string | null, number | null][] = []
  const pool: unknown[] = []
  const saved: unknown[] = []
  let claims = 0
  const store: Store = {
    caller: async () => ({ id: 'admin-1', role: o.role ?? 'admin', active: true }),
    settings: async () => ({ buy_live: o.buy_live ?? true, monthly_cents: 115 }),
    trust: async () => ({ profile: 'BU1', shaken: 'BU2', cnam: 'BU3' }),
    saveTrust: async () => {},
    priceSeen: async () => {},
    saved: async (...a) => { saved.push(a); return { number_id: `n${saved.length}` } },
    number: async () => null,
    retired: async () => {},
    registration: async () => {},
    smsPool: async (id, on, err) => { pool.push([id, on, err]) },
    textingNumbers: async () => [],
    textingSaved: async () => {},
    listsDue: async () => [PLAN],
    listClaim: async (id, force) => {
      claims++
      return {
        plan_id: id, list_id: 'L1', buy_live: o.buy_live ?? true, spend_cents: o.spend ?? 0, cap_cents: o.cap ?? 5000, low_cents: 2000,
        items: o.items ?? [
          { key: 'ac:305', kind: 'area', area_code: '305', state: 'FL', status: 'buy' },
          { key: 'ac:713', kind: 'area', area_code: '713', state: 'TX', status: 'buy' },
          { key: 'ac:214', kind: 'area', area_code: '214', state: 'TX', status: 'covered' },
          { key: 'st:GA', kind: 'state', state: 'GA', status: 'buy' }],
        ...(force ? { forced: true } : {}),
      } as Claim
    },
    listItem: async (_id, key, status, _n, phone) => { items.push([key, status, phone, _n]) },
    listFinish: async (id, note, bal) => { finished.push([id, note, bal]); return { status: 'ready', waiting: 0, cap: 0 } },
  }
  const twilio = async (method: string, path: string, params?: Record<string, string | string[]>) => {
    calls.push(`${method} ${path}`)
    if (path === '/Balance.json') return o.balance === null ? { status: 500, data: {} } : { status: 200, data: { balance: o.balance ?? '57.20', currency: 'USD' } }
    if (method === 'GET') {
      const q = new URLSearchParams(path.split('?')[1])
      const where = q.get('AreaCode') ?? q.get('InRegion')!
      if ((o.empty ?? []).includes(where)) return { status: 200, data: { available_phone_numbers: [] } }
      const ac = q.get('AreaCode') ?? ({ GA: '404', FL: '786', TX: '832' } as Record<string, string>)[where]
      return { status: 200, data: { available_phone_numbers: [{ phone_number: `+1${ac}5550101`, region: q.get('InRegion') ?? 'XX' }] } }
    }
    if (method === 'POST' && o.failBuy) return { status: 400, data: { message: 'Number not available' } }
    if (method === 'POST') return { status: 201, data: { sid: 'PN' + 'a'.repeat(32), phone_number: params?.PhoneNumber } }
    return { status: 204, data: {} }
  }
  const messaging = async (method: string, path: string, params?: Record<string, string>) => {
    calls.push(`MSG ${method} ${path}`)
    return { status: 201, data: { sid: params?.PhoneNumberSid } }
  }
  const hub = async () => ({ status: 201, data: {} })
  const pricing = async () => 115
  return { store, twilio, hub, pricing, calls, items, finished, pool, saved, claims: () => claims,
    env: { ...env, texting: { service: 'MG' + '0'.repeat(32), api: messaging } } }
}
const run = (f: ReturnType<typeof fakes>, body: unknown, cron = true) => handle(f.store, f.twilio, f.hub, f.pricing, f.env, 'jwt', body, { cron })
const buys = (f: ReturnType<typeof fakes>) => f.calls.filter(c => c === 'POST /IncomingPhoneNumbers.json').length
const refusal = async (p: Promise<unknown>) => { try { await p } catch (e) { if (e instanceof Refused) return e } assert.fail('expected a refusal') }

test('cron buys every planned number with $20+ and room under the cap, and each joins the texting pool', async () => {
  const f = fakes()
  const r: any = await run(f, { action: 'list_buy' })
  assert.equal(r.bought, 3)
  assert.equal(buys(f), 3)
  assert.deepEqual(f.items.map(i => [i[0], i[1]]), [['ac:305', 'bought'], ['ac:713', 'bought'], ['st:GA', 'bought']])
  assert.equal(f.items[2][2], '+14045550101')                           // GA: a Georgia number
  assert.equal(f.calls.filter(c => c.startsWith('MSG POST')).length, 3) // texting pool
  assert.deepEqual(f.finished, [[PLAN, null, 5720 - 345]])              // balance after the buys
  assert.ok(f.calls.indexOf('GET /Balance.json') < f.calls.indexOf('POST /IncomingPhoneNumbers.json'), 'balance checked before buying')
})

test('under $20 on Twilio: nothing bought, items wait, run ends low_balance (admins alerted)', async () => {
  const f = fakes({ balance: '17.40' })
  await run(f, { action: 'list_buy' })
  assert.equal(buys(f), 0)
  assert.deepEqual(f.items.map(i => i[1]), ['wait', 'wait', 'wait'])
  assert.deepEqual(f.finished, [[PLAN, 'low_balance', 1740]])
})

test('balance unreadable: nothing bought, plan stays pending', async () => {
  const f = fakes({ balance: null })
  await run(f, { action: 'list_buy' })
  assert.equal(buys(f), 0)
  assert.deepEqual(f.finished, [[PLAN, 'balance_unknown', null]])
})

test('the cap: buys stop when this month + the number would pass it, the rest wait on the cap', async () => {
  const f = fakes({ spend: 4800, cap: 5000 })           // room for 1 ($1.15)
  await run(f, { action: 'list_buy' })
  assert.equal(buys(f), 1)
  assert.deepEqual(f.items.map(i => [i[0], i[1]]), [['ac:305', 'bought'], ['ac:713', 'cap'], ['st:GA', 'cap']])
})

test('buying off: the plan is closed as off, Twilio untouched', async () => {
  const f = fakes({ buy_live: false })
  await run(f, { action: 'list_buy' })
  assert.equal(f.calls.length, 0)
  assert.deepEqual(f.finished, [[PLAN, 'off', null]])
})

test('an area code with nothing left gets a number in its state; nothing in the state either = unavailable', async () => {
  const f = fakes({ empty: ['305'], items: [{ key: 'ac:305', kind: 'area', area_code: '305', state: 'FL', status: 'buy' }] })
  await run(f, { action: 'list_buy' })
  assert.deepEqual(f.items.map(i => [i[0], i[1], i[2]]), [['ac:305', 'bought', '+17865550101']])
  const g = fakes({ empty: ['305', 'FL'], items: [{ key: 'ac:305', kind: 'area', area_code: '305', state: 'FL', status: 'buy' }] })
  await run(g, { action: 'list_buy' })
  assert.deepEqual(g.items.map(i => i[1]), ['unavailable'])
  assert.equal(buys(g), 0)
})

test('a Twilio refusal marks the item failed (no loop), nothing saved', async () => {
  const f = fakes({ failBuy: true })
  await run(f, { action: 'list_buy' })
  assert.deepEqual(f.items.map(i => i[1]), ['failed', 'failed', 'failed'])
  assert.equal(f.saved.length, 0)
})

test('a plan already claimed by another run is skipped', async () => {
  const f = fakes()
  f.store.listClaim = async () => null
  const r: any = await run(f, { action: 'list_buy' })
  assert.equal(buys(f), 0)
  assert.deepEqual(r.runs, [{ plan_id: PLAN, skipped: true }])
})

test('admins run one plan (forced); agents and the cron secret with other actions are refused', async () => {
  const f = fakes()
  const r: any = await run(f, { action: 'list_buy', plan_id: PLAN }, false)
  assert.equal(r.bought, 3)
  assert.equal((await refusal(run(fakes(), { action: 'list_buy' }, false))).status, 400)          // admin needs plan_id
  assert.equal((await refusal(run(fakes({ role: 'agent' }), { action: 'list_buy', plan_id: PLAN }, false))).status, 403)
  assert.equal((await refusal(run(fakes(), { action: 'buy', phones: ['+12145550101'], expect_cents: 115 }))).status, 400) // cron can't buy by hand
})

test('balanceCents reads Twilio dollars as cents', async () => {
  assert.equal(await balanceCents(async () => ({ status: 200, data: { balance: '20.004', currency: 'USD' } })), 2000)
  assert.equal(await balanceCents(async () => ({ status: 401, data: {} })), null)
})
