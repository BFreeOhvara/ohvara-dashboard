// P1224 — what Athena can do: her tools, and the code that runs them. The AI only fills in a tool's blanks; this file
// decides who is meant, what is allowed right away and what waits for a tap. Used by the server
// (supabase/functions/team-ai), the sample portal and the tests. `desk` is where it acts:
//   { people, rules, cfg, leaders, me, owner, now, tz, text (the message), history, asks, cards, touched,
//     act(personId, changes) → { id, before, after }, add({ name, phone, step, course_start }) → { id, person },
//     propose({ kind, person_id, payload, title, lines }) → id, todo({ who, person_id, text, due_at, remind }) → row,
//     answer(ask, answerId, { date, text }) }
// She has no tool for texting, calling, posting, money, sign-ins or another team: those can't be asked for.
import { CHECKLIST, STEP_KEYS, STEPS, CARRIERS, dayDate, statusOf, checklist, withRules } from './tracker1223.js'
import { whoIs, inZone, diffWords, needsConfirm, ruleChange, ruleShow, RULE_WORDS, CARRIER_STATUS, detail, askId, answerOf, firstOf, whenWord, withCfg } from './athena1224.js'
import { whoMeant } from './athenaWho1224.js'

const DAY = /^\d{4}-\d{2}-\d{2}$/
const DAYTIME = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2})?$/
const ITEMS = CHECKLIST.filter(i => !i.auto).map(i => i.key)
const str = description => ({ type: 'string', description })
const obj = (properties) => ({ type: 'object', additionalProperties: false, properties, required: Object.keys(properties) })
const NAME = str('The person’s full name, exactly as on the team list')
const SAID = str('The word(s) the leader typed for this person in this message, copied exactly ("Marcus", "zyrei", "he"), or "" if they typed none')
const WORDS = str('The leader’s own words this comes from, copied exactly from this message, with the person’s name if it is in that part')

export const TOOLS = [
  { name: 'update_person', description: 'Save what the leader told you about one person on the team. Several things about one person go in one call, in the order they happened. Only save what the leader said.',
    input_schema: obj({ name: NAME, said: SAID, changes: { type: 'array', items: obj({
      kind: { type: 'string', enum: ['done', 'not_done', 'exam_result', 'step', 'note', 'blocker', 'clear_blocker', 'course_pct', 'handler', 'check_on', 'carrier', 'training', 'still_in'] },
      item: { type: 'string', description: `done / not_done: one of ${ITEMS.join(', ')}. step: one of ${STEP_KEYS.join(', ')}. carrier: the carrier’s name. Else ""` },
      date: str('YYYY-MM-DD, or YYYY-MM-DDTHH:MM for an exam with a time. done: the day it is booked for or happened. check_on and training: the day. "" if none was said'),
      text: str('exam_result: passed, failed or no_show. note / blocker: the words. course_pct: the number. handler: the leader’s name, "me" or "nobody". carrier: Completed, Partial, Sent to Carrier, Sent to Producer or Rejected. training: came or missed. Else ""'),
      words: WORDS,
    }) } }) },
  { name: 'add_person', description: 'Add someone new to the Tracker. Not for a person already on the team list.',
    input_schema: obj({ name: str('Their name as said'), phone: str('Digits as said, or ""'), step: { type: 'string', enum: STEP_KEYS, description: 'studying unless the leader says otherwise' }, course_start: str('YYYY-MM-DD they started the course if the leader said, else ""') }) },
  { name: 'look_up', description: 'Read everything on file about one person: checklist, dates, carriers, notes. Use it when the team list isn’t enough.', input_schema: obj({ name: NAME, said: SAID }) },
  { name: 'remove_person', description: 'Ask to take someone off the Tracker. The leader confirms with a tap; it does not happen by itself.', input_schema: obj({ name: NAME, said: SAID, why: str('The reason said, or ""') }) },
  { name: 'change_rule', description: 'Propose a change to the Tracker’s rules. The leader confirms with a tap.',
    input_schema: obj({ rule: { type: 'string', enum: Object.keys(RULE_WORDS) }, op: { type: 'string', enum: ['set', 'add', 'remove'], description: 'add / remove for lists (carriers, states); set for a number, yes/no or word' }, value: str('The number, true / false, or the names separated by commas') }) },
  { name: 'draft_message', description: 'Write a text message for the leader to send to someone from their own phone. You never send it.', input_schema: obj({ name: NAME, said: SAID, text: str('The message, in the leader’s voice, short and friendly') }) },
  { name: 'make_todo', description: 'A to-do or a reminder for a leader.', input_schema: obj({ text: str('What to do, short'), leader: str('The leader’s name, or "me"'), person: str('Full name of the team member it’s about, or ""'), said: SAID, due: str('YYYY-MM-DD or YYYY-MM-DDTHH:MM, or ""'), remind: { type: 'boolean', description: 'true to ping them in the portal when it’s due' } }) },
  { name: 'answer_checkin', description: 'The leader answered one of your open questions in words. Use this for it instead of update_person.', input_schema: obj({ question: str('The question’s number (q1, q2, …)'), said: SAID, words: WORDS, answer: str('The answer’s id'), date: str('The day, if that answer needs one, else ""'), text: str('Their words, if that answer needs them, else ""') }) },
]

const today = desk => desk.now.toLocaleDateString('en-CA', { timeZone: desk.tz })
const err = error => ({ error })

// The person a tool means, checked against the leader's own words (athenaWho1224.js). Any doubt = ask, whatever the AI picked.
export function pinDown(desk, name, said, parts) {
  const w = whoMeant(desk, name, said, parts)
  if (w.ask?.length > 1) { const key = w.ask.map(p => p.id).sort().join(); if (!desk.cards.some(c => c.type === 'pick' && c.options.map(o => o.id).sort().join() === key)) desk.cards.push({ type: 'pick', options: w.ask.slice(0, 6).map(p => ({ id: p.id, name: p.name })) }) }
  return w.p ? w : { error: w.error }
}

// One change from the tool → the Tracker's own change. Throws the reason if it can't be read.
export function toChange(c, desk) {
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
      if (!name) throw new Error(`“${c.item}” isn’t a carrier on the Tracker`)
      if (!status) throw new Error(`A carrier is ${CARRIER_STATUS.join(', ')}`)
      return { carrier: { name, status } }
    }
    case 'training': return { train: c.date ? day(c.date) : today(desk), ...(c.text === 'missed' ? { came: false } : {}) }
    case 'still_in': return { confirm: true }
    default: throw new Error('I can’t change that')
  }
}

// What was saved, told back to the AI: never empty, so she can't think it failed.
const saved = (desk, r, p, changes = []) => {
  const words = [...diffWords(r.before, r.after, desk.leaders), ...changes.flatMap(c => (c.note ? [`Note: ${c.note}`] : c.confirm ? ['Still in'] : []))]
  desk.cards.push({ type: 'done', action_id: r.id, person_id: p.id, name: p.name, words: words.length ? words : ['Already on file'] })
  desk.people = desk.people.map(x => (x.id === p.id ? r.after : x))
  return inZone(desk.tz, () => {
    const s = statusOf(r.after, desk.rules, desk.now)
    const l = checklist(r.after, desk.rules, desk.now); const left = l.now.length ? { still_needs: l.now.map(i => i.label) } : { still_needs: [], next_after_that: l.later.slice(0, 1).map(i => i.label) }
    return { ok: true, saved: words.length ? words : ['It was already on file'], status: `${s.status}: ${s.reason}`, ...left }
  })
}

export async function runTool(desk, name, input) {
  try {
    if (name === 'look_up') { const w = pinDown(desk, input.name, input.said); return w.error ? w : inZone(desk.tz, () => detail(w.p, desk.rules, desk.now)) }
    if (name === 'update_person') {
      const w = pinDown(desk, input.name, input.said, input.changes.map(c => c.words)); if (w.error) return w
      const changes = input.changes.map(c => toChange(c, desk))
      if (!changes.length || changes.length > 12) return err('Nothing to save')
      if (needsConfirm(changes)) return err('Use remove_person')
      const twice = `${w.p.id}|${JSON.stringify(changes)}`; if (desk.did?.has(twice)) return { ok: true, saved: ['Already saved a moment ago'] }
      const max = withCfg(desk.cfg).bulk_over
      if (!desk.touched.has(w.p.id) && desk.touched.size >= max) {
        const id = await desk.propose({ kind: 'change', person_id: w.p.id, payload: { changes }, title: `Change ${w.p.name} too?`, lines: [`That’s more than ${max} people at once, so this one needs your tap.`] })
        desk.cards.push({ type: 'confirm', action_id: id, person_id: w.p.id, title: `Change ${w.p.name} too?`, lines: [`More than ${max} people at once needs your tap`] })
        return { waiting: `Not saved yet: more than ${max} people in one message, so the leader has to tap Yes for this one` }
      }
      desk.touched.add(w.p.id)
      const r = await desk.act(w.p.id, changes)
      desk.did = (desk.did || new Set()).add(twice)
      return saved(desk, r, w.p, changes)
    }
    if (name === 'add_person') {
      const nm = input.name.trim().replace(/\s+/g, ' ')
      if (nm.length < 2) return err('Ask for their name')
      const digits = input.phone.replace(/\D/g, '')
      const phone = digits.length === 10 || (digits.length === 11 && digits[0] === '1') ? digits : null
      if (input.course_start && !DAY.test(input.course_start)) return err('That needs a date')
      const same = whoIs(nm, desk.people.filter(p => !p.out)).filter(p => p.name.toLowerCase() === nm.toLowerCase())
      if (same.length) return err(`${same[0].name} is already on the Tracker`)
      if (!nm.includes(' ') && whoIs(nm, desk.people.filter(p => !p.out)).length) return err(`There is already a ${nm} on the Tracker. Ask for the new person’s last name, or if they meant that one. Nothing was saved.`)
      const r = await desk.add({ name: nm, phone, step: input.step, course_start: input.course_start || null })
      desk.touched.add(r.person.id)
      desk.people = [...desk.people.filter(p => p.id !== r.person.id), r.person]
      const words = [`Added at ${STEPS.find(([k]) => k === input.step)[1]}`, ...(r.person.dates?.course_start ? [`Course started ${dayDate(r.person.dates.course_start)}`] : []), ...(phone ? ['Phone saved'] : [])]
      desk.cards.push({ type: 'done', action_id: r.id, person_id: r.person.id, name: r.person.name, words })
      return { saved: words, ...(digits && !phone ? { phone_not_saved: 'It needs all 10 digits: ask for the full number' } : {}) }
    }
    if (name === 'remove_person') {
      const w = pinDown(desk, input.name, input.said); if (w.error) return w
      const title = `Remove ${w.p.name} from the Tracker?`; const lines = ['They stay on file and can come back.', ...(input.why ? [`Why: ${input.why.slice(0, 200)}`] : [])]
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
      desk.cards.push({ type: 'draft', person_id: w.p.id, name: w.p.name, text: input.text.trim().slice(0, 1000) })
      return { ready: 'The draft is on a card. The leader taps Open in Messages to send it from their own phone. Not sent, and not in their Messages yet.' }
    }
    if (name === 'make_todo') {
      if (!input.text.trim()) return err('What’s the to-do?')
      const who = /^(me|myself|i|)$/i.test(input.leader.trim()) ? desk.leaders.filter(l => l.id === desk.me) : whoIs(input.leader, desk.leaders)
      if (who.length !== 1) return err(`To-dos are for Team Leaders: ${desk.leaders.map(l => l.name).join(', ')}`)
      const w = input.person ? pinDown(desk, input.person, input.said) : {}; if (w.error) return w
      if (input.due && !DAYTIME.test(input.due)) return err('That needs a date')
      if (input.remind && !input.due) return err('Ask when to remind them')
      const row = await desk.todo({ who: who[0].id, person_id: w.p?.id || null, text: input.text.trim().replace(/^./, x => x.toUpperCase()).slice(0, 300), due: input.due || null, remind: input.remind })
      desk.cards.push({ type: 'todo', todo_id: row.id, text: row.text, due: input.due || null, who: who[0].id === desk.me ? 'you' : who[0].name, remind: input.remind })
      return { saved: `${row.text}${input.due ? `, ${whenWord(input.due)}` : ''} for ${who[0].name}` }
    }
    if (name === 'answer_checkin') {
      const ask = desk.asks[Number(input.question.replace(/\D/g, '')) - 1]
      if (!ask) return err('That question isn’t open')
      if (ask.multi) return err('Save that one with update_person')
      const w = pinDown(desk, ask.name, input.said, [input.words]); if (w.error) return w
      const a = answerOf(ask, input.answer, { date: input.date, text: input.text })
      if (a.error) return err(a.error)
      if (needsConfirm(a.changes)) return runTool(desk, 'remove_person', { name: ask.name, said: input.said, why: input.text })
      const r = await desk.answer(ask, input.answer, { date: input.date, text: input.text })
      const p = desk.people.find(x => x.id === (a.a.person_id || ask.person_id))
      if (r?.after) { desk.touched.add(p.id); return saved(desk, r, p, a.changes) }
      return { ok: true, saved: a.again ? `I’ll ask again in ${a.again} ${a.again === 1 ? 'day' : 'days'}` : 'ok' }
    }
    return err('No such tool')
  } catch (e) { return err(e.message || 'That didn’t save') }
}
export { askId, firstOf, withRules }
