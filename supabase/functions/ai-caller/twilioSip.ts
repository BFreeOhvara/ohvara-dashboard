// P1122 — run the AI caller on Ohvara's Twilio number(s) over a Twilio Elastic SIP trunk, so the number's Twilio
// caller-ID registrations (SHAKEN/STIR, Voice Integrity, CNAM, Branded Calling) cover AI calls.
// Retell docs (read Dec 3 2026): docs.retellai.com/deploy/twilio + /api-references/import-phone-number.
//   Twilio trunk: termination domain (outbound), Retell's SBC 18.98.16.120/30 on an IP access-control list (no SIP
//   password to store), origination sip:sip.retellai.com (inbound, only for numbers attached to the trunk).
//   Retell: import the number with the trunk's localized termination URI; it then dials like a Retell number.
// Outbound needs only the trunk + the import. Attaching a number to the trunk moves its INBOUND voice to Retell, so
// that is a separate action (sip_attach), run only on Brayden's yes.
// Cron-secret actions (index.ts retellAction); CC runs them through fulfillment_cron_post.
import type { Fetch } from './providers.ts'

export const SIP = {
  domain: 'kinward-ai-calls.pstn.twilio.com',
  // Localized termination URI (Retell: use the edge nearest the region; Texas → Ashburn).
  termination: 'kinward-ai-calls.pstn.ashburn.twilio.com',
  name: 'Kinward AI caller (Retell)',
  retellCidr: { ip: '18.98.16.120', prefix: 30 },
  origination: 'sip:sip.retellai.com',
}

type Creds = { sid: string; token: string; label: string }
// Ohvara has two credential sets in secrets (TWILIO_* and CALLER_ID_TWILIO_*); use whichever account owns the number.
export function credSets(env: (k: string) => string): Creds[] {
  const out: Creds[] = []
  if (env('TWILIO_ACCOUNT_SID') && env('TWILIO_AUTH_TOKEN')) out.push({ sid: env('TWILIO_ACCOUNT_SID'), token: env('TWILIO_AUTH_TOKEN'), label: 'TWILIO' })
  if (env('CALLER_ID_TWILIO_ACCOUNT_SID') && env('CALLER_ID_TWILIO_AUTH_TOKEN') && env('CALLER_ID_TWILIO_ACCOUNT_SID') !== env('TWILIO_ACCOUNT_SID'))
    out.push({ sid: env('CALLER_ID_TWILIO_ACCOUNT_SID'), token: env('CALLER_ID_TWILIO_AUTH_TOKEN'), label: 'CALLER_ID_TWILIO' })
  return out
}

async function tw(f: Fetch, c: Creds, method: string, url: string, form?: Record<string, string>) {
  const res = await f(url, { method, headers: { Authorization: `Basic ${btoa(`${c.sid}:${c.token}`)}`, ...(form ? { 'Content-Type': 'application/x-www-form-urlencoded' } : {}) },
    body: form ? new URLSearchParams(form).toString() : undefined })
  const text = await res.text()
  if (!res.ok) throw Object.assign(new Error(`twilio ${method} ${url.replace(/AC[0-9a-f]{32}/, 'AC…')} ${res.status}: ${text.slice(0, 300)}`), { status: 502 })
  return text ? JSON.parse(text) : {}
}
const API = (c: Creds) => `https://api.twilio.com/2010-04-01/Accounts/${c.sid}`
const TRUNK = 'https://trunking.twilio.com/v1/Trunks'

async function findNumber(f: Fetch, sets: Creds[], phone: string) {
  for (const c of sets) {
    const r = await tw(f, c, 'GET', `${API(c)}/IncomingPhoneNumbers.json?PhoneNumber=${encodeURIComponent(phone)}`).catch(() => null)
    const n = r?.incoming_phone_numbers?.[0]
    if (n) return { c, n }
  }
  return null
}

// Read-only: which account owns the number, where its voice and SMS go today, and the trunk if it exists.
export async function sipStatus(f: Fetch, sets: Creds[], phone: string) {
  const hit = await findNumber(f, sets, phone)
  if (!hit) return { found: false, accounts_checked: sets.map(s => s.label) }
  const { c, n } = hit
  const trunks = (await tw(f, c, 'GET', `${TRUNK}?PageSize=50`)).trunks ?? []
  const t = trunks.find((x: Record<string, unknown>) => x.domain_name === SIP.domain) ?? null
  let detail = null
  if (t) {
    const [acl, orig, nums] = await Promise.all([
      tw(f, c, 'GET', `${TRUNK}/${t.sid}/IpAccessControlLists`), tw(f, c, 'GET', `${TRUNK}/${t.sid}/OriginationUrls`), tw(f, c, 'GET', `${TRUNK}/${t.sid}/PhoneNumbers`)])
    detail = { sid: t.sid, transfer_mode: t.transfer_mode, acl: (acl.ip_access_control_lists ?? []).map((a: Record<string, unknown>) => a.friendly_name),
      origination: (orig.origination_urls ?? []).map((o: Record<string, unknown>) => o.sip_url), numbers: (nums.phone_numbers ?? []).map((p: Record<string, unknown>) => p.phone_number) }
  }
  return { found: true, account: c.label, number: { sid: n.sid, phone: n.phone_number, voice_url: n.voice_url || null, voice_app: n.voice_application_sid || null,
    trunk_sid: n.trunk_sid || null, sms_url: n.sms_url || null, sms_app: n.sms_application_sid || null, caps: n.capabilities }, trunks: trunks.map((x: Record<string, unknown>) => x.domain_name), trunk: detail }
}

// Creates (or finds) the trunk with Retell's IP on its ACL and the origination URL. Does NOT attach any number.
export async function sipSetup(f: Fetch, sets: Creds[], phone: string) {
  const hit = await findNumber(f, sets, phone)
  if (!hit) throw Object.assign(new Error(`${phone} not in any Twilio account`), { status: 400 })
  const { c } = hit
  const trunks = (await tw(f, c, 'GET', `${TRUNK}?PageSize=50`)).trunks ?? []
  let t = trunks.find((x: Record<string, unknown>) => x.domain_name === SIP.domain)
  // enable-all: SIP REFER / PSTN transfer allowed (Retell's cold transfer needs it; our warm transfer dials a new leg).
  if (!t) t = await tw(f, c, 'POST', TRUNK, { FriendlyName: SIP.name, DomainName: SIP.domain, TransferMode: 'enable-all' })
  const acls = (await tw(f, c, 'GET', `${API(c)}/SIP/IpAccessControlLists.json`)).ip_access_control_lists ?? []
  let acl = acls.find((a: Record<string, unknown>) => a.friendly_name === 'Retell SBC')
  if (!acl) acl = await tw(f, c, 'POST', `${API(c)}/SIP/IpAccessControlLists.json`, { FriendlyName: 'Retell SBC' })
  const ips = (await tw(f, c, 'GET', `${API(c)}/SIP/IpAccessControlLists/${acl.sid}/IpAddresses.json`)).ip_addresses ?? []
  if (!ips.some((i: Record<string, unknown>) => i.ip_address === SIP.retellCidr.ip))
    await tw(f, c, 'POST', `${API(c)}/SIP/IpAccessControlLists/${acl.sid}/IpAddresses.json`, { FriendlyName: 'Retell SBC signaling', IpAddress: SIP.retellCidr.ip, CidrPrefixLength: String(SIP.retellCidr.prefix) })
  const onTrunk = (await tw(f, c, 'GET', `${TRUNK}/${t.sid}/IpAccessControlLists`)).ip_access_control_lists ?? []
  if (!onTrunk.some((a: Record<string, unknown>) => a.sid === acl.sid)) await tw(f, c, 'POST', `${TRUNK}/${t.sid}/IpAccessControlLists`, { IpAccessControlListSid: acl.sid })
  const orig = (await tw(f, c, 'GET', `${TRUNK}/${t.sid}/OriginationUrls`)).origination_urls ?? []
  if (!orig.some((o: Record<string, unknown>) => o.sip_url === SIP.origination))
    await tw(f, c, 'POST', `${TRUNK}/${t.sid}/OriginationUrls`, { FriendlyName: 'Retell', SipUrl: SIP.origination, Priority: '1', Weight: '1', Enabled: 'true' })
  return sipStatus(f, sets, phone)
}

// Moves the number's inbound voice to the trunk (→ Retell). Only on Brayden's yes.
export async function sipAttach(f: Fetch, sets: Creds[], phone: string) {
  const hit = await findNumber(f, sets, phone)
  if (!hit) throw Object.assign(new Error(`${phone} not in any Twilio account`), { status: 400 })
  const { c, n } = hit
  const t = ((await tw(f, c, 'GET', `${TRUNK}?PageSize=50`)).trunks ?? []).find((x: Record<string, unknown>) => x.domain_name === SIP.domain)
  if (!t) throw Object.assign(new Error('run sip_setup first'), { status: 400 })
  if (n.trunk_sid !== t.sid) await tw(f, c, 'POST', `${TRUNK}/${t.sid}/PhoneNumbers`, { PhoneNumberSid: n.sid })
  return sipStatus(f, sets, phone)
}

// Read-only: the trunk's ACL entries and Twilio's alerts from the last 2 hours (error codes for refused calls).
export async function sipDebug(f: Fetch, sets: Creds[], phone: string) {
  const hit = await findNumber(f, sets, phone)
  if (!hit) throw Object.assign(new Error(`${phone} not in any Twilio account`), { status: 400 })
  const { c } = hit
  const t = ((await tw(f, c, 'GET', `${TRUNK}?PageSize=50`)).trunks ?? []).find((x: Record<string, unknown>) => x.domain_name === SIP.domain)
  const acls = t ? (await tw(f, c, 'GET', `${TRUNK}/${t.sid}/IpAccessControlLists`)).ip_access_control_lists ?? [] : []
  const ips = []
  for (const a of acls) ips.push(...((await tw(f, c, 'GET', `${API(c)}/SIP/IpAccessControlLists/${a.sid}/IpAddresses.json`)).ip_addresses ?? []).map((i: Record<string, unknown>) => `${i.ip_address}/${i.cidr_prefix_length}`))
  const since = new Date(Date.now() - 2 * 3600e3).toISOString()
  const alerts = (await tw(f, c, 'GET', `https://monitor.twilio.com/v1/Alerts?StartDate=${since}&PageSize=20`).catch(e => ({ alerts: [{ error: String(e.message) }] }))).alerts ?? []
  return { trunk: t ? { sid: t.sid, secure: t.secure, cnam: t.cnam_lookup_enabled, transfer: t.transfer_mode, recording: t.recording ?? null } : null, ips,
    alerts: alerts.map((a: Record<string, unknown>) => ({ code: a.error_code, at: a.date_created, level: a.log_level, text: String(a.alert_text ?? '').slice(0, 300) })) }
}

// Twilio voice geo permission for US (error 32205 "No International Permission" on trunk calls). enable = Brayden's yes.
export async function sipGeo(f: Fetch, sets: Creds[], phone: string, enable: boolean) {
  const hit = await findNumber(f, sets, phone)
  if (!hit) throw Object.assign(new Error(`${phone} not in any Twilio account`), { status: 400 })
  const { c } = hit
  const read = async () => { const r = await tw(f, c, 'GET', 'https://voice.twilio.com/v1/DialingPermissions/Countries/US'); return { low_risk: r.low_risk_numbers_enabled, high_risk_special: r.high_risk_special_numbers_enabled, high_risk_tollfraud: r.high_risk_tollfraud_numbers_enabled } }
  const before = await read()
  let update = null
  if (enable && !before.low_risk) update = await tw(f, c, 'POST', 'https://voice.twilio.com/v1/DialingPermissions/BulkCountryUpdates', { UpdateRequest: JSON.stringify([{ iso_code: 'US', low_risk_numbers_enabled: 'true', high_risk_special_numbers_enabled: String(!!before.high_risk_special), high_risk_tollfraud_numbers_enabled: String(!!before.high_risk_tollfraud) }]) })
  return { before, update, after: enable ? await read() : before }
}
