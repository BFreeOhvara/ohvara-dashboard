// P1224 — what Athena can do: her tools, and the code that runs them. The AI only fills in a tool's blanks; this file
// decides who is meant, what is allowed right away and what waits for a tap. Used by the server
// (supabase/functions/team-ai), the sample portal and the tests. `desk` is where it acts:
//   { people, rules, cfg, leaders, me, owner, now, tz, text (the message), history, asks, cards, touched,
//     act(personId, changes) → { id, before, after }, add({ name, phone, step, course_start }) → { id, person },
//     propose({ kind, person_id, payload, title, lines }) → id, todo({ who, person_id, text, due_at, remind }) → row,
//     answer(ask, answerId, { date, text }) }
// She has no tool for texting, calling, posting, money, sign-ins or another team: those can't be asked for.
import { CHECKLIST, STEP_KEYS, STEPS, CARRIERS, dayDate, statusOf, withRules } from './tracker1223.js'
import { needsOf } from './path1234.js'
import { whoIs, inZone, diffWords, needsConfirm, ruleChange, ruleShow, RULE_WORDS, CARRIER_STATUS, detail, askId, answerOf, firstOf, fullOf, whenWord, withCfg } from './athena1224.js'
import { named, whoMeant } from './athenaWho1224.js'
import { retentionFacts } from './retention1270.js'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const DAYTIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/
const ITEMS = CHECKLIST.filter(i => !i.auto).map(i => i.key)
const str = description => ({ type: 'string', description })
const obj = (properties) => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) })
const NAME = str('The person’s full name, exactly as on the team list')
const SAID = str('The word(s) the leader typed for this person in this message, copied exactly ("Marcus", "zyrei", "he"), or "" if they typed none')
const WORDS = str('The leader’s own words this comes from, copied exactly from this message, with the person’s name if it is in that part')

// P1270: only where Retention is on for the team. The same numbers the Retention tab shows, read when she's asked.
export const RETENTION = { name: 'retention', description: 'Who on the team is keeping their policies and who is losing them: what’s about to fall off, what fell off and was saved this month, persistency at 30 days and 3 months, rapid chargebacks, and by carrier. Use it for “how’s retention?”, “who’s losing the most?”, persistency and chargebacks.', input_schema: obj({}) }
export const toolsOf = desk => [...TOOLS, ...(desk.retention ? [RETENTION] : [])]
export const TOOLS = [
  { name: 'update_person', description: 'Save what the leader told you about one person on the team. Several things about one person go in one call, in the order they happened. Only save what the leader said.',
    input_schema: obj({ name: NAME, said: SAID, changes: { type: 'array', items: obj({
      kind: { type: 'string', enum: ['done', 'not_done', 'exam_result', 'step', 'note', 'blocker', 'clear_blocker', 'course_pct', 'handler', 'check_on', 'carrier', 'training', 'still_in'] },
      item: { type: 'string', description: `done / not_done: one of ${ITEMS.join(', ')}. step: one of ${STEP_KEYS.join(', ')}. carrier: one of ${CARRIERS.join(', ')}. Else ""` },
      date: str('YYYY-MM-DD, or YYYY-MM-DDTHH:MM for an exam with a time. done: the day it is booked for or happened. check_on and training: the day. "" if none was said'),
      text: str('exam_result: passed, failed or no_show. note / blocker: the words. course_pct: the number. handler: the leader’s name, "me" or "nobody". carrier: Completed (approved), Partial, Sent to Carrier, Sent to Producer or Rejected. training: came or missed. Else ""'),
      words: WORDS,
    }) } }) },
  { name: 'add_person', description: 'Add someone new to the Agents list. Not for a person already on the team list.',
    input_schema: obj({ name: str('Their name as said'), phone: str('Digits as said, or ""'), step: { type: 'string', enum: STEP_KEYS, description: 'studying unless the leader says otherwise' }, course_start: str('YYYY-MM-DD they started the course if the leader said, else ""') }) },
  { name: 'look_up', description: 'Read everything on file about one person: checklist, dates, carriers, notes. Use it when the team list isn’t enough.', input_schema: obj({ name: NAME, said: SAID }) },
  { name: 'remove_person', description: 'Ask to take someone off the Agents list. The leader confirms with a tap; it does not happen by itself.', input_schema: obj({ name: NAME, said: SAID, why: str('The reason said, or ""') }) },
  { name: 'change_rule', description: 'Propose a change to the status rules (when someone is On Track, Watch or Off Track). The leader confirms with a tap.',
    input_schema: obj({ rule: { type: 'string', enum: Object.keys(RULE_WORDS) }, op: { type: 'string', enum: ['set', 'add', 'remove'], description: 'add / remove for lists (carriers, states); set for a number, yes/no or word' }, value: str('The number, true / false, or the names separated by commas') }) },
  { name: 'draft_message', description: 'Write a text message for the leader to send to someone from their own phone. You never send it.', input_schema: obj({ name: NAME, said: SAID, text: str('The message, in the leader’s voice, short and friendly') }) },
  { name: 'make_todo', description: 'A to-do or a reminder for a leader. Only when the leader asks for a to-do or to be reminded. Giving someone to a leader is update_person with handler, and needs no to-do.', input_schema: obj({ text: str('What to do, short'), leader: str('The leader’s name, or "me"'), person: str('Full name of the team member it’s about, or ""'), said: SAID, due: str('YYYY-MM-DD or YYYY-MM-DDTHH:MM, or ""'), remind: { type: 'boolean', description: 'true to ping them in the portal when it’s due' } }) },
  { name: 'answer_checkin', description: 'The leader answered one of your open questions in words. Use this for it instead of update_person.', input_schema: obj({ question: str('The question’s number (q1, q2, …)'), said: SAID, words: WORDS, answer: str('The answer’s id'), date: str('The day, if that answer needs one, else ""'), text: str('Their words, if that answer needs them, else ""') }) },
]

// Could this change come from these words? Only asked when a message names several people and says "he" or "she".
// The word(s) a leader would use for each checklist item. If neither the message nor the chat just before it has one, the AI
// ticked the wrong box ("got her license" is not "Upload state proof").
const ITEM_SAID = { npn_applied: /npn|n p n/, npn_issued: /npn|n p n/, license: /li[cs]/, fingerprints_booked: /print|prnt|finger/, fingerprints_done: /print|prnt|finger/, eterna: /eterna|onboard/, eterna_form: /form|eterna/, eterna_sign: /sign|agreement|eterna/, vtr: /vtr|v t r/, state_proof: /proof|state/, prework: /pre ?-?work/, expectations: /expect/, carrier_proof: /proof|carrier/, academy_exam: /academy|exam|exm|test/, roleplay: /role/, upline: /upline|form|submission|inbound/, cleared: /clear|calls|phones/, crm: /crm|dial ?pad/, orientation: /orient/, mocks: /mock/, signoff: /sign/ }
const low = s => String(s || '').toLowerCase()
// "hector is done with his" names no item at all, so the whole message counts for it.
const wrongBox = (c, desk) => {
  const re = ['done', 'not_done'].includes(c.kind) ? ITEM_SAID[c.item] : null; if (!re) return null
  const own = low(c.words); const from = own && Object.values(ITEM_SAID).some(x => x.test(own)) ? own : low(desk.text)
  if (re.test(from) || (desk.history || []).slice(-2).some(m => re.test(low(m.text)))) return null
  return `“${String(c.words).slice(0, 80)}” doesn’t say “${CHECKLIST.find(i => i.key === c.item).label}”. Nothing was saved. Pick the item it does say, or ask`
}
// An exam result only counts when the leader said one, now or just before ("text curtis congrats" is not a pass).
const RESULT = /\b(pas+e?d?|past|pased|pssed|pass(es|ing)|fail\w*|faild|bomb\w*|flunk\w*|miss\w*|no ?-?show\w*|didn.?t|did not|made it|got it|nailed|crushed|killed it|aced|smoked|licensed)\b/
const YES = /\b(yes|yeah|yea|yep|yup|ya|correct|right|he did|she did|they did|both)\b/; const ASKS = /\b(text|write|send|draft|message|congrats|congratulate|remind)\b/
const noResult = desk => { const t = low(desk.text); return RESULT.test(t) || (!ASKS.test(t) && (YES.test(t) || t.split(/\s+/).length <= 5) && (!(desk.history || []).length || desk.history.slice(-2).some(m => RESULT.test(low(m.text))))) ? null : 'The leader didn’t say how the exam went. Nothing was saved. Do what they did ask for; ask about the result if it matters' }
const near = (w, words) => words.some(x => x === w || (w.length > 3 && x.slice(0, 4) === w.slice(0, 4)))
function fitsOf(c) {
  const long = s => String(s || '').toLowerCase().split(/[^a-z0-9]+/).filter(w => w.length > 3 && !/^(they|them|their|theirs|with|that|this|from|have|been|says|said|still)$/.test(w))
  const re = c.kind === 'exam_result' ? /pass|past|fail|didn|no ?show|miss|bomb|flunk/ : c.kind === 'done' ? ITEM_SAID[c.item] : null
  if (re) return s => re.test(s)
  if (c.kind === 'course_pct') return s => !/\d/.test(s) || new RegExp(`(^|\\D)${String(c.text).replace(/\D/g, '')}(\\D|$)`).test(s)
  if (c.kind === 'carrier') return s => long(c.item).some(w => near(w, s.split(' ')))
  if (c.kind === 'note' || c.kind === 'blocker') { const l = long(String(c.text).replace(/\([^)]*\)/g, '')); const f = s => { const w = s.split(' '); return !l.length || l.filter(x => near(x, w)).length * 2.5 >= l.length }; f.loose = true; return f }
  const f = s => s.split(' ').length > 1; f.loose = c.kind === 'not_done'; return f
}

const today = desk => desk.now.toLocaleDateString('en-CA', { timeZone: desk.tz })
const err = error => ({ error })

// The person a tool means, checked against the leader's own words (athenaWho1224.js). Any doubt = ask, whatever the AI picked.
// What a question's person is called now: "Marcus (Studying)" may have moved on since it was asked.
const nameNow = (desk, ask) => { const p = desk.people.find(x => x.id === ask.person_id && !x.out); return p ? fullOf(p) : ask.call || ask.name }
export function pinDown(desk, name, said, parts) {
  const w = whoMeant(desk, name, said, parts)
  if (w.ask?.length > 1) { const key = w.ask.map(p => p.id).sort().join(); if (!desk.cards.some(c => c.type === 'pick' && c.options.map(o => o.id).sort().join() === key)) desk.cards.push({ type: 'pick', options: w.ask.slice(0, 6).map(p => ({ id: p.id, name: fullOf(p) })) }) }
  return w.p ? w : { error: w.error }
}

// One change from the tool → the Tracker's own change. Throws the reason if it can't be read.
// "Monday" said again after "Monday at 4" must not wipe the time.
const keepTime = (p, date) => (DAY.test(date || '') && [p.dates?.exam_at, p.dates?.retake_at].find(x => x && x.length > 10 && x.startsWith(date))) || date
export function toChange(c, desk) {
  const now = today(desk); const off = v => Math.round((Date.parse(`${v.slice(0, 10)}T12:00Z`) - Date.parse(`${now}T12:00Z`)) / 864e5)
  if (DAYTIME.test(c.date || '')) {
    const n = off(c.date)
    if (n < -(c.kind === 'check_on' ? 0 : 200) || n > 200) throw new Error(`${c.date.slice(0, 10)} is ${Math.abs(n)} days ${n < 0 ? 'ago' : 'away'}, and today is ${now}. Check the year and try again`)
  }
  // facts with their own field don't get lost in a note (asked once; the AI may insist)
  if (c.kind === 'note' && !desk.nudged?.has(c.text)) {
    const t = c.text; const why = /\b\d{1,3}\s?(%|percent|pct)/i.test(t) && /course|done|through|stud/i.test(t) ? 'That has its own field: use kind course_pct with the number, a rough one is fine'
      : CARRIERS.some(n => t.toLowerCase().includes(n.toLowerCase())) && /\b(approved|rejected|declined|sent to|completed)\b/i.test(t) ? 'That has its own field: use kind carrier, item = the carrier’s name, text = Completed (approved), Sent to Carrier or Rejected'
        : /\b(stuck|blocked)\b/i.test(t) ? 'That has its own field: use kind blocker, text = what they’re stuck on' : null
    if (why) { desk.nudged = (desk.nudged || new Set()).add(t); throw new Error(`${why}. Not saved yet, try again`) }
  }
  const day = (v, re = DAY) => { if (!re.test(v || '')) throw new Error('That needs a date'); return v }
  switch (c.kind) {
    case 'done': {
      const i = CHECKLIST.find(x => x.key === c.item && !x.auto)
      if (!i) throw new Error(`“${c.item}” isn’t on the checklist`)
      if (!i.date) return { done: i.key }
      if (!c.date && i.ahead) throw new Error(`Ask what day it’s booked for (${i.label.toLowerCase()})`)
      return { done: i.key, ...(c.date ? { date: day(i.time ? c.date : c.date.slice(0, 10), i.time ? DAYTIME : DAY) } : {}) }
    }
    case 'not_done': if (!ITEMS.includes(c.item)) throw new Error(`“${c.item}” isn’t on the checklist`); return { undo: c.item }
    case 'exam_result': if (!['passed', 'failed', 'no_show'].includes(c.text)) throw new Error('Passed, failed or didn’t show?'); return { result: c.text }
    case 'step': if (!STEP_KEYS.includes(c.item)) throw new Error('That isn’t a step'); return { step: c.item }
    case 'note': if (!c.text.trim()) throw new Error('The note is empty'); return { note: c.text.trim().slice(0, 1000) }
    case 'blocker': if (!c.text.trim()) throw new Error('What’s the blocker?'); return { blocker: c.text.trim().slice(0, 120) }
    case 'clear_blocker': return { blocker: null }
    case 'course_pct': { const n = Number(String(c.text).replace('%', '')); if (!Number.isInteger(n) || n < 0 || n > 100) throw new Error('Course is 0 to 100%'); return { course_pct: n } }
    case 'handler': {
      if (/^(nobody|no one|none)$/i.test(c.text)) return { handler: null }
      const l = /^(me|myself|i)$/i.test(c.text) ? desk.leaders.filter(x => x.id === desk.me) : whoIs(c.text, desk.leaders)
      if (l.length !== 1) throw new Error(`Only a Team Leader can handle someone: ${desk.leaders.map(x => x.name).join(', ')}`)
      return { handler: l[0].id, handler_name: l[0].name }
    }
    case 'check_on': return { check_at: day(c.date) }
    case 'carrier': {
      const key = s => s.toLowerCase().replace(/[^a-z]/g, '')
      const name = CARRIERS.find(x => key(x) === key(c.item)) || whoIs(c.item, CARRIERS.map(n => ({ name: n })))[0]?.name
      const status = CARRIER_STATUS.find(x => key(x) === key(c.text))
      if (!name) throw new Error(`item has to be the carrier’s name, one of ${CARRIERS.join(', ')}. Try again`)
      if (!status) throw new Error(`text has to be ${CARRIER_STATUS.join(', ')} (approved = Completed). Try again`)
      return { carrier: { name, status } }
    }
    case 'training': return { train: c.date ? day(c.date) : today(desk), ...(c.text === 'missed' ? { came: false } : {}) }
    case 'still_in': return { confirm: true }
    case 'day': return null   // only the date check above
    default: throw new Error('I can’t change that')
  }
}

// What was saved, told back to the AI: never empty, so she can't think it failed.
export const saved = (desk, r, p, changes = []) => {
  const words = [...diffWords(r.before, r.after, desk.leaders), ...changes.flatMap(c => (c.note ? [`Note: ${c.note}`] : c.confirm ? ['Still in'] : []))]
  if (words.length || !desk.cards.some(c => c.type === 'done' && c.person_id === p.id)) desk.cards.push({ type: 'done', action_id: r.id, person_id: p.id, name: fullOf(p), words: words.length ? words : ['Already on file'] })
  desk.people = desk.people.map(x => (x.id === p.id ? { ...r.after, ...(x.call ? { call: x.call } : {}), ...(x.leads ? { leads: x.leads } : {}) } : x))
  return inZone(desk.tz, () => {
    const s = statusOf(r.after, desk.rules, desk.now)
    const all = needsOf(r.after, desk.rules, desk.now); const l = { ...all, now: all.now.filter(i => !(i.key === 'fingerprints_booked' && r.after.done?.fingerprints_done)) }; const left = l.now.length ? { still_needs: l.now.map(i => i.label) } : { still_needs: [], next_after_that: l.later.slice(0, 1).map(i => i.label) }
    return { ok: true, person: fullOf(p), saved: words.length ? words : ['It was already on file'], status: `${s.status}: ${s.reason}`, ...left }
  })
}

const mark = (desk, p, changes) => { for (const c of changes) if (c.result) desk.results = (desk.results || new Set()).add(`${p.id}|${c.result}`) }
const asKind = c => (c.result ? { kind: 'exam_result', text: c.result } : c.done ? { kind: 'done', item: c.done } : c.note || c.blocker ? { kind: 'note', text: c.note || c.blocker } : { kind: 'other' })

export async function runTool(desk, name, input) {
  try {
    if (name === 'retention') return desk.retention ? retentionFacts(await desk.retention(), { now: +desk.now }) : err('Retention isn’t on for this team')
    if (name === 'look_up') { const w = pinDown(desk, input.name, input.said); return w.error ? w : inZone(desk.tz, () => detail(w.p, desk.rules, desk.now)) }
    if (name === 'update_person') {
      const w = pinDown(desk, input.name, input.said, input.changes.map(c => ({ words: c.words, fits: fitsOf(c) }))); if (w.error) return w
      const box = input.changes.map(c => (c.kind === 'exam_result' || (c.kind === 'done' && c.item === 'exam_passed') ? noResult(desk) : wrongBox(c, desk))).find(Boolean); if (box) return err(box)
      const all = input.changes.map(c => toChange(c.item === 'exam_booked' ? { ...c, date: keepTime(w.p, c.date) } : c, desk)); const seen = c => c.result && desk.results?.has(`${w.p.id}|${c.result}`)
      const last = c => c.done === 'cleared', changes = all.filter(c => !seen(c)).sort((a, b) => last(a) - last(b)); if (all.length && !changes.length) return { ok: true, person: fullOf(w.p), saved: ['Already saved a moment ago'] }
      // P1276: the clearing comes last. The database says no too; this one knows about carriers and fingerprints as well.
      if (changes.some(last)) { const n = needsOf(w.p, desk.rules, desk.now), soon = changes.map(c => c.done), open = [...n.now, ...n.later].filter(i => !soon.includes(i.key)); if (open.length) return err(`Not yet. ${fullOf(w.p)} still has to do: ${open.map(i => i.label).join('; ')}. Nothing was saved`) }
      if (!changes.length || changes.length > 12) return err('Nothing to save')
      if (needsConfirm(changes)) return err('Use remove_person')
      const twice = `${w.p.id}|${JSON.stringify(changes)}`; if (desk.did?.has(twice)) return { ok: true, saved: ['Already saved a moment ago'] }
      const max = withCfg(desk.cfg).bulk_over
      if (!desk.touched.has(w.p.id) && desk.touched.size >= max) {
        const id = await desk.propose({ kind: 'change', person_id: w.p.id, payload: { changes }, title: `Change ${fullOf(w.p)} too?`, lines: [`That’s more than ${max} people at once, so this one needs your tap.`] })
        desk.cards.push({ type: 'confirm', action_id: id, person_id: w.p.id, title: `Change ${fullOf(w.p)} too?`, lines: [`More than ${max} people at once needs your tap`] })
        return { waiting: `Not saved yet: more than ${max} people in one message, so the leader has to tap Yes for this one` }
      }
      desk.touched.add(w.p.id)
      const r = await desk.act(w.p.id, changes)
      desk.did = (desk.did || new Set()).add(twice); mark(desk, w.p, changes)
      return saved(desk, r, w.p, changes)
    }
    if (name === 'add_person') {
      const nm = input.name.trim().replace(/\s+/g, ' ')
      if (nm.length < 2) return err('Ask for their name')
      const digits = input.phone.replace(/\D/g, '')
      const phone = digits.length === 10 || (digits.length === 11 && digits[0] === '1') ? digits : null
      if (input.course_start && !DAY.test(input.course_start)) return err('That needs a date')
      const same = whoIs(nm, desk.people.filter(p => !p.out)).filter(p => p.name.toLowerCase() === nm.toLowerCase())
      if (same.length) return err(`${same[0].name} is already on the Agents list`)
      if (!nm.includes(' ') && whoIs(nm, desk.people.filter(p => !p.out)).length) return err(`There is already a ${nm} on the Agents list. Ask for the new person’s last name, or if they meant that one. Nothing was saved.`)
      const r = await desk.add({ name: nm, phone, step: input.step, course_start: input.course_start || null })
      desk.touched.add(r.person.id)
      desk.people = named([...desk.people.filter(p => p.id !== r.person.id), r.person], desk.leaders, desk.cfg)
      const who = fullOf(desk.people.at(-1))
      const words = [`Added at ${STEPS.find(([k]) => k === input.step)[1]}`, ...(r.person.dates?.course_start ? [`Course started ${dayDate(r.person.dates.course_start)}`] : []), ...(phone ? ['Phone saved'] : [])]
      desk.cards.push({ type: 'done', action_id: r.id, person_id: r.person.id, name: who, words })
      return { saved: words, ...(digits && !phone ? { phone_not_saved: 'It needs all 10 digits: ask for the full number' } : {}) }
    }
    if (name === 'remove_person') {
      const w = pinDown(desk, input.name, input.said); if (w.error) return w
      const title = `Remove ${fullOf(w.p)} from the Agents list?`; const lines = ['They stay on file and can come back.', ...(input.why ? [`Why: ${input.why.slice(0, 200)}`] : [])]
      const id = await desk.propose({ kind: 'change', person_id: w.p.id, payload: { changes: [...(input.why ? [{ note: `Why they left: ${input.why.slice(0, 300)}` }] : []), { out: 'left' }] }, title, lines })
      desk.cards.push({ type: 'confirm', action_id: id, person_id: w.p.id, title, lines, yes: 'Remove', tone: 'rose' })
      return { waiting: 'The leader has to tap Remove. Not done yet.' }
    }
    if (name === 'change_rule') {
      const r = ruleChange(desk.rules, input); if (r.error) return err(r.error)
      const title = `Change the rule “${r.label}”?`; const lines = [`Before: ${ruleShow(r.before)}`, `After: ${ruleShow(r.after)}`]
      const id = await desk.propose({ kind: 'rule', person_id: null, payload: { rules: { [r.key]: r.after }, before: { [r.key]: r.before } }, title, lines })
      desk.cards.push({ type: 'confirm', action_id: id, title, lines, before: ruleShow(r.before), after: ruleShow(r.after), yes: 'Change it' })
      return { waiting: 'The leader has to tap Change it. Not changed yet.', before: ruleShow(r.before), after: ruleShow(r.after) }
    }
    if (name === 'draft_message') {
      const w = pinDown(desk, input.name, input.said); if (w.error) return w
      desk.cards.push({ type: 'draft', person_id: w.p.id, name: fullOf(w.p), text: input.text.trim().slice(0, 1000) })
      return { ready: 'The draft is on a card. The leader taps Open in Messages to send it from their own phone. Not sent, and not in their Messages yet.' }
    }
    if (name === 'make_todo') {
      if (!input.text.trim()) return err('What’s the to-do?')
      const who = /^(me|myself|i|)$/i.test(input.leader.trim()) ? desk.leaders.filter(l => l.id === desk.me) : whoIs(input.leader, desk.leaders)
      if (who.length !== 1) return err(`To-dos are for Team Leaders: ${desk.leaders.map(l => l.name).join(', ')}`)
      const w = input.person ? pinDown(desk, input.person, input.said) : {}; if (w.error) return w
      if (input.due && !DAYTIME.test(input.due)) return err('That needs a date')
      if (input.due && input.due.slice(0, 10) < today(desk)) return err(`${input.due.slice(0, 10)} is in the past, today is ${today(desk)}. Check the date`)
      if (input.remind && !input.due) return err('Ask when to remind them')
      const row = await desk.todo({ who: who[0].id, person_id: w.p?.id || null, text: input.text.trim().replace(/^./, x => x.toUpperCase()).slice(0, 300), due: input.due || null, remind: input.remind })
      desk.cards.push({ type: 'todo', todo_id: row.id, text: row.text, due: input.due || null, who: who[0].id === desk.me ? 'you' : who[0].name, remind: input.remind })
      return { saved: `${row.text}${input.due ? `, ${whenWord(input.due)}` : ''} for ${who[0].name}` }
    }
    if (name === 'answer_checkin') {
      const ask = desk.asks[Number(input.question.replace(/\D/g, '')) - 1]
      if (!ask) return err('That question isn’t open')
      input = { ...input }
      if (DAY.test(input.date || '') && /^\d{2}:\d{2}$/.test(input.text || '')) input = { ...input, date: `${input.date}T${input.text}`, text: '' }   // the time in the wrong blank
      if (ask.multi) return err('Save that one with update_person')
      let a = answerOf(ask, input.answer, { date: input.date, text: input.text })
      const w = pinDown(desk, nameNow(desk, ask), input.said, (a.changes?.length ? a.changes : [{}]).map(c => ({ words: input.words, fits: fitsOf(asKind(c)) }))); if (w.error) return w
      input.date = keepTime(w.p, input.date)
      if (DAYTIME.test(input.date || '')) toChange({ kind: 'day', date: input.date, text: '' }, desk)
      a = answerOf(ask, input.answer, { date: input.date, text: input.text })
      if (a.error) return err(a.error)
      if (a.changes?.some(c => c.result) && noResult(desk)) return err(noResult(desk))
      if (a.changes?.some(c => c.result && desk.results?.has(`${w.p.id}|${c.result}`))) return { ok: true, person: fullOf(w.p), saved: ['Already saved a moment ago'] }
      if (needsConfirm(a.changes)) return runTool(desk, 'remove_person', { name: nameNow(desk, ask), said: input.said, why: input.text })
      const r = await desk.answer(ask, input.answer, { date: input.date, text: input.text })
      const p = desk.people.find(x => x.id === (a.a.person_id || ask.person_id))
      if (r?.after) { desk.touched.add(p.id); mark(desk, p, a.changes); return saved(desk, r, p, a.changes) }
      return { ok: true, saved: a.again ? `I’ll ask again in ${a.again} ${a.again === 1 ? 'day' : 'days'}` : 'ok' }
    }
    return err('No such tool')
  } catch (e) { return err(e.message || 'That didn’t save') }
}
export { askId, firstOf, withRules }
