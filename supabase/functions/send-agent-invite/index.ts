// send-agent-invite — Prompt 731. An agent invites another agent from the
// account menu ("Invite an agent"); Ohvara sends a personal single-use
// /join/<token> link by text or email and the agent never sees it.
//
// Deployed with verify_jwt ON (called from the signed-in app):
//   supabase functions deploy send-agent-invite --project-ref jjextitmbptoaolacocs
//
//   { action: 'status' }                    → { email, sms } — which channels can send
//   { action: 'send', channel, to, role?, team? } → { ok: true } (nothing else, ever); role: admin only (P762);
//                                             team: true = a Team Leader's invite onto their team (P1120), or an
//                                             admin's onto our own team, sent from its owner (P1285)
//                                             role 'admin' only from the owner (P1004)
//
// Email: Resend (RESEND_API_KEY, INVITE_FROM_EMAIL on a Resend-verified domain).
// Text: the same Twilio account/number as recovery-sms, and only once
// recovery_config.sms_live is on (the number is SMS-capable and A2P-registered).
// All the rules live in logic.ts; this file wires the database, env and fetch.
import { createClient } from 'npm:@supabase/supabase-js'
import { isLockedSelfSignup } from '../_shared/portalAccess.ts'
import { handle, type Channel, type Deps } from './logic.ts'
import { lookOnly } from '../_shared/ghost.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

const destColumn = (c: Channel) => (c === 'email' ? 'invited_email' : 'invited_phone')
const likeEscape = (s: string) => s.replace(/[\\%_]/g, m => `\\${m}`)

const deps: Deps = {
  env: {
    resendKey: Deno.env.get('RESEND_API_KEY'),
    fromEmail: Deno.env.get('INVITE_FROM_EMAIL'),
    twilioSid: Deno.env.get('RECOVERY_TWILIO_ACCOUNT_SID') ?? Deno.env.get('CALLER_ID_TWILIO_ACCOUNT_SID'),
    twilioToken: Deno.env.get('RECOVERY_TWILIO_AUTH_TOKEN') ?? Deno.env.get('CALLER_ID_TWILIO_AUTH_TOKEN'),
    twilioService: Deno.env.get('TWILIO_MESSAGING_SERVICE_SID'),
    appUrl: Deno.env.get('PUBLIC_APP_URL'),
  },
  async caller(jwt) {
    const { data } = await db.auth.getUser(jwt)
    if (!data?.user) return null
    // P1004: '*' so is_owner is read once migration 275 is on (and nothing breaks before it).
    const { data: p } = await db.from('profiles').select('*').eq('id', data.user.id).maybeSingle()
    // Prompt 775 — an App Review sample account can't send real invites (treated as access off).
    return { id: data.user.id, role: p?.role ?? null, is_active: p?.is_demo ? false : (p?.is_active ?? null), full_name: p?.full_name ?? null, is_owner: p?.is_owner === true }
  },
  lockedSelfSignup: userId => isLockedSelfSignup(db, userId),
  async smsLive() {
    // Prompt 776 — invite texts aren't in the A2P campaign yet, so they need
    // their own switch on top of sms_live.
    const { data } = await db.from('recovery_config').select('sms_live, invite_sms_live').maybeSingle()
    return !!data?.sms_live && !!data?.invite_sms_live
  },
  async countSent(createdBy, since, dest) {
    let q = db.from('rep_invites').select('id', { count: 'exact', head: true })
      .eq('created_by', createdBy).gte('created_at', since)
    if (dest) q = q.eq(destColumn(dest.channel), dest.to)
    const { count, error } = await q
    if (error) throw error
    return count ?? 0
  },
  async emailHasAccount(email) {
    // profiles.email mirrors auth.users.email (handle_new_user); case-insensitive exact match.
    // P1017: a deleted account never holds its email (its row is anonymised; the login is soft-deleted).
    const { data, error } = await db.from('profiles').select('id, role').ilike('email', likeEscape(email)).is('deleted_at', null).limit(1)
    if (error) throw error
    const who = data?.[0]
    if (who?.role !== 'recruit') return !!who
    // P1278: they made an account before they were licensed and have no portal yet. An invite is how they get one: they open it on the account they have.
    const { data: portal, error: portalError } = await db.from('team_path').select('person_id').eq('user_id', who.id).limit(1)
    if (portalError) throw portalError
    return (portal?.length ?? 0) > 0
  },
  async expireLive(createdBy, dest, at) {
    const { error } = await db.from('rep_invites').update({ expires_at: at })
      .eq('created_by', createdBy).eq(destColumn(dest.channel), dest.to)
      .is('used_at', null).gt('expires_at', at)
    if (error) throw error
  },
  async insertInvite(row) {
    const { data, error } = await db.from('rep_invites').insert(row).select('id').single()
    if (error) throw error
    return data.id
  },
  async deleteInvite(id) {
    const { error } = await db.from('rep_invites').delete().eq('id', id)
    if (error) console.error('[send-agent-invite] cleanup failed:', error.message)
  },
  async teamLedBy(userId) {
    const { data, error } = await db.rpc('agent_team_led_by', { p_user: userId })
    if (error) throw error
    return (data as string | null) ?? null
  },
  // P1285: an admin runs our own team too (migration 410).
  async teamRunBy(userId) {
    const { data, error } = await db.rpc('team_run_by', { p_user: userId })
    if (error) throw error
    return (data as string | null) ?? null
  },
  // P1164: Saint Imperial page applications (migration 327).
  async application(id) {
    const { data, error } = await db.from('team_applications')
      .select('id, team_id, first_name, last_name, email, phone, status').eq('id', id).maybeSingle()
    if (error) throw error
    return data
  },
  async decideApplication(id, status, by) {
    const { data, error } = await db.from('team_applications')
      .update({ status, decided_by: by, decided_at: new Date().toISOString() })
      .eq('id', id).eq('status', 'pending').select('id')
    if (error) throw error
    return (data?.length ?? 0) > 0
  },
  async settleApplication(id, inviteId) {
    const row = inviteId ? { invite_id: inviteId } : { status: 'pending', decided_by: null, decided_at: null, invite_id: null }
    const { error } = await db.from('team_applications').update(row).eq('id', id)
    if (error) console.error('[send-agent-invite] application update failed:', error.message)
  },
  // P1300: a team that asks "Are you licensed?" takes both, and both get their page.
  async openTo(teamId, by) {
    const { data, error } = await db.rpc('licensed_ask_on', { p_team: teamId, p_by: by })
    if (error) { console.error('licensed_ask_on failed:', error.code ?? error.message); return false }
    return data === true
  },
  async teamLeader(teamId) {
    const { data: t, error } = await db.from('agent_teams').select('leader_id').eq('id', teamId).eq('active', true).maybeSingle()
    if (error) throw error
    if (!t?.leader_id) return null
    const { data: p } = await db.from('profiles').select('id, full_name').eq('id', t.leader_id).maybeSingle()
    return p ? { id: p.id, full_name: p.full_name ?? null } : null
  },
  fetch: (...a) => fetch(...a),
  randomBytes(n) { const b = new Uint8Array(n); crypto.getRandomValues(b); return b },
  now: () => new Date(),
  log: m => console.error('[send-agent-invite]', m),
}

Deno.serve(lookOnly(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) }
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  try {
    const r = await handle(deps, jwt, body)
    return json(r.body, r.status)
  } catch (err) {
    // Never the destination or token — only the error text.
    console.error('[send-agent-invite]', err instanceof Error ? err.message : String(err))
    return json({ error: "Couldn't send that. Try again." }, 500)
  }
}, b => ['status'].includes(b?.action)))
