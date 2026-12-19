/**
 * P1130 the Dialer: one line, machine detection skips machines, a human joins the agent's conference, the agent's
 * taps (start / pause / resume / stop / next), call-through hand-over.
 * Run: node --test supabase/functions/_shared/dialer.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { voiceEvent, callAction, dialNext, fillLines, ABANDON_SAY, Refusal, type CallStore } from './dialer.ts'

const S = 'd1130000-0000-4000-8000-000000000001'
const C = 'd1130000-0000-4000-8000-0000000000c1'
const C2 = 'd1130000-0000-4000-8000-0000000000c2'
const ME = 'a1130000-0000-4000-8000-00000000000a'
const env = { voiceUrl: 'https://x/functions/v1/dialer-voice' }

function fakes(answers: Record<string, any> = {}, opts: { voiceLive?: boolean; session?: any; twilioStatus?: number } = {}) {
  const calls: { fn: string; args: any }[] = []
  const rest: { method: string; path: string; params: any }[] = []
  const queue: Record<string, any[]> = {}
  for (const [k, v] of Object.entries(answers)) queue[k] = Array.isArray(v) ? [...v] : [v]
  const store: CallStore = {
    async rpc(fn, args) {
      calls.push({ fn, args })
      const q = queue[fn]
      if (!q) return null
      return q.length > 1 ? q.shift() : q[0]
    },
    voiceLive: async () => opts.voiceLive ?? true,
    session: async () => (opts.session === undefined ? { id: S, agent_id: ME, status: 'live' } : opts.session),
  }
  const twilio = async (method: string, path: string, params?: any) => {
    rest.push({ method, path, params })
    return { status: opts.twilioStatus ?? 201, data: { sid: 'CAlead1' } }
  }
  return { store, twilio, calls, rest }
}
const body = async (r: Response) => await r.text()
const q = (o: Record<string, string>) => new URLSearchParams(o)

test('dialNext: one claimed lead, machine detection on, the callback and TwiML urls carry the call id', async () => {
  const f = fakes({ dialer_claim_next: { ok: true, call_id: C, phone: '+15125550101', from: '+15125550120', ring_secs: 25 } })
  const r = await dialNext(f.store, f.twilio, env, S)
  assert.deepEqual(r, { dialing: true, call_id: C })
  const call = f.rest[0]
  assert.equal(call.path, '/Calls.json')
  assert.equal(call.params.MachineDetection, 'Enable')
  assert.equal(call.params.To, '+15125550101')
  assert.equal(call.params.From, '+15125550120')
  assert.match(call.params.Url, /step=lead&c=/)
  assert.match(call.params.StatusCallback, /step=lead_leg&c=/)
  assert.ok(f.calls.some(c => c.fn === 'dialer_call_sid' && c.args.p_sid === 'CAlead1'))
})

test('dialNext: nothing ready says why; a Twilio refusal marks the call failed and tries the next', async () => {
  const none = fakes({ dialer_claim_next: { ok: false, reason: 'later', waiting: 4 } })
  assert.deepEqual(await dialNext(none.store, none.twilio, env, S), { dialing: false, reason: 'later', waiting: 4 })
  const bad = fakes({ dialer_claim_next: [{ ok: true, call_id: C, phone: '+1', from: '+2' }, { ok: false, reason: 'none' }] }, { twilioStatus: 400 })
  const r = await dialNext(bad.store, bad.twilio, env, S)
  assert.equal(r.dialing, false)
  assert.ok(bad.calls.some(c => c.fn === 'dialer_call_done' && c.args.p_twilio_status === 'failed'))
})

test('voice agent: the agent goes live, both lines start, they sit in dialer-<session> and end it when they leave', async () => {
  const f = fakes({ dialer_agent_on: { ok: true }, dialer_claim_next: [
    { ok: true, call_id: C, phone: '+15125550101', from: '+15125550120' },
    { ok: true, call_id: C2, phone: '+15125550102', from: '+15125550120' },
    { ok: false, reason: 'busy', ringing: 2 }] })
  const x = await body(await voiceEvent(f.store, f.twilio, env, q({ step: 'agent', s: S }), { CallSid: 'CAagent' }))
  assert.match(x, new RegExp(`<Conference[^>]*endConferenceOnExit="true"[^>]*>dialer-${S}</Conference>`))
  assert.match(x, /statusCallbackEvent="end"/)
  assert.equal(f.rest.length, 2, 'two leads ring at once (Lines at once = 2)')
  const stale = fakes({ dialer_agent_on: { ok: false } })
  assert.match(await body(await voiceEvent(stale.store, stale.twilio, env, q({ step: 'agent', s: S }), {})), /not waiting/)
})

test('P1143 press 1: the cell hears the recorded greeting; nothing dials until they press 1', async () => {
  const penv = { ...env, pressOneUrl: 'https://portal.ohvara.com/hold/dialer-press-1.mp3' }
  const f = fakes({})
  const x = await body(await voiceEvent(f.store, f.twilio, penv, q({ step: 'agent_ring', s: S }), { CallSid: 'CAagent' }))
  assert.match(x, /<Gather input="dtmf" numDigits="1" timeout="10" actionOnEmptyResult="true"/)
  assert.match(x, /<Play>https:\/\/portal\.ohvara\.com\/hold\/dialer-press-1\.mp3<\/Play>/)
  assert.match(x, /step=agent_key&amp;s=/)
  assert.doesNotMatch(x, /<Say>/, 'no robot voice')
  assert.equal(f.calls.length + f.rest.length, 0, 'no lead dialed, the agent is not on yet')
  // Pressed 1: on, both lines ring, straight into the conference with no spoken line.
  const one = fakes({ dialer_agent_on: { ok: true }, dialer_claim_next: [
    { ok: true, call_id: C, phone: '+15125550101', from: '+15125550120' }, { ok: false, reason: 'busy', ringing: 1 }] })
  const y = await body(await voiceEvent(one.store, one.twilio, penv, q({ step: 'agent_key', s: S, n: '0' }), { Digits: '1', CallSid: 'CAagent' }))
  assert.match(y, new RegExp(`<Conference[^>]*>dialer-${S}</Conference>`))
  assert.doesNotMatch(y, /<Say>/)
  assert.deepEqual(one.calls[0], { fn: 'dialer_agent_on', args: { p_session: S, p_call_sid: 'CAagent' } })
  assert.equal(one.rest.length, 1)
})

test('P1143 press 1: a voicemail (no key in 10 s) ends the session and hangs up; a wrong key hears it once more', async () => {
  const vm = fakes({ dialer_session_end: { ok: true } })
  const x = await body(await voiceEvent(vm.store, vm.twilio, env, q({ step: 'agent_key', s: S, n: '0' }), { Digits: '' }))
  assert.match(x, /<Hangup\/>/)
  assert.deepEqual(vm.calls.map(c => c.fn), ['dialer_session_end'])
  assert.equal(vm.calls[0].args.p_reason, 'agent_no_press')
  assert.equal(vm.rest.length, 0, 'no lead is ever dialed to a voicemail')
  const wrong = fakes({})
  const w = await body(await voiceEvent(wrong.store, wrong.twilio, env, q({ step: 'agent_key', s: S, n: '0' }), { Digits: '5' }))
  assert.match(w, /<Gather/); assert.match(w, /n=1/)
  const again = fakes({ dialer_session_end: { ok: true } })
  assert.match(await body(await voiceEvent(again.store, again.twilio, env, q({ step: 'agent_key', s: S, n: '1' }), { Digits: '5' })), /<Hangup\/>/)
  assert.equal(again.calls[0].fn, 'dialer_session_end')
})

test('voice lead: a machine is hung up without connecting; a human joins the conference (team notice first)', async () => {
  const m = fakes({})
  assert.match(await body(await voiceEvent(m.store, m.twilio, env, q({ step: 'lead', c: C }), { AnsweredBy: 'machine_start' })), /<Hangup\/>/)
  assert.equal(m.calls.length, 0, 'a machine never reaches dialer_human')
  const h = fakes({ dialer_human: { ok: true, conference: `dialer-${S}`, notice: 'This call may be monitored for quality.' } })
  const x = await body(await voiceEvent(h.store, h.twilio, env, q({ step: 'lead', c: C }), { AnsweredBy: 'human' }))
  assert.match(x, /<Say>This call may be monitored for quality.<\/Say><Dial><Conference[^>]*endConferenceOnExit="false"/)
  const gone = fakes({ dialer_human: { ok: false, agent: 'Ana' } })
  assert.match(await body(await voiceEvent(gone.store, gone.twilio, env, q({ step: 'lead', c: C }), { AnsweredBy: 'unknown' })),
    /Kinward Protection calling for Ana.*<Hangup\/>/)
})

test('voice lead_leg: not connected + session live = the next dial; connected = wait for the agent', async () => {
  const skip = fakes({ dialer_call_done: { ok: true, connected: false, session_status: 'live', session_id: S }, dialer_claim_next: { ok: false, reason: 'none' } })
  await voiceEvent(skip.store, skip.twilio, env, q({ step: 'lead_leg', c: C }), { CallStatus: 'no-answer' })
  assert.ok(skip.calls.some(c => c.fn === 'dialer_claim_next'))
  const talk = fakes({ dialer_call_done: { ok: true, connected: true, session_status: 'live', session_id: S } })
  await voiceEvent(talk.store, talk.twilio, env, q({ step: 'lead_leg', c: C }), { CallStatus: 'completed', CallDuration: '95' })
  assert.ok(!talk.calls.some(c => c.fn === 'dialer_claim_next'))
  assert.equal(talk.calls[0].args.p_secs, 95)
  const paused = fakes({ dialer_call_done: { ok: true, connected: false, session_status: 'paused', session_id: S } })
  await voiceEvent(paused.store, paused.twilio, env, q({ step: 'lead_leg', c: C }), { CallStatus: 'busy' })
  assert.ok(!paused.calls.some(c => c.fn === 'dialer_claim_next'), 'paused: no next dial')
})

test('voice conf end: the session ends and a ringing lead is hung up', async () => {
  const f = fakes({ dialer_session_end: { ok: true, lead_call_sids: ['CAring1'] } })
  await voiceEvent(f.store, f.twilio, env, q({ step: 'conf', s: S }), { StatusCallbackEvent: 'conference-end' })
  assert.deepEqual(f.rest.map(r => [r.path, r.params.Status]), [['/Calls/CAring1.json', 'completed']])
  const other = fakes({})
  await voiceEvent(other.store, other.twilio, env, q({ step: 'conf', s: S }), { StatusCallbackEvent: 'participant-join' })
  assert.equal(other.calls.length, 0)
})

test('start: desktop rings the verified cell; app returns the number to dial; refusals in words', async () => {
  const d = fakes({ dialer_session_open: { ok: true, session_id: S, cell: '+15125550199', from: '+15125550120', dial: null } })
  const r = await callAction(d.store, d.twilio, env, ME, { action: 'start', via: 'desktop' })
  assert.equal(r.session_id, S)
  assert.equal(d.rest[0].params.To, '+15125550199')
  assert.match(d.rest[0].params.Url, /step=agent_ring&s=/)
  const a = fakes({ dialer_session_open: { ok: true, session_id: S, dial: '+15125550120', wait_secs: 60 } })
  const ra = await callAction(a.store, a.twilio, env, ME, { action: 'start', via: 'app' })
  assert.equal(ra.dial, '+15125550120')
  assert.equal(a.rest.length, 0, 'the app dials in itself')
  const off = fakes({}, { voiceLive: false })
  await assert.rejects(callAction(off.store, off.twilio, env, ME, { action: 'start' }), (e: Refusal) => e.code === 'calling_off')
  const nod = fakes({ dialer_session_open: { ok: false, reason: 'no_dialer' } })
  await assert.rejects(callAction(nod.store, nod.twilio, env, ME, { action: 'start' }), (e: Refusal) => e.code === 'no_dialer' && /Add the Dialer/.test(e.message))
  const ring = fakes({ dialer_session_open: { ok: true, session_id: S, cell: '+1', from: '+2' } }, { twilioStatus: 500 })
  await assert.rejects(callAction(ring.store, ring.twilio, env, ME, { action: 'start' }), (e: Refusal) => e.code === 'ring_failed')
  assert.ok(ring.calls.some(c => c.fn === 'dialer_session_end'))
})

test('P1172 start on a second device: the running Dialer stops (its calls hang up, reason taken_over), this one starts', async () => {
  const OLD = 'd1130000-0000-4000-8000-0000000000aa'
  const t = fakes({
    dialer_session_open: [{ ok: false, reason: 'already_on', session_id: OLD }, { ok: true, session_id: S, dial: '+15125550120' }],
    dialer_session_end: { ok: true, agent_call_sid: 'CAagentold', lead_call_sids: ['CAleadold'] },
  })
  const r = await callAction(t.store, t.twilio, env, ME, { action: 'start', via: 'app' })
  assert.equal(r.session_id, S)
  const end = t.calls.find(c => c.fn === 'dialer_session_end')
  assert.deepEqual(end?.args, { p_session: OLD, p_reason: 'taken_over', p_agent: ME })
  assert.deepEqual(t.rest.map(x => [x.path, x.params.Status]), [['/Calls/CAleadold.json', 'completed'], ['/Calls/CAagentold.json', 'completed']])
  assert.equal(t.calls.filter(c => c.fn === 'dialer_session_open').length, 2)
  // Still refused for other reasons (no takeover without a session id).
  const no = fakes({ dialer_session_open: { ok: false, reason: 'already_on' } })
  await assert.rejects(callAction(no.store, no.twilio, env, ME, { action: 'start' }), (e: Refusal) => e.code === 'already_on')
  assert.ok(!no.calls.some(c => c.fn === 'dialer_session_end'))
})

test('pause / resume / stop / next: own session only; next records the tap, hangs up a lead still on, dials again', async () => {
  const notMine = fakes({}, { session: { id: S, agent_id: 'someone-else', status: 'live' } })
  await assert.rejects(callAction(notMine.store, notMine.twilio, env, ME, { action: 'pause', session_id: S }), (e: Refusal) => e.status === 403)
  const p = fakes({ dialer_session_set: { ok: true, status: 'paused' } })
  assert.equal((await callAction(p.store, p.twilio, env, ME, { action: 'pause', session_id: S })).status, 'paused')
  assert.ok(!p.calls.some(c => c.fn === 'dialer_claim_next'))
  const res = fakes({ dialer_session_set: { ok: true, status: 'live' }, dialer_claim_next: { ok: false, reason: 'none' } })
  await callAction(res.store, res.twilio, env, ME, { action: 'resume', session_id: S })
  assert.ok(res.calls.some(c => c.fn === 'dialer_claim_next'))
  const st = fakes({ dialer_session_end: { ok: true, agent_call_sid: 'CAagent', lead_call_sids: ['CAlead'] } })
  await callAction(st.store, st.twilio, env, ME, { action: 'stop', session_id: S })
  assert.deepEqual(st.rest.map(r => r.path).sort(), ['/Calls/CAagent.json', '/Calls/CAlead.json'])
  const n = fakes({ dialer_call_outcome: { ok: true, call_sid: 'CAstillon' }, dialer_claim_next: { ok: true, call_id: C, phone: '+1', from: '+2' } })
  const r = await callAction(n.store, n.twilio, env, ME, { action: 'next', session_id: S, call_id: C, outcome: 'follow_up' })
  assert.equal(r.next.dialing, true)
  assert.equal(n.rest[0].path, '/Calls/CAstillon.json')
  await assert.rejects(callAction(n.store, n.twilio, env, ME, { action: 'next', session_id: S, call_id: C, outcome: 'maybe' }), (e: Refusal) => e.status === 400)
  const pausedNext = fakes({ dialer_call_outcome: { ok: true } }, { session: { id: S, agent_id: ME, status: 'paused' } })
  const rp = await callAction(pausedNext.store, pausedNext.twilio, env, ME, { action: 'next', session_id: S, call_id: C, outcome: 'sold' })
  assert.deepEqual(rp.next, { dialing: false, reason: 'paused' })
})

// ── P1137: two lines ────────────────────────────────────────────────────────────────────────────────────────────
test('fillLines: dials until the database says every line rings; one line dials once; nobody callable says why', async () => {
  const two = fakes({ dialer_claim_next: [{ ok: true, call_id: C, phone: '+1', from: '+2' }, { ok: true, call_id: C2, phone: '+3', from: '+2' }, { ok: false, reason: 'busy' }] })
  assert.deepEqual(await fillLines(two.store, two.twilio, env, S), { dialing: true, started: 2, call_id: undefined })
  assert.equal(two.calls.filter(c => c.fn === 'dialer_claim_next').length, 3)
  const one = fakes({ dialer_claim_next: [{ ok: true, call_id: C, phone: '+1', from: '+2' }, { ok: false, reason: 'busy' }] })
  assert.deepEqual(await fillLines(one.store, one.twilio, env, S), { dialing: true, started: 1, call_id: C })
  const none = fakes({ dialer_claim_next: { ok: false, reason: 'later', waiting: 4 } })
  assert.deepEqual(await fillLines(none.store, none.twilio, env, S), { dialing: false, reason: 'later', waiting: 4 })
})

test('voice lead: first human wins, joins the room, the other ringing line is cancelled (Status=canceled, never completed)', async () => {
  const f = fakes({ dialer_human: { ok: true, conference: `dialer-${S}`, cancel_sids: ['CAother1', 'not-a-sid'] } })
  const x = await body(await voiceEvent(f.store, f.twilio, env, q({ step: 'lead', c: C }), { AnsweredBy: 'human' }))
  assert.match(x, new RegExp(`<Conference[^>]*>dialer-${S}</Conference>`))
  assert.deepEqual(f.rest.map(r => [r.path, r.params.Status]), [['/Calls/CAother1.json', 'canceled']])
})

test('voice lead: two people answer at once, the second hears the Kinward callback line and the call ends', async () => {
  const f = fakes({ dialer_human: { ok: false, abandon: true, agent: 'Ana' } })
  const x = await body(await voiceEvent(f.store, f.twilio, env, q({ step: 'lead', c: C2 }), { AnsweredBy: 'human' }))
  assert.ok(x.includes(`<Say>${ABANDON_SAY}</Say><Hangup/>`))
  assert.ok(!x.includes('<Conference'))
  assert.match(ABANDON_SAY, /^Sorry we missed you, this is Kinward Protection\. Please call us back at 4 6 9, 8 9 6, 8 4 1 6\.$/)
  assert.equal(f.rest.length, 0)
})

test('voice lead_leg: a line with no person is refilled while the other still rings', async () => {
  const f = fakes({ dialer_call_done: { ok: true, connected: false, session_status: 'live', session_id: S },
    dialer_claim_next: [{ ok: true, call_id: C2, phone: '+3', from: '+2' }, { ok: false, reason: 'busy', ringing: 2 }] })
  await voiceEvent(f.store, f.twilio, env, q({ step: 'lead_leg', c: C }), { CallStatus: 'no-answer' })
  assert.equal(f.rest.length, 1)
  assert.match(f.rest[0].params.Url, new RegExp(`c=${C2}`))
})

// P1011: End call hangs up the person and keeps the session; it never saves a result. pending = the last answered call
// with no result after its session ended.
test('hangup (End call): hangs up only this agent\'s connected call, saves no result, dials no one', async () => {
  const f = fakes({})
  f.store.callOf = async () => ({ id: C, agent_id: ME, status: 'connected', call_sid: 'CAlead9', outcome: null })
  const r = await callAction(f.store, f.twilio, env, ME, { action: 'hangup', session_id: S, call_id: C })
  assert.deepEqual(r, { ok: true, ended: true })
  assert.deepEqual(f.rest.map(x => [x.path, x.params?.Status]), [['/Calls/CAlead9.json', 'completed']])
  assert.equal(f.calls.some(c => c.fn === 'dialer_call_outcome' || c.fn === 'dialer_claim_next'), false)
  // Already over: nothing to hang up.
  const done = fakes({})
  done.store.callOf = async () => ({ id: C, agent_id: ME, status: 'completed', call_sid: 'CAlead9', outcome: null })
  assert.deepEqual(await callAction(done.store, done.twilio, env, ME, { action: 'hangup', session_id: S, call_id: C }), { ok: true, ended: false })
  assert.equal(done.rest.length, 0)
  // Someone else's call, or no call id.
  const other = fakes({})
  other.store.callOf = async () => ({ id: C, agent_id: 'someone-else', status: 'connected', call_sid: 'CAx', outcome: null })
  await assert.rejects(callAction(other.store, other.twilio, env, ME, { action: 'hangup', session_id: S, call_id: C }), (e: Refusal) => e.status === 403)
  assert.equal(other.rest.length, 0)
  await assert.rejects(callAction(f.store, f.twilio, env, ME, { action: 'hangup', session_id: S }), (e: Refusal) => e.status === 400)
})

test('stop never saves a result; pending returns the call still owing one, with no session id needed', async () => {
  const st = fakes({ dialer_session_end: { ok: true, lead_call_sids: ['CAlead1'], agent_call_sid: 'CAagent1' } })
  await callAction(st.store, st.twilio, env, ME, { action: 'stop', session_id: S })
  assert.equal(st.calls.some(c => c.fn === 'dialer_call_outcome'), false)
  const p = fakes({})
  p.store.pending = async me => (me === ME ? { call_id: C, session_id: S, name: 'Robot Tester', status: 'completed' } : null)
  assert.deepEqual(await callAction(p.store, p.twilio, env, ME, { action: 'pending' }), { ok: true, call: { call_id: C, session_id: S, name: 'Robot Tester', status: 'completed' } })
  // Saving it after the session ended: the result is kept and nobody new is dialed.
  const late = fakes({ dialer_call_outcome: { ok: true, session_id: S, call_sid: null } }, { session: { id: S, agent_id: ME, status: 'ended' } })
  const r = await callAction(late.store, late.twilio, env, ME, { action: 'next', session_id: S, call_id: C, outcome: 'sold' })
  assert.deepEqual(r, { ok: true, next: { dialing: false, reason: 'ended' } })
  assert.equal(late.calls.some(c => c.fn === 'dialer_claim_next'), false)
})

// P1011 (Dec 19): nobody callable this minute: Start refuses before ringing the agent's phone. next_up is read-only.
test('start with nobody ready rings no one and opens no session', async () => {
  const f = fakes({ dialer_session_open: { ok: true, session_id: S, cell: '+15125550101', from: '+15125550199' } })
  f.store.readyNow = async () => 0
  await assert.rejects(callAction(f.store, f.twilio, env, ME, { action: 'start' }), (e: Refusal) => e.code === 'nobody_ready' && e.status === 409)
  assert.equal(f.rest.length, 0)
  assert.equal(f.calls.some(c => c.fn === 'dialer_session_open'), false)
  // Someone ready (or the count unknown): starts as before.
  for (const n of [1, null]) {
    const g = fakes({ dialer_session_open: { ok: true, session_id: S, cell: '+15125550101', from: '+15125550199' } })
    g.store.readyNow = async () => n
    const r = await callAction(g.store, g.twilio, env, ME, { action: 'start' })
    assert.equal(r.ok, true)
    assert.equal(g.rest.length, 1)
  }
})

test('next_up returns the next person and needs no session', async () => {
  const f = fakes({})
  f.store.nextUp = async me => (me === ME ? { name: 'Robot Tester', state: 'TX', at: '2026-12-19T16:00:00Z', called_today: false } : null)
  assert.deepEqual(await callAction(f.store, f.twilio, env, ME, { action: 'next_up' }), { ok: true, next: { name: 'Robot Tester', state: 'TX', at: '2026-12-19T16:00:00Z', called_today: false } })
  assert.equal(f.rest.length, 0)
})
