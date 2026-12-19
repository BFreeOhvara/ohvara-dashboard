// recruit-call — P1211. The applicant's recruitment call on saintimperialgroup.com: see the open times, book, move,
// cancel (with the private link team-apply hands back), plus pg_cron's email sweep. No login.
//
// Deployed with verify_jwt OFF (a public page; the link is the key):
//   supabase functions deploy recruit-call --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
//   POST { action: 'view', t }               → { first, team, minutes, closed, call: { at, minutes, tz, past } | null, slots: [iso] }
//   POST { action: 'book', t, at, tz? }      → { ok, at, minutes, moved, emailed }   books or moves; confirmation email + .ics
//   POST { action: 'cancel', t, tz? }        → { ok }                                cancels; "canceled" email
//   POST { action: 'nudge', t }             → { ok, sent }                          P1216: closed the dialog without booking → one "pick your time" email (max 1/day)
//   POST { action: 'sweep' } + x-ohvara-cron → emails due (confirmations not sent yet, 1-hour reminders)
//   → { error, code? } 400                   bad link, time taken, closed, too many tries
// Email: Resend (RESEND_API_KEY, INVITE_FROM_EMAIL's address, sent as "Saint Imperial Group"). SITE_URL (optional):
// the site the reschedule link points at (default https://saintimperialgroup.com).
import { createClient } from 'npm:@supabase/supabase-js'
import { handle, type Deps } from './core.ts'
import { overLimit } from '../_shared/rateHit.ts'
import { isCron } from '../_shared/cronAuth.ts'

// The same sites team-apply allows (the booking step runs on the site right after the application).
const ALLOWED = [
  /^https:\/\/(www\.)?saintimperialgroup\.com$/,
  /^https:\/\/saint-imperial\.vercel\.app$/,
  /^https:\/\/saint-imperial-[\w-]+-ohvara\.vercel\.app$/,
  /^https:\/\/(www\.)?ohvara\.com$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
]
const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && ALLOWED.some(r => r.test(origin)) ? origin : 'https://saintimperialgroup.com',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
})

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const RESEND = Deno.env.get('RESEND_API_KEY')
const FROM_RAW = Deno.env.get('INVITE_FROM_EMAIL') ?? ''
const FROM_ADDR = (/<([^>]+)>/.exec(FROM_RAW)?.[1] ?? FROM_RAW).trim()
const FROM = FROM_ADDR ? `Saint Imperial Group <${FROM_ADDR}>` : ''
const SITE = Deno.env.get('SITE_URL') || 'https://saintimperialgroup.com'

const clientIp = (h: Headers) => h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('cf-connecting-ip') || h.get('x-real-ip') || null

Deno.serve(async req => {
  const headers = cors(req.headers.get('origin'))
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  let body: unknown
  try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid request body' }, 400)
  const deps: Deps = {
    rpc: async (fn, args) => { const { data, error } = await db.rpc(fn, args); return { data, error: error ? { message: error.message, hint: error.hint ?? undefined } : null } },
    send: RESEND && FROM ? async m => {
      const r = await fetch('https://api.resend.com/emails', {
        method: 'POST', headers: { Authorization: `Bearer ${RESEND}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({ from: FROM, to: [m.to], subject: m.subject, html: m.html, text: m.text,
          ...(m.ics ? { attachments: [{ filename: 'call.ics', content: btoa(m.ics), content_type: 'text/calendar' }] } : {}) }),
      })
      if (!r.ok) console.error('[recruit-call] resend', r.status)
      return r.ok
    } : null,
    overLimit: (bucket, key, max, seconds) => overLimit(db, bucket, key, max, seconds),
    isCron: () => isCron(req, db),
    app: async token => {
      const { data, error } = await db.from('team_applications').select('first_name, email').eq('book_token', token).maybeSingle()
      if (error || !data) return null
      return { first: data.first_name as string, email: data.email as string }
    },
    site: SITE,
    log: m => console.error('[recruit-call]', m),
  }
  try {
    const r = await handle(deps, body as Record<string, unknown>, clientIp(req.headers))
    return json(r.body, r.status)
  } catch (err) {
    // Error text only: never the name, email or link.
    console.error('[recruit-call]', err instanceof Error ? err.message : String(err))
    return json({ error: 'Something went wrong. Try again in a minute.' }, 500)
  }
})
