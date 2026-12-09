/**
 * P1139 verified cell: Twilio Verify text first / call backup, wrong code refused, five wrong = new code, the cell saved
 * only for the number the code went to; headset mode (dialer-call via 'browser' rings nothing; fulfillment-voice joins
 * only the session's own agent).
 * Run: node --test supabase/functions/_shared/cellVerify.test.ts
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { verifyAction, Refusal, MAX_TRIES } from './cellVerify.ts'
import { callAction, type CallStore } from './dialer.ts'
import { handle, twilioSignature, type Store as VoiceStore } from '../fulfillment-voice/core.ts'

const ME = 'a1139000-0000-4000-8000-00000000000a'
const OTHER = 'a1139000-0000-4000-8000-00000000000b'
const S = 'd1139000-0000-4000-8000-000000000001'

function fakes(answers: Record<string, any> = {}, apiAnswer: (path: string, p: any) => { status: number; data: any } = () => ({ status: 201, data: { status: 'pending' } })) {
  const rpcs: { fn: string; args: any }[] = []
  const sent: { path: string; params: any }[] = []
  const store = {
    async rpc(fn: string, args: any) {
      rpcs.push({ fn, args })
      const a = answers[fn]
      return typeof a === 'function' ? a(args) : a
    },
  }
  const api = async (path: string, params: any) => { sent.push({ path, params }); return apiAnswer(path, params) }
  return { store, api, rpcs, sent }
}
async function refused(p: Promise<unknown>) {
  try { await p } catch (e) { if (e instanceof Refusal) return e; throw e }
  throw new Error('expected a refusal')
}

test('send: text only (a channel field is ignored); the number comes from the database (E.164)', async () => {
  const f = fakes({ cell_verify_begin: { ok: true, phone: '+12145550100' } })
  const r = await verifyAction(f.store, f.api, ME, { action: 'send', phone: '(214) 555-0100' })
  assert.deepEqual(r, { ok: true, phone: '+12145550100', channel: 'sms' })
  assert.deepEqual(f.sent[0], { path: '/Verifications', params: { To: '+12145550100', Channel: 'sms' } })
  await verifyAction(f.store, f.api, ME, { action: 'send', phone: '2145550100', channel: 'call' })
  assert.equal(f.sent[1].params.Channel, 'sms', 'no voice codes')
  await verifyAction(f.store, f.api, ME, { action: 'send', phone: '2145550100', channel: 'whatsapp' })
  assert.equal(f.sent[2].params.Channel, 'sms', 'anything else is a text')
})

test('send: the database says no (bad number, taken, too many, demo) → nothing is sent', async () => {
  for (const [reason, status] of [['bad_phone', 400], ['taken', 409], ['too_many', 429], ['busy', 429], ['demo', 409]] as const) {
    const f = fakes({ cell_verify_begin: { ok: false, reason } })
    const e = await refused(verifyAction(f.store, f.api, ME, { action: 'send', phone: '2145550100' }))
    assert.equal(e.code, reason); assert.equal(e.status, status)
    assert.equal(f.sent.length, 0)
  }
})

test('send: Twilio refuses → the try is given back; a landline is told to use a cell', async () => {
  const f = fakes({ cell_verify_begin: { ok: true, phone: '+12145550100' } }, () => ({ status: 400, data: { code: 60205 } }))
  const e = await refused(verifyAction(f.store, f.api, ME, { action: 'send', phone: '2145550100' }))
  assert.equal(e.code, 'landline'); assert.match(e.message, /cell number/); assert.doesNotMatch(e.message, /Call me/)
  assert.ok(f.rpcs.some(r => r.fn === 'cell_verify_unsend'))
  const g = fakes({ cell_verify_begin: { ok: true, phone: '+12145550100' } }, () => ({ status: 500, data: {} }))
  assert.equal((await refused(verifyAction(g.store, g.api, ME, { action: 'send', phone: '2145550100' }))).code, 'send_failed')
})

test('check: the right code saves the cell for the number the code went to', async () => {
  const f = fakes({
    cell_verify_pending: { phone: '+12145550100', live: true, tries: 0 },
    cell_verify_done: (a: any) => ({ ok: true, phone: a.p_phone }),
  }, () => ({ status: 200, data: { status: 'approved' } }))
  const r = await verifyAction(f.store, f.api, ME, { action: 'check', code: '123 456' })
  assert.deepEqual(r, { ok: true, phone: '+12145550100' })
  assert.deepEqual(f.sent[0], { path: '/VerificationCheck', params: { To: '+12145550100', Code: '123456' } })
  assert.deepEqual(f.rpcs.find(x => x.fn === 'cell_verify_done')?.args, { p_agent: ME, p_phone: '+12145550100' })
})

test('check: a wrong code is refused and counted; the fifth wrong code needs a new one', async () => {
  let tries = 0
  const f = fakes({
    cell_verify_pending: () => ({ phone: '+12145550100', live: true, tries }),
    cell_verify_wrong: () => ++tries,
  }, () => ({ status: 200, data: { status: 'pending' } }))
  const e = await refused(verifyAction(f.store, f.api, ME, { action: 'check', code: '000000' }))
  assert.equal(e.code, 'wrong_code'); assert.equal((e as any).tries_left, MAX_TRIES - 1)
  assert.equal(f.rpcs.some(x => x.fn === 'cell_verify_done'), false, 'a wrong code never saves')
  for (let i = 1; i < MAX_TRIES - 1; i++) await refused(verifyAction(f.store, f.api, ME, { action: 'check', code: '000000' }))
  assert.equal((await refused(verifyAction(f.store, f.api, ME, { action: 'check', code: '000000' }))).code, 'too_many_tries')
  const sends = f.sent.length
  assert.equal((await refused(verifyAction(f.store, f.api, ME, { action: 'check', code: '123456' }))).code, 'too_many_tries')
  assert.equal(f.sent.length, sends, 'not even sent to Twilio after five')
})

test('check: no code asked, ran out, Twilio has none (404), bad input', async () => {
  const none = fakes({ cell_verify_pending: { phone: null, live: false, tries: 0 } })
  assert.equal((await refused(verifyAction(none.store, none.api, ME, { action: 'check', code: '123456' }))).code, 'no_code')
  const old = fakes({ cell_verify_pending: { phone: '+12145550100', live: false, tries: 0 } })
  assert.equal((await refused(verifyAction(old.store, old.api, ME, { action: 'check', code: '123456' }))).code, 'expired')
  const gone = fakes({ cell_verify_pending: { phone: '+12145550100', live: true, tries: 0 } }, () => ({ status: 404, data: { code: 20404 } }))
  assert.equal((await refused(verifyAction(gone.store, gone.api, ME, { action: 'check', code: '123456' }))).code, 'expired')
  assert.equal((await refused(verifyAction(gone.store, gone.api, ME, { action: 'check', code: 'abc' }))).code, 'bad_code')
  assert.equal((await refused(verifyAction(gone.store, gone.api, ME, { action: 'nope' }))).status, 400)
})

// ── Headset mode ─────────────────────────────────────────────────────────────────────────────────────────────────
test('dialer-call start via browser: the session opens browser and nothing rings', async () => {
  const opened: any[] = []
  const rest: any[] = []
  const store: CallStore = {
    async rpc(fn, args) { if (fn === 'dialer_session_open') { opened.push(args); return { ok: true, session_id: S, cell: '+12145550100', from: '+14698968416' } } return null },
    async voiceLive() { return true },
    async session() { return null },
  }
  const twilio = async (method: string, path: string, params: any) => { rest.push({ method, path, params }); return { status: 201, data: { sid: 'CA1' } } }
  const r = await callAction(store, twilio as any, { voiceUrl: 'https://x/functions/v1/dialer-voice' }, ME, { action: 'start', via: 'browser' })
  assert.equal(r.via, 'browser'); assert.equal(r.session_id, S)
  assert.deepEqual(opened[0], { p_agent: ME, p_via: 'browser' })
  assert.equal(rest.length, 0, 'no call to the cell')
  await callAction(store, twilio as any, { voiceUrl: 'https://x/functions/v1/dialer-voice' }, ME, { action: 'start', via: 'desktop' })
  assert.equal(rest.length, 1, 'desktop still rings the cell')
})

const TOKEN = 'tok1139'
const URL_ = 'https://x/functions/v1/fulfillment-voice'
async function join(store: VoiceStore, form: Record<string, string>, twilio: any) {
  const req = new Request(URL_, {
    method: 'POST', body: new URLSearchParams(form),
    headers: { 'X-Twilio-Signature': await twilioSignature(TOKEN, URL_, form), 'Content-Type': 'application/x-www-form-urlencoded' },
  })
  const res = await handle(req, store, { authToken: TOKEN, publicUrl: URL_, twilio, dialerVoiceUrl: 'https://x/functions/v1/dialer-voice' })
  return res.text()
}
function voiceStore(on: (args: any) => any) {
  const calls: { fn: string; args: any }[] = []
  const store = {
    async voiceLive() { return true },
    async dialerRpc(fn: string, args: any) {
      calls.push({ fn, args })
      if (fn === 'dialer_browser_on') return on(args)
      if (fn === 'dialer_claim_next') return calls.filter(c => c.fn === 'dialer_claim_next').length === 1
        ? { ok: true, call_id: 'c1139000-0000-4000-8000-000000000001', phone: '+15125550101', from: '+14698968416', ring_secs: 25 }
        : { ok: false, reason: 'busy' }
      return { ok: true }
    },
  } as unknown as VoiceStore
  return { store, calls }
}

test('headset join: the session’s own agent joins the Dialer conference and the lines start ringing', async () => {
  const v = voiceStore(a => (a.p_agent === ME && a.p_session === S ? { ok: true } : { ok: false }))
  const rest: any[] = []
  const twilio = async (method: string, path: string, params: any) => { rest.push({ path, params }); return { status: 201, data: { sid: 'CA9' } } }
  const xml = await join(v.store, { From: `client:${ME}`, dialer_session: S, CallSid: 'CAbrowser' }, twilio)
  assert.match(xml, new RegExp(`<Conference[^>]*>dialer-${S}</Conference>`))
  assert.match(xml, /endConferenceOnExit="true"/)
  assert.deepEqual(v.calls[0], { fn: 'dialer_browser_on', args: { p_session: S, p_agent: ME, p_call_sid: 'CAbrowser' } })
  assert.equal(rest.filter(r => r.path === '/Calls.json').length, 1, 'a lead is dialed')
})

test('headset join: another agent, or a session not waiting, is told no and nothing dials', async () => {
  const v = voiceStore(() => ({ ok: false }))
  const rest: any[] = []
  const twilio = async (_m: string, path: string) => { rest.push(path); return { status: 201, data: {} } }
  const xml = await join(v.store, { From: `client:${OTHER}`, dialer_session: S, CallSid: 'CAx' }, twilio)
  assert.match(xml, /not waiting/); assert.match(xml, /<Hangup\/>/)
  assert.equal(rest.length, 0)
  const bad = await join(v.store, { From: 'client:nope', dialer_session: S }, twilio)
  assert.match(bad, /could not be joined/)
})
