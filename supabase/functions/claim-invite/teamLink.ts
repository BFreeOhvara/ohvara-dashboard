// P1184 (Brayden, Dec 15): permanent team sign-up links, e.g. portal.ohvara.com/join/saint-imperial.
//
// claim-invite looks a /join code up as an invite first; when there's no invite with that token, it asks here. A team
// link never expires, works for any number of people and works while public sign-up is closed (it's the Team
// Leader's own invite). Being public (pinned in a Discord), it defends itself like Create account (self-signup):
// Turnstile when TURNSTILE_SECRET is set, 5 tries per IP and 3 per email an hour, no disposable emails, and the same
// answer whether or not the email already has an account (the page then signs in: the real owner's password works and
// they confirm the join; anyone else sees "couldn't sign you in"). The email isn't proven by the link, so it starts
// unconfirmed (confirm link + banner), the same as a text invite. The cell is checked after sign-in as usual.
//
//   check        → { valid, role:'agent', link:true, team, team_kind, team_owner, oauth:true } | { valid:false, reason:'off' }
//   claim        { full_name, email, phone, password, captcha_token } → { success:true }
//   oauth_start  { captcha_token } → holds one new Google/Apple account for 15 minutes (invite_oauth_holds.link_id)
//   claim_oauth  + the new account's sign-in → on the team → { ok, need_name, need_phone }
//                an older account → { code:'existing' } and the page asks "Join <team>?" (team_link_join)

import { isDisposableEmail } from '../_shared/disposable.ts'

export const TERMS_VERSION = '2026-10-30' // same as self-signup/core.ts
export const MIN_OK_MS = 2500
export const FRESH_MINS = 30
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

export type LinkInfo = { state: 'ok' | 'off' | 'invalid'; link_id?: string; team_id?: string; team?: string; kind?: string; owner?: string | null }
export type Result = { status: number; body: Record<string, unknown> }

export type LinkDeps = {
  info(code: string): Promise<LinkInfo>
  // rate limit: true = over (bucket, key, max per hour)
  over(bucket: string, key: string | null, max: number): Promise<boolean>
  verifyCaptcha?: (token: string) => Promise<boolean>
  savePending(row: Record<string, unknown>): Promise<void>
  clearPending(email: string): Promise<void>
  createUser(user: Record<string, unknown>): Promise<{ id: string | null; error: { code?: string; message?: string } | null }>
  putOnTeam(userId: string, code: string): Promise<{ ok: boolean; state?: string }>
  markConfirmPending(userId: string): Promise<void>
  sendConfirm(userId: string, email: string): Promise<unknown>
  savePhone(userId: string, phone: string): Promise<void>
  // Google / Apple
  addHold(linkId: string): Promise<boolean>
  user(jwt: string): Promise<{ id: string; created_at: string; email?: string } | null>
  profile(userId: string): Promise<{ role: string; signup_source: string | null; deleted_at: string | null; full_name: string | null; phone: string | null } | null>
  takeHold(userId: string, linkId: string): Promise<boolean>
  onTeam(userId: string, teamId: string): Promise<boolean>
  now(): Date
  sleep(ms: number): Promise<void>
  log(msg: string): void
}

export function usPhone(v: unknown): string | null {
  if (typeof v !== 'string') return null
  let d = v.replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? `+1${d}` : null
}

export const MSG = {
  off: 'This link is no longer active. Ask your team leader for the new one.',
  captcha: 'We couldn’t check you’re a person. Try again.',
  tooMany: 'Too many tries. Try again in an hour.',
  name: 'Type your first and last name.',
  email: 'Type a valid email address.',
  disposable: 'Use your own email address, not a throwaway one.',
  phone: 'Type a valid US cell number.',
  password: 'Your password needs 8 or more characters and a number.',
  failed: 'Couldn’t create your account. Try again.',
}

async function botOk(deps: LinkDeps, body: Record<string, unknown>) {
  if (!deps.verifyCaptcha) return true
  const t = typeof body.captcha_token === 'string' ? body.captcha_token : ''
  try { return !!t && await deps.verifyCaptcha(t) } catch (err) {
    deps.log(`captcha check failed: ${err instanceof Error ? err.message : 'error'}`)
    return false
  }
}

function needs(p: { full_name: string | null; phone: string | null } | null) {
  const n = String(p?.full_name ?? '').trim()
  const realName = !!n && !n.includes('@') && n !== 'New user' && n.split(/\s+/).length >= 2
  return { ok: true, need_name: !realName, need_phone: !p?.phone }
}

// action: check | claim | oauth_start | claim_oauth. code = the /join code. ip = the caller's rate-limit key.
export async function handleLink(deps: LinkDeps, action: string, code: string, body: Record<string, unknown>, ip: string | null, jwt: string): Promise<Result | null> {
  const info = await deps.info(code)
  if (info.state === 'invalid') return null // not a team link either: claim-invite's own "invalid" answer
  const off = info.state !== 'ok'

  if (action === 'check') {
    if (off) return { status: 200, body: { valid: false, reason: 'off' } }
    return { status: 200, body: {
      valid: true, role: 'agent', link: true, email: null, by_text: false, pay_per_cancel_cents: null,
      team: info.team, team_kind: info.kind, team_owner: info.owner ?? null, needs_code: false,
      phone: null, phone_end: null, oauth: true, prefill: null,
    } }
  }

  if (action === 'claim') {
    if (off) return { status: 400, body: { error: MSG.off, code: 'off' } }
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : ''
    const fullName = typeof body.full_name === 'string' ? body.full_name.trim() : ''
    const pw = body.password
    if (!fullName || fullName.length > 120 || fullName.split(/\s+/).length < 2) return { status: 400, body: { error: MSG.name } }
    if (email.length > 254 || !EMAIL_RE.test(email) || email.endsWith('@ohvara.internal')) return { status: 400, body: { error: MSG.email } }
    if (isDisposableEmail(email)) return { status: 400, body: { error: MSG.disposable } }
    const cell = usPhone(body.phone)
    if (!cell) return { status: 400, body: { error: MSG.phone } }
    if (typeof pw !== 'string' || pw.length < 8 || !/\d/.test(pw) || new TextEncoder().encode(pw).length > 72) return { status: 400, body: { error: MSG.password } }
    if (!(await botOk(deps, body))) return { status: 400, body: { error: MSG.captcha, code: 'captcha' } }
    if (!ip || await deps.over('team-link-ip', ip, 5) || await deps.over('team-link-email', email, 3)) {
      return { status: 429, body: { error: MSG.tooMany } }
    }
    const started = deps.now().getTime()
    const ok = async (): Promise<Result> => {
      const left = MIN_OK_MS - (deps.now().getTime() - started)
      if (left > 0) await deps.sleep(left)
      return { status: 200, body: { success: true } }
    }
    const now = deps.now().toISOString()
    await deps.savePending({ email, role: 'agent', source: 'invite', terms_version: TERMS_VERSION, terms_accepted_at: now, created_at: now })
    let made: Awaited<ReturnType<LinkDeps['createUser']>>
    try {
      made = await deps.createUser({
        email, password: pw, email_confirm: true,
        app_metadata: { role: 'agent' }, user_metadata: { full_name: fullName },
      })
    } catch (err) {
      await deps.clearPending(email)
      throw err
    }
    if (made.error || !made.id) {
      await deps.clearPending(email)
      // Already has an account: the same answer (the page signs in; the owner then confirms the join).
      if (made.error?.code === 'email_exists' || /already.*(registered|exists)/i.test(made.error?.message ?? '')) return await ok()
      deps.log(`createUser failed: ${made.error?.code ?? 'error'}`)
      return { status: 500, body: { error: MSG.failed } }
    }
    const put = await deps.putOnTeam(made.id, code)
    if (!put.ok) deps.log(`team_link_put: ${put.state ?? 'failed'}`)
    try { await deps.savePhone(made.id, cell) } catch (err) { deps.log(`phone save failed: ${err instanceof Error ? err.message : 'error'}`) }
    try {
      await deps.markConfirmPending(made.id)
      await deps.sendConfirm(made.id, email)
    } catch (err) { deps.log(`confirm step failed: ${err instanceof Error ? err.message : 'error'}`) }
    return await ok()
  }

  if (action === 'oauth_start') {
    if (off) return { status: 400, body: { error: MSG.off, code: 'off' } }
    if (!(await botOk(deps, body))) return { status: 400, body: { error: MSG.captcha, code: 'captcha' } }
    if (!ip || await deps.over('team-link-oauth-ip', ip, 5)) return { status: 429, body: { error: MSG.tooMany } }
    if (!(await deps.addHold(info.link_id!))) return { status: 500, body: { error: 'That didn’t work. Try again.' } }
    return { status: 200, body: { ok: true } }
  }

  if (action === 'claim_oauth') {
    const user = jwt ? await deps.user(jwt) : null
    if (!user) return { status: 401, body: { error: 'Sign in again to finish joining.' } }
    const prof = await deps.profile(user.id)
    if (!prof || prof.deleted_at) return { status: 401, body: { error: 'Sign in again to finish joining.' } }
    // A reload after joining: the same answer.
    if (!off && await deps.onTeam(user.id, info.team_id!)) return { status: 200, body: needs(prof) }
    if (off) return { status: 400, body: { error: MSG.off, code: 'off' } }
    const fresh = deps.now().getTime() - new Date(user.created_at).getTime() < FRESH_MINS * 60e3
    // An account made earlier (or not from a hold): the page asks "Join <team>?" instead.
    if (prof.role !== 'agent' || !fresh || !(await deps.takeHold(user.id, info.link_id!))) {
      return { status: 400, body: { error: 'You already have an Ohvara account.', code: 'existing' } }
    }
    const put = await deps.putOnTeam(user.id, code)
    if (!put.ok) {
      deps.log(`team_link_put: ${put.state ?? 'failed'}`)
      return { status: 400, body: { error: 'Couldn’t add you to the team. Ask your team leader.', code: put.state ?? 'failed' } }
    }
    return { status: 200, body: needs(await deps.profile(user.id)) }
  }

  return null
}
