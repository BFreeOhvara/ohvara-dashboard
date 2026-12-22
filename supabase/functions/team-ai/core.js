// team-ai — P1224: what each call does. Everything it needs is handed in, so node --test runs it with a fake database
// and a fake AI. rpc = the database as the signed-in leader; admin = the service role (her words, the cost, the check-ins).
import { withRules } from '../_shared/tracker1223.js'
import { withCfg, diffWords, luckText, stillOpen } from '../_shared/athena1224.js'
import { systemFor, contextFor, converse, nextAsks, askCard, askRow, answerPlan, tickPlan, micros, MODEL, TROUBLE } from '../_shared/athenaRun1224.js'

// What the next check of "already asked?" sees: everything open on this leader's side.
const askedMap = asks => Object.fromEntries((asks || []).map(a => [a.id, { status: a.status }]))

export async function handle(body, { me, rpc, admin, call, log = () => {}, now = new Date() }) {
  if (body?.action === 'say') return say(body, { me, rpc, admin, call, log, now })
  if (body?.action === 'answer') return answer(body, { me, rpc, admin, now })
  throw Object.assign(new Error('Unknown action'), { shown: true })
}

function deskFor({ t, s, me, rpc, now, msg = null }) {
  const cfg = withCfg(s.cfg)
  return {
    people: t.people, rules: withRules(t.rules), cfg, leaders: t.leaders, me, owner: s.owner, now, tz: s.tz, words: '', asks: s.asks || [], cards: [], touched: new Set(),
    act: async (id, changes) => { const before = t.people.find(p => p.id === id); const r = await rpc('team_ai_do', { p_msg: msg, p_person: id, p_changes: changes }); return { id: r.id, before, after: keep(t, r.after) } },
    add: async v => { const r = await rpc('team_ai_add', { p_msg: msg, p_name: v.name, p_phone: v.phone, p_step: v.step, p_start: v.course_start }); return { id: r.id, person: keep(t, r.person) } },
    propose: async x => rpc('team_ai_propose', { p_msg: msg, p_ask: null, p_kind: x.kind, p_person: x.person_id, p_payload: x.payload, p_title: x.title }),
    todo: async x => rpc('team_ai_todo_add', { p_who: x.who, p_person: x.person_id, p_text: x.text, p_due: x.due, p_remind: x.remind }),
    answer: async (ask, id, x) => {
      const plan = answerPlan(ask, [{ id, date: x.date }], x.text, now, s.tz)
      if (plan.error) throw new Error(plan.error)
      const before = t.people.find(p => p.id === plan.changes[0]?.person_id)
      const did = await rpc('team_ai_answer', { p_ask: ask.id, p_said: plan.said, p_next: plan.next, p_changes: plan.changes })
      if (!did.length) return null
      const fresh = await rpc('team_tracker'); t.people = fresh.people
      return { id: did[0].id, before, after: t.people.find(p => p.id === did[0].person_id) }
    },
  }
}
// the newest copy of a person, so a second change in the same message builds on the first
function keep(t, p) { t.people = t.people.some(x => x.id === p.id) ? t.people.map(x => (x.id === p.id ? p : x)) : [...t.people, p]; return p }

async function say(body, { me, rpc, admin, call, log, now }) {
  const text = String(body.text || '').trim()
  // on for this team, under the cap, not a runaway day: all checked here, before any paid call
  const s = await rpc('team_ai_say', { p_text: text, p_tz: typeof body.tz === 'string' ? body.tz : null })
  let desk; let r = { text: TROUBLE, usage: null }
  try {
    const t = await rpc('team_tracker')
    desk = deskFor({ t, s, me, rpc, now, msg: s.id })
    desk.words = [...(s.history || []).filter(m => m.role === 'you').slice(-3).map(m => m.text), text].join('\n')
    r = await converse({ desk, text, call, system: systemFor({ team: s.team, people: t.people, rules: t.rules, cfg: s.cfg, leaders: t.leaders, imports: t.imports }, now),
      context: contextFor({ me, leaders: t.leaders, history: s.history, asks: desk.asks, now, tz: s.tz }) })
    if (r.failed) log('[team-ai] say', r.failed.raw || r.failed.message)
    // questions this message settled some other way
    const shut = (s.asks || []).filter(a => a.person_id && desk.touched.has(a.person_id) && !stillOpen(a, desk.people.find(p => p.id === a.person_id), desk.rules, desk.cfg, now, s.tz)).map(a => a.id)
    if (shut.length) await admin('team_ai_ask_set', { p_team: s.team_id, p_keys: shut, p_status: 'closed' })
  } catch (e) { log('[team-ai] say setup', e?.raw || e?.message) }
  const cards = []; const asks = []; const asked = askedMap(s.asks)
  for (const c of desk?.cards || []) {
    cards.push(c)
    if (c.type !== 'done' || !c.words.some(w => /^(Passed|Failed|Missed) the exam$/.test(w))) continue
    const next = nextAsks(desk.people.find(p => p.id === c.person_id), desk.rules, desk.cfg, asked, now, s.tz)
    cards.push(...next.map(askCard)); asks.push(...next.map(askRow))
  }
  await admin('team_ai_post', { p: { team_id: s.team_id, leader_id: me, text: r.text, cards, asks, ...(r.usage && micros(r.usage) > 0 ? { usage: { model: MODEL, tokens: r.usage, micros: micros(r.usage) } } : {}) } })
  return { ok: true }
}

async function answer(body, { me, rpc, admin, now }) {
  const h = await rpc('team_ai_home', {})
  if (!h.on) throw Object.assign(new Error('This isn’t on for your team yet'), { shown: true })
  const ask = h.asks?.[body.ask_id]
  if (!ask || !['open', 'unconfirmed'].includes(ask.status)) throw Object.assign(new Error('That one is already answered'), { shown: true })
  const plan = answerPlan(ask, body.picks, typeof body.text === 'string' ? body.text : '', now, h.tz)
  if (plan.error) throw Object.assign(new Error(plan.error), { shown: true })
  const cfg = withCfg(h.cfg); const post = x => admin('team_ai_post', { p: { team_id: h.team_id, leader_id: me, ...x } })
  const before = await rpc('team_tracker')
  const person = before.people.find(p => p.id === ask.person_id)
  if (plan.remove) {
    const title = `Remove ${ask.name} from the Tracker?`; const lines = ['They stay on file and can come back.']
    const id = await rpc('team_ai_propose', { p_msg: null, p_ask: ask.id, p_kind: 'change', p_person: ask.person_id, p_payload: { changes: [{ out: 'left' }] }, p_title: title })
    await rpc('team_ai_answer', { p_ask: ask.id, p_said: plan.said, p_next: null, p_changes: [] })
    await post({ text: 'Your call. Tap Remove and I’ll take them off.', cards: [{ type: 'confirm', action_id: id, person_id: ask.person_id, title, lines, yes: 'Remove', tone: 'rose' }] })
    return { ok: true }
  }
  const did = await rpc('team_ai_answer', { p_ask: ask.id, p_said: plan.said, p_next: plan.next, p_changes: plan.changes })
  if (plan.draft && person) { await post({ text: 'Here’s one. It opens in your own Messages.', cards: [{ type: 'draft', person_id: person.id, name: person.name, text: luckText(person) }] }); return { ok: true } }
  if (!did.length) return { ok: true }
  const after = await rpc('team_tracker')
  const cards = did.map(x => {
    const a = after.people.find(p => p.id === x.person_id); const b = before.people.find(p => p.id === x.person_id)
    const note = plan.changes.find(c => c.person_id === x.person_id).changes.map(c => c.note).filter(Boolean).map(n => `Note: ${n}`)
    const words = [...diffWords(b, a, after.leaders), ...note]
    return { type: 'done', action_id: x.id, person_id: x.person_id, name: a.name, words: words.length ? words : ['Confirmed today'] }
  })
  const next = ask.person_id ? nextAsks(after.people.find(p => p.id === ask.person_id), withRules(after.rules), cfg, { ...Object.fromEntries(Object.values(h.asks).map(a => [a.id, { status: a.status, next: a.next }])), [ask.id]: { status: 'answered' } }, now, h.tz) : []
  await post({ text: '', cards: [...cards, ...next.map(askCard)], asks: next.map(askRow) })
  return { ok: true }
}

// The ten-minute run. One team's trouble never stops the next one's.
export async function tick({ admin, log = () => {}, now = new Date() }) {
  const n = { posts: 0, closed: 0, unconfirmed: 0, reminders: 0, failed: 0 }
  for (const t of await admin('team_ai_tick_data')) {
    try {
      const plan = tickPlan(t, now)
      if (plan.close.length) { await admin('team_ai_ask_set', { p_team: t.team_id, p_keys: plan.close, p_status: 'closed' }); n.closed += plan.close.length }
      if (plan.unconfirmed.length) { await admin('team_ai_ask_set', { p_team: t.team_id, p_keys: plan.unconfirmed, p_status: 'unconfirmed' }); n.unconfirmed += plan.unconfirmed.length }
      for (const p of plan.posts) if (await admin('team_ai_post', { p: { team_id: t.team_id, ...p } })) n.posts++
      for (const d of plan.todos) if (await admin('team_ai_todo_pinged', { p_id: d.id })) { await admin('team_ai_post', { p: { team_id: t.team_id, ...d.post } }); n.reminders++ }
    } catch (e) { n.failed++; log('[team-ai] tick', t.team_id, e?.raw || e?.message) }
  }
  return n
}
