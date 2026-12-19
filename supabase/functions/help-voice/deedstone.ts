// help-voice, P916 — Kinward's TwiML. Two jobs, both on Twilio webhooks this function already signs-checks:
//
// 1. An agent's Call (fulfillment-call agent_call rang the agent's verified cell from their number). P1190: this is
//    every Call button now, and the lead joins a conference (call-<id>) so a Team Leader's Listen in works:
//    ds_bridge      the agent answered: "Ohvara call. Press 1 to call {name}." (a voicemail can't press 1, so the
//                   lead is never dialed into an agent's voicemail)
//    ds_bridge_go   pressed 1: the pre-dial check once more (deedstone_call_connect), then the lead is dialed from the
//                   agent's number (REST, ds_client when they answer) while the agent waits in the conference hearing
//                   ringback. No recording (Q51).
//    ds_client      the lead answered: the team-monitoring notice (team agents only), then the conference
//    ds_client_leg  the lead's leg status: answered → live; no answer / busy / failed → No answer, automatically
//                   (deedstone_call_finish runs the lead's No answer flow) and the agent hears "They didn't answer"
//    ds_conf_done   the agent's side of the conference ended (the lead hung up): the row closes
//    ds_agent_leg   the agent's leg status (no answer, busy, failed, hung up → the row closes; a lead still ringing
//                   is cancelled, and nothing is marked)
//    ds_bridge_done the old plain <Dial> ended (calls placed before P1190)
//    Every ending goes through deedstone_call_finish (migration 354), which closes the row once.
//
// 2. Calls in: someone rang any Kinward number. deedstone_inbound_start looks them up by their phone number (a
//    client's policy, else a lead). Their agent, inside the agent's working hours with a connected phone → the
//    agent's phone rings ~20 s with a whisper ("press 1 to take it"). Not taken, unknown caller, or the agent can't
//    → the VA desk (P882: the next free VA, after hours the greeting and a booked callback, nobody in 2 minutes →
//    a callback).
//    ds_screen      the whisper on the agent's phone
//    ds_take        the agent pressed (or didn't press) 1
//    ds_after_agent the <Dial> to the agent ended: taken → done; else → the VA desk

import { xmlEsc, type Twilio } from '../_shared/twilio.ts'

export type BridgeRow = {
  id: string; status: string; client_name: string | null; ended_at?: string | null
  conference?: string | null; agent_call_sid?: string | null; client_call_sid?: string | null
}
export type Connect = { ok: boolean; reason?: string | null; from?: string; client_phone?: string; name?: string | null; conference?: string; notice?: string | null }
export interface BridgeStore {
  bridgeCall(id: string): Promise<BridgeRow | null>
  bridgeConnect(id: string): Promise<Connect>
  bridgeSave(id: string, patch: Record<string, unknown>, whenOpen?: boolean): Promise<void>
  // P1190: deedstone_call_finish — closes the row once, and marks No answer when the lead didn't pick up.
  bridgeFinish(id: string, reason: string): Promise<Record<string, unknown>>
}
export interface DeedstoneInbound {
  inboundStart(callSid: string, caller: string, to: string): Promise<{ agent: boolean; phone: string | null; name: string | null }>
  inboundName(callSid: string): Promise<string | null>
  inboundTook(callSid: string): Promise<void>
  inboundDone(callSid: string): Promise<boolean>
}

export const AGENT_RING_SECS = 20
export const LEAD_RING_SECS = 30
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const FINAL = ['completed', 'busy', 'no-answer', 'failed', 'canceled']
const NOT_ANSWERED = ['busy', 'no-answer', 'failed']

export const twiml = (inner = '') =>
  new Response(`<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`, { headers: { 'Content-Type': 'text/xml' } })

const url = (base: string, q: Record<string, string>) => `${base}?${new URLSearchParams(q)}`
const nowIso = () => new Date().toISOString()
const first = (name: string | null | undefined) => (name || '').trim().split(/\s+/)[0] || 'your client'
const full = (name: string | null | undefined) => (name || '').trim() || 'your client'

// Why the agent hears the call didn't go, said on their phone.
const SAY_WHY: Record<string, string> = {
  outside_hours: 'It is outside legal calling hours where they are.',
  attempt_cap: 'They have been called the most times allowed today.',
  opted_out: 'They opted out of calls.',
  dnc: 'They asked not to be called.',
}
export const NO_ANSWER_SAY = 'They didn\'t answer. We marked it no answer. Goodbye.'

// One side of the call's conference. The agent waits (ringback, nothing starts) until the lead joins; either side
// leaving ends it. A Team Leader joins with startConferenceOnEnter false, endConferenceOnExit false (fulfillment-voice).
export function bridgeConference(publicUrl: string, name: string, o: { start: boolean; action?: string }) {
  const wait = o.start ? '' : ` waitUrl="${xmlEsc(url(publicUrl, { event: 'tm_ring' }))}" waitMethod="POST"`
  const action = o.action ? ` action="${xmlEsc(o.action)}" method="POST"` : ''
  return `<Dial${action}><Conference beep="false" startConferenceOnEnter="${o.start}" endConferenceOnExit="true"${wait}>` +
    `${xmlEsc(name)}</Conference></Dial>`
}

// A leg still ringing is cancelled; one already talking is hung up.
async function endLeg(twilio: Twilio | null, sid: string | null | undefined) {
  if (!twilio || !sid) return
  const r = await twilio('POST', `/Calls/${sid}.json`, { Status: 'canceled' }).catch(() => null)
  if (!r || r.status >= 400) await twilio('POST', `/Calls/${sid}.json`, { Status: 'completed' }).catch(() => null)
}

// ── 1. The agent's Call ──────────────────────────────────────────────────────────────────────────────────────────
export async function bridgeEvent(event: string, q: URLSearchParams, form: Record<string, string>, store: BridgeStore, publicUrl: string,
  twilio: Twilio | null = null) {
  const id = q.get('dc') || ''
  if (!UUID.test(id)) return twiml('<Hangup/>')

  if (event === 'ds_bridge') {
    const c = await store.bridgeCall(id)
    if (!c || c.status === 'ended') return twiml('<Hangup/>')
    await store.bridgeSave(id, { status: 'agent_on', agent_on_at: nowIso() }, true)
    return twiml(`<Gather numDigits="1" timeout="8" action="${xmlEsc(url(publicUrl, { event: 'ds_bridge_go', dc: id }))}" method="POST">` +
      `<Say>Ohvara call. Press 1 to call ${xmlEsc(full(c.client_name))}.</Say></Gather>` +
      `<Say>No key pressed. The call is cancelled.</Say><Hangup/>`)
  }

  if (event === 'ds_bridge_go') {
    if (form.Digits !== '1') {
      await store.bridgeFinish(id, 'agent_cancelled')
      return twiml('<Say>Cancelled.</Say><Hangup/>')
    }
    const r = await store.bridgeConnect(id)
    if (!r.ok) {
      return twiml(`<Say>${xmlEsc(SAY_WHY[r.reason || ''] || 'This call can not go right now.')} Goodbye.</Say><Hangup/>`)
    }
    if (!twilio || !r.conference) {
      await store.bridgeFinish(id, 'client_dial_failed')
      return twiml('<Say>We could not dial them. Try again.</Say><Hangup/>')
    }
    const res = await twilio('POST', '/Calls.json', {
      // Team agents' calls: the lead hears the monitoring notice first (it rides on the URL, which Twilio signs).
      To: r.client_phone!, From: r.from!, Url: url(publicUrl, { event: 'ds_client', dc: id, ...(r.notice ? { nt: r.notice.slice(0, 300) } : {}) }), Method: 'POST',
      Timeout: String(LEAD_RING_SECS),
      StatusCallback: url(publicUrl, { event: 'ds_client_leg', dc: id }), StatusCallbackMethod: 'POST',
      StatusCallbackEvent: ['answered', 'completed'],
    }).catch(e => ({ status: 599, data: { message: (e as Error).message } }))
    if (res.status >= 400 || !res.data?.sid) {
      await store.bridgeFinish(id, 'client_dial_failed')
      return twiml('<Say>We could not dial them. Try again.</Say><Hangup/>')
    }
    await store.bridgeSave(id, { client_call_sid: res.data.sid, agent_call_sid: form.CallSid || undefined }, true)
    return twiml(`<Say>Calling ${xmlEsc(first(r.name))}.</Say>` +
      bridgeConference(publicUrl, r.conference, { start: false, action: url(publicUrl, { event: 'ds_conf_done', dc: id }) }))
  }

  if (event === 'ds_client') {
    const c = await store.bridgeCall(id)
    if (!c || c.status === 'ended' || !c.conference) return twiml('<Hangup/>')
    await store.bridgeSave(id, { status: 'live', connected_at: nowIso(), client_call_sid: form.CallSid || null }, true)
    const notice = (q.get('nt') || '').trim()
    return twiml((notice ? `<Say>${xmlEsc(notice)}</Say>` : '') + bridgeConference(publicUrl, c.conference, { start: true }))
  }

  if (event === 'ds_client_leg') {
    const s = form.CallStatus || ''
    if (s === 'in-progress' || s === 'answered') {
      await store.bridgeSave(id, { status: 'live', connected_at: nowIso(), client_call_sid: form.CallSid || null }, true)
      return twiml()
    }
    if (!FINAL.includes(s)) return twiml()
    if (NOT_ANSWERED.includes(s)) {
      const c = await store.bridgeCall(id)
      const r = await store.bridgeFinish(id, `client_${s.replace('-', '_')}`)
      // The agent is still waiting in the conference: tell them, then hang up their side.
      if (r?.outcome === 'no_answer' && c?.agent_call_sid && twilio) {
        await twilio('POST', `/Calls/${c.agent_call_sid}.json`, { Twiml: `<Response><Say>${NO_ANSWER_SAY}</Say><Hangup/></Response>` })
          .catch(() => null)
      }
      return twiml()
    }
    // completed (they talked, then hung up) or canceled (the agent hung up while it rang): nothing more to mark here.
    await store.bridgeFinish(id, s === 'canceled' ? 'agent_hung_up' : 'done')
    return twiml()
  }

  if (event === 'ds_conf_done') {
    const c = await store.bridgeCall(id)
    if (c && c.status === 'calling_client') await endLeg(twilio, c.client_call_sid)
    await store.bridgeFinish(id, 'done')
    return twiml('<Hangup/>')
  }

  if (event === 'ds_bridge_done') {
    const s = form.DialCallStatus || ''
    const reason = s === 'completed' ? 'done' : s === 'no-answer' ? 'client_no_answer' : s === 'busy' ? 'client_busy' : s === 'failed' ? 'client_failed' : 'done'
    await store.bridgeFinish(id, reason)
    if (s === 'no-answer' || s === 'busy' || s === 'failed') return twiml(`<Say>${NO_ANSWER_SAY}</Say><Hangup/>`)
    return twiml('<Hangup/>')
  }

  if (event === 'ds_agent_leg') {
    const s = form.CallStatus || ''
    if (s === 'in-progress' && form.CallSid) await store.bridgeSave(id, { agent_call_sid: form.CallSid }, true)
    if (FINAL.includes(s)) {
      const c = await store.bridgeCall(id)
      // The agent hung up while the lead was still ringing: stop the lead's phone. Nothing is marked.
      if (c && c.status === 'calling_client') await endLeg(twilio, c.client_call_sid)
      await store.bridgeFinish(id, s === 'completed' ? 'done' : `agent_${s.replace('-', '_')}`)
    }
    return twiml()
  }
  return twiml()
}

// ── 2. Calls in ──────────────────────────────────────────────────────────────────────────────────────────────────
// The agent first. null = go to the VA desk now.
export async function inboundToAgent(ds: DeedstoneInbound, publicUrl: string, form: Record<string, string>, caller: string) {
  const callSid = form.CallSid || ''
  const r = await ds.inboundStart(callSid, caller, form.To || '')
  if (!r.agent || !r.phone) return null
  return twiml(`<Dial timeout="${AGENT_RING_SECS}" callerId="${xmlEsc(form.To || '')}" action="${xmlEsc(url(publicUrl, { event: 'ds_after_agent', call: callSid }))}" method="POST">` +
    `<Number url="${xmlEsc(url(publicUrl, { event: 'ds_screen', call: callSid }))}" method="POST">${xmlEsc(r.phone)}</Number></Dial>`)
}

export async function screen(ds: DeedstoneInbound, publicUrl: string, callSid: string) {
  const raw = await ds.inboundName(callSid).catch(() => null)
  const name = raw ? first(raw) : ''
  return twiml(`<Gather numDigits="1" timeout="6" action="${xmlEsc(url(publicUrl, { event: 'ds_take', call: callSid }))}" method="POST">` +
    `<Say>Kinward call from ${xmlEsc(name || 'a client')}. Press 1 to take it.</Say></Gather><Hangup/>`)
}

export async function take(ds: DeedstoneInbound, callSid: string, form: Record<string, string>) {
  if (form.Digits !== '1') return twiml('<Hangup/>')
  await ds.inboundTook(callSid)
  return twiml()   // the whisper ends: the agent and the caller are connected
}
