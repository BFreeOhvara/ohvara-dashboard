// dialer-call — P1130, the agent's Dialer buttons: start (phone app call-through or ring their cell from desktop),
// pause, resume, stop, next (the outcome tap after a connected call, then the next dial). Logic: _shared/dialer.ts.
//
// Deploy WITH jwt verification (a signed-in agent), only on Brayden's yes:
//   npx.cmd supabase functions deploy dialer-call --remote=jjextitmbptoaolacocs
// Secrets (already set for the phone functions): CALLER_ID_TWILIO_ACCOUNT_SID, CALLER_ID_TWILIO_AUTH_TOKEN.
import { createClient } from 'npm:@supabase/supabase-js'
import { twilioClient } from '../_shared/twilio.ts'
import { callAction, Refusal, type CallStore } from '../_shared/dialer.ts'

const SUPABASE_URL = Deno.env.get('SUPABASE_URL')!
const SID = Deno.env.get('CALLER_ID_TWILIO_ACCOUNT_SID')
const TOKEN = Deno.env.get('CALLER_ID_TWILIO_AUTH_TOKEN')
const admin = createClient(SUPABASE_URL, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const store: CallStore = {
  async rpc(fn, args) {
    const { data, error } = await admin.rpc(fn, args)
    if (error) throw new Error(`${fn}: ${error.message}`)
    return data
  },
  async voiceLive() {
    const { data } = await admin.from('recovery_config').select('voice_live').limit(1).maybeSingle()
    return !!data?.voice_live
  },
  async session(id) {
    const { data } = await admin.from('dialer_sessions').select('id, agent_id, status').eq('id', id).maybeSingle()
    return data
  },
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  const { data: u } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } }
  const me = u?.user?.id
  if (!me) return json({ error: 'Not signed in' }, 401)
  const { data: p } = await admin.from('profiles').select('role').eq('id', me).maybeSingle()
  if (p?.role !== 'agent') return json({ error: 'Agents only' }, 403)
  if (!SID || !TOKEN) return json({ error: 'Calling isn’t set up yet.', code: 'not_configured' }, 503)
  let body: any = {}
  try { body = await req.json() } catch { return json({ error: 'Bad JSON' }, 400) }
  try {
    return json(await callAction(store, twilioClient(SID, TOKEN), { voiceUrl: `${SUPABASE_URL}/functions/v1/dialer-voice` }, me, body))
  } catch (e) {
    if (e instanceof Refusal) return json({ error: e.message, code: e.code }, e.status)
    console.error('dialer-call', (e as Error).message)
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
})
