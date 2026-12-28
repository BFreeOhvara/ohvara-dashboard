// account-email — Prompt 781. The email side of sign-in that Supabase Auth
// can't do on its own here.
//
// Deployed with verify_jwt DISABLED (reset + confirm run signed out; resend
// checks the JWT itself):
//   supabase functions deploy account-email --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
//   { action: 'reset', email, redirect_to? } → { ok: true }, always the same
//     answer. Sends Supabase's own reset email only when the address belongs
//     to an account whose email is confirmed (not a text-invite account that
//     hasn't clicked its confirm link, not a legacy @ohvara.internal one).
//     A self-signup account still waiting on its link does get it: the mail
//     only reaches the real inbox owner, so a stranger who registers someone
//     else's email can't lock that person out.
//   { action: 'confirm', token }             → { ok: true, open? } | { error } — the /confirm-email link
//     P1278: a recruit portal can wait for this (licensed_confirm). In the browser they signed up in, it opens there. Anywhere else, open = a one-time
//     link to it, where they pick a password: whoever has the inbox may not be whoever made the account. The same link gives another one until they
//     have, because some mail programs open links first.
//   { action: 'resend' } + Authorization     → { ok: true } | { error } — the banner's "Send again"
//   { action: 'verify_password', password } + Authorization → { ok } — P1007: Settings' "current password"
//     check. Supabase's bot check refuses a browser sign-in without a Turnstile token; the service key
//     is let through, so the check runs here, only for the signed-in caller's own email.
//   P1007: 'reset' from a signed-in caller for their own email (Settings' Forgot password) also uses
//     the service key, so it needs no token. Signed-out resets still pass the caller's token.
import { createClient } from 'npm:@supabase/supabase-js'
import { sendConfirmEmail, sha256Hex, appUrl } from '../_shared/confirmEmail.ts'
import { limitIp } from '../_shared/ipLimit.ts'
import { overLimit } from '../_shared/rateHit.ts'
import { passwordSession } from '../_shared/signedIn.ts'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const URL_ = Deno.env.get('SUPABASE_URL')!
const db = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/
const likeEscape = (s: string) => s.replace(/[\\%_]/g, m => `\\${m}`)
const RESEND_PER_HOUR = 3
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!

// The signed-in caller, or null (signed out / anon key / bad token).
async function caller(req: Request) {
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  if (!jwt) return null
  const { data } = await db.auth.getUser(jwt)
  return data?.user?.email ? data.user : null
}
// A client that keeps nothing. With the service key Supabase skips its bot check (P1007).
const bare = (key: string) => createClient(URL_, key, { auth: { persistSession: false, autoRefreshToken: false } })

// Reset links may only point back at the portal (Supabase also checks its own allow list).
function safeRedirect(raw: unknown) {
  const base = appUrl()
  try {
    const u = new URL(String(raw))
    const ok = u.origin === new URL(base).origin || u.hostname === 'localhost' || u.hostname === '127.0.0.1'
      || u.hostname === 'ohvara-dashboard.vercel.app'
    if (ok && u.pathname === '/reset-password') return u.toString()
  } catch { /* fall through */ }
  return `${base}/reset-password`
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  let body: Record<string, unknown>
  try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) }

  try {
    if (body.action === 'reset') {
      const email = String(body.email ?? '').trim().toLowerCase()
      if (!EMAIL_RE.test(email)) return json({ error: "Enter your account's email" }, 400)
      // P1141: with the bot check on, a signed-out reset with no token used to answer "sent" and send nothing
      // (Supabase refused it quietly). Now it says captcha_failed so the page asks for another try. Checked before
      // any lookup, so the answer is the same for every email. A signed-in agent resetting their own email is exempt
      // (that path uses the service key, P1007).
      if (Deno.env.get('TURNSTILE_SECRET') && !(typeof body.captcha_token === 'string' && body.captcha_token)) {
        const me = await caller(req)
        if (!me || String(me.email).toLowerCase() !== email) return json({ error: 'captcha_failed' }, 400)
      }
      // P999: 5 resets per IP and 3 per email an hour. Over the limit gets the same answer and sends nothing.
      if (await overLimit(db, 'reset-ip', limitIp(req), 5, 3600) || await overLimit(db, 'reset-email', email, 3, 3600)) return json({ ok: true })
      const { data: rows } = await db.from('profiles')
        .select('id, email_confirm_pending, is_active').ilike('email', likeEscape(email)).limit(1)
      const p = rows?.[0]
      // Its own read, only for a pending account: every other reset keeps
      // working whether or not signup_source is on the database yet.
      let mayReset = !p?.email_confirm_pending
      if (p?.email_confirm_pending) {
        // P1278: a recruit too, from a text invite or a team link: whoever has that inbox can open their portal from the confirm link anyway
        const { data: s } = await db.from('profiles').select('signup_source, role').eq('id', p.id).maybeSingle()
        mayReset = s?.signup_source === 'self' || s?.role === 'recruit'
      }
      if (p && mayReset && p.is_active !== false && !email.endsWith('@ohvara.internal')) {
        // Supabase's own recovery mail (its sender, its per-address limits), as before.
        const me = await caller(req)
        const own = !!me && String(me.email).toLowerCase() === email
        const { error } = await bare(own ? SERVICE_KEY : Deno.env.get('SUPABASE_ANON_KEY')!).auth.resetPasswordForEmail(email, {
          redirectTo: safeRedirect(body.redirect_to),
          captchaToken: typeof body.captcha_token === 'string' && body.captcha_token ? body.captcha_token : undefined, // P999
        })
        if (error) console.error('[account-email] reset:', error.status ?? '', error.code ?? error.name)
      }
      return json({ ok: true })
    }

    if (body.action === 'confirm') {
      const token = String(body.token ?? '')
      if (!token || token.length > 100) return json({ error: 'invalid' }, 400)
      const hash = await sha256Hex(token)
      const now = new Date().toISOString()
      const { data: row } = await db.from('email_confirm_tokens')
        .update({ used_at: now }).eq('token_hash', hash).is('used_at', null).gt('expires_at', now)
        .select('user_id').maybeSingle()
      // P1278: trouble here never stops a confirm
      const portal = async (id: string, again: boolean) => {
        try {
          const me = again ? null : await caller(req)
          const session = me?.id === id ? passwordSession((req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, ''), body.here) : null
          const { data, error } = await db.rpc('licensed_confirm', { p_user: id, p_session: session, p_again: again })
          if (error) throw error
          return typeof data?.open === 'string' ? { open: data.open } : null
        } catch (err) { console.error('[account-email] licensed_confirm:', (err as Error)?.message ?? 'error'); return null }
      }
      if (!row) {
        const { data: seen } = await db.from('email_confirm_tokens').select('user_id, used_at, expires_at').eq('token_hash', hash).maybeSingle()
        const again = seen?.used_at && seen.expires_at > now ? await portal(seen.user_id, true) : null
        if (again) return json({ ok: true, ...again })
        return json({ error: seen?.used_at ? 'used' : seen ? 'expired' : 'invalid' }, 400)
      }
      const { error } = await db.from('profiles').update({ email_confirm_pending: false }).eq('id', row.user_id)
      if (error) throw error
      return json({ ok: true, ...(await portal(row.user_id, false)) })
    }

    if (body.action === 'resend') {
      const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
      const { data: u } = await db.auth.getUser(jwt)
      if (!u?.user?.email) return json({ error: 'Unauthorized' }, 401)
      const { data: p } = await db.from('profiles').select('email_confirm_pending, role').eq('id', u.user.id).maybeSingle()
      if (!p?.email_confirm_pending) {
        // P1278: tapped on another device before, or on an invite that never asked. Their portal can still wait for it.
        const { data: l } = p?.role === 'recruit' ? await db.from('licensed_answers').select('own, proven').eq('user_id', u.user.id).maybeSingle() : { data: null }
        if (!l?.own || l.proven) return json({ ok: true, already: true })
      }
      const since = new Date(Date.now() - 3600e3).toISOString()
      const { count } = await db.from('email_confirm_tokens').select('token_hash', { count: 'exact', head: true })
        .eq('user_id', u.user.id).gte('created_at', since)
      if ((count ?? 0) >= RESEND_PER_HOUR) return json({ error: 'You just asked for a few. Try again in an hour.' }, 429)
      const sent = await sendConfirmEmail(db, u.user.id, u.user.email)
      return sent ? json({ ok: true }) : json({ error: "Couldn't send that. Try again." }, 502)
    }

    if (body.action === 'verify_password') {
      const me = await caller(req)
      if (!me) return json({ error: 'Unauthorized' }, 401)
      const password = String(body.password ?? '')
      if (!password || password.length > 200) return json({ ok: false })
      // 10 tries per account an hour; over it answers "not your password" and checks nothing.
      if (await overLimit(db, 'pwcheck-user', me.id, 10, 3600)) return json({ ok: false, limited: true })
      const { data, error } = await bare(SERVICE_KEY).auth.signInWithPassword({ email: String(me.email), password })
      const ok = !error && data?.user?.id === me.id
      // Drop the session this check made (the caller's own session is untouched).
      if (data?.session?.access_token) await db.auth.admin.signOut(data.session.access_token, 'local').catch(() => {})
      return json({ ok })
    }

    return json({ error: 'Unknown action' }, 400)
  } catch (err) {
    console.error('[account-email]', err instanceof Error ? err.message : String(err))
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
})
