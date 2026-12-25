// P1237 — the Eterna door's one job: check the key, read the drop, save or hold it. No database client and no Deno in here, so the
// tests run the very same code. What may come in is in door.js (packed from src/lib/door1237.js).
import { KINDS, MAX_BYTES, planDrop, planPolicies, readDrop, readIdeas } from './door.js'

export const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')
const say = (status, body) => ({ status, body })
const HOW = 'The format is in the bot’s instructions in Ohvara.'

// deps: { rpc(fn, args), over(bucket, key, max, seconds), admin(jwt) → is this an Ohvara admin?, wake(url, key) → did Grok take it? }
export async function handle(deps, { auth, raw, ip }) {
  const token = String(auth || '').replace(/^Bearer\s+/i, '').trim()
  if (raw.length > MAX_BYTES) return say(413, { error: 'Too big. Send one kind at a time.' })
  let body
  try { body = JSON.parse(raw) } catch { body = null }

  // Ohvara's own button: an admin, signed in.
  if (body?.action === 'refresh') {
    if (!await deps.admin(token)) return say(403, { error: 'Admins only' })
    const r = await deps.rpc('door_refresh', { p_team: body.team })
    if (r.error) return say(400, { error: r.error })
    return await deps.wake(r.url, r.key) ? say(200, { ok: true }) : say(502, { error: 'Grok didn’t answer. Check that the routine isn’t paused and the key is current.' })
  }

  const t = /^edoor_[0-9a-f]{64}$/.test(token) ? await deps.rpc('door_open', { p_hash: await sha256(token) }) : null
  if (!t) {
    // a wrong key learns nothing, and only gets so many tries
    return await deps.over('eterna-door-bad', ip, 20, 3600) ? say(429, { error: 'Too many tries. Wait an hour.' }) : say(401, { error: 'That key doesn’t work. Ask for a new one in Ohvara.' })
  }
  if (await deps.over('eterna-door', t.team, 40, 3600)) return say(429, { error: 'Too many drops this hour. Wait and send once.' })
  if (!t.on) return say(409, { error: 'Eterna updates are off in Ohvara. Nothing was kept.' })
  if (!body || typeof body !== 'object') return say(400, { error: `That isn’t JSON. ${HOW}` })

  const type = String(body.type || '').trim().toLowerCase()
  if (type === 'stopped') return say(200, await deps.rpc('door_stop', { p_team: t.team, p_why: String(body.why || '').slice(0, 20) }))
  if (type === 'ideas') {
    const r = readIdeas(body)
    return r.error ? say(r.status, { error: r.error }) : say(200, await deps.rpc('door_ideas', { p_team: t.team, p: r.ideas }))
  }
  const drop = readDrop(body, t.day)
  if (drop.error) return say(drop.status, { error: drop.error })
  // P1240: policies have their own switch, per team
  const pol = drop.type === 'policies' ? await deps.rpc('save_ctx', { p_team: t.team }) : null
  if (pol && !pol.on) return say(409, { error: 'Policies are off in Ohvara for this team. Nothing was kept. Skip that page.' })
  const ctx = await deps.rpc('door_ctx', { p_team: t.team, p_kind: drop.type, p_run: drop.run })
  if (ctx.again) return say(200, { ok: true, result: `already had this ${KINDS[drop.type].toLowerCase()} run, nothing changed` })
  const plan = pol ? planPolicies(drop, { ...ctx, known: pol.known }) : planDrop(drop, ctx)
  // P1240: a policy whose agent isn't on the Agents page (a leader's own can be one) is said, never quietly dropped
  const notes = plan.strangers ? [...drop.notes, `${plan.strangers} ${plan.strangers === 1 ? 'policy' : 'policies'} left out: the agent isn’t on the Agents page`] : drop.notes
  return say(200, await deps.rpc('door_take', { p_team: t.team, p_kind: drop.type, p_run: drop.run, p_day: drop.day, p: { ...plan, got: drop.got, notes } }))
}
