// look-only-mail (P1288). What it does is in core.ts; this wires Deno. It checks who asks by itself, so:
//   supabase functions deploy look-only-mail --no-verify-jwt
import { createClient } from 'npm:@supabase/supabase-js'
import { handle } from './core.ts'
import { appUrl } from '../_shared/confirmEmail.ts'
import { isCron } from '../_shared/cronAuth.ts'
import { limitIp } from '../_shared/ipLimit.ts'
import { overLimit } from '../_shared/rateHit.ts'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false, autoRefreshToken: false } })
const stop = (e: { message?: string } | null) => { if (e) throw new Error(e.message || 'no answer') }

Deno.serve(async req => {
  try {
    return await handle(req, {
      server: r => isCron(r, db),
      async waiting(id) {
        let q = db.from('profiles').select('id, email, username').eq('ghost', true).is('ghost_real_at', null).eq('is_active', true).is('deleted_at', null)
        if (id) q = q.eq('id', id)
        const { data, error } = await q; stop(error)
        return data ?? []
      },
      async move(id, to) { const { error } = await db.auth.admin.updateUserById(id, { email: to, email_confirm: true }); stop(error) },      // sync_profile_email writes it on the profile
      async keep(id, hash, until) {
        stop((await db.from('email_confirm_tokens').delete().eq('user_id', id)).error)                                                         // an older email's link stops working
        stop((await db.from('email_confirm_tokens').insert({ token_hash: hash, user_id: id, expires_at: until })).error)
      },
      async find(hash) { const { data, error } = await db.from('email_confirm_tokens').select('user_id, expires_at').eq('token_hash', hash).maybeSingle(); stop(error); return data },
      async oneSignIn(email) { const { data, error } = await db.auth.admin.generateLink({ type: 'recovery', email }); stop(error); return data!.properties!.hashed_token },
      tooMany: r => overLimit(db, 'lookmail-ip', limitIp(r), 20, 3600),
      async mail(to, m) {
        const key = Deno.env.get('RESEND_API_KEY'), from = Deno.env.get('INVITE_FROM_EMAIL')
        if (!key || !from) { console.error('[look-only-mail] no sender set up'); return false }
        const r = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ from, to: [to], subject: m.subject, html: m.html, text: m.text }) })
        if (!r.ok) console.error('[look-only-mail] resend', r.status)
        return r.ok
      },
      base: appUrl(),
      now: () => Date.now(),
    })
  } catch (e) {
    console.error('[look-only-mail]', e instanceof Error ? e.message : 'error')
    return new Response(JSON.stringify({ error: 'Something went wrong. Try again.' }), { status: 500, headers: { 'Content-Type': 'application/json', 'Access-Control-Allow-Origin': '*' } })
  }
})
