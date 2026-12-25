// P1259: how much can Ohvara take? Signs in as made-up people on the copy and asks for what open portal tabs ask for, twice as much each
// round, and stops at the first round that's slow. Live gets one tiny read every 3 seconds the whole time, to show it doesn't notice.
import { existsSync, readFileSync } from 'node:fs'
import { createClient } from '@supabase/supabase-js'
import { LIVE, change, keys, onlyOnCopy } from './db.mjs'

const still = { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }, sleep = ms => new Promise(r => setTimeout(r, ms))
const at = (l, p) => l.length ? Math.round([...l].sort((a, b) => a - b)[Math.min(l.length - 1, Math.floor(l.length * p))]) : 0

// Signs in with a one-time link that is made and used right here. Only on the copy.
export async function signIn(email) {
  const k = await keys(); onlyOnCopy('Signing in as a made-up person', k.url, k.service)
  const { data, error } = await createClient(k.url, k.service, still).auth.admin.generateLink({ type: 'magiclink', email }); if (error) throw error
  const r = await createClient(k.url, k.anon, still).auth.verifyOtp({ token_hash: data.properties.hashed_token, type: 'email' }); if (r.error) throw r.error
  return r.data.session
}

// what one open tab asks for, in about the mix live sees
const ASKS = ['rpc/my_dialer', 'rpc/my_dialer', 'rpc/my_hot_leads', 'rpc/my_reactivation_lists', 'rpc/my_team', 'rpc/my_agency', 'rpc/my_message_threads', 'rpc/agent_servicing_items', 'rpc/my_billing', 'rpc/my_plan_state', 'leads?select=*&limit=200', 'policies?select=*&limit=200', 'notifications?select=*&order=created_at.desc&limit=50']

function eyeOnLive() {   // the public key every browser has, and one row of the carrier list anyone may read
  const f = ['.env.local', '../ohvara-dashboard/.env.local'].find(existsSync); if (!f) return null
  const env = n => new RegExp(`^${n}=(.*)$`, 'm').exec(readFileSync(f, 'utf8'))?.[1].trim().replace(/^["']|["']$/g, ''), key = env('VITE_SUPABASE_ANON_KEY'), seen = []
  let on = true; (async () => { while (on) { const t = Date.now(); try { const r = await fetch(`https://${LIVE}.supabase.co/rest/v1/carriers?select=id&limit=1`, { headers: { apikey: key, Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(10e3) }); await r.text(); seen.push([t, r.ok ? Date.now() - t : Infinity]) } catch { seen.push([t, Infinity]) } await sleep(3000) } })()
  return { seen, stop() { on = false } }
}

const MOST_MB = 100   // one test may move this much. The free plan gives 5 GB a month to live and the copy together, and going over it stops both
export async function load({ rounds = [1, 2, 4, 8, 16, 32, 64, 128], secs = 6, slow = 3000, say = console.log } = {}) {
  const k = await keys(), eye = eyeOnLive(); onlyOnCopy('The load test', k.url, k.anon)
  const mails = (await change(`select email from profiles where role::text = 'agent' and email like 'agent%@example.com' order by email limit 10`)).map(r => r.email), tabs = []
  for (const m of mails) tabs.push((await signIn(m)).access_token)
  await sleep(6000); const quiet = eye?.seen.map(x => x[1]) ?? [], from = Date.now()
  let worst = null, moved = 0
  for (const n of rounds) {
    const took = [], wrong = {}; let i = 0; const end = Date.now() + secs * 1000
    await Promise.all(Array.from({ length: n }, async (_, w) => { while (Date.now() < end && moved < MOST_MB * 1e6) {
      const a = ASKS[i++ % ASKS.length], t = Date.now(), rpc = a.startsWith('rpc/')
      try { const r = await fetch(`${k.url}/rest/v1/${a}`, { method: rpc ? 'POST' : 'GET', body: rpc ? '{}' : undefined, headers: { apikey: k.anon, Authorization: `Bearer ${tabs[w % tabs.length]}`, 'Content-Type': 'application/json' }, signal: AbortSignal.timeout(15e3) }); moved += (await r.arrayBuffer()).byteLength; if (!r.ok) wrong[r.status] = (wrong[r.status] || 0) + 1 } catch { wrong['no answer'] = (wrong['no answer'] || 0) + 1 }
      took.push(Date.now() - t)
    } }))
    const bad = Object.values(wrong).reduce((a, b) => a + b, 0), p = at(took, 0.95)
    say(`  ${String(n).padStart(3)} at once: ${String(Math.round(took.length / secs)).padStart(4)} answers a second, usual ${at(took, 0.5)} ms, slowest 1 in 20 over ${p} ms${bad ? `, ${bad} failed (${Object.entries(wrong).map(([s, c]) => `${s} x${c}`).join(', ')})` : ''}`)
    if (p > slow || bad > took.length * 0.05) { worst = n; break }
    if (moved >= MOST_MB * 1e6) { say(`  Stopped at ${MOST_MB} MB, the most one test may move.`); break }
  }
  const back = Date.now(); let ok = false
  while (!ok && Date.now() - back < 60e3) { const t = Date.now(); const r = await fetch(`${k.url}/rest/v1/carriers?select=id&limit=1`, { headers: { apikey: k.anon }, signal: AbortSignal.timeout(10e3) }).catch(() => null); ok = !!r?.ok && Date.now() - t < 600; if (!ok) await sleep(1000) }
  eye?.stop()
  say(worst ? `It slows down at ${worst} at once. ${ok ? `Back to normal ${((Date.now() - back) / 1000).toFixed(0)} seconds after the test stopped.` : "Still slow a minute later: leave it alone for a while, or restart it in Supabase."}` : "It didn't slow down. Nothing here found its limit.")
  say(`It moved ${(moved / 1e6).toFixed(0)} MB. The free plan gives 5 GB a month, and live shares it.`)
  if (eye) { const during = eye.seen.filter(x => x[0] >= from).map(x => x[1]), f = l => `usual ${at(l, 0.5)} ms, slowest ${Math.max(...l)} ms (${l.length} looks)`; say(`Live before: ${f(quiet)}. Live during: ${f(during)}. ${during.includes(Infinity) ? 'LIVE MISSED AN ANSWER.' : 'Live answered every time.'}`) }
  return { worst, ok }
}
