/**
 * P1120 team calls on a team agent's own number: call-through, calls in, voicemail, the notice on every call.
 * Run: node --test supabase/functions/help-voice/team.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { teamInbound, teamEvent, NEUTRAL_GREETING, type TeamStore, type TeamRow } from './team.ts'

const ID = 'e1120000-0000-4000-8000-000000000001'
const env = { publicUrl: 'https://x/help-voice', ringbackUrl: 'https://x/hold/ringback.mp3' }
const NOTICE = 'This call may be monitored for quality.'

function fakes(take: Record<string, any>, start: Record<string, any> = {}, row: Partial<TeamRow> = {}) {
  const saves: Record<string, unknown>[] = []
  const rest: string[] = []
  const vm: unknown[] = []
  const store: TeamStore = {
    throughTake: async () => take,
    inboundStart: async () => start,
    call: async () => ({ id: ID, status: 'ringing_agent', client_name: 'Carl Client', conference: `team-${ID}`, agent_call_sid: 'CAagent',
      inbound_sid: 'CAcaller', client_phone: '+15125550199', from_number: '+15125550120', agent_phone: '+15125550121', direction: 'out', ...row }),
    save: async (_id, patch) => { saves.push(patch) },
    voicemailSaved: async (...a) => { vm.push(a) },
    notice: async () => NOTICE,
  }
  const twilio = async (method: string, path: string, params?: Record<string, string | string[]>) => {
    rest.push(`${method} ${path} ${JSON.stringify(params ?? {})}`)
    return { status: 201, data: { sid: 'CAnew' } }
  }
  return { store, twilio, saves, rest, vm }
}
const body = async (r: Response | null) => (r ? await r.text() : '')

test('not a team number: the usual routing carries on', async () => {
  const f = fakes({ team_number: false })
  assert.equal(await teamInbound(f.store, f.twilio, env, { CallSid: 'CA1', From: '+1', To: '+2' }), null)
})

test('call-through: the agent waits in the conference hearing ringback, the client is dialed from the agent number', async () => {
  const f = fakes({ team_number: true, agent: true, pending: true, ok: true, call_id: ID, client_phone: '+15125550199', from: '+15125550120', conference: `team-${ID}` })
  const x = await body(await teamInbound(f.store, f.twilio, env, { CallSid: 'CAagent', From: '+15125550121', To: '+15125550120' }))
  assert.ok(x.includes(`team-${ID}</Conference>`) && x.includes('startConferenceOnEnter="false"') && x.includes('event=tm_ring'))
  assert.ok(f.rest[0].includes('"To":"+15125550199"') && f.rest[0].includes('"From":"+15125550120"') && f.rest[0].includes('event=tm_client'))
})

test('the client answers: the notice, then the conference', async () => {
  const f = fakes({}, {}, { status: 'calling_client' })
  const x = await body(await teamEvent('tm_client', new URLSearchParams({ dc: ID }), { CallSid: 'CAclient' }, f.store, f.twilio, env, async () => new Response('')))
  assert.ok(x.indexOf(NOTICE) >= 0 && x.indexOf(NOTICE) < x.indexOf('<Conference'))
  assert.equal(f.saves[0].status, 'live')
})

test('nothing pending: tells the agent to tap Call first', async () => {
  const f = fakes({ team_number: true, agent: true, pending: false })
  assert.ok((await body(await teamInbound(f.store, f.twilio, env, { CallSid: 'CA1', From: '+1', To: '+2' }))).includes('tap Call'))
})

test('the client does not answer: the agent hears it and the row closes', async () => {
  const f = fakes({}, {}, { status: 'calling_client' })
  await teamEvent('tm_client_leg', new URLSearchParams({ dc: ID }), { CallStatus: 'no-answer' }, f.store, f.twilio, env, async () => new Response(''))
  assert.equal(f.saves[0].end_reason, 'client_no_answer')
  assert.ok(f.rest[0].includes('/Calls/CAagent.json') && f.rest[0].includes('didn'))
})

test('a client calls back: notice + ringback for them, the agent cell rings with a whisper', async () => {
  const f = fakes({ team_number: true, agent: false }, { call_id: ID, conference: `team-${ID}`, ring: true, agent_phone: '+15125550121',
    number: '+15125550120', missed_to: 'voicemail', agent_name: 'Mia' })
  const x = await body(await teamInbound(f.store, f.twilio, env, { CallSid: 'CAcaller', From: '+15125550188', To: '+15125550120' }))
  assert.ok(x.startsWith('<?xml') && x.indexOf(NOTICE) < x.indexOf('<Conference'))
  assert.ok(f.rest[0].includes('"To":"+15125550121"') && f.rest[0].includes('event=tm_screen') && f.rest[0].includes('mt=voicemail'))
})

test('after hours: the caller goes straight to voicemail', async () => {
  const f = fakes({ team_number: true, agent: false }, { call_id: ID, conference: `team-${ID}`, ring: false, agent_name: 'Mia Member', missed_to: 'voicemail' })
  const x = await body(await teamInbound(f.store, f.twilio, env, { CallSid: 'CAcaller', From: '+15125550188', To: '+15125550120' }))
  assert.ok(x.includes('Mia can') && x.includes('<Record') && f.rest.length === 0)
})

test('the agent does not take it: the caller is sent on; servicing agents can send it to the desk', async () => {
  const f = fakes({})
  await teamEvent('tm_agent_leg', new URLSearchParams({ dc: ID, mt: 'servicing', an: 'Mia' }), { CallStatus: 'no-answer' }, f.store, f.twilio, env, async () => new Response(''))
  assert.ok(f.rest[0].includes('/Calls/CAcaller.json') && f.rest[0].includes('mt=servicing'))
  let desk = false
  await teamEvent('tm_missed', new URLSearchParams({ dc: ID, mt: 'servicing' }), { CallStatus: 'in-progress' }, f.store, f.twilio, env, async () => { desk = true; return new Response('') })
  assert.ok(desk)
})

test('press 1 joins the agent; a voicemail is saved for the agent', async () => {
  const f = fakes({})
  const x = await body(await teamEvent('tm_take', new URLSearchParams({ dc: ID }), { Digits: '1', CallSid: 'CAagent2' }, f.store, f.twilio, env, async () => new Response('')))
  assert.ok(x.includes('startConferenceOnEnter="true"') && f.saves[0].status === 'live')
  await teamEvent('tm_vm', new URLSearchParams({ dc: ID }), { RecordingSid: 'RE' + 'c'.repeat(32), RecordingDuration: '42', RecordingStatus: 'completed' }, f.store, f.twilio, env, async () => new Response(''))
  assert.deepEqual(f.vm[0], [ID, 'RE' + 'c'.repeat(32), 42])
})

// P1158 — calls back to a bank number.
test('bank number, nobody matched: neutral greeting, no names, nobody rung, no message kept', async () => {
  const f = fakes({ team_number: true, agent: false, bank: true }, { team_number: true, neutral: true, call_id: null })
  const x = await body(await teamInbound(f.store, f.twilio, env, { CallSid: 'CAin', From: '+16025550000', To: '+12145550002' }))
  assert.ok(x.includes(NEUTRAL_GREETING) && x.includes('<Hangup/>') && !x.includes('<Record') && !x.includes(NOTICE))
  assert.equal(f.rest.length, 0)
})

test('bank number, a lead of one agent: neutral greeting and a message kept for that agent', async () => {
  const f = fakes({ team_number: true, agent: false, bank: true }, { team_number: true, neutral: true, call_id: ID })
  const x = await body(await teamInbound(f.store, f.twilio, env, { CallSid: 'CAin', From: '+18175550123', To: '+12145550002' }))
  assert.ok(x.includes(NEUTRAL_GREETING) && x.includes('<Record') && x.includes('event=tm_vm') && !/Carl|Ana/.test(x))
  assert.equal(f.rest.length, 0)
})

test('bank number, matched agent not on a team: their cell rings, no monitoring notice', async () => {
  const f = fakes({ team_number: true, agent: false, bank: true }, { team_number: true, call_id: ID, conference: `team-${ID}`, ring: true,
    agent_phone: '+12145550137', number: '+12145550001', missed_to: 'voicemail', agent_name: 'Ana', notice: false })
  const x = await body(await teamInbound(f.store, f.twilio, env, { CallSid: 'CAin', From: '+12145551001', To: '+12145550001' }))
  assert.ok(!x.includes(NOTICE) && x.includes(`team-${ID}</Conference>`))
  assert.ok(f.rest[0].includes('"To":"+12145550137"') && f.rest[0].includes('"From":"+12145550001"') && f.rest[0].includes('event=tm_screen'))
})
