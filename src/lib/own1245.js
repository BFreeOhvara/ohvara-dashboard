// P1245 (Brayden, Dec 23) — agents update themselves, leaders just look. "They would rather just go look and see where it's at."
// The rule: nobody is asked something a system, a file or the person themselves can tell us. Order: automatic (site, deal bot,
// Eterna, XCEL), then the person's own tap or file, then a leader, only by choice.
// Pure: no React, no network, no AI. supabase/functions/_shared/own1245.js is a copy (npm run sync:athena; a test checks it).
import { CHECKLIST, carrierNeeds, carriersMet, daysSince, dayDate, eternaSays, examDay, failedExam, isItemDone, shortDate, statesOf, stepIndex, withRules } from './tracker1223.js'
import { pathView, waitsOn, withPaths } from './path1234.js'
import { contractState, contractsSigned, toSign } from './contracts1300.js'
import { ORIENT_SIGN_UP, lookingAt, withFixes } from './packet1301.js'
import { turnLines, waitingList, waitingWords } from './turns1300.js'
import { addDays, clock, firstOf, inZone, localParts, quietNow, withCfg, withPrefs } from './athena1224.js'
import { named } from './athenaWho1224.js'
import { NOTE, BELL_LINK, countdowns, newsText } from './trackerNotes1233.js'

// Limits a Team Leader can change (rules.own). from and to = the hours somebody can be asked, on their own clock.
export const OWN_RULES = { nudges: 2, quiet_days: 3, from: 9, to: 20 }
export const ownRules = r => ({ ...OWN_RULES, ...(r?.own || null) })

// ── Where every question the leaders used to get goes now ──────────────────────────────────────────────────────────
// home: auto = a system or a file says it · tap = the person says it · drop = nobody is asked. A test checks that every
// question lib/athena1224.js can make is in here.
export const HOMES = {
  nostart: ['tap', 'When did they start the course?', 'They tap Started. With their own portal it’s automatic: the first chapter says it.'],
  start: ['tap', 'Did they start the course?', 'The same tap.'],
  week: ['tap', 'How far along are they, and is the exam booked?', 'Chapters come from their portal. The exam day is their tap.'],
  warn: ['tap', 'Is the exam booked before the cutoff?', 'They pick the day.'],
  cutoff: ['tap', 'Past the cutoff: remove, or a real blocker?', 'They pick the day or say what’s in the way. The list shows Off Track by itself.'],
  blocker: ['tap', 'Is this still holding them up?', 'They say so themselves.'],
  noexamdate: ['tap', 'What day is the exam?', 'They pick the day.'],
  result: ['tap', 'Did they pass?', 'They tap it 3 hours after the test. A receipt or NPN proves it.'],
  retake: ['tap', 'When is the retake?', 'They pick the day.'],
  after: ['tap', 'Passed: which of these are done?', 'Asked one at a time: fingerprints, then the license.'],
  prints: ['tap', 'Did they get the fingerprints done?', 'They tap it the morning after.'],
  npn: ['auto', 'Is the NPN in?', 'Eterna fills it in. Until then they can type it.'],
  eterna: ['auto', 'Are they onboarded in Eterna?', 'Eterna says it. Sending the invite stays the leader’s own to-do on the person’s page.'],
  carriers: ['auto', 'Any news on their carriers?', 'Eterna says it. A contract waiting for their signature is on top of their page, with “I signed it”.'],
  nocarriers: ['auto', 'Where are they with carriers?', 'Eterna says it. Until then they tap when they’ve signed.'],
  file: ['auto', 'Eterna and a leader disagree. Which is right?', 'Both show on the person’s page, with who said it and when. Nobody has to pick.'],
  orient: ['tap', 'Are they registered for orientation?', 'They pick the day.'],
  mocks: ['drop', 'Did they pass all 8 mock calls?', 'The leader runs them, so it’s the leader’s turn then (lib/turns1300.js). The person isn’t asked (P1300).'],
  still: ['tap', 'Are they still in?', 'They’re asked about their next step instead. No answer = Gone quiet.'],
  training: ['drop', 'Who made it to training?', 'The leader runs it and can still tick names under Who came to training. Nobody is asked.'],
  luck: ['drop', 'Want a good-luck text to send?', 'Their own reminder goes out the day before.'],
  day1: ['drop', 'How did day 1 go?', 'The first deal says it.'],
  quiet: ['drop', 'No deal in a while. Everything ok?', 'The deal bot says it. The list turns Watch by itself.'],
}
// Two questions a leader still sees, on the page only and never as an alert: only somebody who knows both people can answer.
export const KEPT = [['Is this one of yours?', 'Eterna has a name that could be two people.'], ['Same person?', 'Two rows look like one person.']]

const PAGE = /\(their page\)$/
export const byThem = by => PAGE.test(String(by || ''))
const gap = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / 86400000)
const days = n => `${n} ${n === 1 ? 'day' : 'days'}`
const list = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)
const some = (a, n = 3) => (a.length > n + 1 ? `${a.slice(0, n).join(', ')} and ${a.length - n} more` : list(a))

// ── What they are asked ────────────────────────────────────────────────────────────────────────────────────────────
// A question: { key, kind, text, short, urgent (0 first), facts, answers }. facts = what has to stay true for it to be open; the
// database closes it the moment one changes, whoever changed it (team_own_facts). key changes when the thing itself does.
// An answer: { id, label, tone?, changes?, date? (a day to pick), time?, words? (a line to type), npn?, again? (days) }.
const later = (label, n, id = 'not_yet') => ({ id, label, again: n })
const say = (id, label, changes, x = {}) => ({ id, label, changes, tone: 'good', ...x })
const pick = (id, label, date, x = {}) => ({ id, label, date, tone: 'good', ...x })
const stuck = { id: 'stuck', label: 'Something’s in the way', words: 'What’s in the way?', tone: 'wait' }
const isDone = (p, k) => !!p.done?.[k]
// The steps a licensed person does themselves. The same order as the leader's list and the recruit's portal (CHECKLIST), and
// each from the same step on: src/p1276.test.js fails when they disagree. key = what is saved as done. when = not before that.
// P1300: eterna = only for a team that has Eterna. What waits for a carrier is passed over, like on the portal (waitsOn).
// P1301: Eterna’s form and its agreement aren't asked about: Eterna itself says it (HOMES). While it's their turn there or Eterna looks at it, nobody
// gets a question in its place either, so this sends nobody anything new.
const atEterna = (p, r) => r.eterna !== false && contractState(p, r) === 'hand' && !p.done?.contracts && (eternaSays(p, 'eterna_sign') === false || !!lookingAt(p))
const ACADEMY = { link: 'https://academy.eternaops.com', linkWord: 'the Academy' }
export const LICENSED = [
  { key: 'contracts', from: 'contracting', text: 'Sign your carrier contracts', ask: 'Did you sign your carrier contracts?', does: 'They come by email, from Eterna and SureLC. Only you can sign them. Check your spam folder too.', yes: 'I signed them all', met: (p, r) => contractsSigned(p, r), wait: (p, r) => contractState(p, r) === 'soon' || atEterna(p, r) },
  { key: 'prework', from: 'academy', text: 'Do the Academy lessons', ask: 'Did you finish the Academy lessons?', does: 'Eterna’s online lessons. The expectations and the exam come right after them.', yes: 'I finished them', eterna: true, ...ACADEMY },
  { key: 'expectations', from: 'academy', text: 'Sign the expectations', ask: 'Did you sign the expectations?', does: 'What we expect, and what you can expect from us. It’s in the Academy, after the lessons.', yes: 'I signed it', eterna: true, ...ACADEMY },
  { key: 'carrier_proof', from: 'academy', text: 'Show proof of your carrier contracts', ask: 'Did you upload proof of your carrier contracts?', does: 'Upload it in the Academy. It asks for this before the exam.', yes: 'I sent it', eterna: true, wait: (p, r) => !!waitsOn(p, { key: 'carrier_proof' }, r), ...ACADEMY },
  { key: 'academy_exam', from: 'academy', text: 'Pass the Academy exam', ask: 'Did you pass the Academy exam?', does: 'It comes after every lesson. You need 80% or better.', yes: 'I passed', file: 'Academy certificate', eterna: true, wait: (p, r) => !!waitsOn(p, { key: 'academy' }, r), ...ACADEMY },
  { key: 'crm', from: 'signoff', text: 'Get Dialpad', ask: 'Do you have Dialpad?', does: 'Your phone line. Ask for it with your Eterna sign-in.', yes: 'I have it', eterna: true, link: 'https://portal.goeterna.com/home', linkWord: 'Eterna' },
  { key: 'orientation', from: 'signoff', when: p => !!isItemDone(p, 'upline'), text: 'Sign up for orientation', ask: 'Did you sign up for orientation?', does: ORIENT_SIGN_UP, date: 'orientation', eterna: true, link: 'https://signoff.eternaops.com/orientation', linkWord: 'the sign-up form' },
  { key: 'states', from: 'signoff', text: 'Get your states', ask: 'Did you buy your states?', does: r => `${r.states_now} to start, ${r.states_later} within 30 days. More states means more people you can help.`, yes: 'I bought them', link: 'https://nipr.com/licensing-center/apply-for-a-license', linkWord: 'NIPR', met: (p, r) => statesOf(p, r).done },
  { key: 'state_proof', from: 'signoff', text: 'Send your state receipt', ask: 'Did you send your state receipt?', does: 'Add the NIPR receipt here, and send it on the form.', yes: 'I sent it', file: 'NIPR receipt', eterna: true, link: 'https://signoff.eternaops.com/stateproof', linkWord: 'the form' },
]
// The one thing next for somebody licensed, or null: done, or it's the leader's or Eterna's turn. What belongs to a step they
// already left counts as done, like on the leader's list.
const left = (p, i) => i.key !== 'contracts' && stepIndex(i.from) < stepIndex(p.step)
export function nextStepOf(p, rules) {
  const r = withRules(rules); const at = stepIndex(p.step)
  if (p.out || p.leader || p.step === 'selling' || at < stepIndex('contracting')) return null
  // Contracts signed: the Academy is next, also while no leader has tapped "Move to Academy" yet. Their states used to come here.
  // P1300: also while a carrier takes its weeks: only what they have to sign keeps them here.
  const upTo = p.step === 'contracting' && (contractsSigned(p, r) || contractState(p, r) === 'soon') ? stepIndex('academy') : at
  const i = LICENSED.find(x => stepIndex(x.from) <= upTo && !left(p, x) && !(x.eterna && r.eterna === false) && !(x.key !== 'contracts' && isItemDone(p, x.key)) && !x.met?.(p, r) && !x.wait?.(p, r) && (!x.when || x.when(p)))
  return i ? { ...i, does: typeof i.does === 'function' ? i.does(r) : i.does } : null
}
// P1300: somebody who came in through a link since then. Their page says what’s next, so a question is about that same step. null = nothing to
// ask: it’s their leader’s or a carrier’s turn, or a contract waits for their signature (that’s on top of their page, with an email of its own).
function flowStep(p, r, now) {
  const next = toSign(p, now).length ? null : pathView({ ...p, leader: null }, r).next; if (!next || next.waits || next.who === 'leader') return null
  const k = next.tk || next.key; return ['eterna_form', 'eterna_sign'].includes(k) ? null : LICENSED.find(x => x.key === k) || { key: k, label: next.label }
}
// ── One reminder about states (P1276): 10 to start, 15 within 30 days ──
// Two weeks after they said they have the first ten. Asked once, never nudged, and no answer never counts as gone quiet.
export const REMIND = 'more_states'
const statesAsk = (p, r, since, on) => {
  const s = statesOf(p, r); const at = p.done?.states?.at || p.done?.state_proof?.at
  return !p.out && !p.leader && s.done && s.have < s.later && !isDone(p, 'states_more') && at && since(on(at)) >= 14
    ? { key: REMIND, kind: REMIND, text: `${s.now} states to start, ${s.later} within 30 days. Do you have ${s.later} yet?`, short: `getting to ${s.later} states`, urgent: 10, once: true, facts: { done: ['states_more'] },
        answers: [say('yes', `I have ${s.later}`, [{ done: 'states_more' }]), { id: 'not_yet', label: 'Not yet', changes: [] }] } : null
}
const stepAsk = i => [i.date ? pick('yes', 'Pick the day', i.date, { ahead: true }) : say('yes', i.yes, [{ done: i.key }]), later('Not yet', 3), stuck]

export const ownAsks = (p, rules, cfg, now = new Date(), tz = undefined) => inZone(tz, () => asksIn(p, rules, cfg, now, tz))
function asksIn(p, rules, cfg, now, tz) {
  if (p.out || p.leader || ['applied', 'call'].includes(p.step)) return []
  const r = withRules(rules); const c = withCfg(cfg); const L = localParts(now, tz); const d = p.dates || {}; const out = []
  const since = v => (v ? gap(String(v).slice(0, 10), L.day) : null)
  const on = v => (v ? localParts(new Date(v), tz).day : null)
  const remind = [statesAsk(p, r, since, on)].filter(Boolean)
  if (p.step === 'selling') return remind
  const add = (urgent, key, text, short, facts, answers) => out.push({ key, kind: key.split(':')[0], text, short, urgent, facts: { step: p.step, ...facts }, answers })
  const booked = (label = 'Pick the day') => pick('booked', label, 'exam_booked', { time: true, ahead: true })

  if (p.step === 'studying' && failedExam(p)) {
    if (!d.retake_at) add(3, `retake:${d.exam_result_at}`, 'When is your new test?', 'your new test day', { dates: { retake_at: null } }, [booked(), later('Not booked yet', 2), stuck])
  } else if (p.step === 'studying') {
    const n = since(d.course_start); const free = { dates: { exam_at: null } }; const set = !!examDay(p) // booked already, and still studying: nobody asks about booking
    if (n == null) add(9, 'nostart', 'Did you start the course?', 'starting the course', { dates: { course_start: null } }, [say('yes', 'I started', [{ done: 'course_start' }]), later('Not yet', 2), stuck])
    else if (!set && p.blocker?.note && n >= r.exam_off) {
      const age = since(on(p.blocker.at) || d.course_start)
      if (age >= c.blocker_every) add(4, `blocker:${Math.floor(age / c.blocker_every)}:${String(p.blocker.at).slice(0, 10)}`, `Is this still in the way: ${p.blocker.note}?`, 'what’s in the way', { ...free, blocker: p.blocker.note }, [say('clear', 'All clear', [{ blocker: null }]), later('It still is', c.blocker_every, 'still'), booked('I booked my test')])
    } else if (!set && n >= r.exam_off) add(1, `cutoff:${d.course_start}`, 'Did you book your test?', 'booking the test', free, [booked(), later('Not yet', 1), stuck])
    else if (!set && n >= c.warn_day) add(4, `warn:${d.course_start}`, 'Did you book your test?', 'booking the test', free, [booked(), later('Not yet', 2), stuck])
    else if (!set && n >= c.week_day) add(7, `week:${d.course_start}`, 'Did you book your test?', 'booking the test', free, [booked(), later('Not yet', 3), stuck])
    else if (n >= c.start_day && !isDone(p, 'course_start') && p.course_pct == null && !p.course?.list?.length) add(8, `start:${d.course_start}`, 'Did you start the course?', 'starting the course', { done: ['course_start'] }, [say('yes', 'I started', [{ done: 'course_start' }]), later('Not yet', 1), stuck])
  }
  const examAt = examDay(p); const ek = failedExam(p) ? 'retake_at' : 'exam_at'
  if (p.step === 'exam' && !d.exam_at) add(3, 'noexamdate', 'What day is your test?', 'the test day', { dates: { exam_at: null } }, [booked(), later('Not booked yet', 2)])
  if (examAt) {
    const n = since(examAt); const at = clock(examAt); const h = at ? +examAt.slice(11, 13) + +examAt.slice(14, 16) / 60 + c.exam_after_hours : c.exam_no_time_hour
    if (n > 0 || (n === 0 && L.hour + L.min / 60 >= h)) add(0, `result:${examAt}`, 'How did your test go?', 'how the test went', { dates: { [ek]: examAt } }, [
      say('passed', 'Passed', [{ result: 'passed' }]), say('failed', 'Didn’t pass', [{ result: 'failed' }], { tone: 'bad' }), say('no_show', 'I didn’t take it', [{ result: 'no_show' }], { tone: 'bad' }), pick('moved', 'It moved', 'exam_booked', { time: true, ahead: true, tone: 'wait' })])
  }
  if (['passed', 'npn'].includes(p.step)) {
    const prints = !!d.fingerprints_done || isDone(p, 'fingerprints_done'); const none = p.fingerprints === false || isDone(p, 'no_fingerprints')
    const license = !!d.license_at || isDone(p, 'license') || !!p.npn; const inHand = !!p.npn || !!d.npn_at || isDone(p, 'npn_issued')
    if (d.fingerprints_at && since(d.fingerprints_at) >= 1 && !prints) add(2, `prints:${d.fingerprints_at}`, 'Did you get your fingerprints done?', 'the fingerprints', { dates: { fingerprints_at: d.fingerprints_at, fingerprints_done: null } }, [say('yes', 'They’re done', [{ done: 'fingerprints_done' }]), later('Not yet', 2), pick('moved', 'They moved', 'fingerprints_booked', { ahead: true, tone: 'wait' })])
    else if (!prints && !none && !d.fingerprints_at) add(3, `after:fingerprints:${d.exam_result_at || ''}`, 'Did you book your fingerprints?', 'booking fingerprints', { dates: { fingerprints_at: null, fingerprints_done: null } }, [pick('booked', 'Pick the day', 'fingerprints_booked', { ahead: true }), say('done', 'Already done', [{ done: 'fingerprints_done' }]), later('Not yet', 1), stuck])
    if (!license) add(4, `after:license:${d.exam_result_at || ''}`, 'Did you buy your state license?', 'buying the license', { dates: { license_at: null }, done: ['license'] }, [say('yes', 'I bought it', [{ done: 'license' }]), later('Not yet', 1), stuck])
    else if (!inHand) {
      const w = Math.max(0, since(d.license_at || d.npn_applied_at || d.fingerprints_done || on(p.step_at)) ?? 0)
      if (w >= c.npn_every) add(6, `npn:${Math.floor(w / c.npn_every)}`, 'Is your license back yet?', 'the license', { npn: true }, [{ id: 'npn', label: 'Add my NPN', npn: true, tone: 'good' }, later('Not yet', c.npn_every)])
    }
  }
  if (p.step === 'signoff') {
    if (r.eterna !== false && !d.orientation_at && !isDone(p, 'orientation') && isItemDone(p, 'upline') // it waits for the leader's form
      && (L.dow === 0 || L.dow >= c.orientation_from)) add(3, `orient:${addDays(L.day, L.dow === 0 ? 0 : 7 - L.dow)}`, 'Did you sign up for orientation? It closes Monday at 9 AM ET.', 'orientation', { dates: { orientation_at: null } }, [pick('yes', 'Pick the day', 'orientation', { ahead: true }), later('Not yet', 1), stuck])
  }
  // Eterna says a contract waits for their own signature: the only carrier news that's theirs to give. P1300: what they say is kept next
  // to Eterna's word, never in its place. Somebody who signed up since then (p.flow) has it on top of their page and gets one email about all of them.
  if (stepIndex(p.step) >= stepIndex('contracting') && !p.flow) for (const x of p.carriers || []) if (x.status === 'Sent to Producer' && since(x.at) >= 2 && !x.signed) add(4, `carriers:${x.name}:${x.at}`, `Did you sign your ${x.name} contract?`, `the ${x.name} contract`, { carrier: { name: x.name, status: x.status } }, [say('yes', 'I signed it', [{ carrier: { name: x.name, signed: true } }]), later('Not yet', 2), stuck])
  // Nothing else, and nobody has said a word in a week: their next step, once a week.
  if (!out.length && (p.flow || !atEterna(p, r))) {
    const flow = p.flow && stepIndex(p.step) >= stepIndex('contracting')
    const seen = since(on(p.confirmed_at || p.step_at)); const i = flow ? flowStep(p, r, now) : nextStepOf(p, r)
    if ((i || !flow) && seen != null && seen >= Math.min(c.stale, i ? 3 : c.stale) && !p.checkins?.length) {
      const wk = Math.floor(seen / c.stale)
      if (i?.label) add(8, `still:${i.key}:${on(p.confirmed_at || p.step_at)}:${wk}`, `Next for you: ${i.label}. Anything in the way?`, 'their next step', {}, [say('yes', 'I’m on it', [{ confirm: true }]), stuck])
      else if (i) add(8, `still:${i.key}:${on(p.confirmed_at || p.step_at)}:${wk}`, i.ask, i.text.toLowerCase(), i.date ? { dates: { [CHECKLIST.find(x => x.key === i.key).date]: null } } : { done: [i.key] }, stepAsk(i))
      else add(9, `still:${on(p.confirmed_at || p.step_at)}:${wk}`, 'Are you still in?', 'if they’re still in', {}, [say('yes', 'I’m still in', [{ confirm: true }]), stuck])
    }
  }
  return [...out, ...remind].sort((a, b) => a.urgent - b.urgent)
}

// Is a saved question still true for this person? The same check the database makes.
export function stillOwn(ask, p) {
  const f = ask?.facts || {}
  if (!p || p.out || (f.step && p.step !== f.step)) return false
  if (Object.entries(f.dates || {}).some(([k, v]) => (p.dates?.[k] ?? null) !== v)) return false
  if ((f.done || []).some(k => isDone(p, k)) || (f.npn && p.npn) || ('blocker' in f && p.blocker?.note !== f.blocker)) return false
  return !f.carrier || (p.carriers || []).some(c => c.name === f.carrier.name && c.status === f.carrier.status && !c.signed)
}

// ── Gone quiet ─────────────────────────────────────────────────────────────────────────────────────────────────────
// o = one person in team_own_json(): { how, tz, ask: { key, text, short, status, told: [when] } | null, last: { said, at } | null, seen }.
// how: bell (has an account) · mail (their portal) · unsent (an email, no portal yet) · off (turned emails off) · none.
// seen = the last time they did anything themselves. sent_at = when their page went out (P1300: never opened counts from that day).
export function quietOf(p, o, rules, now = new Date(), tz = o?.tz) {
  if (!o || p.out || p.leader || ['applied', 'call', 'selling'].includes(p.step)) return null
  const lim = ownRules(rules).quiet_days; const day = v => localParts(new Date(v), tz).day
  // asked and not answered, or a recruit with a portal who stopped checking in while they study
  const told = o.ask?.status === 'open' && o.ask.key !== REMIND ? o.ask.told?.[0] : null
  const closed = !o.opened_at && o.sent_at && ['mail', 'bell', 'off'].includes(o.how) ? o.sent_at : null
  const start = closed || told || (p.step === 'studying' && p.dates?.course_start && !p.dates?.exam_result && o.opened_at) || null
  if (!start) return null
  const from = o.seen && new Date(o.seen) > new Date(start) ? o.seen : start
  const n = gap(day(from), localParts(now, tz).day)
  return n >= lim ? { days: n, since: day(from), why: closed ? 'closed' : told ? 'asked' : 'checkin' } : null
}
export const quietText = q => (q.why === 'closed' ? `Hasn’t opened their page in ${days(q.days)}` : q.why === 'asked' ? `Hasn’t answered in ${days(q.days)}` : `Hasn’t checked in for ${days(q.days)}`)

// ── The ten-minute run ─────────────────────────────────────────────────────────────────────────────────────────────
// t = one team from team_ai_tick_data(); own = team_own_data(): { people: { id: { how, tz, ask, last, seen, told_on } }, asks: [{ person_id, key, status, next, told }], done: { id: their portal's own ticks } }.
// → { close: [{ person_id, key }], send: [{ person_id, ask, n }] }. The database makes sure nobody hears twice in one day.
export function ownPlan(t, own, now = new Date()) {
  const out = { close: [], send: [] }; const lim = ownRules(t.rules)
  const rows = new Map(); for (const a of own.asks || []) rows.set(`${a.person_id}|${a.key}`, a)
  const old = new Map((t.asks || []).filter(a => ['answered', 'snoozed'].includes(a.status)).map(a => [a.key, a]))   // what a leader already answered
  for (const p0 of t.people) {
    const o = own.people?.[p0.id]
    if (!o || p0.leader) continue
    const p = { ...p0, ...(own.extra?.[p0.id] || null), done: { ...(own.done?.[p0.id] || null), ...p0.done } }
    const L = localParts(now, o.tz); const all = ownAsks(p, t.rules, t.cfg, now, o.tz).filter(a => !(a.kind === 'still' && p.step === 'studying' && o.opened_at)); const live = new Set(all.map(a => a.key))
    for (const a of own.asks || []) if (a.person_id === p.id && ['open', 'later'].includes(a.status) && !live.has(a.key)) out.close.push({ person_id: p.id, key: a.key })
    if (!['bell', 'mail'].includes(o.how) || L.hour < lim.from || L.hour >= lim.to || o.told_on === L.day) continue
    const quiet = quietOf(p, o, t.rules, now)
    const ask = all.find(a => {
      const r = rows.get(`${p.id}|${a.key}`); const was = old.get(`${p.id}|${a.key}`)
      if (r?.status === 'answered' || (r?.status === 'later' && r.next > L.day)) return false
      if (!r && was && (was.status === 'answered' || was.next > L.day)) return false
      return true
    })
    if (!ask) continue
    const r = rows.get(`${p.id}|${ask.key}`); const told = r?.status === 'open' ? r.told || [] : []
    if (told.length > (ask.once ? 0 : lim.nudges)) continue       // asked and nudged: from here it's Gone quiet
    if (quiet && ask.urgent > 0) continue                         // already quiet about something: only a test result still goes
    out.send.push({ person_id: p.id, ask, n: told.length })
  }
  return out
}
// The words of an alert or an email: asked, then two friendly nudges.
export const NUDGE = [null, 'Just checking in. One tap is all it takes.', 'Last check on this one. Tap the answer that fits, or say what’s in the way.']
export const tellWords = (ask, n) => ({ title: ask.text, detail: NUDGE[Math.min(n, 2)] || 'One tap and your team knows.' })

// ── A Team Leader's one message a day ──────────────────────────────────────────────────────────────────────────────
// News, never a question. Who has newly gone quiet first, then what changed since the last one. Nothing new = nothing sent.
// P1300: it also says who still waits for them. The moment it became their turn rang once already, so here it's said the day after and
// once more on day 3, and at the end of any other message. own.turns = [{ person_id, leader_id, name, turns: [...] }] (lib/turns1300.js).
const STILL = [1, 3]
// → posts for team_tracker_post(), at most one note each.
export function leaderDay(t, own, now = new Date()) {
  const c = withCfg(t.cfg); const people = named(t.people, t.leaders, c).map(p => ({ ...p, done: { ...(own.done?.[p.id] || null), ...p.done } })); const byId = new Map(people.map(p => [p.id, p])); const posts = []
  for (const l of t.leaders) {
    const prefs = withPrefs(l.prefs); const L = localParts(now, l.tz); const told = l.told || {}; const mute = new Set(l.muted || [])
    if (quietNow(prefs, now, l.tz) || !prefs.days.includes(L.dow) || L.hour < prefs.hour || l.checked_on === L.day) continue
    const post = { leader_id: l.id, checked: L.day, asks: [], notes: [] }; posts.push(post)
    const keys = []; const lines = []; const from = new Map()
    const wait = turnLines((own.turns || []).filter(r => r.leader_id === l.id && !byId.get(r.person_id)?.out), t.rules)
    const due = wait.filter(w => w.all.some(x => STILL.some(n => gap(localParts(new Date(x.since), l.tz).day, L.day) >= n && !told[`turn:${w.person_id}:${x.key}:${String(x.since).slice(0, 10)}:${n}`])))
    for (const w of wait) for (const x of w.all) for (const n of STILL) { const key = `turn:${w.person_id}:${x.key}:${String(x.since).slice(0, 10)}:${n}`; if (gap(localParts(new Date(x.since), l.tz).day, L.day) >= n && !told[key]) keys.push(key) }
    const quiet = people.filter(p => !p.out && !p.leader).map(p => ({ p, q: quietOf(p, own.people?.[p.id], t.rules, now) })).filter(x => x.q)
    const fresh = quiet.filter(x => !told[`gone:${x.p.id}:${x.q.since}`])
    for (const x of fresh) keys.push(`gone:${x.p.id}:${x.q.since}`)
    for (const n of t.news || []) {
      const key = `news:${n.id}`; if (told[key]) continue
      keys.push(key)
      if (n.by_id === l.id) continue
      if (!from.has(n.person_id)) from.set(n.person_id, n.was)
      if (n.kind === 'step' && from.get(n.person_id) === n.step) continue
      const x = newsText(n, byId.get(n.person_id)); if (x && !mute.has(x.type)) lines.push({ ...x, id: n.person_id, rank: x.type === NOTE.exam ? 0 : 1 })
    }
    for (const x of people.filter(x => !x.out).flatMap(x => countdowns(x, t.rules, now, l.tz))) if (!told[x.key]) { keys.push(x.key); if (!mute.has(x.type)) lines.push({ ...x, id: x.person_id, rank: x.today ? 0 : 2 }) }
    if (!prefs.on || !keys.length || (!fresh.length && !lines.length && !due.length)) continue
    const say = [...new Set(lines.sort((a, b) => a.rank - b.rank).map(x => x.text))]
    const who = fresh.map(x => x.p.call || firstOf(x.p.name))
    const shut = fresh.length > 0 && fresh.every(x => x.q.why === 'closed')
    const gone = fresh.length ? `${fresh.length === 1 ? who[0] : `${fresh.length} people`} ${shut ? `${fresh.length === 1 ? 'hasn’t' : 'haven’t'} opened their page yet` : `${fresh.length === 1 ? 'has' : 'have'} gone quiet`}` : null
    const still = wait.length ? due.length ? null : `Still waiting for you: ${waitingList(wait)}.` : 'Nothing you have to do.'
    const title = due.length ? waitingWords(wait) : gone || (say.length === 1 ? say[0] : `${say.length} updates on your team`)
    const detail = due.length ? [`${some(wait.map(w => w.top.text), 2)}.`, gone && `${gone}.`, say.length ? `Also: ${some(say, 2)}.` : null].filter(Boolean).join(' ')
      : fresh.length ? [fresh.length > 1 ? `${some(who, 4)}.` : null, say.length ? `Also: ${some(say, 2)}.` : still, say.length && wait.length ? still : null].filter(Boolean).join(' ') : say.length === 1 ? still : [`${some(say, 3)}.`, wait.length ? still : null].filter(Boolean).join(' ')
    post.notes.push({ type: NOTE.day, title, detail, link: BELL_LINK, key: `day:${L.day}`, keys: keys.slice(0, 200), push: true })
  }
  return posts
}

// ── What the leader's page says ────────────────────────────────────────────────────────────────────────────────────
// "2:10 PM", "yesterday", "Tuesday", "Dec 12".
export function whenAgo(v, now = new Date()) {
  const n = daysSince(v, now)
  if (n == null) return ''
  const at = new Date(v)
  return n <= 0 ? at.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }) : n === 1 ? 'yesterday' : n < 7 ? at.toLocaleDateString('en-US', { weekday: 'long' }) : shortDate(v)
}
const sinceDay = (v, now) => { const n = daysSince(v, now); return n <= 0 ? 'today' : n === 1 ? 'yesterday' : n < 7 ? new Date(v).toLocaleDateString('en-US', { weekday: 'long' }) : shortDate(v) }
// Where somebody is, how we know, and when. → { tone: 'quiet'|'wait'|'none'|'ok', text } or null
export function knowOf(p, o, rules, now = new Date()) {
  if (!o || p.leader) return null
  const f = firstOf(p.name); const q = quietOf(p, o, rules, now)
  if (q) return { tone: 'quiet', text: quietText(q) }
  const told = o.ask?.status === 'open' && o.ask.key !== REMIND && o.ask.told?.length ? o.ask.told[0] : null
  if (told) return { tone: 'wait', text: `Waiting on ${f} since ${sinceDay(told, now)}` }
  if (p.step !== 'selling' && !['applied', 'call'].includes(p.step)) {
    if (o.how === 'none') return { tone: 'none', text: `No way to reach ${f}` }
    if (o.how === 'unsent') return { tone: 'none', text: `${f} has no portal yet` }
    if (o.how === 'off') return { tone: 'none', text: `${f} turned emails off` }
  }
  const g = (p.log || []).find(x => !(x.kind === 'note' && !byThem(x.by) && x.by !== 'Eterna'))
  const at = g && new Date(g.at)
  if (o.last?.said && (!at || new Date(o.last.at) >= at - 60000)) return { tone: 'ok', text: `${f} tapped “${o.last.said}”, ${whenAgo(o.last.at, now)}` }
  if (!g) return null
  const w = whenAgo(g.at, now)
  if (byThem(g.by)) return { tone: 'ok', text: `${f} updated it, ${w}` }
  if (g.by === 'Eterna') return { tone: 'ok', text: `From Eterna, ${daysSince(g.at, now) <= 0 ? `today ${w}` : w}` }
  if (g.by === 'Deal posted') return { tone: 'ok', text: `From a posted deal, ${w}` }
  return g.by ? { tone: 'ok', text: `${firstOf(g.by)} updated it, ${w}` } : null
}

// Big steps they told us themselves and nothing proves yet: "Marcus says passed". Proof = a receipt, the NPN, Eterna, or a leader.
const BIG = [['exam_passed', 'I passed the test'], ['license', 'I bought the license'], ['npn_issued', 'I have the NPN'], ['contracts', 'I signed the contracts']]
export function saysOf(p, rules) {
  if (p.leader || p.out) return []
  const has = k => (p.files || []).some(f => f.kind === k); const eterna = !!p.eterna || (p.carriers || []).some(c => c.src !== 'self')
  const proof = { exam_passed: has('License receipt') || !!p.npn || eterna, license: has('License receipt') || !!p.npn || eterna, npn_issued: has('License receipt') || eterna, contracts: carriersMet(p, withRules(rules)) || carrierNeeds(p, withRules(rules)).total }
  return BIG.filter(([k]) => byThem(p.done?.[k]?.by) && !proof[k]).map(([key, word]) => ({ key, word, at: p.done[key].at }))
}

// The team's rows with all of it on: own (as saved), quiet, know, says. d = team_tracker()'s answer.
export const withOwn = d => (d?.own ? { ...d, people: (d.people || []).map(p => ({ ...p, own: d.own.people?.[p.id] || { how: 'none' } })) } : d)
// The same for the server (Athena): each person with their own portal's steps on (P1276: so she and the page say the same), what
// they were asked and whether they've gone quiet.
export const trackerOwn = (t0, now = new Date()) => { const t = withFixes(withPaths(t0)); return t?.own ? { ...t, people: withOwn(t).people.map(p => ({ ...p, quiet: quietOf(p, p.own, t.rules, now) })) } : t }
export function ownRows(rows, own, rules, now = new Date()) {
  if (!own) return rows
  return rows.map(p => {
    if (p.leader) return p
    const quiet = quietOf(p, p.own, rules, now)
    const x = { ...p, quiet, know: knowOf(p, p.own, rules, now), says: saysOf(p, rules) }
    if (/Did they pass\?$|Result\?$/.test(p.reason)) x.reason = p.reason.replace(/ (Did they pass|Result)\?$/, ' No answer yet.')
    return quiet ? { ...x, status: p.status === 'off' ? 'off' : 'watch', reason: p.status === 'off' ? p.reason : quietText(quiet), weight: Math.max(p.weight || 0, 30 + quiet.days) } : x
  })
}
export const goneQuiet = rows => rows.filter(p => p.quiet && !p.out).sort((a, b) => b.quiet.days - a.quiet.days || a.name.localeCompare(b.name))
// For Athena: one line she can answer from.
export const quietWord = p => (p.quiet ? `GONE QUIET: ${p.quiet.why === 'asked' && p.own?.ask?.text ? `asked “${p.own.ask.text}” and ` : ''}nothing since ${p.quiet.since}, ${days(p.quiet.days)}` : null)

// P1300: what waits on a leader for each person (my_turns), next to the rest, so she can say whose turn it is.
export function withTurns(t, home) {
  const by = new Map(turnLines(home?.rows, t?.rules).map(l => [l.person_id, l]))
  return by.size ? { ...t, people: t.people.map(p => (by.has(p.id) ? { ...p, waits: by.get(p.id) } : p)) } : t
}
export const waitWord = (p, now = new Date()) => (p.waits ? `WAITS FOR ${p.waits.who || 'A LEADER'}: ${p.waits.all.map(x => `${x.text}${x.says ? `: “${String(x.says).replace(/\s+/g, ' ')}”` : ''} (since ${sinceDay(x.since, now)})`).join('; ')}` : null)

// ── What the person's own card shows ───────────────────────────────────────────────────────────────────────────────
// m = my_next_step(): { on, me: the person, ask, rules, last }. → { kind: 'ask' | 'step', ... } or null (nothing to do: no card).
export function cardOf(m) {
  if (!m?.on || !m.me) return null
  if (m.ask && ['open'].includes(m.ask.status) && stillOwn(m.ask, m.me)) return { kind: 'ask', key: m.ask.key, text: m.ask.text, answers: m.ask.answers }
  const i = nextStepOf(m.me, m.rules)
  return i ? { kind: 'step', key: `step:${i.key}`, step: i, text: i.text, does: i.does, answers: [i.date ? pick('yes', 'Pick the day', i.date, { ahead: true }) : say('yes', i.yes, [{ done: i.key }])] } : null
}
// The answers a card opens with: two buttons, the rest under More answers.
export const ownParts = answers => ({ main: answers.slice(0, 2), rest: answers.slice(2) })
export const itemWord = k => (CHECKLIST.find(i => i.key === k)?.label || k)
export { dayDate }
