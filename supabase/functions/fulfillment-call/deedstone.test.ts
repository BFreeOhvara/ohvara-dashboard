/**
 * P916 — Kinward on every call, simulated (mocked Twilio REST, in-memory stores, no real calls):
 * an agent's Call (their phone first, then the client from their Kinward number), the phone code call, the
 * bridge TwiML in help-voice, calls in finding the right agent (→ a VA → a booked callback), and VA calls,
 * the live transfer and the AI caller using the agent's Kinward number.
 * Run: node --test supabase/functions/fulfillment-call/deedstone.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle as callHandle, type Store as CallStore } from './core.ts'
import { actAgent, AGENT_ACTIONS, AGENT_WORDS, codeTwiml, type AgentStore, type AgentCallRow, type Begin } from './agentCall.ts'
import { actLine, type Line, type LineStore } from './lines.ts'
import { twilioSignature } from '../_shared/twilio.ts'
import { handle as help, type Store as HelpStore, type RouteStore, type HelpCall } from '../help-voice/core.ts'
import type { BridgeStore, BridgeRow } from '../help-voice/deedstone.ts'
import { agentCallParams } from '../help-transfer/core.ts'
import { start as aiStart } from '../ai-caller/core.ts'

const AGENT = '11111111-1111-4111-8111-111111111111'
const VA = '22222222-2222-4222-8222-222222222222'
const LEAD = '55555555-5555-4555-8555-555555555555'
const POL = '44444444-4444-4444-8444-444444444444'
const CALL = '66666666-6666-4666-8666-666666666666'
const LINE = '77777777-7777-4777-8777-777777777777'
const DS = '+12145550001'       // the agent's Kinward number
const OLD = '+15550001111'      // the old single number
const MYPHONE = '+12145550100'  // the agent's connected phone
const TOKEN = 'test-token'
const HURL = 'https://x.supabase.co/functions/v1/help-voice'
const ENV = { from: OLD, helpUrl: HURL, configured: true }

function agentWorld(over: { begin?: Begin; live?: boolean; role?: string; tooMany?: boolean; ring?: number } = {}) {
  const calls: { method: string; path: string; params?: any }[] = []
  const log: any[] = []
  const row: AgentCallRow = { id: CALL, agent_id: AGENT, agent_call_sid: 'CAagent', status: 'calling_agent' }
  const store: AgentStore = {
    async role(id) { return id === AGENT ? (over.role ?? 'agent') : 'fulfillment' },
    async voiceLive() { return over.live ?? true },
    async callBegin(a, l, p) {
      log.push(['begin', a, l, p])
      return over.begin ?? { ok: true, call_id: CALL, from: DS, agent_phone: MYPHONE, client_phone: '+12145550301', name: 'Lou Lead' }
    },
    async agentCall(id) { return id === CALL ? { ...row } : null },
    async saveAgentCall(id, patch) { log.push(['save', id, patch]) },
    async codeBegin(a, phone) { log.push(['code', a, phone]); if (over.tooMany) throw new Error('too_many'); return '481516' },
    async numberFor() { return DS },
  }
  const twilio = async (method: 'GET' | 'POST' | 'DELETE', path: string, params?: any) => {
    calls.push({ method, path, params })
    return { status: over.ring ?? 201, data: { sid: 'CAagent' } }
  }
  return { store, twilio, calls, log }
}
const refused = async (p: Promise<unknown>) => { try { await p } catch (e) { return e as any } ; assert.fail('expected a refusal') }

// ── an agent's Call ──────────────────────────────────────────────────────────────────────────────────────────
test('Call: the agent\'s phone rings first, from their Kinward number, and help-voice answers it', async () => {
  const w = agentWorld()
  const out = await actAgent(w.store, w.twilio as any, ENV, AGENT, { action: 'agent_call', lead_id: LEAD })
  assert.deepEqual(out, { ok: true, call_id: CALL, name: 'Lou Lead' })
  assert.deepEqual(w.log[0], ['begin', AGENT, LEAD, null])
  assert.equal(w.calls.length, 1)
  const p = w.calls[0].params
  assert.equal(w.calls[0].path, '/Calls.json')
  assert.equal(p.To, MYPHONE, 'the agent\'s own phone')
  assert.equal(p.From, DS, 'shows as Kinward Protection')
  assert.equal(p.Url, `${HURL}?event=ds_bridge&dc=${CALL}`)
  assert.equal(p.StatusCallback, `${HURL}?event=ds_agent_leg&dc=${CALL}`)
  assert.ok(!('Record' in p), 'no recording (Q51)')
  assert.deepEqual(w.log.at(-1), ['save', CALL, { agent_call_sid: 'CAagent' }])
})

// ── P1285: an admin on our own team's calls ──
test('Coaching: an admin switches to Listen, Whisper or Join on our team\'s calls, and does nothing else here', async () => {
  const w = agentWorld({ role: 'admin' }), asked: any[] = [], coach = (mode: string, sid = 'CAadmin') => ({ action: 'team_coach', call_id: CALL, mode, call_sid: sid })
  const line: any = async (method: string, path: string, params?: any) => { w.calls.push({ method, path, params }); return { status: 200, data: method === 'GET' ? { conferences: [{ sid: 'CF1' }] } : {} } }
  w.store.coachCheck = async (u: string, c: string) => { asked.push([u, c]); return { ok: true, conference: 'team-1', agent_call_sid: 'CAagent' } as any }
  for (const [mode, want] of [['listen', { Muted: 'true', Coaching: 'false' }], ['whisper', { Muted: 'false', Coaching: 'true', CallSidToCoach: 'CAagent' }], ['join', { Muted: 'false', Coaching: 'false' }]] as const) {
    assert.deepEqual(await actAgent(w.store, line, ENV, AGENT, coach(mode)), { ok: true, mode })
    assert.equal(w.calls.at(-1)!.path, '/Conferences/CF1/Participants/CAadmin.json'); assert.deepEqual(w.calls.at(-1)!.params, want)
    assert.deepEqual(w.log.at(-1), ['save', CALL, { coach_id: AGENT, coach_call_sid: 'CAadmin', coach_mode: mode }], 'saved as the admin')
  }
  assert.deepEqual(asked, [[AGENT, CALL], [AGENT, CALL], [AGENT, CALL]], 'the database says whether the call is ours, every time')
  w.store.coachCheck = async () => ({ ok: false, reason: 'not_leader' }) as any
  const n = w.calls.length; assert.equal((await refused(actAgent(w.store, line, ENV, AGENT, coach('join')))).status, 403); assert.equal(w.calls.length, n, 'another team\'s call is never touched')
  for (const action of AGENT_ACTIONS.filter(a => a !== 'team_coach')) assert.equal((await refused(actAgent(w.store, line, ENV, AGENT, { action, lead_id: LEAD, call_id: CALL, phone: '2145550100' }))).code, 'not_agent', action)
  assert.equal((await refused(actAgent(agentWorld({ role: 'fulfillment' }).store, line, ENV, AGENT, coach('listen')))).code, 'not_agent', 'a VA still can\'t')
})

test('Call: refusals — not an agent, switch off, pre-dial reasons in the agent\'s words with when it can go', async () => {
  const notAgent = await refused(actAgent(agentWorld({ role: 'fulfillment' }).store, agentWorld().twilio as any, ENV, AGENT, { action: 'agent_call', lead_id: LEAD }))
  assert.equal(notAgent.status, 403)
  const off = agentWorld({ live: false })
  const voiceOff = await refused(actAgent(off.store, off.twilio as any, ENV, AGENT, { action: 'agent_call', lead_id: LEAD }))
  assert.equal(voiceOff.code, 'voice_off')
  assert.equal(off.calls.length, 0, 'nothing rings while voice_live is off')
  for (const reason of ['no_consent', 'dnc', 'opted_out', 'outside_hours', 'attempt_cap', 'no_agent_phone', 'not_yours']) {
    const w = agentWorld({ begin: { ok: false, reason, next_at: reason === 'outside_hours' ? '2026-11-10T14:00:00Z' : null } })
    const e = await refused(actAgent(w.store, w.twilio as any, ENV, AGENT, { action: 'agent_call', lead_id: LEAD }))
    assert.equal(e.code, reason)
    assert.equal(e.message, `Can't call now: ${AGENT_WORDS[reason]}`)
    if (reason === 'outside_hours') assert.equal(e.extra.next_at, '2026-11-10T14:00:00Z')
    assert.equal(w.calls.length, 0, `${reason}: nothing rings`)
  }
  const none = agentWorld()
  assert.equal((await refused(actAgent(none.store, none.twilio as any, ENV, AGENT, { action: 'agent_call', lead_id: 'x' }))).code, 'no_task')
})

test('Call: a ring that fails closes the row; Hang up ends the agent\'s leg', async () => {
  const bad = agentWorld({ ring: 400 })
  assert.equal((await refused(actAgent(bad.store, bad.twilio as any, ENV, AGENT, { action: 'agent_call', policy_id: POL }))).code, 'twilio')
  assert.equal(bad.log.at(-1)[2].end_reason, 'ring_failed')
  const w = agentWorld()
  await actAgent(w.store, w.twilio as any, ENV, AGENT, { action: 'agent_hangup', call_id: CALL })
  assert.deepEqual(w.calls[0], { method: 'POST', path: '/Calls/CAagent.json', params: { Status: 'completed' } })
  assert.equal(w.log.at(-1)[2].end_reason, 'agent_hung_up')
})

test('Connect your phone: a voice call reads the code twice; 3 an hour', async () => {
  const w = agentWorld()
  const out = await actAgent(w.store, w.twilio as any, ENV, AGENT, { action: 'verify_phone', phone: '(214) 555-0100' })
  assert.deepEqual(out, { ok: true, calling: MYPHONE })
  assert.deepEqual(w.log[0], ['code', AGENT, MYPHONE])
  assert.equal(w.calls[0].params.To, MYPHONE)
  assert.equal(w.calls[0].params.From, DS)
  assert.equal(w.calls[0].params.Twiml, codeTwiml('481516'))
  assert.match(codeTwiml('481516'), /code is 4, 8, 1, 5, 1, 6\..*Again, your code is 4, 8, 1, 5, 1, 6/)
  const many = agentWorld({ tooMany: true })
  const e = await refused(actAgent(many.store, many.twilio as any, ENV, AGENT, { action: 'verify_phone', phone: '2145550100' }))
  assert.equal(e.status, 429)
  assert.equal((await refused(actAgent(w.store, w.twilio as any, ENV, AGENT, { action: 'verify_phone', phone: '12' }))).code, 'bad_phone')
})

test('fulfillment-call routes agent_* to the agent path (signed-in agent)', async () => {
  const w = agentWorld()
  const store = { async userFromJwt() { return AGENT } } as unknown as CallStore
  const req = new Request('http://x/fulfillment-call', { method: 'POST', headers: { Authorization: 'Bearer jwt' }, body: JSON.stringify({ action: 'agent_call', lead_id: LEAD }) })
  const res = await callHandle(req, store, w.twilio as any, { from: OLD, voiceUrl: '', configured: true }, undefined, { store: w.store, env: ENV })
  assert.equal(res.status, 200)
  const bad = agentWorld({ begin: { ok: false, reason: 'no_consent' } })
  const req2 = new Request('http://x/fulfillment-call', { method: 'POST', headers: { Authorization: 'Bearer jwt' }, body: JSON.stringify({ action: 'agent_call', lead_id: LEAD }) })
  const res2 = await callHandle(req2, store, bad.twilio as any, { from: OLD, voiceUrl: '', configured: true }, undefined, { store: bad.store, env: ENV })
  assert.equal(res2.status, 409)
  assert.equal((await res2.json()).code, 'no_consent')
})

// ── help-voice: the bridge and calls in ──────────────────────────────────────────────────────────────────────
async function signed(query: string, form: Record<string, string>) {
  return new Request(`http://internal/help-voice${query}`, {
    method: 'POST',
    headers: { 'X-Twilio-Signature': await twilioSignature(TOKEN, HURL + query, form), 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(form),
  })
}
function helpWorld(over: { inbound?: { agent: boolean; phone: string | null; name: string | null }; took?: boolean; connect?: any } = {}) {
  const rows = new Map<string, HelpCall>()
  const log: any[] = []
  const bridgeRow: BridgeRow = { id: CALL, status: 'calling_agent', client_name: 'Lou Lead' }
  const store: HelpStore = {
    async voiceLive() { return true },
    async activeVas() { return [VA] },
    async insertHelpCall(row) { if (rows.has(row.call_sid)) return false; rows.set(row.call_sid, row as HelpCall); return true },
    async helpCall(sid) { return rows.get(sid) ?? null },
    async claimHelpCall() { return null },
    async updateHelpCall() { return null },
    async setLeadTransferStatus() {}, async logMissedTransfer() {},
  }
  let took = over.took ?? false
  const route: RouteStore = {
    async deskOpen() { return true },
    async afterHoursText() { return null },
    async routeInbound(sid, caller, to) { log.push(['route', sid, caller, to]); return { queue_id: 'q1' } },
    async afterHoursCall(sid, caller) { log.push(['afterHours', sid, caller]) },
    async inboundGone() {}, async vaLeftLine() { return false }, async isCron() { return false },
    deedstone: {
      async inboundStart(sid, caller, to) { log.push(['dsStart', sid, caller, to]); return over.inbound ?? { agent: true, phone: MYPHONE, name: 'Lou Lead' } },
      async inboundName() { return 'Lou Lead' },
      async inboundTook(sid) { log.push(['took', sid]); took = true },
      async inboundDone() { return took },
    },
  }
  const bridge: BridgeStore = {
    async bridgeCall(id) { return id === CALL ? { ...bridgeRow } : null },
    async bridgeConnect(id) {
      log.push(['connect', id])
      const r = over.connect ?? { ok: true, from: DS, client_phone: '+12145550301', name: 'Lou Lead', conference: `call-${CALL}`, notice: null }
      if (r.ok) Object.assign(bridgeRow, { status: 'calling_client', conference: r.conference })
      return r
    },
    async bridgeSave(id, patch) { log.push(['bsave', id, patch]); Object.assign(bridgeRow, Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))) },
    // P1190: like deedstone_call_finish — the lead not answering while it rang is an automatic No answer.
    async bridgeFinish(id, reason) {
      log.push(['finish', id, reason, bridgeRow.status])
      const was = bridgeRow.status
      bridgeRow.status = 'ended'
      if (was === 'calling_client' && ['client_no_answer', 'client_busy', 'client_failed'].includes(reason)) return { ok: true, outcome: 'no_answer' }
      return { ok: true, connected: was === 'live' }
    },
  }
  // Twilio's REST API, recorded.
  const rest: any[] = []
  const twilio = async (method: string, path: string, params?: Record<string, unknown>) => {
    rest.push([method, path, params])
    return { status: 201, data: path === '/Calls.json' ? { sid: 'CAclient' } : {} }
  }
  return { store, route, bridge, rows, log, rest, twilio, bridgeRow }
}
const env = { authToken: TOKEN, publicUrl: HURL }
const run = async (w: ReturnType<typeof helpWorld>, q: string, form: Record<string, string>) =>
  (await help(await signed(q, form), w.store, w.twilio as any, env, w.route, w.bridge)).text()

test('bridge (P1190): the agent answers → press 1 → the lead is dialed from the agent\'s number into a conference', async () => {
  const w = helpWorld()
  const ask = await run(w, `?event=ds_bridge&dc=${CALL}`, { CallSid: 'CAagent' })
  assert.match(ask, /<Gather numDigits="1"[^>]*event=ds_bridge_go&amp;dc=/)
  assert.match(ask, /Ohvara call\. Press 1 to call Lou Lead\./)
  assert.equal(w.log[0][2].status, 'agent_on')
  const wait = await run(w, `?event=ds_bridge_go&dc=${CALL}`, { CallSid: 'CAagent', Digits: '1' })
  const [, path, p] = w.rest.find(r => r[1] === '/Calls.json')
  assert.equal(path, '/Calls.json')
  assert.equal(p.To, '+12145550301')
  assert.equal(p.From, DS, 'the lead sees the agent\'s number')
  assert.match(p.Url, /event=ds_client/)
  assert.match(p.StatusCallback, /event=ds_client_leg/)
  assert.match(wait, new RegExp(`startConferenceOnEnter="false"[^>]*>call-${CALL}</Conference>`), 'the agent waits in the call\'s conference')
  assert.match(wait, /event=tm_ring/, 'hearing ringback')
  assert.match(wait, /event=ds_conf_done/)
  assert.ok(!/record/i.test(wait), 'no recording')
  const joined = await run(w, `?event=ds_client&dc=${CALL}`, { CallSid: 'CAclient' })
  assert.match(joined, new RegExp(`startConferenceOnEnter="true"[^>]*>call-${CALL}</Conference>`))
  assert.equal(w.bridgeRow.status, 'live')
  await run(w, `?event=ds_conf_done&dc=${CALL}`, { CallSid: 'CAagent' })
  assert.deepEqual(w.log.find(l => l[0] === 'finish').slice(2), ['done', 'live'], 'a talked call closes with its length; the pop-up asks the result')
})

test('bridge (P1190): a team agent\'s lead hears the monitoring notice first', async () => {
  const w = helpWorld({ connect: { ok: true, from: DS, client_phone: '+12145550301', name: 'Lou Lead', conference: `call-${CALL}`, notice: 'This call may be monitored.' } })
  await run(w, `?event=ds_bridge_go&dc=${CALL}`, { CallSid: 'CAagent', Digits: '1' })
  const u = new URL(w.rest.find(r => r[1] === '/Calls.json')[2].Url)
  const joined = await run(w, `${u.search}`, { CallSid: 'CAclient' })
  assert.match(joined, /<Say>This call may be monitored\.<\/Say><Dial/)
})

test('bridge (P1190): the lead doesn\'t answer → No answer automatically, and the agent is told', async () => {
  for (const status of ['no-answer', 'busy', 'failed']) {
    const w = helpWorld()
    await run(w, `?event=ds_bridge_go&dc=${CALL}`, { CallSid: 'CAagent', Digits: '1' })
    w.bridgeRow.agent_call_sid = 'CAagent'
    await run(w, `?event=ds_client_leg&dc=${CALL}`, { CallSid: 'CAclient', CallStatus: status })
    assert.deepEqual(w.log.find(l => l[0] === 'finish').slice(2), [`client_${status.replace('-', '_')}`, 'calling_client'])
    const told = w.rest.find(r => r[1] === '/Calls/CAagent.json')
    assert.match(told[2].Twiml, /didn't answer\. We marked it no answer/)
  }
})

test('bridge (P1190): the agent hangs up while the lead rings → the lead\'s phone stops, nothing marked', async () => {
  const w = helpWorld()
  await run(w, `?event=ds_bridge_go&dc=${CALL}`, { CallSid: 'CAagent', Digits: '1' })
  await run(w, `?event=ds_agent_leg&dc=${CALL}`, { CallSid: 'CAagent', CallStatus: 'completed' })
  assert.deepEqual(w.rest.find(r => r[1] === '/Calls/CAclient.json')[2], { Status: 'canceled' })
  assert.deepEqual(w.log.find(l => l[0] === 'finish').slice(2), ['done', 'calling_client'], 'finish sees calling_client: agent_hung_up, no outcome')
  // The lead's leg then reports canceled: it is not a no answer.
  await run(w, `?event=ds_client_leg&dc=${CALL}`, { CallSid: 'CAclient', CallStatus: 'canceled' })
  assert.equal(w.log.filter(l => l[0] === 'finish').at(-1)[2], 'agent_hung_up')
})

test('bridge: no key (voicemail) cancels and nothing is dialed; a pre-dial refusal at the dial is said; a bad signature is 403', async () => {
  const w = helpWorld()
  const vm = await run(w, `?event=ds_bridge_go&dc=${CALL}`, { CallSid: 'CAagent', Digits: '' })
  assert.match(vm, /Cancelled/)
  assert.ok(!w.log.some(l => l[0] === 'connect'), 'the client is never dialed into a voicemail')
  assert.ok(!w.rest.length, 'nothing dialed')
  assert.deepEqual(w.log.find(l => l[0] === 'finish').slice(2), ['agent_cancelled', 'calling_agent'], 'nothing marked')
  const late = helpWorld({ connect: { ok: false, reason: 'outside_hours' } })
  const said = await run(late, `?event=ds_bridge_go&dc=${CALL}`, { CallSid: 'CAagent', Digits: '1' })
  assert.match(said, /outside legal calling hours/)
  assert.ok(!/<Dial/.test(said))
  assert.ok(!late.rest.length)
  const forged = new Request(`http://internal/help-voice?event=ds_bridge&dc=${CALL}`, { method: 'POST', headers: { 'X-Twilio-Signature': 'nope' }, body: '' })
  assert.equal((await help(forged, w.store, null, env, w.route, w.bridge)).status, 403)
})

test('P924 calls in: a Kinward number rings our team (last VA → pod → any VA), never the agent first', async () => {
  const w = helpWorld()
  const xml = await run(w, '', { CallSid: 'CAin', From: '(214) 555-0301', To: DS })
  assert.match(xml, /startConferenceOnEnter="false"/, 'waits for a VA on hold music')
  assert.ok(!/<Number|12145550100/.test(xml), 'the agent phone is not rung')
  assert.ok(!w.log.some(l => l[0] === 'dsStart'), 'no agent leg')
  assert.deepEqual(w.log.find(l => l[0] === 'route'), ['route', 'CAin', '+12145550301', DS], 'the number called picks the pod')

  const unknown = helpWorld({ inbound: { agent: false, phone: null, name: null } })
  const u = await run(unknown, '', { CallSid: 'CAnew', From: '+19725559999', To: DS })
  assert.match(u, /<Conference/)
  assert.deepEqual(unknown.log.find(l => l[0] === 'route'), ['route', 'CAnew', '+19725559999', DS])
})

// ── the same Kinward number everywhere ─────────────────────────────────────────────────────────────────────
function lineWorld(withPool = true) {
  const calls: any[] = []
  const log: any[] = []
  const line: Line = { id: LINE, kind: 'lead', conference: `line-${LINE}`, lead_id: LEAD, policy_id: null, help_call_sid: null,
    va_id: VA, va_call_sid: 'CAva', status: 'live' }
  const store = {
    async role() { return 'fulfillment' }, async voiceLive() { return true },
    async line() { return { ...line } },
    async lead() { return { id: LEAD, phone: '2145550301', state: 'TX', assigned_rep_id: AGENT } },
    async policyRow() { return null },
    async agentPhone() { return '2145550100' },
    async carrierPhone() { return '1-800-555-0100' },
    async voicemailText() { return null },
    async lineLegs() { return [] }, async saveLineLeg() {},
    async lineOpen() { return LINE }, async lineEnded() {}, async lineHoldState() {}, async lineHandoff() { return 'queued' as const },
    async lineRequeue() {}, async predial() { return { ok: true, reason: null, next_at: null } },
    async logAttempt() {}, async endHelpCall() {},
    ...(withPool ? { async deedstoneFrom(a: string, kind: string | null) { log.push(['ds', a, kind]); return DS } } : null),
  } as LineStore
  const twilio = async (method: string, path: string, params?: any) => {
    calls.push({ method, path, params })
    if (method === 'GET') return { status: 200, data: { conferences: [{ sid: 'CF1' }] } }
    return { status: 201, data: { call_sid: 'CAx' } }
  }
  return { store, twilio, calls, log }
}

test('VA calls about the agent\'s lead use the agent\'s Kinward number; carriers keep the old one; no pool = old', async () => {
  const lineEnv = { from: OLD, voiceUrl: 'https://x/fulfillment-voice', configured: true }
  const w = lineWorld()
  await actLine(w.store, w.twilio as any, lineEnv, VA, { action: 'ring_client', line_id: LINE })
  assert.equal(w.calls.find((c: any) => c.method === 'POST').params.From, DS)
  assert.deepEqual(w.log[0], ['ds', AGENT, 'va_call'])
  const a = lineWorld()
  await actLine(a.store, a.twilio as any, lineEnv, VA, { action: 'ring_agent', line_id: LINE })
  assert.equal(a.calls.find((c: any) => c.method === 'POST').params.From, DS)
  assert.deepEqual(a.log[0], ['ds', AGENT, null], 'the agent\'s own phone doesn\'t count toward the number\'s day')
  const c = lineWorld()
  await actLine(c.store, c.twilio as any, lineEnv, VA, { action: 'ring_carrier', line_id: LINE })
  assert.equal(c.calls.find((x: any) => x.method === 'POST').params.From, OLD)
  assert.equal(c.log.length, 0)
  const none = lineWorld(false)
  await actLine(none.store, none.twilio as any, lineEnv, VA, { action: 'ring_client', line_id: LINE })
  assert.equal(none.calls.find((x: any) => x.method === 'POST').params.From, OLD)
})

test('the live transfer rings the agent from their Kinward number', () => {
  const env = { from: OLD, voiceUrl: 'https://x/transfer-voice', configured: true, senders: {} as any }
  assert.equal(agentCallParams(env, MYPHONE, 'chk', DS).From, DS)
  assert.equal(agentCallParams(env, MYPHONE, 'chk', null).From, OLD)
})

test('the AI\'s first call goes out from the agent\'s Kinward number (Vapi gets that number\'s id)', async () => {
  const started: any[] = []
  const store: any = {
    async live() { return { on: true, maxSecs: 300 } },
    async call() { return { id: 'c1', lead_id: LEAD, agent_id: AGENT, attempt: 1, status: 'queued', provider_call_id: null, check_id: null, routed: null, summary: null, booked_for: null } },
    async takes() { return { by: 'ai', reason: null } },
    async lead() { return { id: LEAD, first: 'Lou', phone: '+12145550301', state: 'TX', tz: null, need: null, age: null } },
    async agent() { return { id: AGENT, first: 'Avery', phone: MYPHONE, mode: 'both', hours: {}, tz: 'America/Chicago', reachable: true } },
    async status() { return null },
    async deedstoneFrom(a: string, id: string) { started.push(['ds', a, id]); return { phone: DS, providerId: 'vapi-num-1' } },
  }
  const provider: any = { ready: true, async start(a: any) { started.push(a); return { providerCallId: 'p1' } } }
  const out = await aiStart(store, provider, { now: () => 0, from: OLD, words: { opening: 'Hi {first}' } }, 'c1')
  assert.equal(out.ok, true)
  assert.deepEqual(started[0], ['ds', AGENT, 'c1'])
  assert.equal(started[1].from, DS)
  assert.equal(started[1].fromId, 'vapi-num-1')
  delete store.deedstoneFrom
  started.length = 0
  await aiStart(store, provider, { now: () => 0, from: OLD, words: { opening: 'Hi {first}' } }, 'c1')
  assert.equal(started[0].from, OLD, 'no pool yet: AI_FROM_NUMBER')
})
