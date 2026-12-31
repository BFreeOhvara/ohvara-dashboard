// team-ai — P1224. Athena, the Team AI for Team Leaders (off for every team until an admin turns her on).
//
//   supabase functions deploy team-ai --no-verify-jwt --project-ref jjextitmbptoaolacocs
//   (verify_jwt is off because pg_cron calls it too; every other call checks the leader's own sign-in below)
//
//   POST { action: 'say', text, tz }             → { ok }   the only call that uses paid AI
//   POST { action: 'answer', ask_id, picks, text } → { ok } a tap on a check-in question; no AI
//   POST { action: 'tick' } + x-ohvara-cron      → check-ins, reminders, the Sunday wrap-up; no AI
//   P1228, her phone calls (calls.js; the same voice account, key and webhook secret as the ai-caller function):
//   POST ?k=AI_WEBHOOK_SECRET                    → the voice company: a tool she uses while talking, a call starting or ending
//   POST { action: 'call_*' } + x-ohvara-cron    → set up her line, a test call (the test team only)
//   GET  ?card=<her number>                      → her contact card, for a phone's address book
//
// She has no rights of her own: everything she changes goes through the database AS THE LEADER (their own token), where
// migration 358 checks the team, the cap, the limits and what needs a tap. The service role only stores her words and cost.
// The rules, tools and loop are copies of src/lib (tracker1223, athena1224, athenaTools1224, athenaRun1224); src/p1224.test.js
// fails if a copy differs (npm run sync:athena copies them again).
import { createClient } from 'npm:@supabase/supabase-js'
import { isCron } from '../_shared/cronAuth.ts'
import { handle, tick } from './core.js'
import { hook, dueCalls, callNow, setup } from './calls.js'
import { vcard } from '../_shared/athenaCall1228.js'
import { lookOnly } from '../_shared/ghost.ts'

const URL_ = Deno.env.get('SUPABASE_URL')!
const service = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? ''
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
}
const RETELL = Deno.env.get('RETELL_API_KEY') ?? ''
const HOOK = Deno.env.get('AI_WEBHOOK_SECRET') ?? ''
const api = async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`https://api.retellai.com${path}`, { method, signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${RETELL}`, 'Content-Type': 'application/json' }, body: body == null ? undefined : JSON.stringify(body) })
  if (!r.ok) throw new Error(`voice ${method} ${path.split('?')[0]} ${r.status}: ${(await r.text()).slice(0, 300)}`)
  return r.json()
}
const phone = () => ({ admin: rpcOf(service), api, log: console.error, now: new Date(), url: `${URL_}/functions/v1/team-ai?k=${encodeURIComponent(HOOK)}` })
// Same length of work whatever was sent, so the secret can't be guessed letter by letter.
const sameKey = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i); return d === 0 }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
// deno-lint-ignore no-explicit-any
const rpcOf = (db: any) => async (fn: string, args: Record<string, unknown> = {}) => {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw Object.assign(new Error(error.code === 'P0001' || error.code === '42501' ? error.message : 'That didn’t save. Try again.'), { code: error.hint || error.code, shown: error.code === 'P0001' || error.code === '42501', raw: error.message })
  return data
}
const call = async (body: unknown) => {
  if (!KEY) throw new Error('no ANTHROPIC_API_KEY')
  for (let n = 0; ; n++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST', signal: AbortSignal.timeout(40000),
      headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body),
    })
    if (r.ok) return await r.json()
    const why = (await r.text()).slice(0, 300)
    if (n < 1 && (r.status === 429 || r.status >= 500)) { await new Promise(x => setTimeout(x, 1500)); continue }
    throw new Error(`claude ${r.status} ${why}`)
  }
}

Deno.serve(lookOnly(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const q = new URL(req.url).searchParams
  if (req.method === 'GET' && q.has('card')) {
    // says nothing it wasn't told: the card is only made for her real number
    const { data } = await service.from('team_ai_line').select('number').maybeSingle(); const n = `+${q.get('card')!.replace(/\D/g, '')}`
    if (!data?.number || data.number !== n) return json({ error: 'Not found' }, 404)
    return new Response(vcard('Athena', n), { headers: { ...cors, 'Content-Type': 'text/vcard; charset=utf-8', 'Content-Disposition': 'inline; filename="Athena.vcf"' } })
  }
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  // deno-lint-ignore no-explicit-any
  let body: any
  try { body = await req.json() } catch { return json({ error: 'Invalid request body' }, 400) }
  try {
    if (q.has('k')) {
      if (!HOOK || !sameKey(q.get('k')!, HOOK)) return json({ error: 'Not allowed' }, 401)
      return json(await hook(phone(), body))
    }
    if (String(body?.action).startsWith('call_')) {
      if (!await isCron(req, service)) return json({ error: 'Not allowed' }, 401)
      if (!RETELL || !HOOK) return json({ error: 'No voice account set up' }, 400)
      return json(body.action === 'call_now' ? await callNow(phone(), body) : await setup(phone(), body) ?? { error: 'Unknown action' })
    }
    if (body?.action === 'tick') {
      if (!await isCron(req, service)) return json({ error: 'Not allowed' }, 401)
      return json(await tick({ admin: rpcOf(service), log: console.error, calls: RETELL && HOOK ? () => dueCalls(phone()) : null }))
    }
    const auth = req.headers.get('Authorization') ?? ''
    const leader = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: { user } } = await leader.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
    if (!user) return json({ error: 'Sign in again' }, 401)
    return json(await handle(body, { me: user.id, rpc: rpcOf(leader), admin: rpcOf(service), call, log: console.error }))
  } catch (e) {
    // deno-lint-ignore no-explicit-any
    const x = e as any
    if (!x?.shown) console.error('[team-ai]', x?.raw || x?.message || e)
    return json({ error: x?.shown ? x.message : 'That didn’t work. Try again.', code: x?.code }, 400)
  }
}))
