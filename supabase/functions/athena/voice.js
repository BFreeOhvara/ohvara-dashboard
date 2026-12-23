// athena — P1235: talking to her in the app. A web call with the voice company; what she hears and says goes through them, and
// each tool she uses comes back here. A live call acts as the person it is with, through athena_call_as (migration 370): it can
// read, note, add a to-do and put a card on the screen. Every tap still happens on the screen, with their own sign-in.
import { deskOf, systemText, contextText, cardsOf } from './core.js'
import { TOOLS, runTool, toolsFor } from './tools.js'
import { say as sayErr } from './cards.js'
import { plain } from './desk.js'
import { turnsOf, microsOf, secsOf, agentBody, CENTS_PER_MIN, VOICE_MODEL } from '../_shared/athenaCall1228.js'

export const VOICE = '11labs-Kathrine'
const MAX_MIN = 20
const strip = s => (Array.isArray(s) ? s.map(strip) : s && typeof s === 'object' ? Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'additionalProperties').map(([k, v]) => [k, strip(v)])) : s)
const ALL = [...TOOLS, ...toolsFor({ team: {} }).filter(t => t.name === 'invite_agent')]
const TALK = `

YOU ARE TALKING, OUT LOUD
- They hear you. One or two short sentences at a time, the way a person talks. Say times and money in words. No lists, no symbols, never read out a web address or an id.
- They can cut in at any moment: stop and listen. "Never mind", "bye", "that's all" or "thanks, that's it": say bye in a word or two and call end_call.
- Cards and buttons show up on their screen. Say what's on the card in a few words and that they can tap it. You can never tap for them, and a spoken yes doesn't do it.
- Which one? Say the names, not the buttons: "Denise Carter or Denise Walker?"
- You may be hearing a name wrong. If the tool can't find it, say the name you heard and ask.
- The Tracker can't be changed out loud. Ask them to type it.`

const asCall = (admin, id) => ({ rpc: (fn, args = {}) => admin('athena_call_as', { p_call: id, p_fn: fn, p_args: args }), fn: () => { throw sayErr('That needs a tap on the screen') }, insert: () => { throw sayErr('That needs a tap on the screen') } })

export async function talk(body, { me, db, admin, api, log, now }) {
  if (!api) throw sayErr('Talking isn’t set up yet')
  for (const c of await admin('athena_calls_unpaid', { p_agent: me })) try { const k = await api('GET', `/v2/get-call/${encodeURIComponent(c.provider_id)}`); await admin('athena_call_done', { p_call: c.id, p: { secs: secsOf(k), micros: microsOf(k) } }) } catch (e) { log('[athena] price', e?.message) }
  const o = await admin('athena_call_open', { p_agent: me, p_page: body.page || {} })
  try {
    if (!o.line?.agent_id) throw sayErr('Talking isn’t set up yet')
    const desk = await deskOf({ me, db, admin, log, now, page: body.page, voice: {}, tz: o.tz }); const first = plain(desk.f.name, 40).split(' ')[0]
    const secs = Math.floor(Math.min(MAX_MIN, o.micros_left / (CENTS_PER_MIN * 1e4)) * 60)
    const r = await api('POST', '/v2/create-web-call', { agent_id: o.line.agent_id, metadata: { athena_call: o.id }, agent_override: {
      retell_llm: { general_prompt: `${systemText(desk.f)}${TALK}\n\n${contextText(desk).replace(/\n\nTHEIR MESSAGE IS NEXT$/, '')}`, begin_message: `Hey ${first}.`, start_speaker: 'agent' },
      agent: { max_call_duration_ms: Math.max(60, secs) * 1000, boosted_keywords: [...new Set(desk.people.slice(0, 200).flatMap(p => p.name.split(' ')).filter(w => w.length > 2))].slice(0, 100) } } })
    await admin('athena_call_done', { p_call: o.id, p: { live: true, provider_id: r.call_id } })
    return { ok: true, id: o.id, token: r.access_token }
  } catch (e) { await admin('athena_call_done', { p_call: o.id, p: { secs: 0, micros: 0 } }); throw e }
}

// The voice company calling back: a tool she used, or the end of a call (the price comes with call_analyzed).
export async function hook(body, { admin, log, now = new Date() }) {
  const id = body?.call?.metadata?.athena_call; if (!id) return { ok: true }
  if (body.event === 'call_ended') { await admin('athena_call_done', { p_call: id, p: { provider_id: body.call.call_id, secs: secsOf(body.call) } }); return { ok: true } }
  if (body.event === 'call_analyzed') { await admin('athena_call_done', { p_call: id, p: { secs: secsOf(body.call), micros: microsOf(body.call) } }); return { ok: true } }
  if (!body.name) return { ok: true }
  try {
    const c = await admin('athena_call_get', { p_call: id }); if (!c || c.status !== 'live') return { error: 'The call is over. Say bye and call end_call.' }
    const turns = turnsOf(body.call); const at = turns.findLastIndex(t => t.role === 'you'); const text = turns[at]?.text || ''
    const desk = await deskOf({ me: c.agent_id, db: asCall(admin, id), admin, log, now, page: c.page, text, history: turns.slice(Math.max(0, at - 10), Math.max(0, at)), voice: {}, tz: c.tz })
    const out = await runTool(desk, body.name, body.args || {})
    const cards = [...cardsOf(desk), ...(desk.open ? [{ type: 'open', to: desk.open }] : [])]
    if (cards.length) await admin('athena_post', { p: { agent_id: c.agent_id, text: '', cards } })
    return out
  } catch (e) { log('[athena] call tool', body.name, e?.raw || e?.message); return { error: e?.shown ? e.message : 'That didn’t work. Say so in a few words.' } }
}
export async function hangUp(body, { me, admin }) {
  const c = await admin('athena_call_get', { p_call: String(body.id || '') }); if (c?.agent_id === me) await admin('athena_call_done', { p_call: c.id, p: {} })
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
