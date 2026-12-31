// cell-verify — P1139, an agent proves their cell: { action: 'send', phone } texts a Twilio
// Verify code (text only; a channel field is ignored); { action: 'check', code } checks it and saves the cell
// (deedstone_agent_lines.call_phone + profiles.phone). Logic: _shared/cellVerify.ts. Not gated by voice_live: a new
// agent needs it to finish sign-up.
//
// Deploy WITH jwt verification (a signed-in agent; the caller is still checked in code), only on Brayden's yes:
//   npx.cmd supabase functions deploy cell-verify --project-ref jjextitmbptoaolacocs
// Secrets: TWILIO_VERIFY_SERVICE_SID (VAxxxx, a Verify service in the calling account) + CALLER_ID_TWILIO_ACCOUNT_SID /
// CALLER_ID_TWILIO_AUTH_TOKEN (already set).
import { createClient } from 'npm:@supabase/supabase-js'
import { verifyAction, Refusal, type VerifyApi, type VerifyStore } from '../_shared/cellVerify.ts'
import { lookOnly } from '../_shared/ghost.ts'

const SID = Deno.env.get('CALLER_ID_TWILIO_ACCOUNT_SID')
const TOKEN = Deno.env.get('CALLER_ID_TWILIO_AUTH_TOKEN')
const SERVICE = Deno.env.get('TWILIO_VERIFY_SERVICE_SID')
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

const store: VerifyStore = {
  async rpc(fn, args) {
    const { data, error } = await admin.rpc(fn, args)
    if (error) throw new Error(`${fn}: ${error.message}`)
    return data
  },
}
const api: VerifyApi = async (path, params) => {
  const res = await fetch(`https://verify.twilio.com/v2/Services/${SERVICE}${path}`, {
    method: 'POST',
    headers: { Authorization: `Basic ${btoa(`${SID}:${TOKEN}`)}`, 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams(params),
  })
  return { status: res.status, data: await res.json().catch(() => ({})) }
}

Deno.serve(lookOnly(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  const { data: u } = jwt ? await admin.auth.getUser(jwt) : { data: { user: null } }
  const me = u?.user?.id
  if (!me) return json({ error: 'Not signed in' }, 401)
  const { data: p } = await admin.from('profiles').select('role').eq('id', me).maybeSingle()
  if (p?.role !== 'agent') return json({ error: 'Agents only', code: 'not_agent' }, 403)
  if (!SID || !TOKEN || !SERVICE) return json({ error: 'Texting codes isn’t set up yet. Try again soon.', code: 'not_configured' }, 503)
  let body: any = {}
  try { body = await req.json() } catch { return json({ error: 'Bad JSON' }, 400) }
  try {
    return json(await verifyAction(store, api, me, body))
  } catch (e) {
    if (e instanceof Refusal) return json({ error: e.message, code: e.code, tries_left: (e as any).tries_left }, e.status)
    console.error('cell-verify', (e as Error).message)
    return json({ error: 'Something went wrong. Try again.' }, 500)
  }
}))
