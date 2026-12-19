// P1130 — the Dialer's logic, shared by dialer-call (the agent's taps) and dialer-voice (Twilio's webhooks).
// No Deno APIs here, so it runs under deno test with a fake store and a fake Twilio.
//
// Lines at once (P1137: admin setting, default 2). The agent sits in conference 'dialer-<session>' (their cell:
// call-through from the phone app via help-voice, or we ring it from desktop). fillLines keeps that many leads ringing
// with answering-machine detection; a machine or no answer is skipped and its line refilled; the first human joins the
// agent's conference and every other line still ringing is cancelled before it's answered. A second person who picks
// up while the agent is already talking hears the Kinward callback line (an abandon; migration 315 dialer_human).
// After a connected call the agent taps an outcome (dialer-call next) and the lines fill again. Every rule (hours,
// opt-outs, tries, lines, the 3% abandon drop) lives in the database (migrations 307, 312, 315).
import { xmlEsc, type Twilio } from './twilio.ts'

export type DialerStore = {
  rpc(fn: string, args: Record<string, unknown>): Promise<any>
}
// voiceUrl = https://<ref>.supabase.co/functions/v1/dialer-voice. pressOneUrl (P1143) = the recorded greeting the
// agent hears when we ring their cell ("Stay on the line. Press 1 to start dialing.", public/hold/dialer-press-1.mp3).
export type DialerEnv = { voiceUrl: string; pressOneUrl?: string }

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
export const voiceUrl = (env: DialerEnv, q: Record<string, string>) => `${env.voiceUrl}?${new URLSearchParams(q)}`
export const twiml = (body: string) => new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${body}</Response>`,
  { headers: { 'Content-Type': 'text/xml' } })

export const SAY = {
  ready: 'Your dialer is on. Stay on the line. We connect you the moment someone picks up.',
  notWaiting: 'Your dialer is not waiting for this call. Open Ohvara and tap Start dialing. Goodbye.',
}
// Two people picked up at the same moment and the agent is talking with the first: the second hears who called and
// the number to call back, then the call ends (never dead air). Digits spaced so the voice reads them one by one
// (469-896-8416, Kinward's callback line).
export const ABANDON_SAY = 'Sorry we missed you, this is Kinward Protection. Please call us back at 4 6 9, 8 9 6, 8 4 1 6.'
export const abandonLead = () => `<Say>${ABANDON_SAY}</Say><Hangup/>`
// A person picked up but the agent is gone: say who called and hang up, never dead air.
export const sorryLead = (agent: string) =>
  `<Say>Hi, this is Kinward Protection calling for ${xmlEsc(agent || 'your agent')}. Sorry, we will try you another time. Goodbye.</Say><Hangup/>`

export const isMachine = (answeredBy: string | undefined) => /^(machine|fax)/.test(answeredBy || '')

// The agent's leg: they create the conference and end it when they leave (statusCallback 'end' closes the session).
// P1143: the phone app's call-through keeps its spoken line; a desktop agent already heard the recorded press-1
// greeting, so they go straight in (spoken = false) and the portal shows Dialing.
export function agentConference(env: DialerEnv, sessionId: string, spoken = true) {
  return `${spoken ? `<Say>${SAY.ready}</Say>` : ''}<Dial><Conference beep="false" startConferenceOnEnter="true" endConferenceOnExit="true" waitUrl=""` +
    ` statusCallback="${xmlEsc(voiceUrl(env, { step: 'conf', s: sessionId }))}" statusCallbackMethod="POST" statusCallbackEvent="end">` +
    `dialer-${xmlEsc(sessionId)}</Conference></Dial>`
}

// P1143 (Brayden, Dec 11): when we ring the agent's cell, nothing is dialed until they press 1. A voicemail never
// presses 1, so no lead is ever connected to an agent's voicemail. 10 s after the greeting with no key: hang up.
export const PRESS_ONE_SECS = 10
export function pressOne(env: DialerEnv, sessionId: string, again = 0) {
  const action = xmlEsc(voiceUrl(env, { step: 'agent_key', s: sessionId, n: String(again) }))
  const greet = env.pressOneUrl ? `<Play>${xmlEsc(env.pressOneUrl)}</Play>` : `<Say>Stay on the line. Press 1 to start dialing.</Say>`
  return `<Gather input="dtmf" numDigits="1" timeout="${PRESS_ONE_SECS}" actionOnEmptyResult="true" action="${action}" method="POST">${greet}</Gather>` +
    `<Redirect method="POST">${action}</Redirect>`
}

// The lead's leg once a human answers. A team agent's call plays the "may be monitored" line first.
export function leadConference(conference: string, notice?: string | null) {
  return `${notice ? `<Say>${xmlEsc(notice)}</Say>` : ''}<Dial><Conference beep="false" startConferenceOnEnter="true" endConferenceOnExit="false">` +
    `${xmlEsc(conference)}</Conference></Dial>`
}

// Dial the next person for this session. A Twilio refusal marks that call failed and tries the next (up to 3).
export async function dialNext(store: DialerStore, twilio: Twilio, env: DialerEnv, sessionId: string) {
  for (let i = 0; i < 3; i++) {
    const n = await store.rpc('dialer_claim_next', { p_session: sessionId })
    if (!n?.ok) return { dialing: false, reason: n?.reason ?? 'none', waiting: n?.waiting ?? 0 }
    const res = await twilio('POST', '/Calls.json', {
      To: n.phone, From: n.from, Url: voiceUrl(env, { step: 'lead', c: n.call_id }), Method: 'POST',
      Timeout: String(n.ring_secs || 25), MachineDetection: 'Enable', MachineDetectionTimeout: '8',
      StatusCallback: voiceUrl(env, { step: 'lead_leg', c: n.call_id }), StatusCallbackMethod: 'POST', StatusCallbackEvent: ['completed'],
    }).catch(e => ({ status: 599, data: { message: String((e as Error)?.message || e) } }))
    if (res.status < 400 && res.data?.sid) {
      await store.rpc('dialer_call_sid', { p_call: n.call_id, p_sid: res.data.sid })
      return { dialing: true, call_id: n.call_id }
    }
    await store.rpc('dialer_call_done', { p_call: n.call_id, p_twilio_status: 'failed', p_answered_by: null, p_secs: 0 })
  }
  return { dialing: false, reason: 'failed' }
}

// Keep the agent's lines full: dial until every line rings (the database says 'busy' then), or nobody is callable.
// Returns the first dial's result shape plus how many started.
export const MAX_LINES = 3
export async function fillLines(store: DialerStore, twilio: Twilio, env: DialerEnv, sessionId: string) {
  let started = 0, first: any = null, last: any = null
  for (let i = 0; i < MAX_LINES; i++) {
    last = await dialNext(store, twilio, env, sessionId)
    if (!last.dialing) break
    first = first || last
    started++
  }
  return started > 0 ? { dialing: true, started, call_id: started === 1 ? first.call_id : undefined } : last
}

// Cancel lines that are still ringing. Status=canceled only touches calls not yet answered: one already picked up
// carries on to its machine check, and a person there gets the abandon line (dialer_human).
export async function cancelRinging(twilio: Twilio, sids: (string | null | undefined)[]) {
  await Promise.all(sids.filter(sid => !!sid && /^CA[0-9a-zA-Z]{1,64}$/.test(sid))
    .map(sid => twilio('POST', `/Calls/${sid}.json`, { Status: 'canceled' }).catch(() => null)))
}

export async function hangUp(twilio: Twilio, sids: (string | null | undefined)[]) {
  for (const sid of sids) {
    if (!sid || !/^CA[0-9a-zA-Z]{1,64}$/.test(sid)) continue
    await twilio('POST', `/Calls/${sid}.json`, { Status: 'completed' }).catch(() => null)
  }
}

// ── dialer-voice: Twilio's webhooks (the caller already checked the signature) ────────────────────────────────────
export async function voiceEvent(store: DialerStore, twilio: Twilio, env: DialerEnv, query: URLSearchParams, form: Record<string, string>) {
  const step = query.get('step') || ''
  const s = query.get('s') || '', c = query.get('c') || ''

  // Desktop "Call my phone": the agent's cell answered. Greeting + press 1 first (P1143); dialing starts on agent_key.
  if (step === 'agent_ring') {
    if (!UUID.test(s)) return twiml('<Hangup/>')
    return twiml(pressOne(env, s))
  }
  if (step === 'agent_key') {
    if (!UUID.test(s)) return twiml('<Hangup/>')
    if (form.Digits !== '1') {
      // Another key: hear it once more. Nothing (a voicemail, or nobody there): end the session and hang up.
      if (form.Digits && query.get('n') !== '1') return twiml(pressOne(env, s, 1))
      await store.rpc('dialer_session_end', { p_session: s, p_reason: 'agent_no_press' })
      return twiml('<Hangup/>')
    }
  }

  // The agent is on: the phone app's call-through (help-voice hands over at step=agent), or a desktop agent who pressed 1.
  if (step === 'agent' || step === 'agent_key') {
    if (!UUID.test(s)) return twiml('<Hangup/>')
    const on = await store.rpc('dialer_agent_on', { p_session: s, p_call_sid: form.CallSid || null })
    if (!on?.ok) return twiml(`<Say>${SAY.notWaiting}</Say><Hangup/>`)
    await fillLines(store, twilio, env, s)
    return twiml(agentConference(env, s, step === 'agent'))
  }

  // The conference ended (the agent hung up) or the agent's desktop leg never connected: the session ends.
  if (step === 'conf' || step === 'agent_leg') {
    if (!UUID.test(s)) return twiml('')
    const ended = step === 'conf' ? form.StatusCallbackEvent === 'conference-end'
      : ['completed', 'busy', 'no-answer', 'failed', 'canceled'].includes(form.CallStatus || '')
    if (ended) {
      const r = await store.rpc('dialer_session_end', { p_session: s, p_reason: step === 'conf' ? 'agent_left' : `agent_${form.CallStatus}` })
      if (r?.ok) await hangUp(twilio, r.lead_call_sids || [])
    }
    return twiml('')
  }

  if (step === 'lead') {
    if (!UUID.test(c)) return twiml('<Hangup/>')
    if (isMachine(form.AnsweredBy)) return twiml('<Hangup/>')   // skipped; lead_leg moves on
    const h = await store.rpc('dialer_human', { p_call: c, p_answered_by: form.AnsweredBy || null })
    if (!h?.ok) return twiml(h?.abandon ? abandonLead() : sorryLead(h?.agent))
    await cancelRinging(twilio, h.cancel_sids || [])   // before it's answered, whenever possible
    return twiml(leadConference(h.conference, h.notice))
  }

  if (step === 'lead_leg') {
    if (!UUID.test(c)) return twiml('')
    const secs = Number.parseInt(form.CallDuration || '', 10)
    const r = await store.rpc('dialer_call_done', {
      p_call: c, p_twilio_status: form.CallStatus || 'completed', p_answered_by: form.AnsweredBy || null, p_secs: Number.isFinite(secs) ? secs : null,
    })
    if (r?.ok && !r.connected && r.session_status === 'live') await fillLines(store, twilio, env, r.session_id)
    return twiml('')
  }
  return twiml('')
}

// ── dialer-call: the agent's taps (the caller already resolved the signed-in agent) ───────────────────────────────
export const WORDS: Record<string, string> = {
  off: 'The Dialer isn’t switched on yet.',
  calling_off: 'Calling isn’t switched on yet.',
  no_dialer: 'Add the Dialer first.',
  past_due: 'Your Dialer payment didn’t go through. Update your card in Billing.',
  no_cell: 'Connect your phone number to start dialing.',
  no_number: 'We couldn’t find a calling number for you. Contact us.',
  already_on: 'Your Dialer is already on.',
  not_on: 'Your Dialer isn’t on.',
  ring_failed: 'We couldn’t ring your cell. Check the number in Settings and try again.',
  nobody_ready: 'No one can be called right now, so we didn’t ring your phone.',
}
export class Refusal extends Error {
  status: number
  code: string
  constructor(message: string, status: number, code: string) { super(message); this.status = status; this.code = code }
}
const refuse = (code: string, status = 409) => { throw new Refusal(WORDS[code] || 'Can’t do that now.', status, code) }

export type CallStore = DialerStore & {
  voiceLive(): Promise<boolean>
  session(id: string): Promise<{ id: string; agent_id: string; status: string } | null>
  // P1011: one Dialer call (its owner, state and Twilio sid), and the agent's last answered call with no result yet.
  callOf?(id: string): Promise<{ id: string; agent_id: string; status: string; call_sid: string | null; outcome: string | null } | null>
  pending?(agent: string): Promise<Record<string, unknown> | null>
  // P1011 (Dec 19): how many can be called this minute (my_dialer's ready, null when it can't tell), and the next
  // person when nobody can: { name, state, at, called_today }.
  readyNow?(agent: string): Promise<number | null>
  nextUp?(agent: string): Promise<Record<string, unknown> | null>
}
export const OUTCOMES = ['no_answer', 'follow_up', 'not_interested', 'sold']

export async function callAction(store: CallStore, twilio: Twilio, env: DialerEnv, me: string, body: any) {
  const action = body?.action
  if (action === 'start') {
    // P1143: the headset mode is gone; on a computer we always ring the verified cell ('browser' reads as desktop).
    const via = body?.via === 'app' ? 'app' : 'desktop'
    if (!(await store.voiceLive())) refuse('calling_off')
    // P1011 (Dec 19): nobody callable this minute: don't ring the agent's phone only to say so.
    if (store.readyNow && (await store.readyNow(me).catch(() => null)) === 0) refuse('nobody_ready')
    let o = await store.rpc('dialer_session_open', { p_agent: me, p_via: via })
    // P1172: one Dialer per account. Running on another device: that one stops (its calls hang up, it is told
    // 'taken_over' through my_dialer_end_reason) and this one starts.
    if (!o?.ok && o?.reason === 'already_on' && o?.session_id) {
      const old = await store.rpc('dialer_session_end', { p_session: o.session_id, p_reason: 'taken_over', p_agent: me })
      if (old?.ok) await hangUp(twilio, [...(old.lead_call_sids || []), old.agent_call_sid])
      o = await store.rpc('dialer_session_open', { p_agent: me, p_via: via })
    }
    if (!o?.ok) refuse(o?.reason || 'off')
    if (via === 'desktop') {
      const res = await twilio('POST', '/Calls.json', {
        To: o.cell, From: o.from, Url: voiceUrl(env, { step: 'agent_ring', s: o.session_id }), Method: 'POST', Timeout: '30',
        StatusCallback: voiceUrl(env, { step: 'agent_leg', s: o.session_id }), StatusCallbackMethod: 'POST', StatusCallbackEvent: ['completed'],
      }).catch(() => ({ status: 599, data: {} }))
      if (res.status >= 400 || !res.data?.sid) {
        await store.rpc('dialer_session_end', { p_session: o.session_id, p_reason: 'ring_failed', p_agent: me })
        refuse('ring_failed', 502)
      }
    }
    return { ok: true, session_id: o.session_id, via, dial: o.dial ?? null, wait_secs: o.wait_secs ?? 60 }
  }

  // P1011: the last call a person answered that still has no result (its session ended: Stop, or the agent hung up).
  // The Dialer page asks for that result before anything else. Read-only.
  if (action === 'pending') return { ok: true, call: store.pending ? await store.pending(me) : null }
  // P1011 (Dec 19): who is next and when, for the "nobody ready" line. Read-only.
  if (action === 'next_up') return { ok: true, next: store.nextUp ? await store.nextUp(me) : null }

  const sid = String(body?.session_id || '')
  if (!UUID.test(sid)) throw new Refusal('session_id required', 400, 'bad_request')
  const s = await store.session(sid)
  if (!s || s.agent_id !== me) throw new Refusal('Not your Dialer.', 403, 'not_yours')

  if (action === 'pause' || action === 'resume') {
    const r = await store.rpc('dialer_session_set', { p_agent: me, p_session: sid, p_status: action === 'pause' ? 'paused' : 'live' })
    if (!r?.ok) refuse('not_on')
    const next = action === 'resume' ? await fillLines(store, twilio, env, sid) : null
    return { ok: true, status: r.status, next }
  }
  if (action === 'stop') {
    const r = await store.rpc('dialer_session_end', { p_session: sid, p_reason: 'stopped', p_agent: me })
    if (r?.ok) await hangUp(twilio, [...(r.lead_call_sids || []), r.agent_call_sid])
    return { ok: true, status: 'ended' }
  }
  // P1011 (Brayden, Dec 19): End call really ends the call: the lead AND the agent's own phone leg hang up, and the
  // session ends (nothing new is dialed). Never saves a result: the answered call waits for one (dialer-call
  // 'pending'), and the page asks for it once.
  if (action === 'hangup') {
    const id = String(body?.call_id || '')
    if (!UUID.test(id)) throw new Refusal('call_id required', 400, 'bad_request')
    const c = store.callOf ? await store.callOf(id) : null
    if (!c || c.agent_id !== me) throw new Refusal('Not your call.', 403, 'not_yours')
    const e = await store.rpc('dialer_session_end', { p_session: sid, p_reason: 'end_call', p_agent: me })
    if (e?.ok) await hangUp(twilio, [...(e.lead_call_sids || []), e.agent_call_sid])
    else if (c.status === 'connected' && c.call_sid) await hangUp(twilio, [c.call_sid])
    return { ok: true, ended: true }
  }
  if (action === 'next') {
    if (body?.call_id) {
      if (!UUID.test(body.call_id) || !OUTCOMES.includes(body.outcome)) throw new Refusal('call_id and outcome required', 400, 'bad_request')
      const r = await store.rpc('dialer_call_outcome', { p_agent: me, p_call: body.call_id, p_outcome: body.outcome })
      if (!r?.ok) throw new Refusal('Not your call.', 403, 'not_yours')
      if (r.call_sid) await hangUp(twilio, [r.call_sid])   // the lead still on the line: the next call can't share it
    }
    if (s.status !== 'live') return { ok: true, next: { dialing: false, reason: s.status } }
    return { ok: true, next: await fillLines(store, twilio, env, sid) }
  }
  throw new Refusal('Unknown action', 400, 'bad_request')
}
