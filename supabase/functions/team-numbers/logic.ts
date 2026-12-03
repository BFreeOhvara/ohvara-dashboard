// team-numbers, P1120 — a team agent's own Kinward number: bought from Twilio near their cell's area code, pointed at
// help-voice (calls) and twilio-sms-webhook (texts), and registered automatically on the same Twilio account's
// approved Trust Hub products: the business profile, SHAKEN/STIR, Voice Integrity and CNAM ("KINWARD PROTECT").
// Branded Calling is parked until Twilio approves it (Caller ID note), so it shows "waiting".
//
//   { action: 'status' }                    admin: is Twilio set up, which Trust Hub products were found
//   { action: 'ensure', agent_id? }         buy + register if the agent is on a team and has no number yet.
//                                            Who: the agent for themselves (the portal does it once their cell is
//                                            confirmed), their Team Leader, or an admin. Only admin overrides
//                                            agent_team_settings.auto_numbers = off.
//   { action: 'register', number_id }       admin: run the registration again (after a product gets approved)
//
// Costs (Twilio US, Dec 2026): $1.15 a month per number; calls are per minute (admin Teams page).

export type Twilio = (method: 'GET' | 'POST' | 'DELETE', path: string, params?: Record<string, string | string[]>) => Promise<{ status: number; data: any }>
export type Hub = (method: 'GET' | 'POST', path: string, params?: Record<string, string>) => Promise<{ status: number; data: any }>

export type Trust = { profile?: string | null; shaken?: string | null; voice_integrity?: string | null; cnam?: string | null; branded?: string | null }
export type Agent = { id: string; team: boolean; leader_id: string | null; cell: string | null; state: string | null; number_id: string | null }

export interface Store {
  caller(jwt: string): Promise<{ id: string; role: string | null; active: boolean } | null>
  agent(id: string): Promise<Agent | null>
  settings(): Promise<{ auto_numbers: boolean; trust: Trust }>
  saveTrust(t: Trust): Promise<void>
  saveNumber(agentId: string, phone: string, sid: string): Promise<string>
  number(id: string): Promise<{ id: string; phone: string; twilio_sid: string | null; agent_id: string | null } | null>
  saveRegistration(id: string, reg: Record<string, string>): Promise<void>
}
export type Env = { voiceUrl: string; smsUrl: string; configured: boolean }

export class Refused extends Error {
  status: number
  constructor(m: string, status: number) { super(m); this.status = status }
}
const refuse = (m: string, status: number): never => { throw new Refused(m, status) }
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

// Which approved Trust Hub product is which, from its policy's name.
export function classify(policyName: string): keyof Trust | null {
  const n = policyName.toLowerCase()
  if (n.includes('shaken')) return 'shaken'
  if (n.includes('voice integrity')) return 'voice_integrity'
  if (n.includes('cnam')) return 'cnam'
  if (n.includes('branded')) return 'branded'
  return null
}

export async function discoverTrust(hub: Hub): Promise<Trust> {
  const t: Trust = {}
  const prof = await hub('GET', '/v1/CustomerProfiles?Status=twilio-approved&PageSize=20')
  t.profile = prof.data?.results?.[0]?.sid ?? null
  const prods = await hub('GET', '/v1/TrustProducts?Status=twilio-approved&PageSize=50')
  const names = new Map<string, string>()
  for (const p of prods.data?.results ?? []) {
    const pol = String(p.policy_sid || '')
    if (!names.has(pol)) {
      const r = await hub('GET', `/v1/Policies/${pol}`)
      names.set(pol, String(r.data?.friendly_name || ''))
    }
    const k = classify(names.get(pol) || '')
    if (k && !t[k]) t[k] = p.sid
  }
  return t
}

// Attach the number to every approved product. Each layer: 'done', 'waiting' (no approved product yet) or 'error <code>'.
export async function register(hub: Hub, trust: Trust, phoneSid: string) {
  const reg: Record<string, string> = {}
  const assign = async (path: string) => {
    const r = await hub('POST', path, { ChannelEndpointType: 'phone-number', ChannelEndpointSid: phoneSid })
    // 409 / 21xxx "already assigned" counts as done.
    return r.status < 400 || r.status === 409 ? 'done' : `error ${r.data?.code ?? r.status}`
  }
  reg.profile = trust.profile ? await assign(`/v1/CustomerProfiles/${trust.profile}/ChannelEndpointAssignments`) : 'waiting'
  for (const k of ['shaken', 'voice_integrity', 'cnam', 'branded'] as const) {
    const sid = trust[k]
    reg[k] = sid ? await assign(`/v1/TrustProducts/${sid}/ChannelEndpointAssignments`) : 'waiting'
  }
  return reg
}

const areaOf = (e164: string | null) => (e164 && /^\+1\d{10}$/.test(e164) ? e164.slice(2, 5) : null)

// Find a local voice + SMS number: the cell's area code, else the agent's state, else anywhere in the US.
export async function findNumber(twilio: Twilio, cell: string | null, state: string | null) {
  const tries: Record<string, string>[] = []
  const area = areaOf(cell)
  if (area) tries.push({ AreaCode: area })
  if (state && /^[A-Z]{2}$/.test(state)) tries.push({ InRegion: state })
  tries.push({})
  for (const t of tries) {
    const q = new URLSearchParams({ VoiceEnabled: 'true', SmsEnabled: 'true', ExcludeAllAddressRequired: 'true', PageSize: '1', ...t })
    const r = await twilio('GET', `/AvailablePhoneNumbers/US/Local.json?${q}`)
    const n = r.data?.available_phone_numbers?.[0]?.phone_number
    if (r.status < 400 && n) return n as string
  }
  return null
}

async function trustFor(store: Store, hub: Hub) {
  const s = await store.settings()
  if (s.trust?.profile && (s.trust.shaken || s.trust.voice_integrity || s.trust.cnam)) return s.trust
  const t = await discoverTrust(hub)
  await store.saveTrust(t)
  return t
}

export async function handle(store: Store, twilio: Twilio, hub: Hub, env: Env, jwt: string, body: any) {
  const me = await store.caller(jwt)
  if (!me || !me.active) refuse('Unauthorized', 401)
  const admin = me!.role === 'admin'
  const action = body?.action
  if (!['status', 'ensure', 'register'].includes(action)) refuse('Unknown action', 400)
  if (!env.configured) refuse('Twilio isn\'t set up yet.', 503)

  if (action === 'status') {
    if (!admin) refuse('Admins only', 403)
    const t = await discoverTrust(hub)
    await store.saveTrust(t)
    return { ok: true, trust: t }
  }

  if (action === 'register') {
    if (!admin) refuse('Admins only', 403)
    if (!UUID.test(body.number_id ?? '')) refuse('number_id required', 400)
    const n = await store.number(body.number_id)
    if (!n?.twilio_sid) refuse('That number isn\'t a Twilio team number.', 404)
    const reg = await register(hub, await trustFor(store, hub), n!.twilio_sid!)
    await store.saveRegistration(n!.id, reg)
    return { ok: true, registration: reg }
  }

  // ensure
  const agentId = body.agent_id && UUID.test(body.agent_id) ? body.agent_id : me!.id
  const a = await store.agent(agentId)
  if (!a) refuse('Agent not found', 404)
  if (!(admin || a!.id === me!.id || (a!.leader_id && a!.leader_id === me!.id))) refuse('Not allowed', 403)
  if (!a!.team) refuse('Only team agents get their own number.', 409)
  if (a!.number_id) return { ok: true, existing: true, number_id: a!.number_id }
  const s = await store.settings()
  if (!s.auto_numbers && !admin) refuse('Team numbers are added by admin right now.', 409)
  if (!a!.cell && !admin) refuse('Confirm your phone first.', 409)
  const phone = await findNumber(twilio, a!.cell, a!.state)
  if (!phone) refuse('No number available right now. Try again later.', 502)
  const bought = await twilio('POST', '/IncomingPhoneNumbers.json', {
    PhoneNumber: phone!, FriendlyName: `Kinward team line ${a!.id.slice(0, 8)}`,
    VoiceUrl: env.voiceUrl, VoiceMethod: 'POST', SmsUrl: env.smsUrl, SmsMethod: 'POST',
  })
  if (bought.status >= 400 || !bought.data?.sid) refuse('Couldn\'t get a number. Try again.', 502)
  const numberId = await store.saveNumber(a!.id, bought.data.phone_number || phone!, bought.data.sid)
  let reg: Record<string, string> = {}
  try {
    reg = await register(hub, await trustFor(store, hub), bought.data.sid)
  } catch (e) {
    reg = { error: (e as Error).message.slice(0, 120) }
  }
  await store.saveRegistration(numberId, reg)
  return { ok: true, number_id: numberId, phone: bought.data.phone_number || phone, registration: reg }
}
