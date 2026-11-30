// kinward-lead — the public quote form on kinwardprotection.com (P1104). No login.
//
// Deployed with verify_jwt OFF (a public form; deploying is a manual step after Brayden's yes):
//   supabase functions deploy kinward-lead --no-verify-jwt --project-ref jjextitmbptoaolacocs
//
//   POST { coverage (mp|fe|iul|tr|vet|term), state, age_band, mortgage_band (mortgage protection only), first_name,
//          last_name, phone, email, consent: true, consent_version, agent? (code from ?a=), page_url?, utm_*?,
//          website (honeypot, leave empty) }
//     → { ok: true }                stored (or quietly dropped), nothing else, ever
//     → { error, field } 400        a field is missing or wrong
//
// Needs migration 287 (web_intake_lead, lead_consents, the kw-v1 consent version). All rules live in core.ts.
import { createClient } from 'npm:@supabase/supabase-js'
import { clientIp } from '../submit-mp-lead/core.ts'
import { handle, Limiter, type Deps } from './core.ts'
import { overLimit } from '../_shared/rateHit.ts'

const ALLOWED = [/^https:\/\/(www\.)?kinwardprotection\.com$/, /^https:\/\/kinward-site[a-z0-9-]*\.vercel\.app$/, /^http:\/\/localhost:\d+$/]
const cors = (origin: string | null) => ({
  'Access-Control-Allow-Origin': origin && ALLOWED.some(r => r.test(origin)) ? origin : 'https://kinwardprotection.com',
  'Access-Control-Allow-Headers': 'content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  Vary: 'Origin',
})

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

const deps: Deps = {
  async intake(p, c) {
    const { error } = await db.rpc('web_intake_lead', { p, c })
    if (error) throw error
  },
  limiter: new Limiter(),
  now: () => new Date(),
  newKey: () => `kw:${crypto.randomUUID()}`,
  log: m => console.error('[kinward-lead]', m),
}

Deno.serve(async req => {
  const h = cors(req.headers.get('origin'))
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...h, 'Content-Type': 'application/json' } })
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  let body: unknown
  try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) }
  if (!body || typeof body !== 'object' || Array.isArray(body)) return json({ error: 'Invalid request body' }, 400)
  try {
    // Durable per-IP limit across instances; over it gets the same answer as a good lead.
    const ip = clientIp(req.headers)
    if (await overLimit(db, 'kw-lead-ip', ip, 8, 3600)) return json({ ok: true })
    const r = await handle(deps, body as Record<string, unknown>, ip, req.headers.get('user-agent'))
    return json(r.body, r.status)
  } catch (err) {
    console.error('[kinward-lead]', err instanceof Error ? err.message : String(err))
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
})
