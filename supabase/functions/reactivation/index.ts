// reactivation — P952 scrub runner + P957 booking texts (logic in core.ts). NOT DEPLOYED. Deploy with Brayden's yes, without JWT
// verification (pg_cron calls it with the x-ohvara-cron secret; nothing else is accepted):
//   npx.cmd supabase functions deploy reactivation --no-verify-jwt --project-ref jjextitmbptoaolacocs
// Secret: SCRUB_API_KEY (the scrub provider's key; Brayden adds it in Supabase himself, never in chat).
// P1100 { action: 'outbox' } sends Ohvara's own texting engine's queue (sms_outbox, migration 286).
// P957 { action: 'texts' } uses the existing TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN; nothing is claimed unless
// sms_live AND reactivation_live are both on.
import { createClient } from 'npm:@supabase/supabase-js'
import { isCron } from '../_shared/cronAuth.ts'
import { scrubRun, scrubberFor, scrubProviderFor, textsRun, outboxRun } from './core.ts'
import { twilioClient } from '../_shared/twilio.ts'

const admin = createClient(Deno.env.get('SUPABASE_URL') ?? '', Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '')
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { 'Content-Type': 'application/json' } })

Deno.serve(async req => {
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  if (!(await isCron(req, admin))) return json({ error: 'Not allowed' }, 401)
  let body: { action?: string } = {}
  try { body = await req.json() } catch { return json({ error: 'Bad JSON' }, 400) }
  const store = {
    rpc: async (name: string, args: Record<string, unknown>) => {
      const { data, error } = await admin.rpc(name, args)
      if (error) throw error
      return data
    },
  }
  if (body.action === 'texts' || body.action === 'outbox') {
    const sid = Deno.env.get('TWILIO_ACCOUNT_SID') ?? '', token = Deno.env.get('TWILIO_AUTH_TOKEN') ?? ''
    const tw = sid && token ? twilioClient(sid, token) : null
    const send = tw ? async (to: string, from: string, text: string) => {
      const r = await tw('POST', '/Messages.json', { To: to, From: from, Body: text })
      return r.status < 300 ? { ok: true, id: r.data?.sid } : { ok: false, error: String(r.data?.message || `Twilio ${r.status}`) }
    } : null
    // P1100 'outbox': every text Ohvara sends (sms_outbox). 'texts': P957's AI-call booking texts (channel ai_call).
    return json(body.action === 'outbox' ? await outboxRun(store, send) : await textsRun(store, send))
  }
  if (body.action !== 'scrub') return json({ error: 'Unknown action' }, 400)
  // P1109: no outside scrub unless scrub_required is on (default off) — then this does nothing.
  const { data: s } = await admin.from('reactivation_settings').select('scrub_provider, scrub_required').eq('id', true).maybeSingle()
  const provider = scrubProviderFor(s)
  // deno-lint-ignore no-explicit-any
  return json(await scrubRun(store, provider, scrubberFor(provider, { key: Deno.env.get('SCRUB_API_KEY') ?? '' }, fetch as any)))
})
