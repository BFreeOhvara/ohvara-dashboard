// fulfillment-call, P916 — an agent's Call through Kinward, and connecting the agent's phone. core.ts is the
// cancellation phone, lines.ts the VA lines; this file is the agent path ({ action: 'agent_*' }).
//   agent_call    tap Call on a lead or client: the agent's connected phone rings first (from their Kinward
//                 number); when they answer and press 1, help-voice dials the client from that same number. The
//                 lead or client is the agent's own, and the pre-dial check runs (consent, do not call, the state's
//                 hours, the attempt cap) before anything rings. No recording (Q51).
//   agent_hangup  end the call (the agent's leg; the client's leg ends with it)
//   verify_phone  "Your phone for Kinward calls": a short voice call that reads a 6-digit code (works while
//                 texting is off). The agent types it in Settings (deedstone_code_confirm, an RPC).
// P1120 (team agents, Team Leader):
//   team_call       a team agent's Call: the pre-dial check, then the client waits 60 s for the agent's dial
//                   (team_call_intent). Returns the agent's own Kinward number; the app opens the phone dialer on it
//                   and help-voice connects the client from that number in a conference (team.ts). Last tap wins.
//   team_coach      the Team Leader, already in the call's conference from the browser (fulfillment-voice
//                   team_call_id): Listen (muted), Whisper (only the agent hears) or Join (both hear).
//   team_voicemail  play a voicemail left on the agent's own number (the recording, fetched with our Twilio key).
// Nothing rings while recovery_config.voice_live is off.

import { toE164, type Twilio } from './core.ts'

export const AGENT_ACTIONS = ['agent_call', 'agent_hangup', 'verify_phone', 'team_call', 'team_coach', 'team_voicemail'] as const
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

export type Begin = {
  ok: boolean; reason?: string | null; next_at?: string | null
  call_id?: string; from?: string; agent_phone?: string; client_phone?: string; name?: string | null
}
export type AgentCallRow = { id: string; agent_id: string; agent_call_sid: string | null; status: string }

export interface AgentStore {
  role(userId: string): Promise<string | null>
  voiceLive(): Promise<boolean>
  callBegin(agentId: string, leadId: string | null, policyId: string | null): Promise<Begin>   // deedstone_call_begin
  agentCall(id: string): Promise<AgentCallRow | null>
  saveAgentCall(id: string, patch: Record<string, unknown>): Promise<void>
  codeBegin(agentId: string, phone: string): Promise<string>   // deedstone_code_begin (raises bad_phone / too_many)
  numberFor(agentId: string): Promise<string | null>           // deedstone_from with no log
  // P1120
  teamIntent(agentId: string, leadId: string | null, policyId: string | null): Promise<Begin & { dial?: string; conference?: string }>
  coachCheck(userId: string, callId: string): Promise<{ ok: boolean; reason?: string; conference?: string; agent_call_sid?: string | null }>
  voicemail(callId: string): Promise<{ agent_id: string; voicemail_sid: string | null } | null>
}
// helpUrl: help-voice (it answers the agent's leg and dials the client). from: the old single number (fallback for
// the code call when the pool is empty).
export type AgentEnv = { from: string | null; helpUrl: string; configured: boolean; fetchRecording?: (sid: string) => Promise<string | null> }

export class Refused extends Error {
  status: number
  code?: string
  extra?: Record<string, unknown>
  constructor(message: string, status: number, code?: string, extra?: Record<string, unknown>) {
    super(message); this.status = status; this.code = code; this.extra = extra
  }
}
const refuse = (message: string, status: number, code?: string, extra?: Record<string, unknown>): never => {
  throw new Refused(message, status, code, extra)
}

// Why a Call can't go now, in the agent's words.
export const AGENT_WORDS: Record<string, string> = {
  not_agent: 'Only agents can call through Kinward.',
  not_team: 'Team calling is for team agents.',
  routing_off: 'Team calling is off right now. Call from your own phone.',
  no_team_number: 'Your Kinward number isn\'t ready yet.',
  demo: 'This is a sample account: no real calls are placed.',
  not_yours: 'This lead or client isn\'t yours.',
  no_task: 'Pick a lead or client to call.',
  no_phone: 'No valid phone number on file for them.',
  no_agent_phone: 'Connect your phone in Settings first.',
  no_number: 'Kinward calling isn\'t set up yet.',
  busy: 'You\'re already on a Kinward call.',
  opted_out: 'They opted out. No calls or texts.',
  dnc: 'They asked not to be called.',
  national_dnc: 'On the national Do Not Call list with no written consent.',
  no_consent: 'No consent to call on file.',
  unknown_state: 'Their state isn\'t on file, so their legal hours are unknown.',
  outside_hours: 'Outside legal calling hours where they are.',
  attempt_cap: 'Called the most times their state allows in 24 hours.',
}

// The code read slowly, twice.
export function codeTwiml(code: string) {
  const said = code.split('').join(', ')
  return `<Response><Pause length="1"/><Say>Your Kinward code is ${said}.</Say><Pause length="1"/>` +
    `<Say>Again, your code is ${said}.</Say></Response>`
}

const bridgeUrl = (env: AgentEnv, event: string, id: string) => `${env.helpUrl}?${new URLSearchParams({ event, dc: id })}`

export async function actAgent(store: AgentStore, twilio: Twilio, env: AgentEnv, userId: string, body: any) {
  const role = await store.role(userId)
  const action = body?.action
  // P1285: an admin runs our own team too: Listen, Whisper and Join on its calls (team_coach_check says which), and nothing else here.
  if (role !== 'agent' && !(role === 'admin' && action === 'team_coach')) refuse('Only agents can call through Kinward.', 403, 'not_agent')
  if (!AGENT_ACTIONS.includes(action)) refuse('Unknown action', 400)
  if (action === 'team_voicemail') return teamVoicemail(store, env, userId, body)
  if (!(await store.voiceLive())) refuse('Calling through Kinward isn\'t on yet.', 409, 'voice_off')
  if (!env.configured) refuse('Calling isn\'t set up yet.', 503, 'not_configured')

  if (action === 'team_call') {
    const leadId = UUID.test(body.lead_id ?? '') ? body.lead_id : null
    const policyId = UUID.test(body.policy_id ?? '') ? body.policy_id : null
    if (!leadId && !policyId) refuse('Pick a lead or client to call.', 400, 'no_task')
    const b = await store.teamIntent(userId, leadId, policyId)
    if (!b.ok) {
      const why = b.reason || 'refused'
      refuse(AGENT_WORDS[why] ? `Can't call now: ${AGENT_WORDS[why]}` : 'Can\'t call now.', 409, why, { next_at: b.next_at ?? null })
    }
    return { ok: true, call_id: b.call_id, dial: b.dial, name: b.name ?? null, wait_secs: TEAM_DIAL_SECS }
  }

  if (action === 'team_coach') return teamCoach(store, twilio, userId, body)

  if (action === 'verify_phone') {
    const phone = toE164(body.phone)
    if (!phone) refuse('Enter a 10-digit US phone number.', 400, 'bad_phone')
    let code = ''
    try { code = await store.codeBegin(userId, phone!) } catch (e) {
      const m = (e as Error).message || ''
      if (m.includes('too_many')) refuse('Too many code calls. Try again in an hour.', 429, 'too_many')
      if (m.includes('bad_phone')) refuse('Enter a 10-digit US phone number.', 400, 'bad_phone')
      refuse('Couldn\'t start the code call.', 409, 'code')
    }
    const from = (await store.numberFor(userId)) || env.from
    if (!from) refuse('Kinward calling isn\'t set up yet.', 503, 'no_number')
    const res = await twilio('POST', '/Calls.json', { To: phone!, From: from!, Twiml: codeTwiml(code), Timeout: '30' })
    if (res.status >= 400) refuse('The code call didn\'t go through. Check the number and try again.', 502, 'twilio')
    return { ok: true, calling: phone }
  }

  if (action === 'agent_hangup') {
    if (!UUID.test(body.call_id ?? '')) refuse('call_id required', 400)
    const c = await store.agentCall(body.call_id)
    if (!c || c.agent_id !== userId) refuse('Call not found', 404)
    if (c!.status === 'ended') return { ok: true }
    if (c!.agent_call_sid) await twilio('POST', `/Calls/${c!.agent_call_sid}.json`, { Status: 'completed' }).catch(() => null)
    await store.saveAgentCall(c!.id, { status: 'ended', end_reason: 'agent_hung_up', ended_at: new Date().toISOString() })
    return { ok: true }
  }

  // agent_call
  const leadId = UUID.test(body.lead_id ?? '') ? body.lead_id : null
  const policyId = UUID.test(body.policy_id ?? '') ? body.policy_id : null
  if (!leadId && !policyId) refuse('Pick a lead or client to call.', 400, 'no_task')
  const b = await store.callBegin(userId, leadId, policyId)
  if (!b.ok) {
    const why = b.reason || 'refused'
    refuse(AGENT_WORDS[why] ? `Can't call now: ${AGENT_WORDS[why]}` : 'Can\'t call now.', 409, why, { next_at: b.next_at ?? null })
  }
  await ringAgent(store, twilio, env, b)
  return { ok: true, call_id: b.call_id!, name: b.name ?? null }
}

// Rings the agent's own phone for a call that just began; help-voice takes over when they answer (ds_bridge). extra: P1279's time limit.
export async function ringAgent(store: AgentStore, twilio: Twilio, env: AgentEnv, b: Begin, extra: Record<string, string> = {}) {
  const id = b.call_id!
  const res = await twilio('POST', '/Calls.json', {
    To: b.agent_phone!, From: b.from!, Url: bridgeUrl(env, 'ds_bridge', id), Method: 'POST', Timeout: '25',
    StatusCallback: bridgeUrl(env, 'ds_agent_leg', id), StatusCallbackMethod: 'POST',
    StatusCallbackEvent: ['answered', 'completed'], ...extra,
  }).catch(e => ({ status: 599, data: { message: (e as Error).message } }))
  if (res.status >= 400 || !res.data?.sid) {
    await store.saveAgentCall(id, { status: 'ended', end_reason: 'ring_failed', ended_at: new Date().toISOString() })
    refuse('Your phone couldn\'t be rung. Try again.', 502, 'twilio')
  }
  await store.saveAgentCall(id, { agent_call_sid: res.data.sid })
}

// ── P1120: team calls ────────────────────────────────────────────────────────────────────────────────────────────
export const TEAM_DIAL_SECS = 60
const MODES = ['listen', 'whisper', 'join'] as const

async function conferenceSid(twilio: Twilio, name: string) {
  const q = new URLSearchParams({ FriendlyName: name, Status: 'in-progress' })
  const res = await twilio('GET', `/Conferences.json?${q}`)
  return res.status < 400 ? (res.data?.conferences?.[0]?.sid ?? null) : null
}

// The leader's browser leg is already in the conference (joined muted by fulfillment-voice); this switches the mode.
export async function teamCoach(store: AgentStore, twilio: Twilio, userId: string, body: any) {
  if (!UUID.test(body?.call_id ?? '')) refuse('call_id required', 400)
  const mode = body?.mode
  if (!MODES.includes(mode)) refuse('mode must be listen, whisper or join', 400)
  const me = String(body?.call_sid ?? '')
  if (!/^CA[0-9a-zA-Z]{1,64}$/.test(me)) refuse('call_sid required', 400)
  const c = await store.coachCheck(userId, body.call_id)
  if (!c.ok) refuse(c.reason === 'ended' ? 'This call has ended.' : 'Not one of your team\'s calls.', c.reason === 'ended' ? 409 : 403, c.reason)
  if (mode === 'whisper' && !c.agent_call_sid) refuse('The agent isn\'t on the line yet.', 409, 'no_agent')
  const conf = await conferenceSid(twilio, c.conference!)
  if (!conf) refuse('The call isn\'t connected yet.', 409, 'no_conference')
  const res = await twilio('POST', `/Conferences/${conf}/Participants/${me}.json`, mode === 'listen'
    ? { Muted: 'true', Coaching: 'false' }
    : mode === 'whisper'
      ? { Muted: 'false', Coaching: 'true', CallSidToCoach: c.agent_call_sid! }
      : { Muted: 'false', Coaching: 'false' })
  if (res.status >= 400) refuse('Couldn\'t switch. Try again.', 502, 'twilio')
  await store.saveAgentCall(body.call_id, { coach_id: userId, coach_call_sid: me, coach_mode: mode })
  return { ok: true, mode }
}

// A voicemail on the agent's own number, as an audio data URL (the recording needs our Twilio key to fetch).
async function teamVoicemail(store: AgentStore, env: AgentEnv, userId: string, body: any) {
  if (!UUID.test(body?.call_id ?? '')) refuse('call_id required', 400)
  const v = await store.voicemail(body.call_id)
  if (!v || v.agent_id !== userId || !v.voicemail_sid) refuse('Voicemail not found', 404)
  if (!env.fetchRecording) refuse('Calling isn\'t set up yet.', 503, 'not_configured')
  const audio = await env.fetchRecording!(v!.voicemail_sid!)
  if (!audio) refuse('Couldn\'t load the voicemail. Try again.', 502, 'twilio')
  return { ok: true, audio: `data:audio/mpeg;base64,${audio}` }
}
