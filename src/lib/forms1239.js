// P1239 — forms fill themselves. Every form a new agent goes through, field by field: what we have, who knows it, and whether it's a
// fact or a promise. Pure: no React, no network, no database. The portal, the forms door (supabase/functions/forms-door) and the tests
// all read this one file.
//
//   who: 'bot'     the forms bot fills it, a leader looks and taps Send
//        'leader'  behind a leader's own sign-in, or on a form we can't read: ready to copy
//        'you'     asks for recordings, a promise or a signature: only the agent can do it, so they go straight to it
//
// The rules that never bend: nothing is sent without the agent's yes to that very form; an answer comes from proof or from a leader,
// never from a guess; the leader's own form needs a leader's tap on every line; the same form is never sent twice.
import { UPLINE_FORM, carrierNeeds, carriersMet, dayDate, isItemDone, shortDate, statesOf, withRules } from './tracker1223.js'
import { TERMINATION, eternaRows, firstName, liveSessions, splitName, vtrRows, VTR_FORM } from './path1234.js'
import { US_STATES } from './usStates.js'

export const OKS = 5 // clean ones in a row before Brayden can let a form go by itself
export const TRIES = 3
const YN = ['Yes', 'No']
const PROGRAMS = ['Legacy', 'Ignite', 'Spark', 'Limitless']
export const FORM_STATES = 'Alabama Arizona California Colorado Florida Georgia Maryland Michigan Mississippi Nevada|New Mexico|North Carolina|Ohio Pennsylvania|South Carolina|Tennessee Texas Virginia'.split('|').flatMap(x => (/^(New|North|South) /.test(x) ? [x] : x.split(' ')))

// from: where the answer comes from, in plain words. fact: true = something that is so; false = the sender's own word (a promise).
const f = (k, label, how, from, more = {}) => ({ k, label, how, from, fact: true, ...more })
const NAMES = [f('first', 'First name', 'type', 'Their info'), f('last', 'Last name', 'type', 'Their info')]
const SITE = 'https://signoff.eternaops.com'

// v goes up when a form asks something new or goes to someone new: then every agent is asked again.
export const FORMS = [
  { key: 'eterna', v: 1, tk: 'eterna', who: 'leader', name: 'Eterna invite', to: 'Eterna', what: 'Your name, email, phone, NPN and state', why: 'It starts your carrier contracts', when: 'When you have your NPN', link: 'https://agent.goeterna.com/onboarding', by: 'It’s inside Eterna, behind the leader’s own sign-in' },
  { key: 'vtr', v: 1, tk: 'vtr', who: 'leader', name: 'VTR request', to: 'VTR, our bigger team', what: 'Your name, NPN, email, states, and the carriers and writing numbers from your last agency', why: 'It registers you with our bigger team', when: 'When you have your NPN', link: VTR_FORM, by: 'It’s a Google form that needs the leader’s sign-in' },
  { key: 'upline', v: 1, tk: 'upline', who: 'bot', ownWord: true, name: 'New Inbound Agent Submission', short: 'Upline form', to: 'Eterna', what: 'Your name, email and program, and your leader’s answers about how far you are', why: 'It opens orientation for you', when: 'The day you pass the Academy exam', open: UPLINE_FORM, practice: 'upline', button: 'Submit agent', said: 'Received',
    fields: [
      f('agentName', 'New agent full name', 'type', 'Their info'), f('agentEmail', 'Agent email (the one they use in the Eterna portal)', 'type', 'Their insurance email'),
      f('uplineName', 'Upline name', 'type', 'Who’s handling them'), f('uplineEmail', 'Upline email', 'type', 'Who’s handling them'), f('date', 'Date', 'date', 'The day it’s sent'), f('program', 'Program', 'pick', 'Eterna, or the team’s setting', { options: PROGRAMS }),
      f('states', 'Does the agent have the required states needed for the inbound program?', 'pick', 'A leader', { options: YN, line: true }),
      f('academy', 'Has the agent completed the Virtual Inbound Orientation in Eterna Academy?', 'pick', 'A leader', { options: YN, line: true }),
      f('carriers', 'Does the agent have the approved carriers for Tier 1-3?', 'pick', 'A leader', { options: YN, line: true }),
      f('selfTermed', 'Has the agent self-termed all outside carriers?', 'pick', 'A leader', { options: ['Yes', 'No', 'No outside carriers'], line: true }),
      f('orientation', 'Has the agent attended an Eterna orientation?', 'pick', 'A leader', { options: YN, line: true }),
      f('mentor', 'Has a mentor gone through the script and Spark expectations with the agent?', 'pick', 'A leader', { options: YN, line: true, fact: false }),
      f('portal', 'Does the agent have access to the Portal and Discord?', 'pick', 'A leader', { options: YN, line: true }),
      f('crm', 'Have you added this agent to your CRM?', 'pick', 'A leader', { options: YN, line: true, fact: false }),
    ] },
  { key: 'orientation', v: 1, tk: 'orientation', who: 'bot', name: 'New Agent Orientation', to: 'Eterna', what: 'Your name, email, phone, state, NPN, program and Academy certificate', why: 'It signs you up for the four orientation days', when: 'Right after your leader’s form goes in', open: `${SITE}/orientation`, tab: 'New Agent Orientation', practice: 'orientation', button: 'Register for the full class', said: 'You are registered',
    fields: [
      ...NAMES, f('email', 'Email', 'type', 'Their insurance email'), f('phone', 'Phone (optional)', 'type', 'Their info', { may: true }), f('state', 'State (optional)', 'type', 'Their info', { may: true }), f('upline', 'Upline name', 'type', 'Who’s handling them'),
      f('program', 'Program you signed up for', 'pick', 'Eterna, or the team’s setting', { options: PROGRAMS }), f('npn', 'NPN', 'type', 'Their license'),
      f('academyDone', 'Have you finished Eterna Academy (Inbound Orientation)?', 'pick', 'Their certificate', { options: YN }), f('dialpad', 'Have you requested Dialpad in the portal?', 'pick', 'A leader’s answer', { options: YN }), f('contracts', 'Have you signed all of your carrier contracts?', 'pick', 'Eterna, or a leader’s answer', { options: YN }),
      f('cert', 'Eterna Academy certificate', 'file', 'Their files', { file: 'Academy certificate' }),
    ] },
  { key: 'state_proof', v: 1, tk: 'state_proof', who: 'bot', name: 'State proof', to: 'Eterna', what: 'Your name, email, NPN, the states you have and your NIPR receipt', why: 'It shows Eterna the states you bought', when: 'When you have your states and your NIPR receipt', open: `${SITE}/stateproof`, practice: 'state-proof', button: 'Submit proof', said: 'Received',
    fields: [
      f('agentName', 'Your full name', 'type', 'Their info'), f('agentEmail', 'Your email (the one you use in the Eterna portal)', 'type', 'Their insurance email'), f('npn', 'NPN', 'type', 'Their license'), f('uplineName', 'Upline name', 'type', 'Who’s handling them'),
      f('states', 'Which required states have you purchased? Check every one.', 'tick', 'Their states on file', { options: FORM_STATES }), f('p1', 'Proof of purchase (NIPR receipt, license printout or screenshot)', 'file', 'Their files', { file: 'NIPR receipt' }),
    ] },
  { key: 'old_contracts', v: 1, tk: 'old_contracts', who: 'you', name: 'Proof of Termination', to: 'Eterna', what: 'Your old carriers and the proof you ended them', why: 'It asks you to promise you read the 30-day rule', link: TERMINATION, past: true },
  { key: 'sign_off', v: 1, tk: 'sign_off', who: 'you', name: 'New Agent Sign Off', to: 'Eterna', what: 'Your 6 practice recordings', why: 'Your recordings go straight to Eterna, never through us', link: `${SITE}/orientation` },
]
export const formOf = k => FORMS.find(x => x.key === k) || null
export const BOT = FORMS.filter(x => x.who === 'bot').map(x => x.key)
export const ASKED = FORMS.filter(x => x.who !== 'you').map(x => x.key) // what the agent says yes or no to
export const nameOf = k => formOf(k)?.name || k
// Eterna needs these from the agent alone. The bot refuses a form that asks for one.
export const NEVER_FILLS = ['a Social Security number', 'a birth date', 'bank details', 'a photo of a license or an ID', 'a signature']
export const okWords = (team, keys) => `Yes. ${team} can fill in and send these for me when each one is ready: ${keys.map(k => { const x = formOf(k); return `${x.name} (to ${x.to})` }).join(', ')}. They only use what I filled in and what my leaders know. I can take this back any time before one is sent.`

// ── What we know, and how we know it ───────────────────────────────────────────────────────────────────────────────
const stateName = v => US_STATES.find(s => s.code === v || s.name === v)?.name || ''
const own = d => !d?.by || /\(their page\)$/.test(d.by)
const hasFile = (p, kind) => (p.files || []).filter(x => x.kind === kind).sort((a, b) => String(b.at).localeCompare(String(a.at)))[0] || null
const says = d => (d ? `${d.by && !own(d) ? firstName(d.by) : 'They'} said so${d.at ? `, ${shortDate(d.at)}` : ''}` : '')
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)

// Each: { v: 'Yes' | null, saw: what's behind it }. v only ever comes from proof. null = ask a leader; saw is what to show them.
export const PROOF = {
  academy(p) {
    const file = hasFile(p, 'Academy certificate'), d = p.done?.academy_exam
    if (file && d) return { v: 'Yes', saw: `Certificate on file, ${shortDate(file.at)}` }
    return d && !own(d) ? { v: 'Yes', saw: says(d) } : { v: null, saw: file ? 'A certificate is on file, but the exam isn’t ticked' : d ? `${says(d)}. No certificate yet` : 'No certificate yet' }
  },
  dialpad(p) { const d = p.done?.crm; return d && !own(d) ? { v: 'Yes', saw: says(d) } : { v: null, saw: d ? says(d) : 'Nobody has said so yet' } },
  contracts(p) {
    const cars = (p.carriers || []).filter(c => c.status && c.status !== 'N/A'), open = cars.filter(c => ['Not Started', 'Sent to Producer'].includes(c.status)).map(c => c.name), odd = cars.filter(c => ['Rejected', 'Discarded'].includes(c.status)).map(c => c.name), mine = p.done?.contracts
    if (cars.length && !open.length && !odd.length) return { v: 'Yes', saw: `Eterna: nothing left to sign on ${cars.length} ${cars.length === 1 ? 'carrier' : 'carriers'}` }
    return { v: null, saw: [open.length ? `Eterna is still waiting on ${list(open)}` : odd.length ? `Eterna has ${list(odd)} as rejected or discarded` : 'Nothing from Eterna yet', mine && 'They said they signed them all'].filter(Boolean).join('. ') }
  },
  states(p, rules) { const s = statesOf(p, rules); return { v: null, saw: p.states ? `${s.have} ${s.have === 1 ? 'state' : 'states'} on file. You start with ${s.now}` : 'No states on file yet' } },
  carriers(p, rules) { const n = carrierNeeds(p, withRules(rules)); return { v: null, saw: n.done.length ? `${list(n.done)} done${carriersMet(p, withRules(rules)) ? '' : ', not all three tiers yet'}` : 'No carrier is done yet' } },
  selfTermed(p) { const b = p.before; return { v: null, saw: p.done?.old_contracts ? 'They said they ended their old contracts' : p.past_carriers ? 'They still have old contracts to end' : b?.had === false ? 'They had no agency before this one' : b?.had ? `They came from ${b.agency || 'another agency'}` : 'They haven’t said if they had an agency before' } },
  orientation(p) { const at = p.dates?.orientation_at; return { v: null, saw: at ? `Signed up for ${dayDate(at)}` : 'Not signed up yet. That comes after this form' } },
  mentor(p) { return { v: null, saw: p.done?.expectations ? 'They signed the expectations. Only you know about the script' : 'Only you know' } },
  portal(p) { return { v: null, saw: [(p.carriers?.length || p.done?.eterna) && 'They’re in Eterna', p.done?.groups && 'They said they joined Discord'].filter(Boolean).join('. ') || 'Nothing on file yet' } },
  crm() { return { v: null, saw: 'Only you know' } },
}
// The same thing, also when its day reads one day apart: in the evening the door's clock (UTC) is a day ahead of the leader's own (P1300).
const dayIn = s => /, ([A-Z][a-z]{2} \d{1,2})(?=\.|$)/.exec(s || '')?.[1]
const sameSaw = (a, b) => {
  const x = dayIn(a), y = dayIn(b), apart = Math.round(Math.abs(new Date(`${x}, 2025`) - new Date(`${y}, 2025`)) / 864e5)
  return a === b || (!!x && !!y && a.replace(x, '') === b.replace(y, '') && (apart <= 1 || apart === 364))
}
// A leader's answer to one question. An "it's true" about something that has changed since is asked again.
export const factKey = (form, k) => (form === 'upline' ? `up_${k}` : k)
export function factOf(p, form, k, rules) {
  const a = p.forms?.facts?.[factKey(form, k)], proof = PROOF[k](p, rules)
  const same = a && (!a.saw || sameSaw(a.saw, proof.saw))
  return { ...proof, answer: same ? a : null, old: a && !same ? a : null }
}
const LEADER_ASKS = { dialpad: ['dialpad', n => `Has ${n} asked for Dialpad in Eterna’s portal?`], contracts: ['contracts', n => `Has ${n} signed every carrier contract?`], academyDone: ['academy', n => `Did ${n} finish Eterna Academy?`] }

// ── One form for one person ────────────────────────────────────────────────────────────────────────────────────────
const infoOf = p => { const n = splitName(p.name); return { first: p.info?.first || n.first, last: p.info?.last || n.last, email: p.info?.email || p.email || '', phone: p.info?.phone || p.phone || '', state: stateName(p.info?.state) || stateName(p.st) } }
export const phoneWord = v => { const d = String(v || '').replace(/\D/g, '').slice(-10); return d.length === 10 ? `(${d.slice(0, 3)}) ${d.slice(3, 6)}-${d.slice(6)}` : '' }
const programOf = (p, rules) => [p.program, withRules(rules).program].find(x => PROGRAMS.includes(x)) || ''
const need = (who, text, k = null) => ({ who, text, k })

// answers: what goes in each field, in the form's own order. missing: what it waits for, and on whom. asks: one-tap questions for a leader.
export function fillIn(key, p, rules) {
  const form = formOf(key), i = infoOf(p), up = p.forms?.up || {}, name = firstName(p.name), missing = [], asks = [], answers = []
  const npn = p.npn || p.info?.npn || '', full = [i.first, i.last].filter(Boolean).join(' ')
  const known = { first: i.first, last: i.last, agentName: full, email: i.email, agentEmail: i.email, phone: phoneWord(i.phone), state: i.state, npn, upline: up.name || '', uplineName: up.name || '', uplineEmail: up.email || '', program: programOf(p, rules) }
  const lack = { first: ['you', 'First name'], last: ['you', 'Last name'], agentName: ['you', 'Full name'], email: ['you', 'Insurance email'], agentEmail: ['you', 'Insurance email'], npn: ['you', 'NPN'], upline: ['leader', 'Pick who’s handling them'], uplineName: ['leader', 'Pick who’s handling them'], uplineEmail: ['leader', 'Your email'], program: ['leader', 'The program, in Team settings'] }
  for (const x of form.fields) {
    const put = value => answers.push({ k: x.k, label: x.label, how: x.how, value })
    if (x.how === 'date') { put('today'); continue }
    if (x.line) { const t = factOf(p, key, x.k, rules); if (t.answer) put(t.answer.v); else asks.push({ k: x.k, q: x.label, options: x.options, saw: t.saw, old: t.old }); continue }
    if (LEADER_ASKS[x.k]) {
      const [k, q] = LEADER_ASKS[x.k], t = factOf(p, key, k, rules)
      if (t.v === 'Yes' || t.answer?.v === 'Yes') put('Yes')
      else if (t.answer) missing.push(need('leader', { dialpad: `${name} still has to ask for Dialpad`, contracts: `${name} still has contracts to sign`, academy: `${name} still has to finish Eterna Academy` }[k], k))
      else asks.push({ k, q: q(name), options: YN, saw: t.saw, old: t.old })
      continue
    }
    if (x.how === 'file') { const file = hasFile(p, x.file); if (file) answers.push({ k: x.k, label: x.label, how: 'file', file: file.id, value: x.file }); else missing.push(need('you', x.file)); continue }
    if (x.how === 'tick') { const have = FORM_STATES.filter(s => (p.states || []).includes(US_STATES.find(u => u.name === s)?.code)); if (have.length && statesOf(p, rules).have >= statesOf(p, rules).now) put(have); else missing.push(need('you', `${statesOf(p, rules).now} states on file, ${statesOf(p, rules).have} so far`)); continue }
    if (known[x.k]) put(known[x.k]); else if (!x.may && !missing.some(m => m.text === lack[x.k][1])) missing.push(need(...lack[x.k]))
  }
  // The leader's own form: their name, email and program are a line to look at too, and it's asked again when one of them changes.
  if (key === 'upline' && !missing.length) {
    const saw = [full, i.email, known.program].join(' · '), t = p.forms?.facts?.up_details
    if (!t || t.saw !== saw) asks.unshift({ k: 'details', q: 'Are their name, email and program right?', options: ['Yes'], saw, old: t || null })
  }
  if (key === 'upline' && PROOF.academy(p).v !== 'Yes') missing.unshift(need('you', 'The Academy exam, with the certificate'))
  if (key === 'orientation' && !isItemDone(p, 'upline')) missing.unshift(need('leader', 'The upline form goes in first'))
  return { answers, missing, asks }
}
export const oked = (p, key) => { const o = p.forms?.oks?.[key]; return !!p.agreed_at && !!o && !o.off && o.v === formOf(key).v }

// Where one form stands. One word for every screen and for the door.
//   sent · done (somebody did it themselves) · ask (their yes) · wait (missing or asks) · ready · bot · check · hand
export function formState(key, p, rules) {
  const form = formOf(key), job = p.forms?.jobs?.[key] || null, done = !!isItemDone(p, form.tk) || !!p.done?.[form.key]
  const base = { key, form, job, answers: [], missing: [], asks: [] }
  if (job?.status === 'sent') return { ...base, state: 'sent', at: job.sent_at }
  if (job?.status === 'sending') return { ...base, state: 'bot' }
  if (job?.unsure) return { ...base, state: 'hand', answers: job.answers }
  if (done) return { ...base, state: 'done', at: p.done?.[form.tk]?.at || null }
  if (form.who === 'you') return { ...base, state: form.past && !p.past_carriers ? 'none' : 'you' }
  if (!oked(p, key)) return { ...base, state: 'ask', again: !!p.forms?.oks?.[key] && !p.forms.oks[key].off, no: !!p.forms?.oks?.[key]?.off }
  if (form.who === 'leader') return p.npn || p.info?.npn ? { ...base, state: 'hand', answers: copyRows(key, p) } : { ...base, state: 'wait', missing: [need('you', 'NPN')] }
  const x = fillIn(key, p, rules), open = x.missing.length > 0 || x.asks.length > 0
  if (open) return { ...base, ...x, state: 'wait' }
  if (job?.status === 'hand') return { ...base, ...x, state: 'hand', answers: x.answers }
  const same = job && sameAnswers(job.answers, x.answers)
  if (job?.status === 'check' && same) return { ...base, ...x, state: 'check' }
  if (['fill', 'filling', 'send'].includes(job?.status) && same) return { ...base, ...x, state: 'bot' }
  return { ...base, ...x, state: 'ready' }
}
export const sameAnswers = (a, b) => JSON.stringify((a || []).map(x => [x.k, x.value, x.file || null])) === JSON.stringify((b || []).map(x => [x.k, x.value, x.file || null]))
export const formsOf = (p, rules, keys = FORMS.map(x => x.key)) => keys.map(k => formState(k, p, rules)).filter(s => s.state !== 'none')
// Ready to copy, field by field, for the ones a leader does by hand.
export const copyRows = (key, p) => (key === 'vtr' ? vtrRows(p) : key === 'eterna' ? eternaRows({ ...p.info, ...infoOf(p), npn: p.npn || p.info?.npn || '' }, { upline: p.forms?.up?.name || '', program: '' }).filter(r => r.value || r.from === 'leader') : []).map(r => ({ k: r.key, label: r.label, value: r.value }))
export const valueWord = a => (Array.isArray(a.value) ? a.value.join(', ') : a.value === 'today' ? 'The day it’s sent' : a.value)

// ── The agent's own page ───────────────────────────────────────────────────────────────────────────────────────────
// me.forms = forms_mine(): { on, practice, oks, sent, going }. state: sent · done · going · yes · no · ask
export function myForms(me) {
  return ASKED.map(formOf).map(form => {
    const m = me.forms || {}, o = m.oks?.[form.key], sent = m.sent?.[form.key]
    const state = sent ? 'sent' : me.done?.[form.tk] ? 'done' : m.going?.includes(form.key) ? 'going' : o?.off ? 'no' : o?.v === form.v && me.agreed_at ? 'yes' : 'ask'
    return { key: form.key, form, state, at: sent?.at || o?.at || null, again: state === 'ask' && !!o }
  })
}
export const formsToAsk = me => (me.forms?.on ? myForms(me).filter(f => f.state === 'ask') : [])
export const theirsToDo = me => FORMS.filter(f => f.who === 'you' && (!f.past || me.past_carriers) && !me.done?.[f.tk])
// A step we do for them now, and what it still needs from them. null = it's theirs, as before.
export function doneForThem(me, tk, rules) {
  const form = me.forms?.on && FORMS.find(f => f.tk === tk && f.who === 'bot' && !f.ownWord)
  if (!form || myForms(me).find(f => f.key === form.key).state !== 'yes') return null
  return { form, needs: fillIn(form.key, { ...me, files: me.files || [], forms: { up: { name: '-', email: '-' } } }, rules).missing.filter(m => m.who === 'you').map(m => m.text) }
}

// What a leader should look at, one line each, most urgent first.
export function needsLeader(people, rules) {
  const out = []
  for (const p of people || []) {
    if (p.out || !p.forms) continue
    for (const s of formsOf(p, rules, BOT)) {
      const kind = s.state === 'check' ? 'check' : s.state === 'hand' ? 'hand' : s.state === 'wait' && s.asks.length && !s.missing.length ? 'ask' : null
      if (kind) out.push({ id: p.id, name: p.name, kind, ...s })
    }
  }
  const rank = { check: 0, hand: 1, ask: 2 }
  return out.sort((a, b) => rank[a.kind] - rank[b.kind] || a.name.localeCompare(b.name))
}

// ── The door's side ────────────────────────────────────────────────────────────────────────────────────────────────
// Forms whose turn it is: new ones, and ones whose answers changed before they went.
export function planForms(people, rules) {
  const out = []
  for (const p of people || []) {
    if (p.out || !p.forms || p.agent_now) continue
    for (const s of formsOf(p, rules, BOT)) if (s.state === 'ready') out.push({ person: p.id, form: s.key, v: s.form.v, answers: s.answers })
  }
  return out
}
// Waiting again: the bot had it, and something it needs is gone (a file, a leader's answer, their yes).
export const staleForms = (people, rules) => (people || []).flatMap(p => (p.forms ? BOT.filter(k => ['fill', 'filling', 'check', 'send'].includes(p.forms.jobs?.[k]?.status) && ['ask', 'wait', 'done'].includes(formState(k, p, rules).state)).map(k => ({ person: p.id, form: k })) : []))

// Orientation starts the next Monday whose 9 AM Eastern hasn't passed. Said on the agent's own clock, like the step itself.
export function orientationDay(now, tz) {
  const w = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/New_York', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' }).formatToParts(now).map(x => [x.type, x.value]))
  const wall = `${w.year}-${w.month}-${w.day}T${w.hour}:${w.minute}`, ny = liveSessions('orientation', now, 'America/New_York', 4), i = ny.findIndex(s => `${s.value.slice(0, 10)}T09:00` > wall)
  return liveSessions('orientation', now, tz || 'America/Chicago', 4)[i]?.value || null
}
// What the bot is asked to do, in words it can follow. links: { field: one-time link }.
export function jobFor(job, { base, today, links = {}, pic }) {
  const form = formOf(job.form), us = `${today.slice(5, 7)}/${today.slice(8, 10)}/${today.slice(0, 4)}`
  return {
    job: job.id, do: job.status === 'sending' ? 'send' : 'fill', form: form.name, ...(job.practice ? { practice: true } : null), open: job.practice ? `${base}/practice-forms/${form.practice}.html` : form.open, ...(form.tab ? { tab: form.tab } : null),
    fields: job.answers.map(a => ({ field: a.label, how: a.how, ...(a.how === 'file' ? { file: links[a.k] } : { put: a.value === 'today' ? us : a.value }) })),
    leave_blank: 'Every other field', button: form.button, ...(job.status === 'sending' ? { page_says: form.said } : null), picture: pic,
  }
}
const flat = v => String(v ?? '').toLowerCase().normalize('NFD').replace(/[^a-z0-9@.]/g, '')
const day = v => { const m = /(\d{4})-(\d{1,2})-(\d{1,2})/.exec(v), u = /(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(v); return m ? [m[1], +m[2], +m[3]].join() : u ? [u[3], +u[1], +u[2]].join() : '' }
// What the bot reads back off the page against what we asked for. Returns the names of the fields that don't match.
export function readBack(answers, read, today) {
  const rows = Array.isArray(read) ? read.filter(r => r && typeof r === 'object') : [], got = new Map(rows.map(r => [flat(r.field), r.put ?? r.value ?? r.file ?? '']))
  return answers.filter(a => {
    const v = got.get(flat(a.label))
    if (v == null || v === '') return true
    if (a.how === 'file') return false
    if (a.how === 'date') return day(String(v)) !== day(today)
    if (Array.isArray(a.value)) return [...new Set((Array.isArray(v) ? v : String(v).split(/[,|;]/)).map(flat).filter(Boolean))].sort().join() !== a.value.map(flat).sort().join()
    if (/phone/i.test(a.label)) return String(v).replace(/\D/g, '').slice(-10) !== String(a.value).replace(/\D/g, '')
    return flat(v) !== flat(a.value)
  }).map(a => a.label)
}
// What one answer from the bot means. to: check | send | fill | hand | sent. auto = this form may go by itself.
export function settle(job, b, { today, auto = false }) {
  const form = formOf(job.form), did = String(b?.did || ''), said = String(b?.said || '').replace(/\s+/g, ' ').trim().slice(0, 200), again = why => (job.tries < TRIES ? { to: 'fill', why } : { to: 'hand', why })
  if (job.status === 'filling') {
    if (did === 'changed') return { to: 'hand', why: 'changed' }
    if (did !== 'filled') return again(did === 'signed_out' ? 'signed_out' : 'failed')
    const off = readBack(job.answers, b.read, today)
    if (off.length) return { ...again('mismatch'), off }
    return { to: auto && !form.ownWord && job.pic ? 'send' : 'check', why: null }
  }
  if (job.status !== 'sending') return null
  if (did === 'sent' && flat(said).includes(flat(form.said))) return { to: 'sent', said }
  // It may have gone through. Never tried again by the bot: a person checks with Eterna first.
  if (did === 'sent' || b?.pressed !== false) return { to: 'hand', why: 'unsure', unsure: true, said }
  return { to: 'hand', why: did === 'changed' ? 'changed' : 'not_sent' }
}
export const WHY = { changed: 'Eterna’s form looks different now, so the bot stopped.', failed: 'The bot couldn’t fill it in.', signed_out: 'The page asked for a sign-in, so the bot stopped.', mismatch: 'The page didn’t take every answer.', unsure: 'It may have gone through. Check with Eterna before anyone sends it again.', not_sent: 'It wasn’t sent.', mine: 'You’re doing this one yourself.', wrong: 'Someone said it looked wrong.', lost: 'The bot went quiet while sending it. Check with Eterna before anyone sends it again.' }
