/**
 * P1120 team numbers: who may get one, the area-code search, buying, Trust Hub registration. Twilio is faked.
 * Run: node --test supabase/functions/team-numbers/logic.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, classify, register, findNumber, Refused, type Store, type Agent } from './logic.ts'

const AG = '11111111-1111-4111-8111-111111111111'
const LEAD = '22222222-2222-4222-8222-222222222222'
const OTHER = '33333333-3333-4333-8333-333333333333'
const env = { voiceUrl: 'https://x/help-voice', smsUrl: 'https://x/sms', configured: true }

function fakes(agent: Partial<Agent> = {}, caller = { id: AG, role: 'agent', active: true }, auto = true) {
  const calls: string[] = []
  let saved: Record<string, string> | null = null
  const store: Store = {
    caller: async () => caller,
    agent: async id => ({ id, team: true, leader_id: LEAD, cell: '+15125551234', state: 'TX', number_id: null, ...agent }),
    settings: async () => ({ auto_numbers: auto, trust: {} }),
    saveTrust: async () => {},
    saveNumber: async () => 'num-1',
    number: async () => ({ id: 'num-1', phone: '+15125550000', twilio_sid: 'PN' + 'a'.repeat(32), agent_id: AG }),
    saveRegistration: async (_id, reg) => { saved = reg },
  }
  const twilio = async (method: string, path: string, params?: Record<string, string | string[]>) => {
    calls.push(`${method} ${path}${params ? ' ' + JSON.stringify(params) : ''}`)
    if (path.startsWith('/AvailablePhoneNumbers')) return { status: 200, data: { available_phone_numbers: [{ phone_number: '+15125550000' }] } }
    if (path === '/IncomingPhoneNumbers.json') return { status: 201, data: { sid: 'PN' + 'b'.repeat(32), phone_number: '+15125550000' } }
    return { status: 404, data: {} }
  }
  const hub = async (method: string, path: string) => {
    calls.push(`HUB ${method} ${path}`)
    if (path.startsWith('/v1/CustomerProfiles?')) return { status: 200, data: { results: [{ sid: 'BU1' }] } }
    if (path.startsWith('/v1/TrustProducts?')) return { status: 200, data: { results: [{ sid: 'BUshaken', policy_sid: 'RN1' }, { sid: 'BUcnam', policy_sid: 'RN2' }] } }
    if (path === '/v1/Policies/RN1') return { status: 200, data: { friendly_name: 'SHAKEN/STIR Trust Product' } }
    if (path === '/v1/Policies/RN2') return { status: 200, data: { friendly_name: 'CNAM Trust Product' } }
    return { status: 201, data: {} }
  }
  return { store, twilio, hub, calls, saved: () => saved }
}

test('classify reads the policy names', () => {
  assert.equal(classify('SHAKEN/STIR Trust Product'), 'shaken')
  assert.equal(classify('Voice Integrity Trust Product'), 'voice_integrity')
  assert.equal(classify('CNAM Trust Product'), 'cnam')
  assert.equal(classify('Secondary Customer Profile'), null)
})

test('an agent gets a number near their cell, pointed at our webhooks, then registered', async () => {
  const f = fakes()
  const r = await handle(f.store, f.twilio, f.hub, env, 'jwt', { action: 'ensure' })
  assert.equal(r.ok, true)
  assert.ok(f.calls[0].includes('AreaCode=512'))
  const buy = f.calls.find(c => c.startsWith('POST /IncomingPhoneNumbers.json'))!
  assert.ok(buy.includes('"VoiceUrl":"https://x/help-voice"') && buy.includes('"SmsUrl":"https://x/sms"'))
  assert.deepEqual(f.saved(), { profile: 'done', shaken: 'done', voice_integrity: 'waiting', cnam: 'done', branded: 'waiting' })
})

test('one number per agent, team agents only, the right people', async () => {
  let f = fakes({ number_id: 'n0' })
  assert.deepEqual(await handle(f.store, f.twilio, f.hub, env, 'jwt', { action: 'ensure' }), { ok: true, existing: true, number_id: 'n0' })
  f = fakes({ team: false })
  await assert.rejects(handle(f.store, f.twilio, f.hub, env, 'jwt', { action: 'ensure' }), (e: Refused) => e.status === 409)
  f = fakes({}, { id: OTHER, role: 'agent', active: true })
  await assert.rejects(handle(f.store, f.twilio, f.hub, env, 'jwt', { action: 'ensure', agent_id: AG }), (e: Refused) => e.status === 403)
  f = fakes({}, { id: LEAD, role: 'agent', active: true })
  assert.equal((await handle(f.store, f.twilio, f.hub, env, 'jwt', { action: 'ensure', agent_id: AG })).ok, true)
  f = fakes({ cell: null })
  await assert.rejects(handle(f.store, f.twilio, f.hub, env, 'jwt', { action: 'ensure' }), (e: Refused) => e.message.includes('Confirm your phone'))
})

test('auto numbers off: only admin can add one', async () => {
  let f = fakes({}, undefined, false)
  await assert.rejects(handle(f.store, f.twilio, f.hub, env, 'jwt', { action: 'ensure' }), (e: Refused) => e.status === 409)
  f = fakes({}, { id: OTHER, role: 'admin', active: true }, false)
  assert.equal((await handle(f.store, f.twilio, f.hub, env, 'jwt', { action: 'ensure', agent_id: AG })).ok, true)
})

test('search falls back to the state, then anywhere', async () => {
  const seen: string[] = []
  const tw = async (_m: string, path: string) => {
    seen.push(path)
    return seen.length < 3 ? { status: 200, data: { available_phone_numbers: [] } } : { status: 200, data: { available_phone_numbers: [{ phone_number: '+12145550000' }] } }
  }
  assert.equal(await findNumber(tw, '+15125551234', 'TX'), '+12145550000')
  assert.ok(seen[0].includes('AreaCode=512') && seen[1].includes('InRegion=TX') && !seen[2].includes('AreaCode') && !seen[2].includes('InRegion'))
})

test('a failed assignment is reported, an already-assigned one counts as done', async () => {
  let n = 0
  const hub = async () => ({ status: ++n === 1 ? 409 : 400, data: { code: 20001 } })
  const reg = await register(hub, { profile: 'BU1', shaken: 'BU2' }, 'PN1')
  assert.equal(reg.profile, 'done')
  assert.equal(reg.shaken, 'error 20001')
  assert.equal(reg.cnam, 'waiting')
})
