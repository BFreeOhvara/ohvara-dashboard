// athena — P1235: talking to her in the app. A web call with the voice company; what she hears and says goes through them, and
// each tool she uses comes back here. A live call acts as the person it is with, through athena_call_as (migration 370): it can
// read, note, add a to-do and put a card on the screen. Every tap still happens on the screen, with their own sign-in.
import { deskOf, systemText, contextText, cardsOf } from './core.js'
import { SHEET, TOOLS, runTool, toolsFor } from './tools.js'
import { say as sayErr } from './cards.js'
import { plain } from './desk.js'
import { IDEA_TOOLS } from './ideas.js'
import { HANDBOOK_VOICE } from './handbook.js'
import { turnsOf, microsOf, secsOf, agentBody, CENTS_PER_MIN, VOICE_MODEL } from '../_shared/athenaCall1228.js'

export const VOICE = '11labs-Kathrine'
const MAX_MIN = 20
const strip = s => (Array.isArray(s) ? s.map(strip) : s && typeof s === 'object' ? Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'additionalProperties').map(([k, v]) => [k, strip(v)])) : s)
const ALL = [...TOOLS, SHEET, ...toolsFor({ team: {} }).filter(t => t.name === 'invite_agent'), ...IDEA_TOOLS, ...HANDBOOK_VOICE]
const TALK = `

YOU ARE TALKING, OUT LOUD
- They hear you. One or two short sentences at a time, the way a person talks. Say times and money in words. No lists, no symbols, never read out a web address or an id.
- They can cut in at any moment: stop and listen. "Never mind", "bye", "that's all" or "thanks, that's it": say bye in a word or two and call end_call.
- Cards and buttons show up on their screen. Say what's on the card in a few words and that they can tap it. You can never tap for them, and a spoken yes doesn't do it.
- Which one? Say the names, not the buttons: "Denise Carter or Denise Walker?"
- You may be hearing a name wrong. If the tool can't find it, say the name you heard and ask.
- The Agents list (the Tracker) can't be changed out loud. Ask them to type it.
- A caller's health, height, weight, tobacco, medicines and doctor, and any Social Security, license or bank number: never ask for them, never repeat them. Say to type health on the call sheet.`

const asCall = (admin, id) => ({ rpc: (fn, args = {}) => admin('athena_call_as', { p_call: id, p_fn: fn, p_args: args }), fn: () => { throw sayErr('That needs a tap on the screen') }, insert: () => { throw sayErr('That needs a tap on the screen') } })

const OVER = ['ended', 'error', 'not_connected']
const look = (api, id) => api('GET', `/v2/get-call/${encodeURIComponent(id)}`)
const end = (api, id, log) => (api && id ? api('POST', `/v2/stop-call/${encodeURIComponent(id)}`).catch(e => log?.('[athena] stop call', e?.message)) : null)
// Right after a call the price may be missing or half counted: take the higher of theirs and ours until the final one comes.
const guess = (k, old) => { const s = secsOf(k); return { secs: s, micros: old ? microsOf(k) ?? 0 : Math.max(microsOf(k) ?? 0, Math.ceil((s / 60) * CENTS_PER_MIN * 1e4)), final: !!old } }

export async function talk(body, { me, db, admin, api, log, now }) {
  if (!api) throw sayErr('Talking isn’t set up yet')
  // One call at a time, for real: an earlier one still going is ended at the voice company, and one that ended is priced. Until
  // it has a price, the most it could cost is held back from this month's money (athena_held).
  for (const c of await admin('athena_calls_unpaid', { p_agent: me })) try {
    let k = await look(api, c.provider_id)
    if (!OVER.includes(k.call_status)) { await end(api, c.provider_id, log); k = await look(api, c.provider_id) }
    if (OVER.includes(k.call_status)) await admin('athena_call_done', { p_call: c.id, p: guess(k, c.old) })
  } catch (e) { log('[athena] price', e?.message) }
  const o = await admin('athena_call_open', { p_agent: me, p_page: body.page || {} }); let made = null
  try {
    if (!o.line?.agent_id) throw sayErr('Talking isn’t set up yet')
    const desk = await deskOf({ me, db, admin, log, now, page: body.page, voice: {} }); const first = plain(desk.f.name, 40).split(' ')[0]
    const secs = Math.floor(Math.min(MAX_MIN, o.micros_left / (CENTS_PER_MIN * 1e4)) * 60)
    const r = await api('POST', '/v2/create-web-call', { agent_id: o.line.agent_id, metadata: { athena_call: o.id }, agent_override: {
      retell_llm: { general_prompt: `${systemText(desk.f, '', true)}${TALK}\n\n${contextText(desk)}`, begin_message: `Hey ${first}.`, start_speaker: 'agent' },
      agent: { max_call_duration_ms: Math.max(60, secs) * 1000, boosted_keywords: [...new Set(desk.people.slice(0, 200).flatMap(p => p.name.split(' ')).filter(w => w.length > 2))].slice(0, 100) } } })
    made = r.call_id; await admin('athena_call_done', { p_call: o.id, p: { live: true, provider_id: made } })
    return { ok: true, id: o.id, token: r.access_token }
  } catch (e) { await end(api, made, log); await admin('athena_call_done', { p_call: o.id, p: made ? { provider_id: made } : { secs: 0, micros: 0, final: true } }); throw e }
}

// The voice company calling back: a tool she used, or the end of a call (the price comes with call_analyzed).
// index.ts has already checked the voice company's own signature on it.
export async function hook(body, { admin, api, wake, log, now = new Date() }) {
  const id = body?.call?.metadata?.athena_call; if (!id) return { ok: true }
  const c = await admin('athena_call_get', { p_call: id }); const theirs = body.call.call_id
  if (!c || !theirs || (c.provider_id && c.provider_id !== theirs)) return { error: 'That call isn’t known.' }
  if (body.event === 'call_ended') { await admin('athena_call_done', { p_call: id, p: { provider_id: theirs, secs: secsOf(body.call) } }); return { ok: true } }
  if (body.event === 'call_analyzed') { await admin('athena_call_done', { p_call: id, p: { provider_id: theirs, secs: secsOf(body.call), micros: microsOf(body.call), final: true } }); return { ok: true } }
  if (!body.name) return { ok: true }
  try {
    if (c.status !== 'live' || !c.on) { await end(api, theirs, log); return { error: 'The call is over. Say bye and call end_call.' } }
    const turns = turnsOf(body.call); const at = turns.findLastIndex(t => t.role === 'you'); const text = turns[at]?.text || ''
    const desk = await deskOf({ me: c.agent_id, db: asCall(admin, id), admin, wake, log, now, page: c.page, text, history: turns.slice(Math.max(0, at - 10), Math.max(0, at)), voice: { count: c.waiting || 0 } })
    const out = await runTool(desk, body.name, body.args || {})
    const cards = [...cardsOf(desk), ...(desk.open ? [{ type: 'open', to: desk.open }] : [])]
    if (cards.length) await admin('athena_post', { p: { agent_id: c.agent_id, text: '', cards } })
    return out
  } catch (e) { log('[athena] call tool', body.name, e?.raw || e?.message); return { error: e?.shown ? e.message : 'That didn’t work. Say so in a few words.' } }
}
export async function hangUp(body, { me, admin, api, log }) {
  const c = await admin('athena_call_get', { p_call: String(body.id || '') }); if (c?.agent_id === me) { await end(api, c.provider_id, log); await admin('athena_call_done', { p_call: c.id, p: {} }) }
  return { ok: true }
}

// ── Setting up her line (once, with Brayden's yes) ─────────────────────────────────────────────────────────────────
export const llmBody = url => ({ general_prompt: 'You are Athena, an AI. Say “Sorry, I can’t talk right now. Bye.” and call end_call.', begin_message: '', start_speaker: 'user',
  model_config: { type: 'cascading', primary: { model: VOICE_MODEL, tier: 'standard' }, backup: null, temperature: 0.3 },
  general_tools: [...ALL.map(t => ({ type: 'custom', name: t.name, description: t.description, parameters: strip(t.input_schema), url, method: 'POST', speak_during_execution: false, speak_after_execution: true, timeout_ms: 15000 })), { type: 'end_call', name: 'end_call', description: 'Hang up, after you said bye.' }] })
export async function setup(body, { admin, api, url }) {
  const was = await admin('athena_line_set', { p: {} })
  const llm = was.llm_id ? await api('PATCH', `/update-retell-llm/${was.llm_id}`, llmBody(url)) : await api('POST', '/create-retell-llm', llmBody(url))
  await admin('athena_line_set', { p: { llm_id: llm.llm_id } })
  const b = agentBody({ llmId: llm.llm_id, voiceId: body.voice_id || was.voice_id || VOICE, url, voice: { agent_name: 'Athena (in the app)', max_call_duration_ms: MAX_MIN * 6e4, end_call_after_silence_ms: 45000, ...(body.voice || {}) } })
  delete b.ring_duration_ms; delete b.ivr_option   // phone calls only
  const agent = was.agent_id ? await api('PATCH', `/update-agent/${was.agent_id}`, b) : await api('POST', '/create-agent', b)
  return { ok: true, line: await admin('athena_line_set', { p: { agent_id: agent.agent_id, voice_id: b.voice_id } }) }
}

// The voice company signs everything it sends: v=<time in ms>,d=<hmac of the exact body + time>, good for five minutes.
export async function signed(raw, header, key, now = Date.now()) {
  const m = /^v=(\d{10,16}),d=([0-9a-f]{64})$/i.exec(header || ''); if (!m || !key || Math.abs(now - Number(m[1])) > 3e5) return false
  const enc = new TextEncoder(); const k = await crypto.subtle.importKey('raw', enc.encode(key), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify'])
  return crypto.subtle.verify('HMAC', k, Uint8Array.from(m[2].match(/../g), h => parseInt(h, 16)), enc.encode(raw + m[1]))
}
