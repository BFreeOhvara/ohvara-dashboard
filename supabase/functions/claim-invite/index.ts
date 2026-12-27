// claim-invite — public endpoint for invite-token self-registration (Prompt 282).
//
// Deployed with verify_jwt DISABLED (same as twilio-*-webhook / grade-call):
//   supabase functions deploy claim-invite --no-verify-jwt --project-ref jjextitmbptoaolacocs
// The signup page runs pre-auth, and this project's new-format publishable key
// (sb_publishable_*) is not a JWT, so JWT verification can't gate this. The
// invite token itself is the secret: a 12-char URL-safe CSPRNG ID (Prompt 294
// shortened it from the original 32-byte hex — still ~72 bits, effectively
// unguessable), single-use, 7-day expiry. Creation (migration 135, Prompt
// 731): admins from the Users page, and agents only through the
// send-agent-invite edge function, which texts/emails the link so the agent
// never sees it (channel / invited_email / invited_phone set on those rows).
//
// Two actions:
//   { action: 'check', token }  → { valid, role, email, by_text, pay_per_cancel_cents } (role: agent | fulfillment | admin, P1004)
//     or { valid: false, reason: 'expired' | 'used' | 'invalid' } — the signup page's load gate
//     (email = the address an agent-sent email invite is locked to, else null)
//   { action: 'code', token } → retired by P1162 (answers "no code needed"); was P1120's join code
//   { action: 'claim', token, full_name, email, password[, phone][, username] }
//     → validates the token again, creates the auth user with the REAL email
//       (not the legacy @ohvara.internal synthetic), marks the invite used.
//       Prompt 720: the Join form no longer asks for a username, so it's
//       optional here — when absent nothing about usernames is checked or
//       stored (profiles.username stays null). NEVER writes rep_credentials
//       — that table is legacy/client-flow only (Brayden's decision,
//       2026-07-15).
//
// P1162 (Brayden, Dec 12): the field the invite went to comes filled in and locked. check also returns the phone a
// text invite went to; that phone counts as verified (the link reached it), so the P1120 join code is retired and a
// text invite saves it as the agent's cell. An email invite's page asks for a phone, saved on the profile (the cell
// check after sign-in starts with it). Google / Apple (agent invites only):
//   { action: 'oauth_start', token } → holds one Google/Apple account for 15 minutes (migration 323), max 5 per invite
//   { action: 'claim_oauth', token } + the new account's sign-in → takes the invite for that account (team, upline,
//     a text invite's phone) → { ok, need_name, need_phone }. Only an account made in the last 30 minutes that never
//     used an invite; the same answer again if this account already took this invite (a reload).
//
// P1278 (Brayden, Dec 26): an agent invite asks "Are you licensed to sell life insurance?" (check says ask_licensed). claim
// takes licensed: true = as before; false = never an agent: the recruit portal on that team with that leader, or the short
// page. An account that has no portal yet answers in claim_oauth, or without an invite in answer / book. All in licensed.ts.

import { createClient } from 'npm:@supabase/supabase-js'
import { limitIp } from '../_shared/ipLimit.ts'
import { overLimit } from '../_shared/rateHit.ts'
import { sendConfirmEmail } from '../_shared/confirmEmail.ts'
import { handleLink, type LinkDeps, type LinkInfo } from './teamLink.ts'
import { answerInvite, forNew, handleAccount, MSG as LICENSED, saidIn, settle, type LicensedDeps } from './licensed.ts'

// P1278: the database side of the licensed question (see licensed.ts). A sentence the database wrote for the person is shown; anything else isn't.
function licensedDeps(db: ReturnType<typeof createClient>): LicensedDeps {
  return {
    async user(jwt) { const { data } = await db.auth.getUser(jwt); return data?.user ? { id: data.user.id } : null },
    async person(userId) {
      const [{ data: p, error }, { data: l }, { data: w }] = await Promise.all([
        db.from('profiles').select('role, full_name, phone, terms_accepted_at, deleted_at').eq('id', userId).maybeSingle(),
        db.from('licensed_answers').select('user_id').eq('user_id', userId).maybeSingle(),
        db.from('team_path').select('person_id').eq('user_id', userId).limit(1),
      ])
      if (error) throw new Error(error.message)
      if (!p || p.deleted_at) return null
      return { role: String(p.role), asked: !!l, portal: !!w?.length, full_name: p.full_name, phone: p.phone, terms: !!p.terms_accepted_at }
    },
    async rpc(fn, args) {
      const { data, error } = await db.rpc(fn, args)
      if (error) throw Object.assign(new Error(error.message), { shown: error.code === 'P0001' || error.code === '42501', code: error.hint || undefined, raw: `${fn}: ${error.message}` })
      return data
    },
    over: (bucket, key, max) => overLimit(db, bucket, key, max, 3600),
    log: m => console.error('[claim-invite licensed]', m),
  }
}
// Are people on this invite asked? null = we couldn't tell.
async function asks(db: ReturnType<typeof createClient>, team: string | null, by: string | null): Promise<boolean | null> {
  const { data, error } = await db.rpc('licensed_ask_on', { p_team: team, p_by: by })
  if (error) { console.error('licensed_ask_on failed:', error.code ?? error.message); return null }
  return data === true
}

// P1184: the database side of a team sign-up link (see teamLink.ts).
const turnstileSecret = Deno.env.get('TURNSTILE_SECRET') ?? ''
function linkDeps(db: ReturnType<typeof createClient>): LinkDeps {
  const d: LinkDeps = {
    async info(code) {
      const { data, error } = await db.rpc('team_link_info', { p_code: code })
      if (error) { console.error('team_link_info failed:', error.code ?? error.message); return { state: 'invalid' } }
      return (data ?? { state: 'invalid' }) as LinkInfo
    },
    over: (bucket, key, max) => overLimit(db, bucket, key, max, 3600),
    async savePending(row) {
      const { error } = await db.from('pending_signups').upsert(row)
      if (error) throw new Error('pending_signups_upsert_failed')
    },
    async clearPending(email) { await db.from('pending_signups').delete().eq('email', email) },
    async createUser(user) {
      // deno-lint-ignore no-explicit-any
      const { data, error } = await db.auth.admin.createUser(user as any)
      return { id: data?.user?.id ?? null, error }
    },
    async putOnTeam(userId, code) {
      const { data, error } = await db.rpc('team_link_put', { p_agent: userId, p_code: code })
      if (error) { console.error('team_link_put failed:', error.code ?? error.message); return { ok: false, state: 'failed' } }
      return data as { ok: boolean; state?: string }
    },
    async markConfirmPending(userId) {
      const { error } = await db.from('profiles').update({ email_confirm_pending: true }).eq('id', userId)
      if (error) throw new Error('email_confirm_pending_update_failed')
    },
    sendConfirm: (userId, email) => sendConfirmEmail(db, userId, email),
    async savePhone(userId, phone) {
      const { error } = await db.from('profiles').update({ phone }).eq('id', userId)
      if (error) throw new Error('phone_save_failed')
    },
    async addHold(linkId) {
      const { error } = await db.from('invite_oauth_holds').insert({ link_id: linkId, email: null })
      if (error) console.error('link oauth hold failed:', error.message)
      return !error
    },
    async user(jwt) {
      const { data } = await db.auth.getUser(jwt)
      return data?.user ? { id: data.user.id, created_at: data.user.created_at, email: data.user.email } : null
    },
    async profile(userId) {
      const { data } = await db.from('profiles').select('role, signup_source, deleted_at, full_name, phone').eq('id', userId).maybeSingle()
      return data ? { ...data, role: String(data.role) } : null
    },
    // The hold handle_new_user gave this account: this link's first, else any of theirs still unclaimed.
    async takeHold(userId, linkId) {
      const { data: holds } = await db.from('invite_oauth_holds').select('id, link_id').eq('used_by', userId).is('claimed_at', null)
      const hold = (holds ?? []).find(h => h.link_id === linkId) ?? (holds ?? [])[0]
      if (!hold) return false
      const { data: held } = await db.from('invite_oauth_holds').update({ claimed_at: new Date().toISOString() })
        .eq('id', hold.id).is('claimed_at', null).select('id').maybeSingle()
      return !!held
    },
    async onTeam(userId, teamId) {
      const { data } = await db.from('agent_team_members').select('team_id').eq('agent_id', userId).maybeSingle()
      return data?.team_id === teamId
    },
    asks: (teamId, leaderId) => asks(db, teamId, leaderId),
    licensed: licensedDeps(db),
    now: () => new Date(),
    sleep: ms => new Promise(r => setTimeout(r, ms)),
    log: m => console.error('[claim-invite link]', m),
  }
  if (turnstileSecret) {
    d.verifyCaptcha = async token => {
      const form = new FormData()
      form.append('secret', turnstileSecret)
      form.append('response', token)
      const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
      const j = await r.json().catch(() => ({}))
      return j?.success === true
    }
  }
  return d
}

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  })
}

// A token is claimable if it exists, is unused, and hasn't expired.
// Prompt 781: says which of those failed, so /join can show the right state.
async function fetchInvite(adminClient: ReturnType<typeof createClient>, token: string) {
  const { data, error } = await adminClient
    .from('rep_invites')
    .select('id, role, expires_at, used_at, created_by, channel, invited_email, invited_phone, team_id, code_hash, code_expires_at, code_tries, code_sent, prefill')
    .eq('token', token)
    .maybeSingle()
  if (error || !data) return { invite: null, reason: 'invalid' }
  if (data.used_at) return { invite: null, reason: 'used' }
  if (new Date(data.expires_at) <= new Date()) return { invite: null, reason: 'expired' }
  // P1004: an admin invite works only while the person who sent it is still the active owner (migration 275). The
  // database refuses anyone else's admin invite row; this also covers a link made before an owner change.
  if (data.role === 'admin') {
    const { data: by } = await adminClient.from('profiles').select('*').eq('id', data.created_by).maybeSingle()
    if (!(by?.role === 'admin' && by?.is_active && by?.is_owner === true)) return { invite: null, reason: 'invalid' }
  }
  // P1120: a Team Leader's invite counts only while the person who sent it still leads that team; otherwise it's a
  // plain agent invite (no team).
  let team: { id: string; name: string; kind?: string; owner?: string | null } | null = null
  if (data.team_id && data.role === 'agent') {
    const { data: led } = await adminClient.rpc('agent_team_led_by', { p_user: data.created_by })
    if (led === data.team_id) {
      const { data: t } = await adminClient.from('agent_teams').select('id, name, kind').eq('id', data.team_id).maybeSingle()
      if (t) team = t as { id: string; name: string; kind?: string }
      // P1132: an agency invite shows the agent's joining notice, which names the owner (first name only).
      if (team && team.kind === 'agency') {
        const { data: o } = await adminClient.from('profiles').select('full_name').eq('id', data.created_by).maybeSingle()
        team.owner = String(o?.full_name || '').trim().split(/\s+/)[0] || null
      }
    }
  }
  // P1162: no join code any more; the invite's own phone counts as verified.
  return { invite: { ...data, team, needs_code: false }, reason: null }
}

// P1120: the code that proves the person joining holds the phone a team text invite went to.
const CODE_MINS = 10, CODE_TRIES = 5, CODE_SENDS = 5
async function codeHash(code: string, inviteId: string) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${code}:${inviteId}`))
  return Array.from(new Uint8Array(buf), b => b.toString(16).padStart(2, '0')).join('')
}
async function sendCode(adminClient: ReturnType<typeof createClient>, to: string, code: string) {
  const sid = Deno.env.get('RECOVERY_TWILIO_ACCOUNT_SID') ?? Deno.env.get('CALLER_ID_TWILIO_ACCOUNT_SID')
  const tok = Deno.env.get('RECOVERY_TWILIO_AUTH_TOKEN') ?? Deno.env.get('CALLER_ID_TWILIO_AUTH_TOKEN')
  const svc = Deno.env.get('TWILIO_MESSAGING_SERVICE_SID')
  const { data: cfg } = await adminClient.from('recovery_config').select('sms_live, invite_sms_live').maybeSingle()
  if (!sid || !tok || !svc || !cfg?.sms_live || !cfg?.invite_sms_live) return false
  const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${sid}:${tok}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ To: to, MessagingServiceSid: svc, Body: `Ohvara: your code to join is ${code}. It expires in ${CODE_MINS} minutes.` }),
  }).catch(() => null)
  return !!res?.ok
}

// P1162
const HOLDS_PER_INVITE = 5, FRESH_MINS = 30
function usPhone(v: unknown): string | null {
  if (typeof v !== 'string') return null
  let d = v.replace(/\D/g, '')
  if (d.length === 11 && d.startsWith('1')) d = d.slice(1)
  return /^[2-9]\d{2}[2-9]\d{6}$/.test(d) ? `+1${d}` : null
}

// What an invite gives the new account (password or Google/Apple). Non-fatal throughout: admin can fix it later.
// Hierarchy (Prompt 326): whoever's link this was becomes the new account's direct upline, admin-made links only.
// Prompt 731: an invite an agent sent (channel set) carries no tie at all, so the inviter can never see the new agent's
// bookings. P1004: an admin has no upline. P1120: a Team Leader's invite puts the account on the team (team prices
// from the start). P1162: a text invite's phone counts as verified (the link reached it): it is saved on the profile
// and, for an agent, as their cell unless another agent already has it. Any other phone typed on the page is saved on
// the profile only; the cell check after sign-in starts with it.
// deno-lint-ignore no-explicit-any
async function applyInvite(adminClient: ReturnType<typeof createClient>, invite: Record<string, any>, userId: string, typedPhone: string | null) {
  if (!invite.channel && invite.role !== 'admin') {
    const { error } = await adminClient.from('profiles').update({ upline_id: invite.created_by }).eq('id', userId)
    if (error) console.error('profiles upline_id update failed:', error.message)
  }
  if (invite.team) {
    const { error } = await adminClient.rpc('agent_team_put', { p_agent: userId, p_team: invite.team.id, p_how: 'invite', p_by: invite.created_by })
    if (error) console.error('agent_team_put failed:', error.message)
  }
  const invited = invite.channel === 'sms' ? usPhone(invite.invited_phone) : null
  const phone = invited ?? typedPhone
  if (phone) {
    const { error } = await adminClient.from('profiles').update({ phone }).eq('id', userId)
    if (error) console.error('profile phone save failed:', error.message)
  }
  if (invited && invite.role === 'agent') {
    const { data: other } = await adminClient.from('deedstone_agent_lines').select('agent_id').eq('call_phone', invited).neq('agent_id', userId).limit(1)
    if (other?.length) console.error('invite cell already held by another agent; the cell check will ask')
    else {
      const { error } = await adminClient.from('deedstone_agent_lines')
        .upsert({ agent_id: userId, call_phone: invited, call_phone_at: new Date().toISOString() }, { onConflict: 'agent_id' })
      if (error) console.error('invite cell save failed:', error.message)
    }
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: corsHeaders })
  }

  const adminClient = createClient(
    Deno.env.get('SUPABASE_URL')!,
    Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!
  )

  // deno-lint-ignore no-explicit-any
  let body: Record<string, any>
  try {
    body = await req.json()
  } catch {
    return json({ error: 'Invalid request body' }, 400)
  }

  const { action, token } = body
  const jwt = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '')
  // P1278: a sentence the database wrote for the person is shown; anything else is ours to look at.
  // deno-lint-ignore no-explicit-any
  const trouble = (e: any) => {
    if (!e?.shown) console.error('[claim-invite licensed]', e?.raw ?? e?.message ?? 'error')
    return json({ error: e?.shown ? e.message : 'That didn’t work. Try again in a minute.', code: e?.shown ? e.code : undefined }, 400)
  }
  // P1278: a signed-in account with no portal yet, without an invite.
  if (action === 'answer' || action === 'book') {
    try { const r = await handleAccount(licensedDeps(adminClient), action, body, jwt); return json(r.body, r.status) } catch (e) { return trouble(e) }
  }
  if (!token || typeof token !== 'string') {
    return json({ error: 'Missing invite token' }, 400)
  }
  // P999: 30 invite checks/claims per IP an hour (a guessing guard; real people use one link a few times).
  if (await overLimit(adminClient, 'invite-ip', limitIp(req), 30, 3600)) {
    return json({ error: 'Too many tries. Try again in an hour.' }, 429)
  }

  const { invite, reason } = await fetchInvite(adminClient, token)

  // P1184: no invite with this token → maybe a permanent team sign-up link (/join/saint-imperial).
  if (!invite && reason === 'invalid') {
    try {
      const r = await handleLink(linkDeps(adminClient), String(action ?? ''), token, body, limitIp(req), jwt)
      if (r) return json(r.body, r.status)
    } catch (e) { if (action !== 'claim_oauth') throw e; return trouble(e) }
  }
  // P1278: who sent it and for which team: is whoever uses it asked if they're licensed? VAs and admins never are.
  const askThem = async () => (invite?.role === 'agent' ? await asks(adminClient, invite.team?.id ?? null, invite.created_by) : false)

  if (action === 'check') {
    // Deliberately minimal — reveals only whether the link works and what
    // role it grants, nothing about who created it or when it expires.
    // Prompt 731: plus the address an agent-sent email invite is locked to, so
    // the Join page can prefill it. Still nothing about who sent it.
    // Prompt 781: whether it came by text (no email known: /join asks for one
    // and it gets confirmed after), and Fulfillment's live pay per cancel for
    // the perks copy. A dead link says only expired / used / invalid.
    if (!invite) return json({ valid: false, reason })
    let pay: number | null = null
    if (invite.role === 'fulfillment') {
      const { data: cfg } = await adminClient.from('recovery_config').select('pay_per_cancel_cents').limit(1).maybeSingle()
      pay = cfg?.pay_per_cancel_cents ?? null
    }
    return json({
      valid: true, role: invite.role, email: invite.invited_email ?? null,
      by_text: invite.channel === 'sms', pay_per_cancel_cents: pay,
      team: invite.team?.name ?? null, needs_code: invite.needs_code,
      team_kind: invite.team?.kind ?? null, team_owner: invite.team?.owner ?? null,
      phone_end: null,
      // P1162: the phone a text invite went to, filled in and locked on /join; Google/Apple for agent invites only.
      phone: invite.channel === 'sms' ? (invite.invited_phone ?? null) : null,
      oauth: invite.role === 'agent',
      // P1164: name + phone from an approved Saint Imperial application (only on the invite the applicant was sent).
      prefill: invite.prefill && typeof invite.prefill === 'object'
        ? { first: String(invite.prefill.first || ''), last: String(invite.prefill.last || ''), phone: String(invite.prefill.phone || '') }
        : null,
      ask_licensed: (await askThem()) === true,
    })
  }

  if (action === 'code') {
    if (!invite) return json({ error: 'This invite link is invalid, expired, or already used.' }, 400)
    if (!invite.needs_code) return json({ error: 'No code needed for this invite.' }, 400)  // P1162: always
    if ((invite.code_sent ?? 0) >= CODE_SENDS) return json({ error: 'Too many codes. Ask your team leader for a new invite.' }, 429)
    const code = String(crypto.getRandomValues(new Uint32Array(1))[0] % 1000000).padStart(6, '0')
    const { error: upErr } = await adminClient.from('rep_invites').update({
      code_hash: await codeHash(code, invite.id), code_expires_at: new Date(Date.now() + CODE_MINS * 60e3).toISOString(),
      code_tries: 0, code_sent: (invite.code_sent ?? 0) + 1,
    }).eq('id', invite.id).is('used_at', null)
    if (upErr) return json({ error: 'Couldn’t send the code. Try again.' }, 500)
    if (!(await sendCode(adminClient, invite.invited_phone, code))) return json({ error: 'Couldn’t text the code. Try again in a minute.' }, 502)
    return json({ ok: true })
  }

  if (action === 'claim') {
    if (!invite) {
      return json({ error: 'This invite link is invalid, expired, or already used.' }, 400)
    }

    // P1278: the server decides the role. A page that was changed to send one, or an answer that isn't one, is refused.
    if ('role' in body) return json({ error: 'Unknown field' }, 400)
    const said = invite.role === 'agent' ? saidIn(body.licensed) : null
    if (said === undefined) return json({ error: LICENSED.licensed, code: 'licensed' }, 400)
    const made = forNew(await askThem(), said, { team_id: invite.team?.id ?? null, by: invite.created_by, invite_id: invite.id, link_id: null })
    if (!made) return json({ error: 'Couldn’t create your account. Try again.' }, 500)

    const { full_name, email, password } = body
    const username = body.username?.trim() || null
    // P1162: a text invite's phone is the one it went to; otherwise the phone typed on the page (optional for a page
    // loaded before P1162, required by the page).
    const typedPhone = body.phone ? usPhone(body.phone) : null
    if (body.phone && !typedPhone && invite.channel !== 'sms') return json({ error: 'Type a valid US cell number.' }, 400)
    if (!full_name?.trim() || !email?.trim() || !password) {
      return json({ error: 'Missing required fields' }, 400)
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      return json({ error: 'Enter a valid email address' }, 400)
    }
    if (password.length < 8) {
      return json({ error: 'Password must be at least 8 characters' }, 400)
    }
    // P1120: a team text invite only works for the phone it went to: the code texted there.
    if (invite.needs_code) {
      const code = String(body.code ?? '').replace(/\D/g, '')
      if (!invite.code_hash || !invite.code_expires_at || new Date(invite.code_expires_at) <= new Date()) {
        return json({ error: 'Send yourself a code first.', code: 'code_needed' }, 400)
      }
      if ((invite.code_tries ?? 0) >= CODE_TRIES) return json({ error: 'Too many tries. Send a new code.', code: 'code_needed' }, 400)
      if (code.length !== 6 || (await codeHash(code, invite.id)) !== invite.code_hash) {
        await adminClient.from('rep_invites').update({ code_tries: (invite.code_tries ?? 0) + 1 }).eq('id', invite.id)
        return json({ error: 'That code isn’t right.', code: 'bad_code' }, 400)
      }
    }
    // Prompt 731: an invite an agent sent by email only works for that address.
    if (invite.invited_email && email.trim().toLowerCase() !== invite.invited_email.toLowerCase()) {
      return json({ error: 'This invite was sent to a different email address.' }, 400)
    }

    if (username) {
      // Same rule admin-create-user used to enforce for legacy usernames (Prompt 284).
      if (!/^[a-z0-9_-]+$/.test(username)) {
        return json({ error: 'Username may only contain lowercase letters, numbers, underscores, and hyphens' }, 400)
      }
      // Explicit pre-check: profiles.username is unique, and a duplicate would
      // otherwise only surface inside handle_new_user as an opaque "Database
      // error saving new user".
      const { data: existingUsername } = await adminClient
        .from('profiles')
        .select('id')
        .eq('username', username)
        .maybeSingle()
      if (existingUsername) {
        return json({ error: 'That username is already taken.' }, 400)
      }
    }

    // Prompt 770: take the invite first, in one conditional update, so two
    // claims of the same link at once can't both make an account. Released
    // again below if the account can't be made.
    const { data: taken } = await adminClient
      .from('rep_invites')
      .update({ used_at: new Date().toISOString() })
      .eq('id', invite.id)
      .is('used_at', null)
      .gt('expires_at', new Date().toISOString())
      .select('id')
      .maybeSingle()
    if (!taken) {
      return json({ error: 'This invite link is invalid, expired, or already used.' }, 400)
    }

    // The handle_new_user trigger creates the profiles row. Its role comes
    // from pending_signups, which only the service role can write (Prompt
    // 787, migration 160: app_metadata isn't on the row yet when the trigger
    // runs). The trigger ignores a role in user_metadata (Prompt 770), so a
    // plain public sign-up can't pick one.
    const cleanEmail = email.trim().toLowerCase()
    const { error: pendErr } = await adminClient.from('pending_signups')
      .upsert({ email: cleanEmail, role: invite.role, created_at: new Date().toISOString(), ...made.row })
    if (pendErr) {
      await adminClient.from('rep_invites').update({ used_at: null }).eq('id', invite.id).is('used_by', null)
      console.error('pending_signups upsert failed:', pendErr.message)
      return json({ error: 'Couldn’t create your account. Try again.' }, 500)
    }

    // email_confirm: true — no email provider is configured yet (Resend setup
    // pending), so accounts are auto-confirmed and can log in immediately.
    const { data, error } = await adminClient.auth.admin.createUser({
      email: cleanEmail,
      password,
      email_confirm: true,
      ...(made.recruit ? { role: 'recruit' } : null),
      app_metadata: { role: made.recruit ? 'recruit' : invite.role },
      user_metadata: { full_name: full_name.trim(), role: made.recruit ? 'recruit' : invite.role, ...(username ? { username } : {}) },
    })
    if (error) {
      await adminClient.from('pending_signups').delete().eq('email', cleanEmail)
      await adminClient.from('rep_invites').update({ used_at: null }).eq('id', invite.id).is('used_by', null)
      const msg = /already.*registered|already.*exists/i.test(error.message)
        ? 'An account with this email already exists.'
        : error.message
      return json({ error: msg }, 400)
    }

    // Hierarchy (Prompt 326): whoever's link this was becomes the new
    // account's direct upline. handle_new_user already created the profiles
    // row from the metadata above, so this is an update, not an insert.
    // Non-fatal — a missing upline shows up as an unparented node on the
    // Hierarchy page, which is fixable there; failing the whole signup over
    // it would be worse.
    // Prompt 731: admin-made links only. An invite an agent sent from the
    // account menu (channel set) carries no tie at all — no team, no upline —
    // so the inviter can never see the new agent's bookings (can_view_agent /
    // upline_of never reach them).
    // P1004: an admin has no upline (admins see everything; the owner is not Jordan's upline).
    // P1278: no team, no calling number for someone who isn't an agent. Their upline and phone, like everyone's.
    await applyInvite(adminClient, made.recruit ? { ...invite, role: 'recruit', team: null } : invite, data.user.id, typedPhone)

    // Prompt 781: a text invite never knew this email, so it starts
    // unconfirmed: a confirm link goes out now, the portal shows a banner, and
    // Forgot password won't mail it until the link is clicked (account-email).
    // They're still signed straight in. Non-fatal: the banner can resend.
    if (invite.channel === 'sms') {
      const { error: pendErr } = await adminClient.from('profiles')
        .update({ email_confirm_pending: true }).eq('id', data.user.id)
      if (pendErr) console.error('email_confirm_pending update failed:', pendErr.message)
      else await sendConfirmEmail(adminClient, data.user.id, email.trim().toLowerCase())
    }

    // Single-use: already taken above; record who used it.
    const { error: usedError } = await adminClient
      .from('rep_invites')
      .update({ used_by: data.user.id })
      .eq('id', invite.id)
    if (usedError) console.error('rep_invites used_at update failed:', usedError.message)
    if (made.ask) await settle(licensedDeps(adminClient), data.user.id, said)

    return json({ success: true })
  }

  // P1162: Google / Apple from an invite. Step 1, before leaving for Google/Apple: hold one new account.
  if (action === 'oauth_start') {
    if (!invite) return json({ error: 'This invite link is invalid, expired, or already used.' }, 400)
    if (invite.role !== 'agent') return json({ error: 'Use your email and a password for this invite.' }, 400)
    const { count } = await adminClient.from('invite_oauth_holds').select('id', { count: 'exact', head: true }).eq('invite_id', invite.id)
    if ((count ?? 0) >= HOLDS_PER_INVITE) return json({ error: 'Too many tries. Use your email and a password instead.' }, 429)
    // P1170 (M1): an email-locked invite's hold carries that address; handle_new_user gives it only to that account.
    const lockedTo = invite.invited_email ? String(invite.invited_email).trim().toLowerCase() : null
    const { error: holdErr } = await adminClient.from('invite_oauth_holds').insert({ invite_id: invite.id, email: lockedTo })
    if (holdErr) { console.error('oauth hold failed:', holdErr.message); return json({ error: 'That didn’t work. Try again.' }, 500) }
    return json({ ok: true })
  }

  // Step 2, back from Google/Apple and signed in: this account takes the invite.
  if (action === 'claim_oauth') {
    const { data: who } = jwt ? await adminClient.auth.getUser(jwt) : { data: null }
    const user = who?.user
    if (!user) return json({ error: 'Sign in again to finish joining.' }, 401)
    const { data: prof } = await adminClient.from('profiles').select('id, role, signup_source, deleted_at').eq('id', user.id).maybeSingle()
    if (!prof || prof.deleted_at) return json({ error: 'Sign in again to finish joining.' }, 401)
    const needs = async (sms: boolean) => {
      const { data: p } = await adminClient.from('profiles').select('full_name, phone').eq('id', user.id).maybeSingle()
      const n = String(p?.full_name ?? '').trim()
      const realName = !!n && !n.includes('@') && n !== 'New user' && n.split(/\s+/).length >= 2
      return { ok: true, need_name: !realName, need_phone: !sms && !p?.phone }
    }
    // A reload after the claim: the same answer.
    const { data: mine } = await adminClient.from('rep_invites').select('id, channel').eq('token', token).eq('used_by', user.id).maybeSingle()
    if (mine) return json(prof.role === 'recruit' ? { ok: true, role: 'recruit' } : await needs(mine.channel === 'sms'))
    if (!invite) return json({ error: 'This invite link is invalid, expired, or already used.' }, 400)
    const locked = !!invite.invited_email && String(user.email ?? '').trim().toLowerCase() !== String(invite.invited_email).trim().toLowerCase()
    // P1278: an account with no portal yet, new or not ("I already have a leader"): the question, then the team or the recruit portal.
    if (invite.role === 'agent' && prof.role === 'recruit') {
      if (locked) return json({ error: 'This invite was sent to a different email address.', code: 'email' }, 400)
      const now = () => new Date().toISOString()
      try {
        const r = await answerInvite(licensedDeps(adminClient), user.id, {
          team_id: invite.team?.id ?? null, by: invite.created_by, invite_id: invite.id, link_id: null, phone: invite.channel === 'sms' ? usPhone(invite.invited_phone) : null,
          take: async () => !!(await adminClient.from('rep_invites').update({ used_at: now(), used_by: user.id }).eq('id', invite.id).is('used_at', null).gt('expires_at', now()).select('id').maybeSingle()).data,
          back: async () => { await adminClient.from('rep_invites').update({ used_at: null, used_by: null }).eq('id', invite.id).eq('used_by', user.id) },
          join: () => applyInvite(adminClient, invite, user.id, null),
        }, body)
        return json(r.body, r.status)
      } catch (e) { return trouble(e) }
    }
    if (invite.role !== 'agent' || prof.role !== 'agent') return json({ error: 'This account can’t take this invite. Use your email and a password instead.' }, 400)
    const fresh = Date.now() - new Date(user.created_at).getTime() < FRESH_MINS * 60e3
    const { count: usedBefore } = await adminClient.from('rep_invites').select('id', { count: 'exact', head: true }).eq('used_by', user.id)
    if (!fresh || (usedBefore ?? 0) > 0) {
      return json({ error: 'This Google or Apple account already has an Ohvara account. Sign in to it, or use a different account to join.', code: 'existing' }, 400)
    }
    // P1170 (M1): an invite an agent sent by email only works for that address, same words as the password path (P731).
    if (locked) return json({ error: 'This invite was sent to a different email address.', code: 'email' }, 400)
    // P1278: "Not yet" never goes on a team as an agent, however this account came to be one.
    const said = saidIn(body.licensed)
    if (said === false || said === undefined) return json({ error: said === false ? LICENSED.agent : LICENSED.licensed }, 400)
    // P1170 (M1): the account must have been made from a hold (handle_new_user marks the hold with it), and this claim
    // uses that hold up. This invite's own hold first. A sign-up-page account (sign-up open, P999) has no hold.
    let holdId: string | null = null
    if (prof.signup_source !== 'self') {
      const { data: holds } = await adminClient.from('invite_oauth_holds').select('id, invite_id')
        .eq('used_by', user.id).is('claimed_at', null)
      const hold = (holds ?? []).find(h => h.invite_id === invite.id) ?? (holds ?? [])[0]
      if (!hold) return json({ error: 'Start again from your invite link.', code: 'no_hold' }, 400)
      const { data: held } = await adminClient.from('invite_oauth_holds').update({ claimed_at: new Date().toISOString() })
        .eq('id', hold.id).is('claimed_at', null).select('id').maybeSingle()
      if (!held) return json({ error: 'Start again from your invite link.', code: 'no_hold' }, 400)
      holdId = held.id
    }
    const { data: taken } = await adminClient.from('rep_invites').update({ used_at: new Date().toISOString(), used_by: user.id })
      .eq('id', invite.id).is('used_at', null).gt('expires_at', new Date().toISOString()).select('id').maybeSingle()
    if (!taken) {
      if (holdId) await adminClient.from('invite_oauth_holds').update({ claimed_at: null }).eq('id', holdId)
      return json({ error: 'This invite link is invalid, expired, or already used.' }, 400)
    }
    if (prof.signup_source === 'self') {
      const { error: srcErr } = await adminClient.from('profiles').update({ signup_source: 'invite' }).eq('id', user.id)
      if (srcErr) console.error('signup_source update failed:', srcErr.message)
    }
    await applyInvite(adminClient, invite, user.id, null)
    if (said === true && (await askThem()) === true) {
      const d = licensedDeps(adminClient)
      try { await d.rpc('licensed_set', { p_user: user.id, p_licensed: true, p_how: 'invite' }) } catch (e) { d.log(`set: ${e instanceof Error ? e.message : 'error'}`) }
      await settle(d, user.id, true)
    }
    return json(await needs(invite.channel === 'sms'))
  }

  return json({ error: 'Unknown action' }, 400)
})
