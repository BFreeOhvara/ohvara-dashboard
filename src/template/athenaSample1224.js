// P1224 — Athena on the sample portal: the real rules (lib/athena1224.js) and the real tools (lib/athenaTools1224.js) on the
// sample Tracker, in memory. Only the reading is different: a few phrases by pattern here, the AI on a real account.
import { SAMPLE_TRACKER, putPerson, sampleTracker, subscribe } from './trackerSample1223.js'
import { buildRows, checklist, statusOf, stepWord } from '../lib/tracker1223.js'
import { checkin, saidWords, applyAll, asksFor, askId, isDue, localParts, addDays, luckText, stillOpen, wrapUp, whoIs, withCfg, withPrefs, firstOf } from '../lib/athena1224.js'
import { named } from '../lib/athenaWho1224.js'
import { runTool } from '../lib/athenaTools1224.js'
import { answerPlan, second } from '../lib/athenaRun1224.js'
import { vcard } from '../lib/athenaCall1228.js'
import { noteAsk, worthAsking } from '../lib/trackerNotes1233.js'

const wait = (ms = 500) => new Promise(r => setTimeout(r, ms))
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone
let S = null
let n = 0
const id = k => `${k}${++n}`
const subs = new Set()
const emit = () => subs.forEach(f => f())
export const onAthenaSample = f => { subs.add(f); const off = subscribe(f); return () => { subs.delete(f); off() } }
const team = () => { const t = sampleTracker(); return { rules: t.rules, leaders: t.leaders, owner: t.leaders[0].id, cfg: S.cfg } }
const me = () => sampleTracker().me
const nameOf = lid => sampleTracker().leaders.find(l => l.id === lid)?.name
const myName = () => sampleTracker().leaders.find(l => l.id === me()).name
const say = (role, text, cards = []) => { S.messages = [...S.messages, { id: id('m'), role, text, cards, at: new Date().toISOString() }] }
const folk = () => named(sampleTracker().people, sampleTracker().leaders)
const person = pid => sampleTracker().people.find(p => p.id === pid)

function start() {
  if (S) return
  S = { cfg: { ...withCfg(), tracker_notes: true }, prefs: withPrefs(), messages: [], asks: {}, actions: {}, todos: [], asked: {}, unconfirmed: {}, on: true, cap: 1000, spent: 214,
    calls: { team: true, cap: 2000, on: false, days: [1, 2, 3, 4, 5], at: 1020 } }
  const c = checkin(folk(), team(), { tz: tz() })
  // P1233: the questions are in the bell and on the person's page, not in her chat
  const put = (a, status = 'open') => { const k = askId(a); S.asks[k] = { ...noteAsk(a, S.cfg), id: k, status }; S.asked[k] = { status } }
  c.asks.filter(worthAsking).forEach(a => put(a))
  // one that nobody answered for two days: off the bell, marked on the person
  const quiet = person('t18') && asksFor(folk().find(p => p.id === 't18'), team().rules, S.cfg, new Date(), tz()).find(worthAsking)
  if (quiet && !S.asks[askId(quiet)]) put(quiet, 'unconfirmed')
  // the other leader got the same questions and has already answered one
  const q = [...c.asks].reverse().find(a => !a.multi && a.answers.some(x => x.id === 'not_yet'))
  if (q) otherLeader(askId(q), [{ id: 'not_yet' }])
}
// The other Team Leader taps an answer (the sample has one person at the screen).
export function otherLeader(ask_id, picks) {
  const lid = sampleTracker().leaders.find(l => l.id !== me()).id
  settle(S.asks[ask_id], answerPlan(S.asks[ask_id], picks, '', new Date(), tz()), lid)
}
const act = (pid, changes, lid = me()) => {
  const before = person(pid); const after = applyAll(before, changes, nameOf(lid))
  putPerson(pid, after)
  const a = { id: id('a'), person_id: pid, before, after, status: 'done' }
  S.actions[a.id] = a
  return a
}
const desk = text => ({
  people: folk(), rules: sampleTracker().rules, cfg: S.cfg, leaders: sampleTracker().leaders, me: me(), owner: team().owner, now: new Date(), tz: tz(), text, history: [], cards: [], touched: new Set(),
  asks: Object.values(S.asks).filter(a => a.status === 'open' && !a.unsure),
  act: async (pid, changes) => act(pid, changes),
  add: async v => {
    await SAMPLE_TRACKER.add(v)
    const p = { ...sampleTracker().people[sampleTracker().people.length - 1] }
    if (v.course_start) { p.dates = { ...p.dates, course_start: v.course_start }; putPerson(p.id, p) }
    const a = { id: id('a'), person_id: p.id, before: null, after: p, status: 'done' }; S.actions[a.id] = a
    return { id: a.id, person: p }
  },
  propose: async x => { const a = { id: id('a'), status: 'waiting', ...x }; S.actions[a.id] = a; return a.id },
  todo: async t => { const row = { id: id('d'), text: t.text, due: t.due, person_id: t.person_id, who: t.who, remind: t.remind, done: false }; S.todos = [...S.todos, row]; return row },
  answer: async (ask, answerId, x) => { const plan = answerPlan(ask, [{ id: answerId, date: x.date }], x.text, new Date(), tz()); if (plan.error) throw new Error(plan.error); return settle(ask, plan)[0] || null },
})
// Saves an answer: the question is settled for every leader, and each person it changes gets one Undo.
function settle(ask, plan, lid = me()) {
  if (plan.unsure) { S.asks[ask.id] = { ...S.asks[ask.id], unsure: true }; return [] }
  S.asks[ask.id] = { ...S.asks[ask.id], status: plan.next ? 'snoozed' : 'answered', said: plan.said, next: plan.next, by: nameOf(lid), by_id: lid, said_at: new Date().toISOString() }
  S.asked[ask.id] = plan.next ? { status: 'snoozed', next: plan.next } : { status: 'answered' }
  return plan.changes.map(c => { const r = act(c.person_id, c.changes, lid); r.ask = ask.id; return r })
}
// After a tap: what comes next for the same person, right away (passed → fingerprints, license, NPN; failed → the retake).
function follow(pid) {
  const p = person(pid)
  if (!p) return []
  return asksFor(p, team().rules, S.cfg, new Date(), tz()).filter(a => /^(after|retake|eterna)/.test(a.key) && isDue(a, S.asked, localParts(new Date(), tz()).day))
    .forEach(a => { const k = askId(a); S.asks[k] = { ...noteAsk(a, S.cfg), id: k, status: 'open' }; S.asked[k] = { status: 'open' } })
}

// The sample's reading of a line. Returns her words; the cards come from the tools.
const DAYS = ['sunday', 'monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday']
function dayIn(t) {
  const L = localParts(new Date(), tz())
  if (/\btomorrow\b/i.test(t)) return addDays(L.day, 1)
  if (/\btoday\b/i.test(t)) return L.day
  const m = /\b(sun|mon|tue|wed|thu|fri|sat)[a-z]*\b/i.exec(t)
  if (!m) return null
  const k = DAYS.findIndex(x => x.startsWith(m[1].toLowerCase()))
  return addDays(L.day, ((k - L.dow + 7) % 7) || 7)
}
const nameIn = (t, people) => { const w = t.match(/[A-Za-z'’]{3,}/g) || []; for (let i = 0; i < w.length; i++) for (const q of [`${w[i]} ${w[i + 1] || ''}`.trim(), w[i]]) { const hit = whoIs(q, people.filter(p => !p.out)); if (hit.length) return { said: q, name: hit[0].name } } return null }
const blank = { item: '', date: '', text: '', words: '' }
async function read(text, d) {
  const rows = buildRows(d.people, d.rules)
  const t = text.trim()
  if (/who.*(help|stuck|behind)|needs? help\??$/i.test(t)) {
    const x = rows.filter(r => r.status === 'off' || r.status === 'watch').slice(0, 6)
    return x.length ? `${x.filter(r => r.status === 'off').length} Off Track, ${x.filter(r => r.status === 'watch').length} on Watch:\n${x.map(r => `${r.name}: ${r.reason}`).join('\n')}` : 'Nobody right now. Everyone is On Track.'
  }
  const add = /^(?:add (?:a )?(?:recruit|person)[:,]?|we[’']?re onboarding|onboarding)\s*(.*)$/i.exec(t)
  if (add) {
    if (!add[1]) return 'Who are we adding? Give me a name and a phone number if you have it.'
    const [nm, ...rest] = add[1].split(/,/)
    const r = await runTool(d, 'add_person', { name: nm.trim(), phone: rest.join(' ').replace(/[^\d]/g, ''), step: 'studying', course_start: '' })
    return r.error || (r.phone_not_saved ? 'Added. The phone number needs all 10 digits, so I left it out. What’s the full number?' : 'Added. I’ll check on the course tomorrow.')
  }
  if (/partial/i.test(t)) { const c = ['Ethos', 'Corebridge', 'TransAmerica', 'Americo', 'Mutual of Omaha'].find(x => new RegExp(x, 'i').test(t)) || 'Ethos'; const r = await runTool(d, 'change_rule', { rule: 'partial_counts', op: 'add', value: c }); return r.error ? `${r.error}.` : 'That changes a rule for everyone, so it needs your tap.' }
  const todo = /^remind me (?:to )?(.*)$/i.exec(t)
  if (todo) { const r = await runTool(d, 'make_todo', { text: todo[1].replace(/\s*(on )?(tomorrow|today|(sun|mon|tue|wed|thu|fri|sat)[a-z]*day)\b/i, ''), leader: 'me', person: '', due: dayIn(t) || addDays(localParts(new Date(), tz()).day, 1), remind: true }); return r.error || 'Done. I’ll remind you.' }
  const who = nameIn(t.replace(/\b(what|does|need|text|remove|write|passed|today|next)\b/gi, ' '), d.people)
  if (!who) return 'On sample data I only follow a few lines. Try “Who needs help?”, “Curtis passed today, fingerprints Thursday”, “What does Malik need?”, “Remove Tasha” or “Add a recruit: Jada Cole”.'
  if (/\b(remove|take .* off|dropped out|quit)\b/i.test(t)) { const r = await runTool(d, 'remove_person', { ...who, why: '' }); return r.error || 'Your call. Tap Remove and I’ll take them off.' }
  if (/\b(text|write|message|draft)\b/i.test(t)) { const f = firstOf(who.name); const r = await runTool(d, 'draft_message', { ...who, text: `Hey ${f}, checking in on you. Where are you at, and is anything holding you up? I’ve got time today if you want to talk it through.` }); return r.error || 'Here’s one. It opens in your own Messages.' }
  if (/passed|failed|finger|state proof|note/i.test(t)) {
    const ch = []; const day = dayIn(t.replace(/passed today|today/i, ''))
    if (/passed/i.test(t)) ch.push({ ...blank, kind: 'exam_result', text: 'passed' })
    if (/failed/i.test(t)) ch.push({ ...blank, kind: 'exam_result', text: 'failed' })
    if (/finger|prints/i.test(t) && day) ch.push({ ...blank, kind: 'done', item: 'fingerprints_booked', date: day })
    if (/state proof/i.test(t)) ch.push({ ...blank, kind: 'done', item: 'state_proof' })
    if (ch.length) { const r = await runTool(d, 'update_person', { ...who, changes: ch }); return r.error ? 'Which one?' : /passed/i.test(t) ? 'Great news. Saved.' : 'Saved.' }
  }
  const p = whoIs(who.name, d.people)[0]; const l = checklist(p, d.rules).now
  return `${p.name} is at ${stepWord(p.step)}. ${statusOf(p, d.rules).reason}.\n${l.length ? `Next: ${l.slice(0, 4).map(i => i.label.split(':')[0]).map(x => (/^[A-Z][a-z]/.test(x) ? x[0].toLowerCase() + x.slice(1) : x)).join(', ')}.` : 'Nothing left on this step.'}`
}

const home = () => {
  start()
  const t = sampleTracker()
  for (const a of Object.values(S.asks)) if (a.status === 'open' && !stillOpen(a, person(a.person_id), t.rules, S.cfg, new Date(), tz())) S.asks[a.id] = { ...a, status: 'closed' }
  return { on: S.on, admin: false, day: localParts(new Date(), tz()).day, cfg: S.cfg, prefs: S.prefs, me: t.me, leaders: t.leaders, team: 'Saint Imperial', people: t.people.filter(p => !p.out).map(p => ({ id: p.id, name: p.name, phone: p.phone, handler: p.handler })), messages: S.messages, asks: S.asks,
    actions: Object.fromEntries(Object.values(S.actions).map(a => [a.id, a.status])), todos: S.todos, unconfirmed: S.unconfirmed, cap: S.cap, spent: S.spent }
}
export const SAMPLE_ATHENA = {
  watch: onAthenaSample,
  async home() { return home() },
  async say(text) {
    start(); say('you', text); emit(); await wait(900)
    const d = desk(text)
    const words = await read(text, d)
    d.cards.forEach(c => { if (c.type === 'done' && c.words[0] === 'Passed the exam') follow(c.person_id) })
    say('athena', words, d.cards); emit()
  },
  async undo(action_id) {
    await wait(250)
    const a = S.actions[action_id]
    if (!a || a.status !== 'done') throw new Error('That can’t be undone')
    putPerson(a.person_id, a.before); a.status = 'undone'
    if (a.ask) reopen(a.ask)
    emit()
  },
  async confirm(action_id, yes) {
    await wait(250)
    const a = S.actions[action_id]
    if (!a || a.status !== 'waiting') throw new Error('That one is already settled')
    a.status = yes ? 'done' : 'no'
    if (yes && a.kind === 'rule') { await SAMPLE_TRACKER.rules(a.payload.rules) } else if (yes) { a.before = person(a.person_id); a.after = applyAll(a.before, a.payload.changes, myName()); putPerson(a.person_id, a.after) }
    emit()
  },
  async todoDone(todo_id, on) { S.todos = S.todos.map(t => (t.id === todo_id ? { ...t, done: on } : t)); emit() },
  async prefs(patch) { await wait(150); S.prefs = withPrefs({ ...S.prefs, ...patch }); emit() },
  async settings(p) { start(); await wait(150); if (p.cfg?.name) S.cfg = withCfg({ ...S.cfg, name: p.cfg.name }); if ('on' in p) S.on = p.on; if (p.cap) S.cap = p.cap; emit() },
  // her phone calls: the switch and the times work, nobody is ever called from the sample
  calls: {
    async home() {
      start(); const c = S.calls; const admin = { on: c.team, cap: c.cap, spent: 312, leaders: c.on ? 2 : 1, number: '+15125550142' }
      return c.team ? { admin, ready: true, on: c.on, new_cell: false, days: c.days, at: c.at, cell: '0118', number: admin.number, limit: false, last: c.on ? { at: new Date(Date.now() - 864e5).toISOString(), outcome: 'answered', direction: 'out' } : null,
        words: `I agree that ${S.cfg.name}, an AI, may call my cell ending 0118 about my team's check-in, on the days and at the time I pick. I can stop it here or by telling ${S.cfg.name} to stop calling.` } : { admin, ready: false }
    },
    async set(p) { await wait(150); for (const k of ['on', 'days', 'at']) if (k in p) S.calls[k] = p[k]; return SAMPLE_ATHENA.calls.home() },
    async admin(p) { await wait(150); if ('on' in p) S.calls.team = p.on; if (p.cap != null) S.calls.cap = p.cap; return { ok: true } },
    card: (number, name) => `data:text/vcard;charset=utf-8,${encodeURIComponent(vcard(name, number))}`,
  },
  // the Sunday evening message, on its own button in the sample
  async wrap() { start(); say('athena', `Here’s the week.\n${wrapUp(buildRows(folk(), sampleTracker().rules), sampleTracker().rules, new Date(), tz(), { this: 7897, last: 6240 }).join('\n')}`); emit() },
}
// P1233: the same questions in the bell and on the person's page (hooks: useTrackerAsks1233.js).
const reopen = ask_id => {
  S.asks[ask_id] = { ...S.asks[ask_id], status: 'open', said: null, by: null, by_id: null, next: null, said_at: null, unsure: false }; S.asked[ask_id] = { status: 'open' }
}
export const SAMPLE_ASKS = {
  watch: onAthenaSample,
  async home() {
    const h = home()
    const waits = Object.fromEntries(Object.values(S.actions).filter(a => a.status === 'waiting' && a.ask).map(a => [a.ask, { id: a.id, title: a.title, mine: true }]))
    return { on: h.on, me: h.me, day: h.day, tz: tz(), prefs: h.prefs, cfg: h.cfg, name: h.cfg.name, leaders: h.leaders, people: h.people, asks: Object.values(S.asks).filter(a => a.status !== 'closed').map(a => ({ ...a, waiting: waits[a.id] || null })) }
  },
  // picks: [{ id, date, is }]. x: text, instead (the answer they saw and are changing), keep (leave the other leader's)
  async answer(ask_id, picks, x = {}) {
    await wait(250)
    const ask = S.asks[ask_id]
    if (!ask || ask.status === 'closed') throw new Error('That one is already up to date')
    if (x.keep) { emit(); return { text: `OK, “${saidWords(ask)}” stays.` } }
    const planFor = l => { const p = answerPlan(ask, l, x.text, new Date(), tz()); if (p.error) throw new Error(p.error); return p }
    let plan = planFor(picks); let clash = null
    if (!plan.unsure && ['answered', 'snoozed'].includes(ask.status)) {
      const s = second(ask, picks, plan, x.instead)
      if (s.same) { emit(); return {} }
      if (!s.keep) for (const a of Object.values(S.actions).filter(a => a.ask === ask_id && a.status === 'done').reverse()) { putPerson(a.person_id, a.before); a.status = 'undone' }
      const by = ask.by_id === me() ? 'You' : firstOf(ask.by)
      if (s.clash) clash = { text: `${by} already said “${saidWords(ask, s.theirs)}”. You${by === 'You' ? ' now' : ''} said “${saidWords(ask, s.clash)}”. Which is right?`, card: { type: 'clash', ask_id, was: s.said, by, theirs: saidWords(ask, s.theirs), mine: saidWords(ask, s.clash), picks: s.fight, text: x.text } }
      plan = s.picks.length ? { ...planFor(s.picks), said: s.said } : null
    }
    if (plan?.remove) {
      settle(ask, plan)
      const d = desk(ask.name); await runTool(d, 'remove_person', { name: ask.name, said: ask.name, why: '' })
      S.actions[d.cards[0].action_id].ask = ask_id; emit(); return {}
    }
    const did = plan ? settle(ask, plan) : []
    if (plan?.draft) {
      const p = person(ask.person_id)
      emit(); return { cards: [{ type: 'draft', person_id: p.id, name: p.name, text: luckText(p) }] }
    }
    if (did.length && ask.person_id) follow(ask.person_id)
    emit()
    return { said: plan?.said, text: clash?.text, cards: clash ? [clash.card] : [] }
  },
  async undo(ask_id) {
    await wait(250)
    for (const a of Object.values(S.actions).filter(a => a.ask === ask_id).reverse()) { if (a.status === 'done') { putPerson(a.person_id, a.before); a.status = 'undone' } else if (a.status === 'waiting') a.status = 'no' }
    reopen(ask_id); emit()
  },
  confirm: (id, yes) => SAMPLE_ATHENA.confirm(id, yes),
  prefs: p => SAMPLE_ATHENA.prefs(p),
}
export const resetAthena = () => { S = null; n = 0 }
