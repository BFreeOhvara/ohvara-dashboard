// team-ai — P1224: what each call does. Everything it needs is handed in, so node --test runs it with a fake database
// and a fake AI. rpc = the database as the signed-in leader; admin = the service role (her words, the cost, the check-ins).
import { withRules } from '../_shared/tracker1223.js'
import { withCfg, diffWords, luckText, stillOpen, saidWords, fullOf } from '../_shared/athena1224.js'
import { foldPath, withPaths } from '../_shared/path1234.js'
import { named, leadName } from '../_shared/athenaWho1224.js'
import { notePlan, noteAsk } from '../_shared/trackerNotes1233.js'
import { leaderDay, ownPlan, tellWords, trackerOwn, withTurns } from '../_shared/own1245.js'
import { systemFor, contextFor, converse, nextAsks, askCard, askRow, answerPlan, tickPlan, second, micros, MODEL, TROUBLE } from '../_shared/athenaRun1224.js'

// What the next check of "already asked?" sees: everything open on this leader's side.
const askedMap = asks => Object.fromEntries((asks || []).map(a => [a.id, { status: a.status }]))

export async function handle(body, { me, rpc, admin, call, log = () => {}, now = new Date() }) {
  if (body?.action === 'say') return say(body, { me, rpc, admin, call, log, now })
  if (body?.action === 'answer') return answer(body, { me, rpc, admin, log, now })
  if (body?.action === 'undo') return unanswer(body, { rpc, admin, now })
  throw Object.assign(new Error('Unknown action'), { shown: true })
}

export function deskFor({ t: t0, s, me, rpc, now, msg = null }) {
  const t = trackerOwn(t0, now)   // P1245: who has gone quiet, so she can say
  const cfg = withCfg(s.cfg)
  return {
    people: named(t.people, t.leaders, cfg), rules: withRules(t.rules), cfg, leaders: t.leaders, me, owner: s.owner, now, tz: s.tz, text: '', history: s.history || [], asks: s.asks || [], cards: [], touched: new Set(),
    act: async (id, changes) => { const before = t.people.find(p => p.id === id); const r = await rpc('team_ai_do', { p_msg: msg, p_person: id, p_changes: changes }); return { id: r.id, before, after: keep(t, r.after) } },
    add: async v => { const r = await rpc('team_ai_add', { p_msg: msg, p_name: v.name, p_phone: v.phone, p_step: v.step, p_start: v.course_start }); return { id: r.id, person: keep(t, r.person) } },
    propose: async x => rpc('team_ai_propose', { p_msg: msg, p_ask: null, p_kind: x.kind, p_person: x.person_id, p_payload: x.payload, p_title: x.title }),
    todo: async x => rpc('team_ai_todo_add', { p_who: x.who, p_person: x.person_id, p_text: x.text, p_due: x.due, p_remind: x.remind }),
    answer: async (ask, id, x) => {
      const plan = answerPlan(ask, [{ id, date: x.date }], x.text, now, s.tz)
      if (plan.error) throw new Error(plan.error)
      if (plan.unsure) { await rpc('team_ai_unsure', { p_ask: ask.id, p_next: plan.next }); return null }
      const before = t.people.find(p => p.id === plan.changes[0]?.person_id)
      const did = await rpc('team_ai_answer', { p_ask: ask.id, p_said: plan.said, p_next: plan.next, p_changes: plan.changes })
      if (!did.length) return null
      const fresh = trackerOwn(await rpc('team_tracker'), now); t.people = fresh.people; t.paths = fresh.paths
      return { id: did[0].id, before, after: t.people.find(p => p.id === did[0].person_id) }
    },
  }
}
// the newest copy of a person, so a second change in the same message builds on the first
function keep(t, row) { const p = foldPath(row, t); t.people = t.people.some(x => x.id === p.id) ? t.people.map(x => (x.id === p.id ? p : x)) : [...t.people, p]; return p }

// What comes next about someone goes to the other leaders too, quietly (no ping). Never in the way of the leader's own card.
export async function share({ admin, log }, { team_id, leaders, people, me, cards, next }) {
  if (!next.length) return
  const who = leadName((leaders || []).find(l => l.id === me)?.name, leaders, people)
  const text = cards.filter(c => c.type === 'done').map(c => `${who} on ${c.name}: ${c.words.join(', ')}.`).join('\n')
  for (const l of leaders || []) if (l.id !== me) try { await admin('team_ai_post', { p: { team_id, leader_id: l.id, text, cards: next.map(askCard), asks: next.map(askRow) } }) } catch (e) { log('[team-ai] share', e?.raw || e?.message) }
}

// P1233: the Tracker's own notifications are on. The follow-up questions land in every leader's bell, without an alert.
const askAll = async ({ admin, log }, { team_id, leaders, me, next }) => {
  if (!next.length) return
  const asks = next.map(a => askRow(noteAsk(a)))
  for (const l of [...(leaders || [])].sort((a, b) => (b.id === me) - (a.id === me))) try { await admin('team_tracker_post', { p: { team_id, leader_id: l.id, asks, notes: [] } }) } catch (e) { log('[team-ai] ask', e?.raw || e?.message) }
}

// What a message leaves behind, once its tools have run. Also used by the athena function (P1235) for a leader's Tracker.
export async function closeAnswered({ me, admin, now }, s, desk) {
  // questions this message settled some other way
  const shut = (s.asks || []).filter(a => a.person_id && desk.touched.has(a.person_id) && !stillOpen(a, desk.people.find(p => p.id === a.person_id), desk.rules, desk.cfg, now, s.tz)).map(a => a.id)
  // the other leaders see it close, with who said what
  for (const id of new Set((s.asks || []).filter(a => shut.includes(a.id)).map(a => a.person_id))) await admin('team_ai_ask_set', { p_team: s.team_id, p_keys: s.asks.filter(a => a.person_id === id && shut.includes(a.id)).map(a => a.id), p_status: 'closed',
    p_said: desk.cards.filter(c => c.type === 'done' && c.person_id === id).flatMap(c => c.words).join(', ').slice(0, 300) || null, p_by: me })
}
export async function finish({ me, admin, log, now }, s, desk, r) {
  // named again from how things stand now: "Marcus (Studying)" may have just moved on
  const now_ = desk && named(desk.people.map(p => ({ ...p, call: undefined })), desk.leaders, desk.cfg)
  const cards = []; const fresh = []; const asked = askedMap(s.asks); const notes = s.cfg?.tracker_notes === true
  for (const c of desk?.cards || []) {
    cards.push(c)
    if (c.type !== 'done' || !c.words.some(w => /^(Passed|Failed|Missed) the exam$/.test(w))) continue
    const next = nextAsks(now_.find(p => p.id === c.person_id), desk.rules, desk.cfg, asked, now, s.tz)
    if (!notes) cards.push(...next.map(askCard))
    fresh.push(...next)
  }
  // P1233: what comes next is asked in the notifications, not in her chat
  if (notes) await askAll({ admin, log }, { team_id: s.team_id, leaders: desk?.leaders, me, next: fresh })
  else await share({ admin, log }, { team_id: s.team_id, leaders: desk?.leaders, people: desk?.people, me, cards: cards.filter(c => fresh.some(a => a.person_id === c.person_id)), next: fresh })
  await admin('team_ai_post', { p: { team_id: s.team_id, leader_id: me, text: r.text, cards, asks: notes ? [] : fresh.map(askRow), ...(r.usage && micros(r.usage) > 0 ? { usage: { model: MODEL, tokens: r.usage, micros: micros(r.usage) } } : {}) } })
}

async function say(body, { me, rpc, admin, call, log, now }) {
  const text = String(body.text || '').trim()
  // on for this team, under the cap, not a runaway day: all checked here, before any paid call
  const s = await rpc('team_ai_say', { p_text: text, p_tz: typeof body.tz === 'string' ? body.tz : null })
  let desk; let r = { text: TROUBLE, usage: null }
  try {
    const [t0, keeps, turns] = await Promise.all([rpc('team_tracker'), rpc('retention_on').catch(() => null), rpc('my_turns').catch(() => null)]), t = withTurns(t0, turns)   // P1300: whose turn it is
    desk = deskFor({ t, s, me, rpc, now, msg: s.id })
    desk.text = text; if (keeps === 'team') desk.retention = () => rpc('retention_for_me')   // P1270
    r = await converse({ desk, text, call, system: systemFor({ team: s.team, people: desk.people, rules: t.rules, cfg: s.cfg, leaders: t.leaders, imports: t.imports, retention: !!desk.retention }, now, s.tz),
      context: contextFor({ me, leaders: t.leaders, people: desk.people, history: s.history, asks: desk.asks, now, tz: s.tz }) })
    if (r.failed) log('[team-ai] say', r.failed.raw || r.failed.message)
    await closeAnswered({ me, admin, now }, s, desk)
  } catch (e) { log('[team-ai] say setup', e?.raw || e?.message) }
  await finish({ me, admin, log, now }, s, desk, r)
  return { ok: true }
}

async function answer(body, { me, rpc, admin, log, now }) {
  // P1233: from the bell, a push or the person's page, the result comes back as an answer to this call. Her chat stays out of it.
  const notes = body.from === 'notes'
  const home = async () => { const x = await rpc(notes ? 'team_tracker_asks' : 'team_ai_home', {}); return notes ? { ...x, asks: Object.fromEntries((x.asks || []).map(a => [a.id, a])) } : x }
  let h = await home()
  if (!h.on) throw Object.assign(new Error('This isn’t on for your team yet'), { shown: true })
  let ask = h.asks?.[body.ask_id]
  if (!ask || ask.status === 'closed') throw Object.assign(new Error('That one is already up to date'), { shown: true })
  const text = typeof body.text === 'string' ? body.text : ''
  const planFor = picks => { const x = answerPlan(ask, picks, text, now, h.tz); if (x.error) throw Object.assign(new Error(x.error), { shown: true }); return x }
  let plan = body.keep === true ? null : planFor(body.picks)
  const cfg = withCfg(h.cfg); const back = {}
  const post = async x => (notes ? Object.assign(back, x) : admin('team_ai_post', { p: { team_id: h.team_id, leader_id: me, ...x } }))
  const ok = () => ({ ok: true, ...(notes ? { said: plan?.said || null, text: back.text || '', cards: back.cards || [] } : {}) })
  if (!plan) { await post({ text: `OK, “${saidWords(ask)}” stays.` }); return ok() }
  if (plan.unsure) { await rpc('team_ai_unsure', { p_ask: ask.id, p_next: plan.next }); return ok() }
  // The first answer saved wins. The same again is fine; a different one is shown next to it and asked, never written over.
  const save = x => rpc('team_ai_answer', { p_ask: ask.id, p_said: plan.said, p_next: plan.next, p_changes: plan.changes, ...x })
  const settle = async () => {
    for (let n = 0; ; n++) {
      try {
        if (!['answered', 'snoozed'].includes(ask.status)) return { did: await save({}) }
        const s = second(ask, body.picks, plan, body.instead)
        if (s.same) return null
        const x = { p_was: ask.said, p_keep: s.keep }
        if (s.picks.length) plan = { ...planFor(s.picks), said: s.said }
        const did = s.picks.length ? await save(x) : []
        if (!s.clash) return { did }
        const by = ask.by_id === me ? 'You' : leadName(ask.by, before.leaders, before.people); const say = w => saidWords(ask, w)
        return { did, clash: { text: `${by} already said “${say(s.theirs)}”. You${by === 'You' ? ' now' : ''} said “${say(s.clash)}”. Which is right?`, card: { type: 'clash', ask_id: ask.id, was: s.said, by, theirs: say(s.theirs), mine: say(s.clash), picks: s.fight, text } } }
      } catch (e) {
        if (e?.code !== 'taken' || n > 1) throw e
        h = await home(); ask = h.asks?.[body.ask_id]   // another leader was a moment earlier
        if (!ask || ask.status === 'closed') return null
      }
    }
  }
  const read = async () => { const t = withPaths(await rpc('team_tracker')); return { ...t, people: named(t.people, t.leaders, cfg) } }
  const before = await read()
  const done = await settle()
  if (!done) return ok()
  const person = before.people.find(p => p.id === ask.person_id)
  if (plan.remove && !done.clash) {
    const title = `Remove ${person ? fullOf(person) : ask.name} from the Agents list?`; const lines = ['They stay on file and can come back.']
    const id = await rpc('team_ai_propose', { p_msg: null, p_ask: ask.id, p_kind: 'change', p_person: ask.person_id, p_payload: { changes: [{ out: 'left' }] }, p_title: title })
    await post({ text: 'Your call. Tap Remove and I’ll take them off.', cards: [{ type: 'confirm', action_id: id, person_id: ask.person_id, title, lines, yes: 'Remove', tone: 'rose' }] })
    return ok()
  }
  const { did, clash } = done
  if (plan.draft && person && !done.clash) { await post({ text: 'Here’s one. It opens in your own Messages.', cards: [{ type: 'draft', person_id: person.id, name: fullOf(person), text: luckText(person) }] }); return ok() }
  if (!did.length) { if (clash) await post({ text: clash.text, cards: [clash.card] }); return ok() }
  const after = await read()
  const cards = did.map(x => {
    const a = after.people.find(p => p.id === x.person_id); const b = before.people.find(p => p.id === x.person_id)
    const note = plan.changes.find(c => c.person_id === x.person_id).changes.map(c => c.note).filter(Boolean).map(n => `Note: ${n}`)
    const words = [...diffWords(b, a, after.leaders), ...note]
    return { type: 'done', action_id: x.id, person_id: x.person_id, name: fullOf(b || a), words: words.length ? words : ['Confirmed today'] }
  })
  const next = ask.person_id ? nextAsks(after.people.find(p => p.id === ask.person_id), withRules(after.rules), cfg, { ...Object.fromEntries(Object.values(h.asks).map(a => [a.id, { status: a.status, next: a.next }])), [ask.id]: { status: 'answered' } }, now, h.tz) : []
  if (notes) { await askAll({ admin, log }, { team_id: h.team_id, leaders: after.leaders, me, next }); await post({ text: clash?.text || '', cards: [...cards, ...(clash ? [clash.card] : [])] }); return ok() }
  await share({ admin, log }, { team_id: h.team_id, leaders: after.leaders, people: after.people, me, cards, next })
  await post({ text: clash?.text || '', cards: [...cards, ...next.map(askCard), ...(clash ? [clash.card] : [])], asks: next.map(askRow) })
  return ok()
}

// Take an answer back. The follow-ups it led to ("which of these are done?") close with it.
async function unanswer(body, { rpc, admin, now }) {
  const u = await rpc('team_tracker_ask_undo', { p_ask: String(body.ask_id || '') })
  if (!u.person_id) return { ok: true }
  const h = await rpc('team_tracker_asks', {}); const t = await rpc('team_tracker'); const cfg = withCfg(h.cfg)
  const p = named(t.people, t.leaders, cfg).find(x => x.id === u.person_id)
  const shut = (h.asks || []).filter(a => a.person_id === u.person_id && a.id !== body.ask_id && a.status === 'open' && !stillOpen(a, p, withRules(t.rules), cfg, now, h.tz)).map(a => a.id)
  if (shut.length) await admin('team_ai_ask_set', { p_team: u.team_id, p_keys: shut, p_status: 'closed' })
  return { ok: true }
}

// The ten-minute run. One team's trouble never stops the next one's. calls: P1228, the phone calls that are due (calls.js).
export async function tick({ admin, log = () => {}, now = new Date(), calls = null }) {
  const n = { posts: 0, closed: 0, unconfirmed: 0, reminders: 0, failed: 0 }
  for (const t of await admin('team_ai_tick_data')) {
    try {
      // P1245: agents update themselves. Nobody asks this team's leaders anything; they get one message a day.
      let own = null
      if (t.notes) try { own = await admin('team_own_data', { p_team: t.team_id }) } catch (e) { log('[team-ai] own', e?.raw || e?.message) }
      if (own?.on) for (const [id, on] of Object.entries(own.told_on || {})) if (own.people?.[id]) own.people[id].told_on = on
      const plan = tickPlan(t, now)
      if (plan.close.length) { await admin('team_ai_ask_set', { p_team: t.team_id, p_keys: plan.close, p_status: 'closed' }); n.closed += plan.close.length }
      if (plan.unconfirmed.length) { await admin('team_ai_ask_set', { p_team: t.team_id, p_keys: plan.unconfirmed, p_status: 'unconfirmed' }); n.unconfirmed += plan.unconfirmed.length }
      if (own?.on) for (const p of plan.posts) if (p.wrapped) delete p.notify   // the Sunday wrap-up waits in her chat: the day's one message is below
      for (const p of plan.posts) if (await admin('team_ai_post', { p: { team_id: t.team_id, ...p } })) n.posts++
      if (own?.on) {
        const mine = ownPlan(t, own, now)
        if (mine.close.length) await admin('team_own_close', { p_team: t.team_id, p_list: mine.close })
        for (const x of mine.send) {   // one person's trouble never stops the next one's
          try { const w = tellWords(x.ask, x.n); if (await admin('team_own_send', { p_team: t.team_id, p_person: x.person_id, p_ask: x.ask, p_title: w.title, p_detail: w.detail })) n.asked = (n.asked || 0) + 1 } catch (e) { n.failed++; log('[team-ai] own send', e?.raw || e?.message) }
        }
        for (const p of leaderDay(t, own, now)) n.notes = (n.notes || 0) + (await admin('team_tracker_post', { p: { team_id: t.team_id, ...p } }) || 0)
      } else if (t.notes) {   // P1233: the questions and the news, in the bell
        try { t.cfg = { ...t.cfg, first_ids: await admin('my_path_first', { p_team: t.team_id }) || [] } } catch { /* P1234 not there: the leaders are asked right away */ }
        const say = notePlan(t, plan.live, now)
        if (say.unconfirmed.length) { await admin('team_ai_ask_set', { p_team: t.team_id, p_keys: say.unconfirmed, p_status: 'unconfirmed' }); n.unconfirmed += say.unconfirmed.length }
        for (const x of say.retext) await admin('team_ai_ask_text', { p_team: t.team_id, p_key: x.key, p_ask: x.ask })
        for (const p of say.posts) n.notes = (n.notes || 0) + (await admin('team_tracker_post', { p: { team_id: t.team_id, ...p } }) || 0)
      }
      for (const d of plan.todos) if (await admin('team_ai_todo_pinged', { p_id: d.id })) { await admin('team_ai_post', { p: { team_id: t.team_id, ...d.post } }); n.reminders++ }
    } catch (e) { n.failed++; log('[team-ai] tick', t.team_id, e?.raw || e?.message) }
  }
  // the written check-in is out: now whoever asked for a call
  if (calls) try { n.calls = await calls() } catch (e) { n.failed++; log('[team-ai] calls', e?.raw || e?.message) }
  return n
}
