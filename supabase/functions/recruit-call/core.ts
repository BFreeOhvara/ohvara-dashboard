// recruit-call rules (P1211). Pure: the database, email and the rate limit come in through Deps.
//
// The applicant's side of the recruitment call, with the private link from their application (team-apply → book):
//   view   → their first name, their call (if any) and the open times (15-minute slots, migration 351)
//   book   → book or move the call; emails a confirmation with an .ics and the reschedule / cancel link
//   cancel → cancel it; emails that it's canceled
//   sweep  → (pg_cron only, x-ohvara-cron) the confirmations that didn't go out, and the 1-hour-before reminders
//            + (P1225) "your call is canceled" to people a Team Leader has already met
//   nudge  → (P1216) they closed the apply dialog on "pick your call time" without booking: one email with their link
//            to pick a time (at most one a day per application; none if they have a call or the application is closed)
// No texts: SMS reminders wait on Brayden's yes (A2P / consent).

export type Call = { id: string; at: string; minutes: number; tz?: string | null; first: string; email: string; token: string; team?: string }
export type Mail = { to: string; subject: string; html: string; text: string; ics?: string }
export type Deps = {
  rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string; hint?: string } | null }>
  send: ((m: Mail) => Promise<boolean>) | null
  overLimit: (bucket: string, key: string | null, max: number, seconds: number) => Promise<boolean>
  isCron: () => Promise<boolean>
  // P1216: the applicant's first name + email for their link (service role read of team_applications).
  app?: (token: string) => Promise<{ first: string; email: string } | null>
  site: string
  log: (m: string) => void
}

// Who may call it from a browser: the sites team-apply allows, and (P1232) the portal and the phone app.
const ALLOWED = [
  /^https:\/\/(www\.)?saintimperialgroup\.com$/,
  /^https:\/\/saint-imperial\.vercel\.app$/,
  /^https:\/\/saint-imperial-[\w-]+-ohvara\.vercel\.app$/,
  /^https:\/\/(www\.)?ohvara\.com$/,
  /^https:\/\/portal\.ohvara\.com$/,
  /^https:\/\/ohvara-dashboard\.vercel\.app$/,
  /^(ohvara|capacitor|https):\/\/localhost$/i,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
]
export const originOk = (o: string) => ALLOWED.some(r => r.test(o))

export const TOKEN_RE = /^[0-9a-f]{64}$/
export const DEFAULT_TZ = 'America/Chicago'

export function zoneOk(tz: unknown): string | null {
  if (typeof tz !== 'string' || !tz || tz.length > 64) return null
  try { new Intl.DateTimeFormat('en-US', { timeZone: tz }); return tz } catch { return null }
}

// 'Friday, December 19 at 2:30 PM CST' on their clock.
export function whenText(at: string, tz?: string | null): string {
  const zone = zoneOk(tz) || DEFAULT_TZ
  const d = new Date(at)
  const day = new Intl.DateTimeFormat('en-US', { timeZone: zone, weekday: 'long', month: 'long', day: 'numeric' }).format(d)
  const time = new Intl.DateTimeFormat('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(d)
  return `${day} at ${time}`
}

export const manageLink = (site: string, token: string) => `${site.replace(/\/+$/, '')}/call?t=${token}`

const icsStamp = (d: Date) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
const icsText = (s: string) => s.replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n')
// One event, UTC times, CRLF lines (RFC 5545). Opens in Apple Calendar, Google, Outlook.
export function ics(c: Pick<Call, 'id' | 'at' | 'minutes' | 'team'>, link: string, now = new Date(), cancel = false): string {
  const start = new Date(c.at), end = new Date(start.getTime() + (c.minutes || 15) * 60000)
  const team = c.team || 'Saint Imperial Group'
  return [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Saint Imperial Group//Recruitment call//EN', `METHOD:${cancel ? 'CANCEL' : 'PUBLISH'}`,
    'BEGIN:VEVENT', `UID:${c.id}@saintimperialgroup.com`, `DTSTAMP:${icsStamp(now)}`, `DTSTART:${icsStamp(start)}`, `DTEND:${icsStamp(end)}`,
    `SUMMARY:${icsText(`Call with ${team}`)}`,
    `DESCRIPTION:${icsText(`A ${c.minutes || 15}-minute call with a Team Leader from ${team}. We'll call the number on your application. To move or cancel: ${link}`)}`,
    `URL:${link}`, `STATUS:${cancel ? 'CANCELLED' : 'CONFIRMED'}`, 'END:VEVENT', 'END:VCALENDAR', '',
  ].join('\r\n')
}

const esc = (s: string) => s.replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch] as string))
function page(title: string, lines: string[], link: string | null, button: string | null) {
  const body = lines.map(l => `<p style="margin:0 0 14px;font:16px/1.55 Georgia,serif;color:#2b2620">${esc(l)}</p>`).join('')
  const btn = link && button
    ? `<p style="margin:22px 0 8px"><a href="${esc(link)}" style="display:inline-block;padding:12px 22px;border-radius:999px;background:#1d1a16;color:#f6f1e7;font:600 15px/1 Helvetica,Arial,sans-serif;text-decoration:none">${esc(button)}</a></p>`
    : ''
  return `<!doctype html><html><body style="margin:0;background:#f6f1e7"><div style="max-width:520px;margin:0 auto;padding:36px 28px">
<p style="margin:0 0 22px;font:600 12px/1 Helvetica,Arial,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:#8a6d2f">Saint Imperial Group</p>
<h1 style="margin:0 0 18px;font:400 28px/1.2 Georgia,serif;color:#1d1a16">${esc(title)}</h1>${body}${btn}
<p style="margin:28px 0 0;font:13px/1.5 Helvetica,Arial,sans-serif;color:#7a7166">You're getting this because you applied to join Saint Imperial Group.</p></div></body></html>`
}

export function confirmMail(c: Call, site: string, moved = false): Mail {
  const link = manageLink(site, c.token), when = whenText(c.at, c.tz)
  const title = moved ? 'Your call moved' : 'Your call is booked'
  const lines = [`Hi ${c.first},`, `${moved ? 'Your call is now' : 'You\'re booked for a'} ${c.minutes || 15}-minute call with a Team Leader from ${c.team || 'Saint Imperial Group'} on ${when}.`,
    'We\'ll call the number on your application. The calendar invite is attached.', 'Need a different time? Move or cancel it here:']
  return { to: c.email, subject: `${title}: ${when}`, html: page(title, lines, link, 'Move or cancel'), text: [...lines, link].join('\n\n'), ics: ics(c, link) }
}
export function remindMail(c: Call, site: string): Mail {
  const link = manageLink(site, c.token), when = whenText(c.at, c.tz)
  const lines = [`Hi ${c.first},`, `Your call with ${c.team || 'Saint Imperial Group'} is in about an hour: ${when}.`,
    'A Team Leader will call the number on your application. If the time no longer works, move or cancel it here:']
  return { to: c.email, subject: `In 1 hour: your call with ${c.team || 'Saint Imperial Group'}`, html: page('Your call is in an hour', lines, link, 'Move or cancel'), text: [...lines, link].join('\n\n') }
}
export function cancelMail(c: Call, site: string): Mail {
  const link = manageLink(site, c.token), when = whenText(c.at, c.tz)
  const lines = [`Hi ${c.first},`, `Your call on ${when} is canceled.`, 'Want to talk after all? Pick a new time any time:']
  return { to: c.email, subject: 'Your call is canceled', html: page('Your call is canceled', lines, link, 'Pick a new time'), text: [...lines, link].join('\n\n'), ics: ics(c, link, new Date(), true) }
}

// P1225: a Team Leader already met them and canceled the call they'd booked. Nothing to pick, nothing to do.
export function metMail(c: Call & { leader?: string | null }, site: string): Mail {
  const when = whenText(c.at, c.tz), who = c.leader || 'Your Team Leader'
  const lines = [`Hi ${c.first},`, `You've already met ${c.leader || 'your Team Leader'}, so your call on ${when} is canceled.`, `There's nothing you need to do. ${who} will take it from here.`]
  return { to: c.email, subject: 'You\'re set: no call needed', html: page('No call needed', lines, null, null), text: lines.join('\n\n'), ics: ics(c, manageLink(site, c.token), new Date(), true) }
}

// P1216: they applied but closed the dialog before picking a time.
export function nudgeMail(a: { first: string; email: string; token: string; team?: string | null }, site: string): Mail {
  const link = manageLink(site, a.token), team = a.team || 'Saint Imperial Group'
  const lines = [`Hi ${a.first || 'there'},`, `Thanks for applying to ${team}. One step left: pick a time for a quick 15-minute call with a Team Leader.`,
    'They call you at the time you pick. Choose one that works for you here:']
  return { to: a.email, subject: 'One step left: pick your call time', html: page('Pick your call time', lines, link, 'Pick my call time'), text: [...lines, link].join('\n\n') }
}

type Out = { status: number; body: Record<string, unknown> }
const bad = (error: string, code?: string): Out => ({ status: 400, body: { error, ...(code ? { code } : {}) } })

export async function handle(deps: Deps, b: Record<string, unknown>, ip: string | null): Promise<Out> {
  const action = typeof b.action === 'string' ? b.action : ''
  if (action === 'sweep') {
    if (!(await deps.isCron())) return { status: 401, body: { error: 'Not allowed' } }
    return { status: 200, body: await sweep(deps) }
  }
  if (!['view', 'book', 'cancel', 'nudge'].includes(action)) return bad('Unknown action')
  const t = typeof b.t === 'string' ? b.t.trim().toLowerCase() : ''
  if (!TOKEN_RE.test(t)) return bad('That link isn\'t right. Use the link from your email.', 'bad_token')
  const heavy = action !== 'view'
  if (await deps.overLimit(heavy ? 'recruit-call-change' : 'recruit-call-view', ip, heavy ? 20 : 120, 3600)) return bad('Too many tries. Wait a few minutes.', 'limit')

  if (action === 'view') {
    const { data, error } = await deps.rpc('recruit_call_view', { p_token: t })
    if (error) return bad(error.message, error.hint)
    return { status: 200, body: data as Record<string, unknown> }
  }
  if (action === 'nudge') {
    const { data, error } = await deps.rpc('recruit_call_view', { p_token: t })
    if (error) return bad(error.message, error.hint)
    const v = (data || {}) as { closed?: boolean; call?: unknown; team?: string | null }
    if (v.closed || v.call || !deps.send || !deps.app) return { status: 200, body: { ok: true, sent: false } }
    if (await deps.overLimit('recruit-call-nudge', t, 1, 86400)) return { status: 200, body: { ok: true, sent: false } }
    const a = await deps.app(t)
    if (!a?.email) return { status: 200, body: { ok: true, sent: false } }
    let sent = false
    try { sent = await deps.send(nudgeMail({ ...a, token: t, team: v.team }, deps.site)) } catch (e) { deps.log(`nudge: ${e instanceof Error ? e.message : String(e)}`) }
    return { status: 200, body: { ok: true, sent } }
  }
  if (action === 'book') {
    const at = typeof b.at === 'string' ? b.at : ''
    if (!at || Number.isNaN(Date.parse(at))) return bad('Pick a time.')
    const tz = zoneOk(b.tz)
    const { data, error } = await deps.rpc('recruit_call_book', { p_token: t, p_at: new Date(at).toISOString(), p_tz: tz })
    if (error) return bad(error.message, error.hint)
    const r = data as Call & { moved: boolean }
    const c: Call = { id: r.id, at: r.at, minutes: r.minutes, tz: tz || r.tz, first: r.first, email: r.email, token: t, team: r.team }
    let sent = false
    if (deps.send) { try { sent = await deps.send(confirmMail(c, deps.site, r.moved)) } catch (e) { deps.log(`confirm: ${e instanceof Error ? e.message : String(e)}`) } }
    // Not sent → pg_cron's sweep tries again in a couple of minutes.
    if (sent) await deps.rpc('recruit_call_mail_mark', { p_id: c.id, p_kind: 'confirm', p_sent: true })
    return { status: 200, body: { ok: true, at: r.at, minutes: r.minutes, moved: !!r.moved, emailed: sent } }
  }
  // cancel
  const { data, error } = await deps.rpc('recruit_call_cancel', { p_token: t })
  if (error) return bad(error.message, error.hint)
  const r = data as { none?: boolean; id?: string; at?: string; tz?: string | null; first?: string; email?: string; team?: string }
  if (!r.none && r.id && r.at && r.email && deps.send) {
    try { await deps.send(cancelMail({ id: r.id, at: r.at, minutes: 15, tz: zoneOk(b.tz) || r.tz, first: r.first || 'there', email: r.email, token: t, team: r.team }, deps.site)) }
    catch (e) { deps.log(`cancel mail: ${e instanceof Error ? e.message : String(e)}`) }
  }
  return { status: 200, body: { ok: true } }
}

export async function sweep(deps: Deps) {
  const { data, error } = await deps.rpc('recruit_call_mail_take', {})
  if (error) { deps.log(`take: ${error.message}`); return { ok: false } }
  const met = await deps.rpc('recruit_call_mail_cancels', {})  // P1225
  if (met.error) deps.log(`cancels: ${met.error.message}`)
  const due = [...(Array.isArray(data) ? data : []), ...(Array.isArray(met.data) ? met.data : [])] as (Call & { kind: 'confirm' | 'remind' | 'met'; leader?: string | null })[]
  let sent = 0
  for (const c of due) {
    let ok = false
    if (deps.send) {
      try { ok = await deps.send(c.kind === 'met' ? metMail(c, deps.site) : c.kind === 'remind' ? remindMail(c, deps.site) : confirmMail(c, deps.site)) }
      catch (e) { deps.log(`sweep send: ${e instanceof Error ? e.message : String(e)}`) }
    }
    if (ok) sent++
    // given back to try again next minute; with no email set up at all, it isn't (no loop)
    else if (deps.send) await deps.rpc('recruit_call_mail_mark', { p_id: c.id, p_kind: c.kind, p_sent: false })
  }
  return { ok: true, due: due.length, sent }
}
