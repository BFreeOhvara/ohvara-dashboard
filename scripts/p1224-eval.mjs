// P1224 — Athena against the real AI: every message in athenaBench1224.mjs on a pretend team (nothing real, no database).
// PAID (a cent or two a run): only on Brayden's yes. The key comes from ANTHROPIC_API_KEY in the environment and is never printed.
//   node scripts/p1224-eval.mjs [--effort low|medium] [--runs 1] [--model claude-haiku-5-5]    --size = only the sizes, free
import { bench, CASES } from './athenaBench1224.mjs'
import { handle } from '../supabase/functions/team-ai/core.js'
import { micros, MODEL, EFFORT, systemFor, contextFor } from '../src/lib/athenaRun1224.js'
import { TOOLS } from '../src/lib/athenaTools1224.js'

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d }
if (process.argv.includes('--size')) {
  const b = bench(); const t = await b.rpc('team_tracker')
  const grow = n => Array.from({ length: n }, (_, i) => ({ ...t.people[i % t.people.length], id: `x${i}` }))
  for (const n of [14, 30, 60]) console.log(`${n} people: system ${systemFor({ team: 'Saint Imperial', people: grow(n), rules: {}, cfg: {}, leaders: t.leaders, imports: t.imports }).length} characters`)
  console.log(`tools ${JSON.stringify(TOOLS).length} characters, per message ${contextFor({ me: 'L1', leaders: t.leaders, asks: Object.values(b.S.asks), now: new Date(), tz: 'America/Chicago' }).length} characters`)
  process.exit(0)
}
const KEY = process.env.ANTHROPIC_API_KEY
if (!KEY) { console.error('Set ANTHROPIC_API_KEY first. This run is paid.'); process.exit(1) }
const model = arg('model', MODEL); const effort = arg('effort', EFFORT); const runs = Number(arg('runs', 1))
let spent = 0; let calls = 0; const slow = []; const bad = []
const call = async body => {
  for (let n = 0; ; n++) {
    const r = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', signal: AbortSignal.timeout(40000), headers: { 'content-type': 'application/json', 'x-api-key': KEY, 'anthropic-version': '2023-06-01' }, body: JSON.stringify({ ...body, model, output_config: { effort } }) })
    if (!r.ok) { if (n < 3 && (r.status === 429 || r.status >= 500)) { await new Promise(x => setTimeout(x, 2000 * (n + 1))); continue } throw new Error(`claude ${r.status} ${(await r.text()).slice(0, 200)}`) }
    const j = await r.json(); const u = j.usage; calls++
    spent += micros({ in: u.input_tokens, out: u.output_tokens, read: u.cache_read_input_tokens || 0, write: u.cache_creation_input_tokens || 0 }, model); return j
  }
}
const now = new Date()
async function one([text, want, x = {}], n) {
  const all = bench({ now, history: x.history || [] })
  const b = x.asks ? bench({ now, history: x.history || [], asks: Object.values(all.S.asks).filter(a => x.asks.some(k => a.id.startsWith(k))) }) : all
  x.set?.(b)
  const t0 = Date.now()
  try {
    await handle({ action: 'say', text }, { me: b.me, rpc: b.rpc, admin: b.admin, call, now, log: (...a) => console.log('   ', ...a) })
    slow.push(Date.now() - t0)
    const p = b.last(); const miss = (x.want2 || want)(b, p.text, p.cards)
    if (miss) bad.push(`#${n + 1} “${text}”\n     ${miss}\n     she said: ${p.text}`)
  } catch (e) { bad.push(`#${n + 1} “${text}”\n     failed: ${e.message}`) }
}
const jobs = Array.from({ length: runs }, () => CASES.map((c, i) => [c, i])).flat()
await one(...jobs.shift())                                  // the first one writes the cache the rest read
await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) await one(...jobs.shift()) }))
const total = CASES.length * runs; slow.sort((a, b) => a - b)
console.log(`${model}, ${effort}: ${total - bad.length} of ${total} right. ${calls} AI calls, $${(spent / 1e6).toFixed(4)} ($${(spent / 1e6 / total).toFixed(5)} a message). Half answered in ${slow[slow.length >> 1]} ms, the slowest ${slow.at(-1)} ms.`)
bad.forEach(x => console.log(`  MISS ${x}`))
