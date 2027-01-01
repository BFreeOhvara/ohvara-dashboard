// team-apply — P1164. The Saint Imperial recruiting page's Apply form (ohvara.com/saint-imperial). No login.
//
// Deployed with verify_jwt OFF (a public form):
//   supabase functions deploy team-apply --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
//   POST { first, last, email, phone, state (2 letters), licensed (bool), years, note?, source?, turnstile,
//          path? ('licensed' | 'getting_licensed' | 'team'), utm? { source, medium, campaign, content, term, landing, referrer } }
//     → { ok: true, book?: token, booked?: at }   P1211: book = their private link to pick a call time (recruit-call);
//                      booked = they already have a call. Then: saved as a team application on our house team (migration 327, team_application_add), which
//                      alerts every Team Leader (P1210) and every admin (bell + push + email). Over the limits: same answer, not saved.
//   POST { action: 'link', link } → { ok: true, name, first, team } | { ok: false }   P1225: whose link is /join/<link>?
//   POST { ...the form, link, course_start? (YYYY-MM-DD) } → { ok: true, invited: 'Nate', go?, mailed? }   P1225: signed up with a leader's
//                      link: no call to book, straight to that leader (migration 357). Link off or old → as the normal form.
//                      P1300: go = their own page, open it now (two hours, once). mailed = it comes by email. Neither = the team has no pages.
//     → { error } 400  a field is missing or wrong, or the Turnstile check failed
// TURNSTILE_SECRET (already set for sign-up): every application must pass the Turnstile check.
import { createClient } from 'npm:@supabase/supabase-js'
import { handle, type Deps } from './core.ts'
import { overLimit } from '../_shared/rateHit.ts'

// The page is its own Vercel project, live at saintimperialgroup.com (P1195; saint-imperial.vercel.app now 301s there,
// team previews still serve it). ohvara.com stays allowed in case the page is ever served there.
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
const secret = Deno.env.get('TURNSTILE_SECRET') ?? ''

const deps: Deps = {
  overLimit: (bucket, key, max, seconds) => overLimit(db, bucket, key, max, seconds),
  async add(a) {
    const { data, error } = await db.rpc('team_application_add', {
      p_first: a.first, p_last: a.last, p_email: a.email, p_phone: a.phone, p_state: a.state,
      p_licensed: a.licensed, p_years: a.years, p_note: a.note, p_source: a.source,
      p_path: a.path, p_utm: a.utm,  // P1210 (migration 350)
    })
    if (error) throw new Error(error.message)
    return data as { ok: boolean; again?: boolean }
  },
  async bookToken(email) {
    const { data, error } = await db.rpc('recruit_book_token', { p_email: email })  // P1211 (migration 351)
    if (error) throw new Error(error.message)
    return data as { token?: string; booked?: boolean; at?: string }
  },
  async linkView(slug) {
    const { data, error } = await db.rpc('leader_link_view', { p_slug: slug })  // P1225 (migration 357)
    if (error) { console.error('[team-apply] link:', error.message); return { ok: false } }  // the normal form still works
    return data as { ok: boolean; name?: string; first?: string; team?: string }
  },
  async linkApply(slug, a, courseStart, screen) {
    const { data, error } = await db.rpc('leader_link_start', { p_screen: screen, p: {
      slug, first: a.first, last: a.last, email: a.email, phone: a.phone, state: a.state, licensed: a.licensed, years: a.years, note: a.note, path: a.path, course_start: courseStart,
    } })  // P1300 (migration 419)
    if (error) throw new Error(error.message)
    return data as { ok: boolean; link?: boolean; first?: string; page?: string; raw?: string }
  },
  portal: (Deno.env.get('PUBLIC_APP_URL') || 'https://portal.ohvara.com').replace(/\/$/, ''),
  log: m => console.error('[team-apply]', m),
}
if (secret) {
  deps.verifyCaptcha = async (token, ip) => {
    const form = new FormData()
    form.append('secret', secret)
    form.append('response', token)
    if (ip) form.append('remoteip', ip)
    const r = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form })
    const j = await r.json().catch(() => ({}))
    return j?.success === true
  }
}

const clientIp = (h: Headers) => h.get('x-forwarded-for')?.split(',')[0]?.trim() || h.get('cf-connecting-ip') || h.get('x-real-ip') || null

Deno.serve(async req => {
  const headers = cors(req.headers.get('origin'))
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  let body: unknown
  try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid request body' }, 400)
  try {
    const r = await handle(deps, body as Record<string, unknown>, clientIp(req.headers))
    return json(r.body, r.status)
  } catch (err) {
    // Error text only: never the name, email, phone or IP.
    console.error('[team-apply]', err instanceof Error ? err.message : String(err))
    return json({ error: 'Couldn\'t send that. Try again in a minute.' }, 500)
  }
})
