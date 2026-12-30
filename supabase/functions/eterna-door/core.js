// P1237 — the Eterna door's one job: check the key, read the drop, save or hold it. No database client and no Deno in here, so the
// tests run the very same code. What may come in is in door.js (packed from src/lib/door1237.js).
import { KINDS, MAX_BYTES, answerAsk, compareAsk, dayOf, leaks, onlyOnce, planDrop, planPolicies, readAnswer, readDocs, readDrop, readIdeas, readParts, readPay, readRates, readReply } from './door.js'

export const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')
const say = (status, body) => ({ status, body })
const HOW = 'The format is in the bot’s instructions in Ohvara.'

// P1229. A step that may fail without spoiling what the bot just sent: somebody is told a little later instead.
const quiet = p => Promise.resolve(p).catch(() => null)
const OFF = 'Documents are off in Ohvara for this team. Nothing was kept. Skip that page.'
// What the agency's own documents say now. They change the notes by themselves; the database holds back what's odd.
async function documents(deps, t, d) {
  const team = t.team; if (d.error) return say(d.status, { error: d.error })
  if (d.list) {
    const r = await deps.rpc('handbook_list', { p_team: team, p_docs: d.list }); if (r.off) return say(409, { error: OFF })
    if (d.list.some(x => /^https:\/\/academy\./.test(x.link || ''))) await quiet(deps.rpc('door_academy', { p_team: team, p_out: false }))   // it's in the Academy again
    return say(200, { ok: true, result: r.send.length ? 'send the words of these, one at a time' : 'nothing new', send: r.send, ...(r.left > r.send.length ? { more: r.left - r.send.length } : {}) })
  }
  const hash = await sha256(d.doc.words); const had = await deps.rpc('handbook_from', { p_team: team, p_doc: d.doc.title, p_hash: hash, p_words: d.doc.words })
  if (!had) return say(409, { error: OFF })
  if (!had.known) return say(400, { error: 'Send the list of titles first, with this one on it.' })
  if (had.gather) { const r = await deps.rpc('handbook_keep', { p_team: team, p_doc: d.doc.title, p_hash: hash, p_words: d.doc.words }); return r.error ? say(400, r) : say(200, r) }   // the first big read: no AI, a person makes the notes
  const save = async items => say(200, await deps.rpc('handbook_propose', { p_team: team, p_doc: d.doc.title, p_hash: hash, p_items: items }))
  if (had.same) return save([])
  if (await deps.over('eterna-door-docs', team, 40, 86400)) return say(429, { error: 'That’s 40 documents today. Send the rest tomorrow.' })
  const r = readParts((await deps.ask(compareAsk(d.doc, had))).text, d.doc, had, leaks); if (!r) return say(500, { error: 'Ohvara couldn’t read that one. Try once more in 10 minutes.' })
  // no name of anybody here in the notes
  if (r.items.length && await deps.rpc('handbook_named', { p_door: team, p_text: r.items.map(i => `${i.title} ${i.body}`).join(' . ') })) {
    const keep = []; for (const i of r.items) if (await deps.rpc('handbook_named', { p_door: team, p_text: `${i.title} ${i.body}` })) r.dropped++; else keep.push(i)
    r.items = keep
  }
  const out = await save(r.items); if (r.dropped) out.body.left_out = r.dropped
  return out
}
// The bot found an answer, or it isn't there. Whoever asked hears it in their chat; it becomes a note for everyone.
async function answer(deps, t, a) {
  if (a.error) return say(a.status, { error: a.error })
  const had = await deps.rpc('handbook_todo_one', { p_door: t.team, p_id: a.id, p_words: a.words ?? '', p_page: a.page ?? null, p_link: a.link ?? null })
  if (!had) return say(400, { error: 'Ohvara doesn’t know that question. Ask for the questions again.' })
  if (!had.open) return say(200, { ok: true, result: 'already answered, nothing changed' })
  const give = async p => { const r = await deps.rpc('handbook_answer', { p_door: t.team, p_id: a.id, p }); return r.error ? say(400, r) : say(200, r) }
  if (!a.found) return give({ found: false, ...(a.why ? { why: a.why } : {}) })
  if (await deps.rpc('handbook_named', { p_door: t.team, p_text: `${a.answer} . ${a.words}` })) return say(422, { error: 'Refused, nothing was kept: somebody’s name is in there. Send it again without names.' })
  if (had.page) a.page = had.page   // its name on the bot's own list, so the note changes when that page does
  const ai = await quiet(deps.ask(answerAsk(had.question, a, had))); const p = readReply(ai?.text, had.question, a, had, leaks)
  return give({ ...p, micros: ai?.micros ?? 0 })
}

// P1284. What Eterna paid. The bot asks whose pages to read ("payments"), then sends one page at a time ("slips") and the balances once. Only
// people Ohvara names, only onto their own Pay page. What isn't theirs is refused in payDoor1243.js; Off is checked again where it's saved.
const PAYS = ['payments', 'slips', 'balances'], PAY_OFF = 'Payments are off in Ohvara for this team. Nothing was kept. Skip that part.'
async function payments(deps, t, type, body) {
  const who = await deps.rpc('pay_ask', { p_team: t.team }); if (!who?.on) return say(409, { error: PAY_OFF })
  const people = onlyOnce(who.people)
  if (type === 'payments') {
    const read = people.filter(p => p.read).map(p => ({ agent: p.name, range: p.all ? 'All time' : 'Last 60 days', ...(p.owner ? { page: 'yours' } : {}) }))
    return say(200, { ok: true, result: read.length ? 'read these' : 'nobody to read today', read })
  }
  const r = readPay(body, t.day, people); if (r.error) return say(r.status, { error: r.error }); if (r.note) return say(200, { ok: true, result: r.note })
  // a line's own mark holds a policy number, so only its hash is kept
  const slips = await Promise.all(r.slips.map(async s => ({ ...s, same: (await sha256(`${r.agent}|${s.same}`)).slice(0, 40) })))
  // the same part again changes nothing; the same part with other lines in it takes its place
  const run = [r.run, r.agent || 'balances', r.part || 1, (await sha256(JSON.stringify([slips, r.balances, r.total ?? null, r.range ?? null]))).slice(0, 8)].join(':')
  try {
    const out = await deps.rpc('pay_take', { p_team: t.team, p_run: run, p: { ...r, slips } })
    return say(out.error ? 400 : 200, out)
  } catch (e) { if (e?.code === 'P0001') return say(409, { error: PAY_OFF }); throw e }
}

// deps: { rpc(fn, args), over(bucket, key, max, seconds), admin(jwt) → is this an Ohvara admin?, wake(url, key, what) → did Grok take it?, ask(body) → { text, micros } }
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
    return await deps.wake(r.url, r.key, 'refresh') ? say(200, { ok: true }) : say(502, { error: 'Grok didn’t answer. Check that the routine isn’t paused and the key is current.' })
  }

  const t = /^edoor_[0-9a-f]{64}$/.test(token) ? await deps.rpc('door_open', { p_hash: await sha256(token) }) : null
  if (!t) {
    // a wrong key learns nothing, and only gets so many tries
    return await deps.over('eterna-door-bad', ip, 20, 3600) ? say(429, { error: 'Too many tries. Wait an hour.' }) : say(401, { error: 'That key doesn’t work. Ask for a new one in Ohvara.' })
  }
  const type = String(body?.type || '').trim().toLowerCase(), pays = PAYS.includes(type)   // P1284: a page a person, so payments have their own count
  if (await deps.over(pays ? 'eterna-door-pay' : t.gather ? 'eterna-door-first' : 'eterna-door', t.team, pays ? 400 : t.gather ? 600 : 120, 3600)) return say(429, { error: 'Too many drops this hour. Wait and send once.' })
  if (!t.on) return say(409, { error: 'Eterna updates are off in Ohvara. Nothing was kept.' })
  if (!body || typeof body !== 'object') return say(400, { error: `That isn’t JSON. ${HOW}` })

  if (pays) return payments(deps, t, type, body)
  if (type === 'stopped') {
    if (/academy/i.test(String(body.why || ''))) return say(200, await deps.rpc('door_academy', { p_team: t.team, p_out: true }))   // its own sign-in: everything else goes on
    const r = await deps.rpc('door_stop', { p_team: t.team, p_why: String(body.why || '').slice(0, 20) })
    await quiet(deps.rpc('handbook_stopped', { p_door: t.team }))
    return say(200, r)
  }
  if (type === 'questions') return say(200, await deps.rpc('handbook_todo', { p_door: t.team }))
  if (type === 'answer') return answer(deps, t, readAnswer(body, leaks, dayOf, t.day))
  if (type === 'rates') {
    const r = readRates(body, leaks); if (r.error) return say(r.status, { error: r.error })
    try { const out = await deps.rpc('pay_grid_take', { p_team: t.team, p: r.rates }); return say(out.error ? 400 : 200, out) } catch (e) { if (e?.code === 'P0001') return say(409, { error: 'The comp grid is off in Ohvara for this team. Nothing was kept.' }); throw e }
  }
  if (type === 'ideas') {
    const r = readIdeas(body)
    if (r.error) return say(r.status, { error: r.error })
    const out = await deps.rpc('door_ideas', { p_team: t.team, p: r.ideas })
    return out.error ? say(429, { error: out.error }) : say(200, out) // P1283: too many in a day says so, it isn't a 500
  }
  if (type === 'documents') return documents(deps, t, readDocs(body, leaks))
  const drop = readDrop(body, t.day)
  if (drop.error) return say(drop.status, { error: drop.error })
  // P1240: policies have their own switch, per team
  const pol = drop.type === 'policies' ? await deps.rpc('save_ctx', { p_team: t.team }) : null
  if (pol && !pol.on) return say(409, { error: 'Policies are off in Ohvara for this team. Nothing was kept. Skip that page.' })
  const ctx = await deps.rpc('door_ctx', { p_team: t.team, p_kind: drop.type, p_run: drop.run })
  if (ctx.again) return say(200, { ok: true, result: `already had this ${KINDS[drop.type].toLowerCase()} run, nothing changed` })
  const plan = pol ? planPolicies(drop, { ...ctx, known: pol.known }) : planDrop(drop, ctx)
  // P1289: everybody in Eterna comes in, so a policy is only left out while a leader hasn't said whose it is. That's said, never quietly dropped
  const notes = [...drop.notes]
  if (plan.strangers) notes.push(`${plan.strangers} ${plan.strangers === 1 ? 'policy' : 'policies'} left out: the Agents page asks whose ${plan.strangers === 1 ? 'it is' : 'they are'}`)
  if (plan.unsure) notes.push(`${plan.unsure} ${plan.unsure === 1 ? 'policy' : 'policies'} left out: two people have that name in Eterna, and a leader wasn’t sure whose ${plan.unsure === 1 ? 'it is' : 'they are'}`)
  if (plan.fresh) notes.push(`${plan.fresh} new from Eterna`)
  if (plan.twice) notes.push(`${plan.twice} ${plan.twice === 1 ? 'row was' : 'rows were'} for somebody already in it, so ${plan.twice === 1 ? 'it was' : 'they were'} put together`) // P1283
  const took = await deps.rpc('door_take', { p_team: t.team, p_kind: drop.type, p_run: drop.run, p_day: drop.day, p: { ...plan, got: drop.got, notes } })
  if (!pol) await quiet(deps.rpc('handbook_fresh', { p_door: t.team }))   // P1229: somebody asked Athena for the newest numbers
  return say(200, took)
}
