// P1237 — the Eterna door's one job: check the key, read the drop, save or hold it. No database client and no Deno in here, so the
// tests run the very same code. What may come in is in door.js (packed from src/lib/door1237.js).
import { KINDS, MAX_BYTES, compareAsk, leaks, planDrop, planPolicies, readDocs, readDrop, readIdeas, readParts } from './door.js'

export const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')
const say = (status, body) => ({ status, body })
const HOW = 'The format is in the bot’s instructions in Ohvara.'

// P1229: what the agency's own documents say now, for Athena's handbook. Its own switch per team; only ever a proposal.
async function documents(deps, team, d) {
  if (d.error) return say(d.status, { error: d.error })
  if (d.list) {
    const r = await deps.rpc('handbook_list', { p_team: team, p_docs: d.list })
    return r.off ? say(409, { error: 'Documents are off in Ohvara for this team. Nothing was kept. Skip that page.' }) : say(200, { ok: true, result: r.send.length ? 'send the words of these, one at a time' : 'nothing new', send: r.send })
  }
  const hash = await sha256(d.doc.words); const had = await deps.rpc('handbook_from', { p_team: team, p_doc: d.doc.title, p_hash: hash })
  if (!had) return say(409, { error: 'Documents are off in Ohvara for this team. Nothing was kept. Skip that page.' })
  if (!had.known) return say(400, { error: 'Send the list of titles first, with this one on it.' })
  const save = async items => say(200, await deps.rpc('handbook_propose', { p_team: team, p_doc: d.doc.title, p_hash: hash, p_items: items }))
  if (had.same) return save([])
  if (await deps.over('eterna-door-docs', team, 40, 86400)) return say(429, { error: 'That’s 40 documents today. Send the rest tomorrow.' })
  const r = readParts(await deps.ask(compareAsk(d.doc, had)), d.doc, had, leaks); if (!r) return say(500, { error: 'Ohvara couldn’t read that one. Try once more in 10 minutes.' })
  const out = await save(r.items); if (r.dropped) out.body.left_out = r.dropped
  return out
}

// deps: { rpc(fn, args), over(bucket, key, max, seconds), admin(jwt) → is this an Ohvara admin?, wake(url, key) → did Grok take it?, ask(body) → the AI's words }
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
    if (r.error) return say(r.status, { error: r.error })
    const out = await deps.rpc('door_ideas', { p_team: t.team, p: r.ideas })
    return out.error ? say(429, { error: out.error }) : say(200, out) // P1283: too many in a day says so, it isn't a 500
  }
  if (type === 'documents') return documents(deps, t.team, readDocs(body, leaks))
  const drop = readDrop(body, t.day)
  if (drop.error) return say(drop.status, { error: drop.error })
  // P1240: policies have their own switch, per team
  const pol = drop.type === 'policies' ? await deps.rpc('save_ctx', { p_team: t.team }) : null
  if (pol && !pol.on) return say(409, { error: 'Policies are off in Ohvara for this team. Nothing was kept. Skip that page.' })
  const ctx = await deps.rpc('door_ctx', { p_team: t.team, p_kind: drop.type, p_run: drop.run })
  if (ctx.again) return say(200, { ok: true, result: `already had this ${KINDS[drop.type].toLowerCase()} run, nothing changed` })
  const plan = pol ? planPolicies(drop, { ...ctx, known: pol.known }) : planDrop(drop, ctx)
  // P1240: a policy whose agent isn't on the Agents page (a leader's own can be one) is said, never quietly dropped
  const notes = [...drop.notes]
  if (plan.strangers) notes.push(`${plan.strangers} ${plan.strangers === 1 ? 'policy' : 'policies'} left out: the agent isn’t on the Agents page`)
  if (plan.twice) notes.push(`${plan.twice} ${plan.twice === 1 ? 'row was' : 'rows were'} for somebody already in it, so ${plan.twice === 1 ? 'it was' : 'they were'} put together`) // P1283
  return say(200, await deps.rpc('door_take', { p_team: t.team, p_kind: drop.type, p_run: drop.run, p_day: drop.day, p: { ...plan, got: drop.got, notes } }))
}
