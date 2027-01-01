// send-agent-invite — the logic, kept free of Supabase/Deno imports so it can
// be exercised with fakes (index.ts wires the real database, env and fetch).
//
// Prompt 731: an agent invites another agent from the account menu. Ohvara
// mints the single-use /join/<token> link and sends it by text or email; the
// agent never sees it. Nothing this returns, and nothing it logs, contains the
// token, the link or the destination.

import { LOCKED_MESSAGE } from '../_shared/portalAccess.ts'

export type Channel = 'email' | 'sms'
export type InviteRole = 'agent' | 'fulfillment' | 'admin'

export type Env = {
  resendKey?: string
  fromEmail?: string
  twilioSid?: string
  twilioToken?: string
  // Prompt 776 — texts go through the Messaging Service, not a bare number.
  twilioService?: string
  appUrl?: string
}

// P1004: is_owner = Brayden's account, the only one that may invite another admin.
export type Caller = { id: string; role: string | null; is_active: boolean | null; full_name: string | null; is_owner?: boolean | null }

export type Deps = {
  env: Env
  // The signed-in caller from the request's JWT, with their profile; null when the JWT is bad.
  caller(jwt: string): Promise<Caller | null>
  // A self-signup agent who hasn't chosen a plan (_shared/portalAccess.ts).
  lockedSelfSignup(userId: string): Promise<boolean>
  smsLive(): Promise<boolean>
  // Invites this agent created since `since`, optionally only those to one destination.
  countSent(createdBy: string, since: string, dest?: { channel: Channel; to: string }): Promise<number>
  emailHasAccount(email: string): Promise<boolean>
  // End this agent's unused, unexpired invites to the destination (one live link per destination).
  expireLive(createdBy: string, dest: { channel: Channel; to: string }, at: string): Promise<void>
  insertInvite(row: {
    token: string; role: InviteRole; created_by: string; expires_at: string
    channel: Channel; invited_email: string | null; invited_phone: string | null
    team_id?: string | null
    // P1285: the admin who pressed Send, when the invite goes out from the team's owner. Only written then.
    sent_by?: string
    // P1164: an approved application's name and phone, filled in on /join.
    prefill?: { first: string; last: string; phone: string } | null
  }): Promise<string>
  // P1120: the active team this agent leads (agent_team_led_by), else null.
  teamLedBy(userId: string): Promise<string | null>
  // P1285: for an admin, our own team (team_run_by, migration 410), else null.
  teamRunBy?(userId: string): Promise<string | null>
  deleteInvite(id: string): Promise<void>
  // P1164: Saint Imperial page applications (migration 327). Optional so older fakes still fit.
  application?(id: string): Promise<Application | null>
  // Moves a pending application to invited/declined; false when someone already decided it (double tap).
  decideApplication?(id: string, status: 'invited' | 'declined', by: string): Promise<boolean>
  // After the invite: link it, or (send failed) put the application back to pending.
  settleApplication?(id: string, inviteId: string | null): Promise<void>
  teamLeader?(teamId: string): Promise<{ id: string; full_name: string | null } | null>
  fetch: typeof fetch
  // P1300: does this team take people who aren't licensed yet, with a page for both? Then the email doesn't say "as an agent" (team prices).
  openTo?(teamId: string, by: string): Promise<boolean>
  randomBytes(n: number): Uint8Array
  now(): Date
  log(msg: string): void
}

export type Application = { id: string; team_id: string; first_name: string; last_name: string; email: string; phone: string; status: string }

export type Result = { status: number; body: Record<string, unknown> }

export const DAILY_LIMIT = 10
export const TEAM_DAILY_LIMIT = 40   // P1120: a Team Leader recruits
export const PER_DEST_LIMIT = 3
const DAY_MS = 24 * 3600e3
const WEEK_MS = 7 * DAY_MS

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'

export const MSG = {
  badEmail: 'Enter a valid email',
  badPhone: 'Enter a valid phone number',
  emailSoon: 'Email invites are coming soon.',
  smsSoon: 'Texting invites is coming soon.',
  tooMany: "You've sent a lot of invites today. Try again tomorrow.",
  hasAccount: 'That person already has an account.',
  ownerOnly: 'Only the owner can invite an admin.',
  leaderOnly: 'Only a Team Leader can invite to a team.',
  noLeader: 'That team has no Team Leader right now.',
  failed: "Couldn't send that. Try again.",
  appGone: 'That application is gone.',
  appDecided: 'Someone already answered that application.',
  appHasAccount: 'They already have an Ohvara account. Use Let them in instead of an invite.',
  appNotYours: 'Only a Team Leader of that team or an Ohvara admin can answer this.',
}

export function toE164(raw: string): string | null {
  const d = String(raw || '').replace(/\D/g, '')
  if (d.length === 10) return `+1${d}`
  if (d.length === 11 && d.startsWith('1')) return `+${d}`
  return null
}

// Same generator as the admin flow (useCreateInvite): 12 chars, 64-symbol
// URL-safe alphabet, byte % 64 is unbiased.
export function makeToken(bytes: Uint8Array): string {
  return Array.from(bytes, b => ALPHABET[b % 64]).join('')
}

export function emailReady(env: Env) {
  return !!(env.resendKey && env.fromEmail)
}

export async function status(deps: Deps) {
  const { env } = deps
  const twilio = !!(env.twilioSid && env.twilioToken && env.twilioService)
  return { email: emailReady(env), sms: twilio && (await deps.smsLive()) }
}

const firstName = (full: string | null) => (full || '').trim().split(/\s+/)[0] || 'An agent'

const escapeHtml = (s: string) =>
  s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]!))

// Prompt 781 — the role line both the text and the email use.
export const roleLine = (role: InviteRole, team = false) => (team ? 'as an agent on their team (team prices)'
  : role === 'fulfillment' ? 'as part of the Fulfillment team' : role === 'admin' ? 'as an admin' : 'as an agent')

// Prompt 781 — the short /j/<code> link, written without https:// so the text
// reads "portal.ohvara.com/j/…" (phones still make it a link).
export function smsBody(inviter: string, shortLink: string, role: InviteRole = 'agent', team = false) {
  return `Ohvara: ${inviter} invited you to join Ohvara ${roleLine(role, team)}. Create your account: ${shortLink} (expires in 7 days). Reply STOP to opt out.`
}

export const OPEN_LINE = 'Licensed or not yet, you get a page that shows what’s next, one step at a time.'
export function emailContent(inviter: string, link: string, appUrl?: string, role: InviteRole = 'agent', team = false, open = false) {
  const who = escapeHtml(inviter)
  const href = escapeHtml(link)
  const line = (name: string) => (open ? `${name} invited you to join their team on Ohvara. ${OPEN_LINE}` : `${name} invited you to join Ohvara ${roleLine(role, team)}.`)
  const invitedLine = line(who)
  const logoUrl = `${(appUrl || 'https://portal.ohvara.com').replace(/\/$/, '')}/email/ohvara-logo-email.png`
  const font = "font-family:'Segoe UI',Helvetica,Arial,sans-serif;"
  return {
    subject: `${inviter} invited you to Ohvara`,
    html:
      `<!doctype html><html lang="en"><head><meta charset="utf-8">` +
      `<meta name="viewport" content="width=device-width,initial-scale=1">` +
      `<meta name="color-scheme" content="light only"><meta name="supported-color-schemes" content="light only">` +
      `<title>${who} invited you to Ohvara</title></head>` +
      `<body style="margin:0;padding:0;background:#EEF1F5;${font}">` +
      `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:#EEF1F5;font-size:1px;line-height:1px">${invitedLine}</div>` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" bgcolor="#EEF1F5" style="background:#EEF1F5"><tr><td align="center" style="padding:32px 16px">` +
      `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="width:100%;max-width:600px;background:#FFFFFF;border-radius:16px;overflow:hidden">` +
      // Hero
      `<tr><td align="center" bgcolor="#0A1F44" style="background:#0A1F44;padding:44px 36px 48px;text-align:center">` +
      `<img src="${logoUrl}" width="72" height="72" alt="Ohvara" style="display:block;margin:0 auto;border:0;outline:none;width:72px;height:72px">` +
      `<div style="${font}font-size:14px;font-weight:700;letter-spacing:3px;color:#FFFFFF;margin-top:10px">OHVARA</div>` +
      `<div style="${font}font-size:32px;font-weight:700;line-height:1.2;color:#FFFFFF;margin:30px 0 10px">You're invited</div>` +
      `<div style="${font}font-size:16px;line-height:1.5;color:#C4CFE3;margin-bottom:30px">${invitedLine}</div>` +
      `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:0 auto"><tr>` +
      `<td align="center" bgcolor="#00BFA6" style="background:#00BFA6;border-radius:999px">` +
      `<a href="${href}" style="${font}display:inline-block;padding:15px 34px;font-size:16px;font-weight:700;color:#0A1F44;text-decoration:none;border-radius:999px">Create your account</a>` +
      `</td></tr></table></td></tr>` +
      // Body
      `<tr><td align="center" style="padding:28px 36px 36px;text-align:center">` +
      `<div style="${font}font-size:14px;line-height:1.5;color:#3B4658">This link works once and expires in 7 days.</div>` +
      `<div style="height:1px;line-height:1px;font-size:1px;background:#E3E8EF;margin:24px 0">&nbsp;</div>` +
      `<div style="${font}font-size:12px;line-height:1.6;color:#6B778A">Button not working? Paste this link into your browser:<br>` +
      `<a href="${href}" style="color:#0A1F44;word-break:break-all">${href}</a></div>` +
      `<div style="${font}font-size:12px;line-height:1.6;color:#6B778A;margin-top:20px">You got this email because ${who} invited you. If you weren't expecting it, you can ignore it.</div>` +
      `</td></tr></table>` +
      `<div style="${font}font-size:12px;color:#8A94A6;text-align:center;margin-top:18px">Sent by Ohvara · Questions? <a href="mailto:support@ohvara.com" style="color:#8A94A6">support@ohvara.com</a></div>` +
      `</td></tr></table></body></html>`,
    text: `${line(inviter)}

Create your account: ${link}

This link works once and expires in 7 days.

You got this email because ${inviter} invited you. If you weren't expecting it, you can ignore it.

Questions? support@ohvara.com`,
  }
}

// Can't tell = the words it always had.
const openTo = async (deps: Deps, teamId: string | null, by: string) => !!teamId && !!deps.openTo && await deps.openTo(teamId, by).catch(() => false)

async function deliver(deps: Deps, channel: Channel, to: string, inviter: string, link: string, appUrl: string, role: InviteRole, shortLink: string, team = false, open = false): Promise<boolean> {
  const { env } = deps
  try {
    if (channel === 'email') {
      const c = emailContent(inviter, link, appUrl, role, team, open)
      // No reply_to: the inviting agent's email is never exposed.
      const res = await deps.fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${env.resendKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: env.fromEmail, to: [to], subject: c.subject, html: c.html, text: c.text }),
      })
      // Only the status and error name: Resend's message can quote the address.
      if (!res.ok) {
        const data = await res.json().catch(() => ({})) as { name?: string }
        deps.log(`resend ${res.status} ${data?.name ?? ''}`)
      }
      return res.ok
    }
    const res = await deps.fetch(`https://api.twilio.com/2010-04-01/Accounts/${env.twilioSid}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${btoa(`${env.twilioSid}:${env.twilioToken}`)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: new URLSearchParams({ To: to, MessagingServiceSid: env.twilioService!, Body: smsBody(inviter, shortLink, role, team) }),
    })
    // Only the status and Twilio's error code: its message can quote the number.
    if (!res.ok) {
      const data = await res.json().catch(() => ({})) as { code?: unknown }
      deps.log(`twilio ${res.status} ${data?.code ?? ''}`)
    }
    return res.ok
  } catch (err) {
    deps.log(`${channel} send threw: ${err instanceof Error ? err.name : 'error'}`)
    return false
  }
}

export async function handle(deps: Deps, jwt: string, body: Record<string, unknown>): Promise<Result> {
  const caller = await deps.caller(jwt)
  if (!caller) return { status: 401, body: { error: 'Unauthorized' } }
  // Active agents and admins. Prompt 762: admin's Users page "Add someone"
  // sends here too and can invite Fulfillment; an agent only ever invites agents.
  const isAdmin = caller.role === 'admin'
  if ((caller.role !== 'agent' && !isAdmin) || caller.is_active === false) {
    return { status: 403, body: { error: 'Only agents can send invites.' } }
  }
  if (body.action === 'application') return handleApplication(deps, caller, body)
  const role: InviteRole = isAdmin && body.role === 'fulfillment' ? 'fulfillment' : isAdmin && body.role === 'admin' ? 'admin' : 'agent'
  // P1004: an admin invite only from the owner. Checked here, never trusted from the portal (the button is hidden too).
  if (body.action === 'send' && body.role === 'admin' && !(isAdmin && caller.is_owner === true)) {
    return { status: 403, body: { error: MSG.ownerOnly } }
  }

  // P1120: a Team Leader's invite puts the new account on their team (team prices). Only for their own active team.
  // P1285: an admin can do it too, for our own team only.
  const teamId = body.team !== true || role !== 'agent' ? null
    : isAdmin ? (await deps.teamRunBy?.(caller.id)) ?? null : await deps.teamLedBy(caller.id)
  if (body.action === 'status') {
    const st = await status(deps)
    return { status: 200, body: body.team === true ? { ...st, team: !!teamId } : st }
  }
  if (body.action !== 'send') return { status: 400, body: { error: 'Unknown action' } }
  if (body.team === true && !teamId) return { status: 403, body: { error: MSG.leaderOnly } }

  // Before anything is made or sent: a free account can't use Ohvara's email
  // and text senders (the inviter's name goes in the subject line). 'status'
  // stays open, it sends nothing and the invite form needs it to show this.
  if (await deps.lockedSelfSignup(caller.id)) return { status: 403, body: { error: LOCKED_MESSAGE } }

  // P1285: /join puts someone on the team of whoever the invite is from, so an admin's goes out from the team's owner, the
  // way an approved application does. sent_by keeps who pressed Send.
  const from = isAdmin && teamId ? await deps.teamLeader?.(teamId) : caller
  if (!from) return { status: 409, body: { error: MSG.noLeader } }

  const channel = body.channel
  if (channel !== 'email' && channel !== 'sms') return { status: 400, body: { error: 'Pick text or email' } }

  let to: string | null
  if (channel === 'email') {
    const e = String(body.to ?? '').trim().toLowerCase()
    to = EMAIL_RE.test(e) ? e : null
    if (!to) return { status: 400, body: { error: MSG.badEmail } }
  } else {
    to = toE164(String(body.to ?? ''))
    if (!to) return { status: 400, body: { error: MSG.badPhone } }
  }

  const avail = await status(deps)
  if (!avail[channel]) return { status: 409, body: { error: channel === 'email' ? MSG.emailSoon : MSG.smsSoon } }

  const now = deps.now()
  const since = new Date(now.getTime() - DAY_MS).toISOString()
  const dest: { channel: Channel; to: string } = { channel, to }
  if ((await deps.countSent(from.id, since)) >= (teamId ? TEAM_DAILY_LIMIT : DAILY_LIMIT)) return { status: 429, body: { error: MSG.tooMany } }
  if ((await deps.countSent(from.id, since, dest)) >= PER_DEST_LIMIT) return { status: 429, body: { error: MSG.tooMany } }

  // Reveals that an address is registered; accepted (agents invite people they know).
  if (channel === 'email' && (await deps.emailHasAccount(to))) return { status: 409, body: { error: MSG.hasAccount } }

  // Supersede: the destination keeps one live link. The older rows are expired,
  // not deleted, so they still count toward the limits above.
  await deps.expireLive(from.id, dest, now.toISOString())

  const token = makeToken(deps.randomBytes(12))
  const id = await deps.insertInvite({
    token, role, created_by: from.id,
    expires_at: new Date(now.getTime() + WEEK_MS).toISOString(),
    channel, invited_email: channel === 'email' ? to : null, invited_phone: channel === 'sms' ? to : null,
    ...(teamId ? { team_id: teamId } : {}),
    ...(teamId && isAdmin ? { sent_by: caller.id } : {}),
  })

  const appUrl = (deps.env.appUrl || 'https://portal.ohvara.com').replace(/\/$/, '')
  // Prompt 781 — /join?t=<token>; texts use the short /j/<token> (same page).
  const link = `${appUrl}/join?t=${token}`
  const shortLink = `${appUrl.replace(/^https?:\/\//, '')}/j/${token}`
  const ok = await deliver(deps, channel, to, firstName(from.full_name), link, appUrl, role, shortLink, !!teamId, channel === 'email' && await openTo(deps, teamId, from.id))
  if (!ok) {
    // Never leave a live token that nobody received.
    await deps.deleteInvite(id)
    return { status: 502, body: { error: MSG.failed } }
  }
  return { status: 200, body: { ok: true } }
}

// P1164: an admin (P1165: admins only; P1210: or a Team Leader of that team) answers an application from the Saint Imperial page. Approve sends the normal
// team invite by email, from the Team Leader (so /join puts them on the team, P1120), with their name and phone filled
// in. Decline just closes it (no email to the applicant).
export async function handleApplication(deps: Deps, caller: Caller, body: Record<string, unknown>): Promise<Result> {
  if (!deps.application || !deps.decideApplication || !deps.settleApplication || !deps.teamLeader) return { status: 400, body: { error: 'Unknown action' } }
  const id = String(body.id ?? '')
  if (!/^[0-9a-f-]{36}$/i.test(id)) return { status: 400, body: { error: MSG.appGone } }
  const app = await deps.application(id)
  if (!app) return { status: 404, body: { error: MSG.appGone } }
  // P1165: admins (Admin › Agents). P1210: and every Team Leader of that team (Recruiting tab: Joined → Invite).
  // An admin's invite goes out from the team's owner; a leader's from that leader.
  const asLeader = caller.role !== 'admin' && caller.role === 'agent' && (await deps.teamLedBy(caller.id)) === app.team_id
  if (caller.role !== 'admin' && !asLeader) return { status: 403, body: { error: MSG.appNotYours } }
  if (app.status !== 'pending') return { status: 409, body: { error: MSG.appDecided } }
  if (body.approve !== true) {
    if (!(await deps.decideApplication(id, 'declined', caller.id))) return { status: 409, body: { error: MSG.appDecided } }
    return { status: 200, body: { ok: true } }
  }
  if (!(await status(deps)).email) return { status: 409, body: { error: MSG.emailSoon } }
  const to = String(app.email || '').trim().toLowerCase()
  if (!EMAIL_RE.test(to)) return { status: 400, body: { error: MSG.badEmail } }
  if (await deps.emailHasAccount(to)) return { status: 409, body: { error: MSG.appHasAccount } }
  const leader = asLeader ? { id: caller.id, full_name: caller.full_name } : await deps.teamLeader(app.team_id)
  if (!leader) return { status: 409, body: { error: MSG.noLeader } }
  if (!(await deps.decideApplication(id, 'invited', caller.id))) return { status: 409, body: { error: MSG.appDecided } }

  const now = deps.now()
  const dest: { channel: Channel; to: string } = { channel: 'email', to }
  await deps.expireLive(leader.id, dest, now.toISOString())
  const token = makeToken(deps.randomBytes(12))
  let inviteId: string | null = null
  try {
    inviteId = await deps.insertInvite({
      token, role: 'agent', created_by: leader.id, expires_at: new Date(now.getTime() + WEEK_MS).toISOString(),
      channel: 'email', invited_email: to, invited_phone: null, team_id: app.team_id,
      ...(asLeader ? {} : { sent_by: caller.id }), // P1285
      prefill: { first: app.first_name, last: app.last_name, phone: app.phone },
    })
    const appUrl = (deps.env.appUrl || 'https://portal.ohvara.com').replace(/\/$/, '')
    const link = `${appUrl}/join?t=${token}`
    const shortLink = `${appUrl.replace(/^https?:\/\//, '')}/j/${token}`
    const ok = await deliver(deps, 'email', to, firstName(leader.full_name), link, appUrl, 'agent', shortLink, true, await openTo(deps, app.team_id, leader.id))
    if (!ok) throw new Error('send failed')
  } catch (err) {
    if (inviteId) await deps.deleteInvite(inviteId)
    await deps.settleApplication(id, null) // back to pending, so it can be tried again
    deps.log(`application invite: ${err instanceof Error ? err.message : 'error'}`)
    return { status: 502, body: { error: MSG.failed } }
  }
  await deps.settleApplication(id, inviteId)
  return { status: 200, body: { ok: true } }
}
