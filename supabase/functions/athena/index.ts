// athena — P1235. Athena for every agent and Team Leader (off for everyone until an admin turns her on for a person).
//
//   supabase functions deploy athena --no-verify-jwt --project-ref jjextitmbptoaolacocs
//   (verify_jwt is off because the voice company calls it too; every other call checks the person's own sign-in below)
//
//   POST { action: 'say', text, page, pick } → { ok, open?, theme? }  the only typed call that uses paid AI
//   POST { action: 'tap', id, yes }              → { ok, open? }  a tap on a card she showed; no AI
//   POST { action: 'undo', id }                  → { ok }
//   POST { action: 'talk', page }                → { id, token }  start talking; { action: 'hang_up', id } stops it
//   POST ?k=AI_WEBHOOK_SECRET + its signature    → the voice company: a tool she uses while talking, or a call ending
//   POST { action: 'line' } + x-ohvara-cron      → set up her voice line
//
// She has no rights of her own: she reads and changes things AS THE PERSON (their own token), through the same functions the
// portal's buttons call. The service role only stores her words, cards and cost, takes a note back off, and checks opt-outs.
import { createClient } from 'npm:@supabase/supabase-js'
import { isCron } from '../_shared/cronAuth.ts'
import { wake } from '../_shared/wake1229.ts'
import { handle } from './core.js'
import { talk, hook, hangUp, setup, signed } from './voice.js'
import { clean } from './desk.js'

const URL_ = Deno.env.get('SUPABASE_URL')!
const service = createClient(URL_, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })
const KEY = Deno.env.get('ANTHROPIC_API_KEY') ?? ''
const RETELL = Deno.env.get('RETELL_API_KEY') ?? ''
// Only the key marked "webhook" in the voice company's dashboard signs. If that isn't the key we call with, set RETELL_WEBHOOK_KEY.
const SIGN = Deno.env.get('RETELL_WEBHOOK_KEY') || RETELL
const HOOK = Deno.env.get('AI_WEBHOOK_SECRET') ?? ''
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
// Same length of work whatever was sent, so the secret can't be guessed letter by letter.
const sameKey = (a: string, b: string) => { let d = a.length ^ b.length; for (let i = 0; i < b.length; i++) d |= (a.charCodeAt(i) || 0) ^ b.charCodeAt(i); return d === 0 }
// The database's own refusals ("That time is outside your hours") are written for people; anything else is not shown.
const SHOWN = ['P0001', '42501', '22023', '55000']
// deno-lint-ignore no-explicit-any
const refuse = (e: any) => { const shown = SHOWN.includes(e.code) && !/permission denied|row-level|function |column |relation /i.test(e.message); return Object.assign(new Error(shown ? e.message : 'That didn’t save. Try again.'), { code: e.hint || e.code, shown, raw: e.message }) }
// deno-lint-ignore no-explicit-any
const rpcOf = (db: any) => async (fn: string, args: Record<string, unknown> = {}) => { const { data, error } = await db.rpc(fn, clean(args)); if (error) throw refuse(error); return data }
const voice = RETELL && HOOK ? async (method: string, path: string, body?: unknown) => {
  const r = await fetch(`https://api.retellai.com${path}`, { method, signal: AbortSignal.timeout(20000), headers: { Authorization: `Bearer ${RETELL}`, 'Content-Type': 'application/json' }, body: body == null ? undefined : JSON.stringify(body) })
  if (!r.ok) throw new Error(`voice ${method} ${path.split('?')[0]} ${r.status}: ${(await r.text()).slice(0, 300)}`)
  return r.status === 204 ? null : r.json()
} : null
const call = async (body: unknown) => {
  if (!KEY) throw new Error('no ANTHROPIC_API_KEY')
  for (let n = 0; ; n++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(40000), headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify(body) })
    if (r.ok) return await r.json()
    const why = (await r.text()).slice(0, 300)
    if (n < 1 && (r.status === 429 || r.status >= 500)) { await new Promise(x => setTimeout(x, 1500)); continue }
    throw new Error(`claude ${r.status} ${why}`)
  }
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  const q = new URL(req.url).searchParams
  // deno-lint-ignore no-explicit-any
  let body: any; const raw = await req.text()
  try { body = JSON.parse(raw) } catch { return json({ error: 'Invalid request body' }, 400) }
  const admin = rpcOf(service); const log = console.error
  try {
    if (q.has('k')) {
      if (!HOOK || !sameKey(q.get('k')!, HOOK)) return json({ error: 'Not allowed' }, 401)
      if (!await signed(raw, req.headers.get('x-retell-signature'), SIGN)) { console.error('[athena] voice signature did not match'); return json({ error: 'Not allowed' }, 401) }
      return json(await hook(body, { admin, api: voice, wake, log }))
    }
    if (body?.action === 'line') {
      if (!await isCron(req, service)) return json({ error: 'Not allowed' }, 401)
      return voice ? json(await setup(body, { admin, api: voice, url: `${URL_}/functions/v1/athena?k=${encodeURIComponent(HOOK)}` })) : json({ error: 'No voice account set up' }, 400)
    }
    const auth = req.headers.get('Authorization') ?? ''
    const mine = createClient(URL_, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } }, auth: { persistSession: false } })
    const { data: { user } } = await mine.auth.getUser(auth.replace(/^Bearer\s+/i, ''))
    if (!user) return json({ error: 'Sign in again' }, 401)
    // The portal's other functions, called with the person's own sign-in, exactly as their buttons do.
    const fn = async (name: string, b: unknown) => {
      const r = await fetch(`${URL_}/functions/v1/${name}`, { method: 'POST', signal: AbortSignal.timeout(45000), headers: { Authorization: auth, apikey: Deno.env.get('SUPABASE_ANON_KEY')!, 'Content-Type': 'application/json' }, body: JSON.stringify(b) })
      const d = await r.json().catch(() => null)
      if (!r.ok) throw Object.assign(new Error(d?.error || 'That didn’t go through. Try again.'), { shown: !!d?.error && r.status < 500, code: d?.code, raw: `${name} ${r.status} ${d?.error || ''}` })
      return d
    }
    const insert = async (table: string, row: Record<string, unknown>) => { const { error } = await mine.from(table).insert(row); if (error) throw refuse(error) }
    // Her newest answers, everyone's: only read after one of them failed, to see if it's the second in a row.
    const recent = async () => { const q = () => service.from('athena_messages').select('agent_id, text').eq('role', 'athena').order('at', { ascending: false }).limit(2); const [all, his] = await Promise.all([q(), q().eq('agent_id', user.id)]); if (all.error || his.error) throw all.error || his.error; return { all: all.data, mine: his.data } }
    const ctx = { me: user.id, db: { rpc: rpcOf(mine), fn, insert }, admin, recent, call, api: voice, wake, log, now: new Date() }
    if (body?.action === 'talk') return json(await talk(body, ctx))
    if (body?.action === 'hang_up') return json(await hangUp(body, ctx))
    return json(await handle(body, ctx))
  } catch (e) {
    // deno-lint-ignore no-explicit-any
    const x = e as any
    if (!x?.shown) console.error('[athena]', x?.raw || x?.message || e)
    return json({ error: x?.shown ? x.message : 'That didn’t work. Try again.', code: x?.code }, 400)
  }
})
