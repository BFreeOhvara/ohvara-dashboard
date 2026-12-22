// P1224 — Athena on the sample portal: the real rules (lib/athena1224.js) and the real tools (lib/athenaTools1224.js) on the
// sample Tracker, in memory. Only the reading is different: a few phrases by pattern here, the AI on a real account.
import { SAMPLE_TRACKER, putPerson, sampleTracker, subscribe } from './trackerSample1223.js'
import { buildRows, checklist, statusOf, stepWord } from '../lib/tracker1223.js'
import { checkin, answerOf, applyAll, asksFor, askId, diffWords, hello, isDue, localParts, addDays, luckText, needsConfirm, stillOpen, wrapUp, whoIs, withCfg, withPrefs, firstOf } from '../lib/athena1224.js'
import { runTool } from '../lib/athenaTools1224.js'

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
const myName = () => sampleTracker().leaders.find(l => l.id === me()).name
const say = (role, text, cards = []) => { S.messages = [...S.messages, { id: id('m'), role, text, cards, at: new Date().toISOString() }] }
const person = pid => sampleTracker().people.find(p => p.id === pid)

function start() {
  if (S) return
  S = { cfg: withCfg(), prefs: withPrefs(), messages: [], asks: {}, actions: {}, todos: [], asked: {}, unconfirmed: { t18: true }, on: true, cap: 1000, spent: 214 }
  const c = checkin(sampleTracker().people, team(), { me: me(), tz: tz() })
  const cards = c.asks.map(a => { const k = askId(a); S.asks[k] = { ...a, id: k, status: 'open' }; S.asked[k] = { status: 'open' }; return { type: 'ask', ask_id: k } })
  say('athena', `${hello(myName(), c.asks.length, new Date(), tz())}${c.more ? ` ${c.more} more can wait until tomorrow.` : ''}`, cards)
}
const act = (pid, changes) => {
  const before = person(pid); const after = applyAll(before, changes, myName())
  putPerson(pid, after)
  const a = { id: id('a'), person_id: pid, before, after, status: 'done' }
  S.actions[a.id] = a
  return a
}
const desk = words => ({
  people: sampleTracker().people, rules: sampleTracker().rules, cfg: S.cfg, leaders: sampleTracker().leaders, me: me(), owner: team().owner, now: new Date(), tz: tz(), words, cards: [], touched: new Set(),
  asks: Object.values(S.asks).filter(a => a.status === 'open'),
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
  answer: async (ask, answerId, x) => answer(ask, answerId, x),
})
function answer(ask, answerId, x) {
  const a = answerOf(ask, answerId, x)
  if (a.error) throw new Error(a.error)
  const day = localParts(new Date(), tz()).day
  S.asks[ask.id] = { ...S.asks[ask.id], status: 'answered', said: a.a.label, next: a.again ? addDays(day, a.again) : null }
  S.asked[ask.id] = a.again ? { status: 'snoozed', next: addDays(day, a.again) } : { status: 'answered' }
  return a.changes.length ? act(a.a.person_id || ask.person_id, a.changes) : null
}
// After a tap: what comes next for the same person, right away (passed → fingerprints, license, NPN; failed → the retake).
function follow(pid) {
  const p = person(pid)
  if (!p) return []
  return asksFor(p, team().rules, S.cfg, new Date(), tz()).filter(a => /^(after|retake|eterna)/.test(a.key) && isDue(a, S.asked, localParts(new Date(), tz()).day))
    .map(a => { const k = askId(a); S.asks[k] = { ...a, id: k, status: 'open' }; S.asked[k] = { status: 'open' }; return { type: 'ask', ask_id: k } })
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
const blank = { item: '', date: '', text: '' }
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
  return { on: S.on, admin: false, day: localParts(new Date(), tz()).day, cfg: S.cfg, prefs: S.prefs, me: t.me, leaders: t.leaders, team: 'Saint Imperial', people: t.people.filter(p => !p.out).map(p => ({ id: p.id, name: p.name, phone: p.phone })), messages: S.messages, asks: S.asks,
    actions: Object.fromEntries(Object.values(S.actions).map(a => [a.id, a.status])), todos: S.todos, unconfirmed: S.unconfirmed, cap: S.cap, spent: S.spent }
}
export const SAMPLE_ATHENA = {
  watch: onAthenaSample,
  async home() { return home() },
  async say(text) {
    start(); say('you', text); emit(); await wait(900)
    const d = desk(S.messages.filter(m => m.role === 'you').slice(-4).map(m => m.text).join('\n'))
    const words = await read(text, d)
    const cards = d.cards.flatMap(c => (c.type === 'done' && c.words[0] === 'Passed the exam' ? [c, ...follow(c.person_id)] : [c]))
    say('athena', words, cards); emit()
  },
  // picks: [{ id, date }] for a question with several answers; one answer = one pick
  async answer(ask_id, picks, x = {}) {
    await wait(250)
    const ask = S.asks[ask_id]
    if (!ask || ask.status !== 'open') throw new Error('That one is already answered')
    const a = answerOf(ask, picks[0].id, { date: picks[0].date, text: x.text })
    if (a.error) throw new Error(a.error)
    const cards = []
    if (needsConfirm(a.changes)) {
      const d = desk(''); await runTool(d, 'remove_person', { name: ask.name, said: ask.name, why: '' }); cards.push(...d.cards)
      S.asks[ask_id] = { ...ask, status: 'answered', said: a.a.label }; S.asked[ask_id] = { status: 'answered' }
      say('athena', 'Your call. Tap Remove and I’ll take them off.', cards); emit(); return
    }
    if (a.draft) {
      answer(ask, picks[0].id, {}); const p = person(ask.person_id)
      say('athena', 'Here’s one. It opens in your own Messages.', [{ type: 'draft', person_id: p.id, name: p.name, text: luckText(p) }]); emit(); return
    }
    const did = picks.map(k => answer(ask, k.id, { date: k.date, text: x.text })).filter(Boolean)
    if (ask.multi) S.asks[ask_id].said = picks.map(k => ask.answers.find(q => q.id === k.id).label).join(', ')
    // several ticks on one person = one Undo
    const by = Object.values(did.reduce((m, r) => { m[r.person_id] = m[r.person_id] ? { ...m[r.person_id], after: r.after, all: [...m[r.person_id].all, r] } : { ...r, all: [r] }; return m }, {}))
    by.forEach(r => { S.actions[r.id] = { ...S.actions[r.id], after: r.after }; cards.push({ type: 'done', action_id: r.id, person_id: r.person_id, name: r.after.name, words: diffWords(r.before, r.after, team().leaders).concat(x.text ? [`Note: ${x.text}`] : []) }) })
    cards.forEach(c => { if (!c.words.length) c.words = ['Confirmed today'] })
    const next = ask.person_id ? follow(ask.person_id).filter(c => c.ask_id !== ask_id) : []
    if (cards.length || next.length) say('athena', '', [...cards, ...next])
    emit()
  },
  async undo(action_id) {
    await wait(250)
    const a = S.actions[action_id]
    if (!a || a.status !== 'done') throw new Error('That can’t be undone')
    putPerson(a.person_id, a.before); a.status = 'undone'; emit()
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
  // the Sunday evening message, on its own button in the sample
  async wrap() { start(); say('athena', `Here’s the week.\n${wrapUp(buildRows(sampleTracker().people, sampleTracker().rules), sampleTracker().rules, new Date(), tz(), { this: 7897, last: 6240 }).join('\n')}`); emit() },
}
export const resetAthena = () => { S = null; n = 0 }
