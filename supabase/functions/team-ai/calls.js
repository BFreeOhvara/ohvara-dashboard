// team-ai — P1228: Athena's phone calls. Everything it needs is handed in, so node --test runs it with a fake database and a
// fake phone company. admin = the database as the service role; api(method, path, body) = the voice company (Retell).
//
// A call has no rights of its own: every read and change goes through team_ai_call_as (migration 363), which runs it as the
// leader the call is with, only while the call is live, and only from a short list. What the voice AI asks for is checked by
// the same code as the chat (athenaTools1224.js), against the words really heard on the line.
import { withRules } from '../_shared/tracker1223.js'
import { withCfg, stillOpen, clock, answerOf, askId } from '../_shared/athena1224.js'
import { named } from '../_shared/athenaWho1224.js'
import { TOOLS, runTool, saved } from '../_shared/athenaTools1224.js'
import { systemFor, nextAsks, askRow } from '../_shared/athenaRun1224.js'
import { callAsks, wordsFor, keep, callPrompt, askLine, doorLine, perCall, turnsOf, heard, readBack, changesOf, saidYes, outcomeOf, microsOf, secsOf, summary, passUntil, llmBody, agentBody, CENTS_PER_MIN, MAX_ASKS } from '../_shared/athenaCall1228.js'
import { deskFor, share } from './core.js'
import { trackerOwn } from '../_shared/own1245.js'

const OVER = { error: 'This call is over. Say goodbye and call end_call.' }
const asLeader = (admin, id) => (fn, args = {}) => admin('team_ai_call_as', { p_call: id, p_fn: fn, p_args: args })
const byKeys = (keys, asks) => keys.map(k => asks.find(a => a.id === k && a.status === 'open'))

// The prompt for one call: the chat's own rules and team list, then how to say it out loud.
async function script({ admin, id, facts, keys, opener, closer, inbound, now }) {
  const t = trackerOwn(await asLeader(admin, id)('team_tracker'), now)
  const people = named(t.people, t.leaders, withCfg(facts.cfg)); const asks = byKeys(keys, facts.asks).filter(Boolean)
  const system = systemFor({ team: facts.team, people, rules: t.rules, cfg: facts.cfg, leaders: t.leaders, imports: t.imports }, now, facts.tz)
  return { people, prompt: callPrompt({ system, facts, asks, opener, closer, inbound, now }) }
}

// ── She calls ──────────────────────────────────────────────────────────────────────────────────────────────────────
// team = one entry of team_ai_tick_data(). → { id } or { no: why }
export async function placeCall({ admin, api, log, now }, team, leader_id, force = false) {
  const facts = await admin('team_ai_call_facts', { p_team: team.team_id, p_leader: leader_id })
  const people = named(team.people, team.leaders, withCfg(facts.cfg))
  const asks = callAsks(facts.asks, people, withRules(team.rules), facts.cfg, now, facts.tz)
  if (!asks.length) return { no: 'nothing_open' }
  const w = wordsFor(facts, asks, people, now, facts.back ? 'callback' : 'daily')
  const c = await admin('team_ai_call_start', { p: { team_id: team.team_id, leader_id, asks: asks.map(a => a.id), opener: keep(w.opener), closer: keep(w.closer), ...(force ? { force: true } : {}) } })
  if (c.no) return c
  try {
    const s = await script({ admin, id: c.id, facts, keys: c.asks, opener: w.opener.text, closer: w.closer.text, inbound: false, now })
    const r = await api('POST', '/v2/create-phone-call', { from_number: c.from, to_number: c.to, override_agent_id: c.agent_id, metadata: { call_id: c.id }, agent_override: perCall({ prompt: s.prompt, facts, people: s.people }) })
    await admin('team_ai_call_set', { p_call: c.id, p: { provider_id: r.call_id } })
    return { id: c.id }
  } catch (e) {
    log('[team-ai] call not placed', e?.raw || e?.message)
    await admin('team_ai_call_done', { p_call: c.id, p: { outcome: 'not_placed', micros: 0 } })
    return { no: 'not_placed' }
  }
}

// Every ten minutes, after the written check-ins. The database says who may be called; one team's trouble never stops the next.
export async function dueCalls(x) {
  const { admin, api, log } = x; const n = { placed: 0, waiting: 0, swept: 0 }
  const d = await admin('team_ai_call_due')
  for (const id of d.stale) try { const c = await admin('team_ai_call_get', { p_call: id }); await finish(x, c.provider_id ? await api('GET', `/v2/get-call/${encodeURIComponent(c.provider_id)}`) : {}, id, true); n.swept++ } catch (e) { log('[team-ai] sweep', e?.raw || e?.message); await admin('team_ai_call_done', { p_call: id, p: { outcome: 'failed' } }) }
  if (!d.due.length) return n
  const teams = await admin('team_ai_tick_data')
  for (const l of d.due) try {
    const t = teams.find(k => k.team_id === l.team_id); if (!t) continue
    const r = await placeCall(x, t, l.leader_id); if (r.id) n.placed++; else n.waiting++
  } catch (e) { log('[team-ai] call', e?.raw || e?.message) }
  return n
}

// ── They call her ──────────────────────────────────────────────────────────────────────────────────────────────────
export async function inbound({ admin, log, now }, body) {
  const q = body.call_inbound || {}
  try {
    const c = await admin('team_ai_call_in', { p_from: String(q.from_number || ''), p_provider: String(q.call_id || crypto.randomUUID()) })
    if (c.no === 'reject') return { call_inbound: { reject: true } }
    if (c.no) return { call_inbound: { ...(c.id ? { metadata: { call_id: c.id } } : {}), agent_override: perCall({ line: doorLine(c.no) }) } }
    const { facts } = await admin('team_ai_call_get', { p_call: c.id })
    const t = await asLeader(admin, c.id)('team_tracker'); const all = named(t.people, t.leaders, withCfg(facts.cfg))
    const asks = callAsks(facts.asks, all, withRules(t.rules), facts.cfg, now, facts.tz); const keys = asks.map(a => a.id)
    if (keys.length) await admin('team_ai_call_set', { p_call: c.id, p: { asks: keys } })
    const w = wordsFor({ ...facts, met: true }, asks, all, now)
    const s = await script({ admin, id: c.id, facts, keys, opener: '', closer: w.closer.text, inbound: true, now })
    return { call_inbound: { metadata: { call_id: c.id }, agent_override: perCall({ prompt: s.prompt, facts, people: s.people, inbound: true }) } }
  } catch (e) { log('[team-ai] inbound', e?.raw || e?.message); return { call_inbound: { agent_override: perCall({ line: 'Hi, it’s Athena. Something isn’t working on my side. It’s all in the app. Bye.' }) } } }
}

// ── A tool she uses while talking ──────────────────────────────────────────────────────────────────────────────────
const SAVES = new Set(['update_person', 'answer_checkin', 'add_person', 'remove_person', 'confirm', 'pass_on'])
export async function tool({ admin, log, now }, body) {
  const id = body.call?.metadata?.call_id; const args = body.args || {}
  const c = id ? await admin('team_ai_call_get', { p_call: id }) : null
  if (!c || c.status !== 'live' || !c.facts) return OVER
  const f = c.facts; const rpc = asLeader(admin, id); const post = p => admin('team_ai_call_set', { p_call: id, p })
  if (body.name === 'stop_calling') { const said = turnsOf(body.call).filter(t => t.role === 'you').pop()?.text || args.said; await post({ stop: String(said || '') }); return { ok: true, say: 'Done, I won’t call. It’s all in the app.', then: 'end_call' } }
  if (body.name === 'call_later') {
    const r = await post({ later: Math.round(Number(args.minutes)) || 60 })
    return r.ok ? { ok: true, say: `OK, I’ll try you around ${clock(r.at)}.`, then: 'end_call' } : { ok: false, say: r.no === 'once' ? 'No problem. It’s all in the app when you’re ready.' : 'That’s too late to call today, so it’s in the app when you’re ready.', then: 'end_call' }
  }
  const t = await rpc('team_tracker')
  const desk = deskFor({ t, s: { ...f, history: [], asks: byKeys(c.asks, f.asks) }, me: f.leader_id, rpc, now })
  const turns = turnsOf(body.call); const mem = c.mem || {}
  const first = heard(turns, desk.people, desk.leaders); const pick = mem.pick && mem.pick.turn === first.turn - 1 ? mem.pick.card : null
  const h = pick ? heard(turns, desk.people, desk.leaders, pick) : first
  desk.text = h.text; desk.history = h.history
  const same = mem.turn === h.turn
  for (const k of ['touched', 'did', 'results', 'nudged']) desk[k] = new Set(same ? mem[k] || [] : [])
  const wasTouched = new Set(desk.touched)
  let pending = c.pending || []; const skipped = new Set(mem.skipped || []); const settled = new Set(); let out

  // Anything that moves a person to another step is said back first and saved only after a yes.
  const act = desk.act; const answer = desk.answer
  const hold = (p, changes, x) => {
    const line = readBack(p, changes, desk.leaders, now); if (!line) return
    pending = [...pending.filter(k => k.person_id !== p.id), { person_id: p.id, name: p.call || p.name, words: line.replace(/^So [^:]*: /, '').replace(/\. Right\?$/, ''), line, changes, turn: h.turn, ...x }]
    throw Object.assign(new Error('read_back'), { held: true })
  }
  desk.act = async (pid, changes) => { hold(desk.people.find(p => p.id === pid), changes, {}); return act(pid, changes) }
  desk.answer = async (ask, a, x) => {
    const p = desk.people.find(k => k.id === ask.person_id)
    if (p) hold(p, changesOf(ask, a, x), { ask_id: ask.id, answer: a, x })
    const r = await answer(ask, a, x); settled.add(ask.id); return r
  }

  if (body.name === 'confirm') {
    const l = pending.filter(p => p.turn < h.turn)      // only what was said to them before this answer
    if (!pending.length) out = { error: 'Nothing is waiting for a yes.' }
    else if (!l.length) out = { error: `Not saved. Say it first and wait for the answer: ${pending.map(p => p.line).join(' ')}` }
    else if (args.answer !== 'yes') { pending = pending.filter(p => !l.includes(p)); out = { ok: true, saved: [], now: 'Not saved. Ask what’s right.' } }
    else if (!saidYes(h.text)) out = { error: 'That wasn’t a clear yes. Not saved. Ask once more in other words.' }
    else {
      pending = pending.filter(p => !l.includes(p)); const did = []
      for (const k of l) try {
        const p = desk.people.find(z => z.id === k.person_id); if (!p) throw new Error(`${k.name} is off the Agents list now`)
        const ask = k.ask_id && desk.asks.find(a => a?.id === k.ask_id)
        const r = ask ? await answer(ask, k.answer, k.x) : await act(k.person_id, k.changes)
        if (ask) settled.add(ask.id); desk.touched.add(p.id); did.push(r ? saved(desk, r, p, k.changes) : { ok: true })
      } catch (e) { did.push({ error: e.message }) }
      out = did.length === 1 ? did[0] : { ok: !did.some(d => d.error), results: did }
    }
  } else if (body.name === 'pass_on') {
    const ask = desk.asks[Number(String(args.question).replace(/\D/g, '')) - 1]
    if (!ask) out = { error: 'That question isn’t open' }
    else if (args.why === 'not_sure') { const u = ask.answers?.find(a => a.unsure); await rpc('team_ai_unsure', { p_ask: ask.id, p_next: u ? answerNext(ask, u, now, f.tz) : passUntil(now, f.tz) }); settled.add(ask.id); out = { ok: true } }
    else { skipped.add(ask.id); out = { ok: true } }
  } else if (TOOLS.some(k => k.name === body.name)) {
    out = await runTool(desk, body.name, args)
    if (out.error === 'read_back') out = { read_back: pending.filter(p => p.turn === h.turn).map(p => p.line).join(' '), saved: false }
  } else out = { error: 'No such tool' }

  // what this settled, for everybody, and what comes next about the same person
  const fresh = []; const moved = [...desk.touched].filter(p => !wasTouched.has(p) || desk.cards.some(k => k.person_id === p))
  const did = desk.cards.filter(k => k.type === 'done')
  if (did.length) {
    const shut = f.asks.filter(a => a.person_id && !settled.has(a.id) && moved.includes(a.person_id) && !stillOpen(a, desk.people.find(p => p.id === a.person_id), desk.rules, desk.cfg, now, f.tz))
    for (const pid of new Set(shut.map(a => a.person_id))) await admin('team_ai_ask_set', { p_team: c.team_id, p_keys: shut.filter(a => a.person_id === pid).map(a => a.id), p_status: 'closed', p_said: did.filter(k => k.person_id === pid).flatMap(k => k.words).join(', ').slice(0, 300) || null, p_by: f.leader_id })
    shut.forEach(a => settled.add(a.id))
    const asked = Object.fromEntries(f.asks.map(a => [a.id, { status: settled.has(a.id) ? 'answered' : a.status }]))
    for (const k of did) if (k.words.some(w => /^(Passed|Failed|Missed) the exam$/.test(w))) fresh.push(...nextAsks(desk.people.find(p => p.id === k.person_id), desk.rules, desk.cfg, asked, now, f.tz))
    if (fresh.length) {
      await admin('team_ai_post', { p: { team_id: c.team_id, leader_id: f.leader_id, asks: fresh.map(askRow) } })
      await share({ admin, log }, { team_id: c.team_id, leaders: desk.leaders, people: desk.people, me: f.leader_id, cards: did.filter(k => fresh.some(a => a.person_id === k.person_id)), next: fresh })
    }
  }
  const pickNow = desk.cards.find(k => k.type === 'pick')
  await post({ mem: { turn: h.turn, touched: [...desk.touched], did: [...desk.did], results: [...desk.results], nudged: [...desk.nudged], skipped: [...skipped], ...(pickNow ? { pick: { turn: h.turn, card: pickNow } } : same && mem.pick ? { pick: mem.pick } : {}) },
    pending: pending.length ? pending : null, cards: desk.cards.filter(k => k.type !== 'pick'), asks: fresh.map(askId) })

  if (out.error || out.read_back || !SAVES.has(body.name)) return out
  const list = [...c.asks.map((k, i) => ({ i, a: f.asks.find(a => a.id === k && a.status === 'open') })), ...fresh.map((a, i) => ({ i: c.asks.length + i, a: { ...a, id: askId(a) } }))]
  const next = list.find(({ i, a }) => a && i < MAX_ASKS && !settled.has(a.id) && !skipped.has(a.id))
  if (pending.length) return { ...out, still_waiting_for_a_yes: pending.map(p => p.line).join(' ') }
  return { ...out, next: next ? `Ask this now: ${askLine(next.a, next.i, f.said)}` : c.direction === 'in' ? 'Nothing else is open. See what they want, or say your last line and call end_call.' : 'That was the last one. Say your last line, then call end_call.' }
}
const answerNext = (ask, a, now, tz) => { const x = answerOf(ask, a.id); return x.again ? new Date(Date.parse(`${passUntil(now, tz)}T12:00:00Z`) + (x.again - 2) * 864e5).toISOString().slice(0, 10) : passUntil(now, tz) }

// ── The end of a call ──────────────────────────────────────────────────────────────────────────────────────────────
export async function finish({ admin, now }, call, id = call?.metadata?.call_id, final = false) {
  if (!id) return { ok: true }
  const c = await admin('team_ai_call_get', { p_call: id }); if (!c) return { ok: true }
  // she used a tool after they spoke: it was answered, whatever else is known
  const outcome = c.mem?.turn ? 'answered' : outcomeOf(call); const p = { outcome, secs: secsOf(call) }
  const cost = call.call_cost ? microsOf(call) : final ? microsOf(call) ?? Math.ceil(CENTS_PER_MIN * 1e4) : null
  if (cost != null) p.micros = cost
  if (c.status === 'live' && c.facts) {
    if (c.facts.is_test) p.transcript = turnsOf(call).map(t => `${t.role === 'you' ? 'Leader' : 'Athena'}: ${t.text}`).join('\n')
    if (outcome === 'answered') p.post = summary({ cards: c.cards || [], asks: byKeys(c.asks, c.facts.asks).filter(Boolean), pending: c.pending, later: c.callback_at ? local(c.callback_at, c.facts.tz) : null, now, tz: c.facts.tz })
  }
  await admin('team_ai_call_done', { p_call: id, p })
  return { ok: true }
}
const local = (iso, tz) => new Date(iso).toLocaleString('sv-SE', { timeZone: tz }).replace(' ', 'T').slice(0, 16)

// Everything the voice company sends us, behind the secret in the address.
export async function hook(x, body) {
  if (body?.event === 'call_inbound') return inbound(x, body)
  if (body?.name && body?.call) {
    try { return await tool(x, body) } catch (e) { x.log('[team-ai] call tool', body.name, e?.raw || e?.message); return { error: e?.shown ? e.message : 'That didn’t save. Say so in a few words, and that it’s in the app.' } }
  }
  if (body?.event === 'call_ended') return finish(x, body.call)
  if (body?.event === 'call_analyzed') return finish(x, body.call, undefined, true)
  return { ok: true }
}

// ── Setting up her line (cron secret only; run once, with Brayden's yes) ───────────────────────────────────────────
export async function setup({ admin, api, url }, body) {
  switch (body.action) {
    case 'call_numbers': { const r = await api('GET', '/v2/list-phone-numbers?limit=100'); return { numbers: (r.items || r || []).map(n => ({ number: n.phone_number, nickname: n.nickname, out: n.outbound_agents, in: n.inbound_agents })) } }
    case 'call_voices': { const r = await api('GET', '/list-voices'); return { voices: r.filter(v => v.gender === 'female' && /american/i.test(v.accent || '')).map(v => ({ id: v.voice_id, name: v.voice_name, provider: v.provider, age: v.age, preview: v.preview_audio_url })) } }
    case 'call_line': {
      const was = await admin('team_ai_line_set', { p: {} })
      const llm = was.llm_id ? await api('PATCH', `/update-retell-llm/${was.llm_id}`, llmBody(url)) : await api('POST', '/create-retell-llm', llmBody(url))
      await admin('team_ai_line_set', { p: { llm_id: llm.llm_id } })
      const b = agentBody({ llmId: llm.llm_id, voiceId: body.voice_id || was.voice_id, url, voice: body.voice || {} })
      const agent = was.agent_id ? await api('PATCH', `/update-agent/${was.agent_id}`, b) : await api('POST', '/create-agent', b)
      const line = await admin('team_ai_line_set', { p: { agent_id: agent.agent_id, voice_id: b.voice_id } })
      const number = body.number || line.number; if (!number) return { ok: true, line }
      const one = [{ agent_id: agent.agent_id, weight: 1 }]
      await api('PATCH', `/update-phone-number/${encodeURIComponent(number)}`, { nickname: 'Athena (team leaders only)', outbound_agents: one, inbound_agents: one, inbound_webhook_url: url, allowed_inbound_country_list: ['US', 'CA'], allowed_outbound_country_list: ['US'] })
      return { ok: true, line: await admin('team_ai_line_set', { p: { number } }) }
    }
    default: return null
  }
}
// A test call, now. The database refuses it for any team but the test team.
export async function callNow(x, body) {
  const t = (await x.admin('team_ai_tick_data')).find(k => k.team_id === body.team_id)
  return t ? placeCall(x, t, body.leader_id, true) : { no: 'off' }
}
