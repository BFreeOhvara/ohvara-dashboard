// help-voice, P1120 — team calls on a team agent's own Kinward number. Every team call is a Twilio conference named
// team-<deedstone_calls id>, so the Team Leader can drop in (fulfillment-voice team_call_id: Listen / Whisper / Join).
// Every team call plays the monitoring notice to the client (agent_team_settings.monitor_notice; Brayden, Dec 3: every
// call). No recording of calls (Q51); only a voicemail a caller chooses to leave is recorded.
//
// 1. Call-through (the agent's Call): fulfillment-call team_call parked the client for 60 s and the agent's phone app
//    dialed their own number. A call in from the agent's confirmed cell = their dial:
//      the waiting client is dialed from the agent's number (tm_client plays the notice, then joins the conference);
//      the agent waits in the conference hearing ringback (tm_ring). No client waiting → a short "tap Call first".
//    tm_client_leg   the client's leg ended unanswered → the agent hears "They didn't answer" and the row closes
//    tm_done         the agent's leg left the conference → the row closes
// 2. Calls in from anyone else (a client calling the number back): the caller hears the notice and ringback while
//    the agent's cell rings ~20 s with a whisper ("press 1 to take it"):
//    tm_screen / tm_take   the whisper; pressing 1 joins the agent to the conference
//    tm_agent_leg          the agent's ring ended without taking it → the caller is sent to tm_missed
//    tm_missed             voicemail (Record), or the servicing team for Servicing agents who picked that
//    tm_vm / tm_vm_end     the voicemail is saved and the agent told (push + the portal's Kinward tab)
//    tm_in_done            the caller's conference ended → the row closes

import { xmlEsc, type Twilio } from '../_shared/twilio.ts'

export type TeamRow = {
  id: string; status: string; client_name: string | null; conference: string | null; agent_call_sid: string | null
  inbound_sid: string | null; client_phone: string; from_number: string; agent_phone: string | null; direction: string
}
export interface TeamStore {
  throughTake(from: string, to: string, callSid: string): Promise<Record<string, any>>
  inboundStart(callSid: string, from: string, to: string): Promise<Record<string, any>>
  call(id: string): Promise<TeamRow | null>
  save(id: string, patch: Record<string, unknown>, whenOpen?: boolean): Promise<void>
  voicemailSaved(id: string, recordingSid: string, secs: number): Promise<void>
  notice(): Promise<string>
}
export type TeamEnv = { publicUrl: string; ringbackUrl: string }

export const TEAM_RING_SECS = 20
export const TEAM_EVENTS = ['tm_client', 'tm_client_leg', 'tm_done', 'tm_ring', 'tm_screen', 'tm_take', 'tm_agent_leg', 'tm_missed',
  'tm_vm', 'tm_vm_end', 'tm_in_done']
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FINAL = ['completed', 'busy', 'no-answer', 'failed', 'canceled']
const NOT_ANSWERED = ['busy', 'no-answer', 'failed', 'canceled']
const SAY_WHY: Record<string, string> = {
  outside_hours: 'It is outside legal calling hours where they are.',
  attempt_cap: 'They have been called the most times allowed today.',
  opted_out: 'They opted out of calls.',
  dnc: 'They asked not to be called.',
  gone: 'That call timed out. Tap Call again.',
}

export const twiml = (inner = '') =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, { headers: { 'Content-Type': 'text/xml' } })
const url = (base: string, q: Record<string, string>) => `${base}?${new URLSearchParams(q)}`
const nowIso = () => new Date().toISOString()
const first = (name: string | null | undefined, or = 'your client') => (name || '').trim().split(/\s+/)[0] || or

// The conference, for one side of a team call. The agent's and the client's side end it when they leave; a coach
// never does (fulfillment-voice adds the coach with startConferenceOnEnter false, endConferenceOnExit false).
export function teamConference(env: TeamEnv, name: string, o: { start: boolean; wait?: boolean; action?: string }) {
  const wait = o.wait ? ` waitUrl="${xmlEsc(url(env.publicUrl, { event: 'tm_ring' }))}" waitMethod="POST"` : ''
  const action = o.action ? ` action="${xmlEsc(o.action)}" method="POST"` : ''
  return `<Dial${action}><Conference beep="false" startConferenceOnEnter="${o.start}" endConferenceOnExit="true"${wait}>` +
    `${xmlEsc(name)}</Conference></Dial>`
}

// A call in to any Kinward number. null = not a team number: the usual routing carries on.
export async function teamInbound(store: TeamStore, twilio: Twilio, env: TeamEnv, form: Record<string, string>) {
  const callSid = form.CallSid || '', from = form.From || '', to = form.To || ''
  const t = await store.throughTake(from, to, callSid)
  if (!t?.team_number) return null

  // 1. The agent's own dial.
  if (t.agent) {
    if (!t.pending) return twiml('<Say>Open the lead in Ohvara and tap Call. Then your phone dials and we connect you.</Say><Hangup/>')
    if (!t.ok) return twiml(`<Say>${xmlEsc(SAY_WHY[t.reason] || 'This call can not go right now.')} Goodbye.</Say><Hangup/>`)
    const id = String(t.call_id)
    const res = await twilio('POST', '/Calls.json', {
      To: t.client_phone, From: t.from, Url: url(env.publicUrl, { event: 'tm_client', dc: id }), Method: 'POST', Timeout: '30',
      StatusCallback: url(env.publicUrl, { event: 'tm_client_leg', dc: id }), StatusCallbackMethod: 'POST',
      StatusCallbackEvent: ['answered', 'completed'],
    }).catch(e => ({ status: 599, data: { message: (e as Error).message } }))
    if (res.status >= 400 || !res.data?.sid) {
      await store.save(id, { status: 'ended', end_reason: 'client_dial_failed', ended_at: nowIso() }, true)
      return twiml('<Say>We could not dial them. Try again.</Say><Hangup/>')
    }
    await store.save(id, { client_call_sid: res.data.sid }, true)
    return twiml(teamConference(env, t.conference, { start: false, wait: true, action: url(env.publicUrl, { event: 'tm_done', dc: id }) }))
  }

  // 2. Someone calling the agent's number (P1158: or calling back a bank number; bank_inbound_start picks the agent).
  const s = await store.inboundStart(callSid, from, to)
  const id = String(s.call_id || '')
  // P1158: nobody matched. A neutral greeting with no names; a message only when one agent owns that lead.
  if (s.neutral) return twiml(UUID.test(id) ? neutralVoicemail(env, id) : NEUTRAL_BYE)
  if (!UUID.test(id)) return twiml('<Hangup/>')
  // P1158: the team-monitoring notice is for team agents' calls only (bank_inbound_start says notice: false otherwise).
  const notice = s.notice === false ? '' : `<Say>${xmlEsc(await store.notice())}</Say>`
  if (s.again) return twiml(teamConference(env, s.conference, { start: false, wait: true, action: url(env.publicUrl, { event: 'tm_in_done', dc: id }) }))
  const mt = s.missed_to === 'servicing' ? 'servicing' : 'voicemail'
  const an = first(s.agent_name, 'Your agent')
  if (!s.ring || !s.agent_phone) return twiml(notice + missedTwiml(env, id, mt, an))
  const res = await twilio('POST', '/Calls.json', {
    To: s.agent_phone, From: s.number, Url: url(env.publicUrl, { event: 'tm_screen', dc: id }), Method: 'POST',
    Timeout: String(TEAM_RING_SECS),
    StatusCallback: url(env.publicUrl, { event: 'tm_agent_leg', dc: id, mt, an }), StatusCallbackMethod: 'POST',
    StatusCallbackEvent: ['completed'],
  }).catch(e => ({ status: 599, data: { message: (e as Error).message } }))
  if (res.status >= 400 || !res.data?.sid) return twiml(notice + missedTwiml(env, id, mt, an))
  await store.save(id, { agent_call_sid: res.data.sid }, true)
  return twiml(notice + teamConference(env, s.conference, { start: false, wait: true, action: url(env.publicUrl, { event: 'tm_in_done', dc: id }) }))
}

// P1158: what a caller hears on a bank number when we can't tell which agent they want. No names, ever.
export const NEUTRAL_GREETING = 'Thanks for calling Kinward Protection. Sorry we missed your call.'
const NEUTRAL_BYE = `<Say>${NEUTRAL_GREETING} If we were trying to reach you, we will try you again soon. Goodbye.</Say><Hangup/>`
function neutralVoicemail(env: TeamEnv, id: string) {
  return `<Say>${NEUTRAL_GREETING} Please leave your name and a short message after the tone.</Say>` +
    `<Record maxLength="120" playBeep="true" timeout="5" action="${xmlEsc(url(env.publicUrl, { event: 'tm_vm_end', dc: id }))}" method="POST"` +
    ` recordingStatusCallback="${xmlEsc(url(env.publicUrl, { event: 'tm_vm', dc: id }))}" recordingStatusCallbackMethod="POST"/>` +
    `<Say>Goodbye.</Say><Hangup/>`
}

function missedTwiml(env: TeamEnv, id: string, mt: string, an: string) {
  if (mt === 'servicing') return `<Redirect method="POST">${xmlEsc(url(env.publicUrl, { event: 'tm_missed', dc: id, mt, an }))}</Redirect>`
  return voicemailTwiml(env, id, an)
}
function voicemailTwiml(env: TeamEnv, id: string, an: string) {
  return `<Say>${xmlEsc(an)} can't take your call right now. Please leave a message after the tone.</Say>` +
    `<Record maxLength="120" playBeep="true" timeout="5" action="${xmlEsc(url(env.publicUrl, { event: 'tm_vm_end', dc: id }))}" method="POST"` +
    ` recordingStatusCallback="${xmlEsc(url(env.publicUrl, { event: 'tm_vm', dc: id }))}" recordingStatusCallbackMethod="POST"/>` +
    `<Say>Goodbye.</Say><Hangup/>`
}

// Every tm_* webhook. toDesk: send the caller to the servicing team (help-voice's VA desk routing).
export async function teamEvent(event: string, q: URLSearchParams, form: Record<string, string>, store: TeamStore, twilio: Twilio | null,
  env: TeamEnv, toDesk: () => Promise<Response>) {
  if (event === 'tm_ring') return twiml(`<Play loop="0">${xmlEsc(env.ringbackUrl)}</Play>`)
  const id = q.get('dc') || ''
  if (!UUID.test(id)) return twiml('<Hangup/>')
  const status = form.CallStatus || ''

  if (event === 'tm_client') {
    const c = await store.call(id)
    if (!c || c.status === 'ended' || !c.conference) return twiml('<Hangup/>')
    await store.save(id, { status: 'live', connected_at: nowIso(), client_call_sid: form.CallSid || null }, true)
    return twiml(`<Say>${xmlEsc(await store.notice())}</Say>` + teamConference(env, c.conference, { start: true }))
  }

  if (event === 'tm_client_leg') {
    if (!FINAL.includes(status)) return twiml()
    const c = await store.call(id)
    if (c && NOT_ANSWERED.includes(status)) {
      await store.save(id, { status: 'ended', end_reason: `client_${status.replace('-', '_')}`, ended_at: nowIso() }, true)
      if (c.agent_call_sid && twilio) {
        await twilio('POST', `/Calls/${c.agent_call_sid}.json`, { Twiml: '<Response><Say>They didn\'t answer. Goodbye.</Say><Hangup/></Response>' })
          .catch(() => null)
      }
    } else {
      await store.save(id, { status: 'ended', end_reason: 'done', ended_at: nowIso() }, true)
    }
    return twiml()
  }

  if (event === 'tm_done' || event === 'tm_in_done') {
    await store.save(id, { status: 'ended', end_reason: 'done', ended_at: nowIso() }, true)
    return twiml('<Hangup/>')
  }

  if (event === 'tm_screen') {
    const c = await store.call(id)
    if (!c || c.status !== 'ringing_agent') return twiml('<Hangup/>')
    return twiml(`<Gather numDigits="1" timeout="6" action="${xmlEsc(url(env.publicUrl, { event: 'tm_take', dc: id }))}" method="POST">` +
      `<Say>Kinward call from ${xmlEsc(first(c.client_name, 'a caller'))}. Press 1 to take it.</Say></Gather><Hangup/>`)
  }

  if (event === 'tm_take') {
    if (form.Digits !== '1') return twiml('<Hangup/>')
    const c = await store.call(id)
    if (!c || c.status !== 'ringing_agent' || !c.conference) return twiml('<Say>The caller has hung up.</Say><Hangup/>')
    await store.save(id, { status: 'live', connected_at: nowIso(), agent_on_at: nowIso(), agent_call_sid: form.CallSid || c.agent_call_sid }, true)
    return twiml(teamConference(env, c.conference, { start: true }))
  }

  if (event === 'tm_agent_leg') {
    if (!FINAL.includes(status)) return twiml()
    const c = await store.call(id)
    // Not taken (no answer, busy, or answered without pressing 1): the caller goes to voicemail / the servicing team.
    if (c && c.status === 'ringing_agent' && c.inbound_sid && twilio) {
      await twilio('POST', `/Calls/${c.inbound_sid}.json`, {
        Url: url(env.publicUrl, { event: 'tm_missed', dc: id, mt: q.get('mt') || 'voicemail', an: q.get('an') || 'Your agent' }), Method: 'POST',
      }).catch(() => null)
    }
    return twiml()
  }

  if (event === 'tm_missed') {
    if (FINAL.includes(status)) return twiml('<Hangup/>')
    await store.save(id, { status: 'ended', end_reason: 'missed', ended_at: nowIso() }, true)
    if (q.get('mt') === 'servicing') return toDesk()
    return twiml(voicemailTwiml(env, id, first(q.get('an'), 'Your agent')))
  }

  if (event === 'tm_vm') {
    const sid = form.RecordingSid || ''
    if (/^RE[0-9a-f]{32}$/.test(sid) && (form.RecordingStatus || 'completed') === 'completed') {
      await store.voicemailSaved(id, sid, Number(form.RecordingDuration || 0) || 0)
    }
    return twiml()
  }
  if (event === 'tm_vm_end') return twiml('<Say>Thanks. Goodbye.</Say><Hangup/>')
  return twiml()
}
