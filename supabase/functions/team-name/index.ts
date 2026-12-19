// team-name — P1196. The Saint Imperial "Add your name" page (/name): an agent types their first name, last name and
// the WhatsApp number they post deals from, once, so the deal bot shows their real name. No login.
//
// Deployed with verify_jwt OFF (a public form):
//   supabase functions deploy team-name --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
//   POST { first, last, number (US), turnstile, edit?, edit_number? }
//     → { ok: true, state: 'saved', name, edit }  saved against that number (migrations 346/347, team_wa_page_name); a name
//                                            already saved on one other number moves there with its deals (refile); the
//                                            bot posts the change in leaders-chat. edit = a 30-minute code for the Edit
//                                            button (send it back with edit_number = the number it was given for)
//     → { ok: true, state: 'taken' }        the number already has a name (never says which)
//     → { error } 400 a field is wrong or the Turnstile check failed · 429 too many tries
//   POST { log: { step, error, ua } } → { ok: true }  P1209: the page reports a failed save / check (name_page_errors,
//                                            migration 349). No name, no number, no IP.
// P1209: the page sends its body as text/plain (no preflight); req.json() reads either content type.
// TURNSTILE_SECRET (same key as the Apply form): every save must pass the Turnstile check.
import { createClient } from 'npm:@supabase/supabase-js'
import { handle, handleLog, type Deps } from './core.ts'
import { overLimit } from '../_shared/rateHit.ts'

const ALLOWED = [
  /^https:\/\/(www\.)?saintimperialgroup\.com$/,
  /^https:\/\/saint-imperial\.vercel\.app$/,
  /^https:\/\/saint-imperial-[\w-]+-ohvara\.vercel\.app$/,
  /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
]
const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && ALLOWED.some(r => r.test(origin)) ? origin : 'https://saintimperialgroup.com',
  // P1209: the page now posts as text/plain (a "simple" request, no preflight). These cover older copies of the page and
  // any header a browser or in-app opener adds; Max-Age stops a preflight on every tap.
  'Access-Control-Allow-Headers': 'content-type, authorization, apikey, x-client-info, cf-turnstile-response',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Max-Age': '86400',
  Vary: 'Origin',
})

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const secret = Deno.env.get('TURNSTILE_SECRET') ?? ''

const deps: Deps = {
  overLimit: (bucket, key, max, seconds) => overLimit(db, bucket, key, max, seconds),
  async save(number, first, last, edit) {
    const { data, error } = await db.rpc('team_wa_page_name', {
      p_team: null, p_number: number, p_first: first, p_last: last, p_edit: edit?.code ?? null, p_edit_number: edit?.number ?? null,
    })
    if (error) throw new Error(error.code === '22023' ? `bad:${error.message}` : error.message)
    return data as { state: 'saved' | 'taken'; name?: string }
  },
  async logError(step, error, ua, net) {
    const { error: e } = await db.rpc('name_page_error_add', { p_step: step, p_error: error || null, p_ua: ua || null, p_net: net || null })
    if (e) console.error('[team-name] log', e.code ?? 'error')
  },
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
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  let body: unknown
  try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid request body' }, 400)
  try {
    const b = body as Record<string, unknown>
    if ('log' in b) {   // P1209: a failure report from the page (sent with sendBeacon)
      const r = await handleLog(deps, b, clientIp(req.headers), req.headers.get('cf-asorganization') ?? '')
      return json(r.body, r.status)
    }
    const r = await handle(deps, b, clientIp(req.headers))
    return json(r.body, r.status)
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err)
    if (m.startsWith('bad:')) return json({ error: m.slice(4) + '.' }, 400)
    // Error text only: never the name, number or IP.
    console.error('[team-name]', m)
    return json({ error: 'Couldn\'t save that. Try again in a minute.' }, 500)
  }
})
