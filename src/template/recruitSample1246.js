// P1246 — Marcus Dunn on different days, for the recruit portal's preview (/template/recruit/<who>). Made up, 555 numbers,
// in memory only.
import { dayOf, courseOf } from './pathSample1234.js'
import { oldContracts } from '../lib/path1234.js'
import { courseOpen } from '../lib/tracker1223.js'

const at = n => new Date(Date.now() - n * 86400000).toISOString()
const did = (...k) => Object.fromEntries(k.map(x => [x, { at: at(1) }]))
const says = (...ago) => ago.map(n => ({ on: dayOf(-n), said: 'finished' }))
const run = (from, to) => Array.from({ length: from - to + 1 }, (_, i) => from - i)
const START = ['info', 'new_email', 'course_start']
const COURSE = [...START, 'course_exam', 'exam_booked']
const PASSED = [...COURSE, 'fingerprints_booked', 'exam_passed', 'license', 'fingerprints_done']
const FORM = [...PASSED, 'npn_issued', 'eo', 'aml', 'profile', 'groups', 'eterna', 'vtr', 'contracts', 'expectations', 'carrier_proof', 'academy_exam', 'roleplay', 'crm'] // next: their leader's form
const JOINED = [...FORM, 'upline', 'orientation', 'states', 'state_proof']
const RECS = ['script', 'ssn', 'bank', 'think', 'family', 'paper'].map(k => `rec_${k}`)
const FILES = { Certificate: { id: 'f1', kind: 'Certificate', at: at(3) }, Test: { id: 'f2', kind: 'Test confirmation', at: at(3) }, Receipt: { id: 'f3', kind: 'License receipt', at: at(1) } }
const INFO = { first: 'Marcus', last: 'Dunn', email: 'marcus.dunn.vtr@example.com', phone: '(512) 555-0142', street: '418 Pecan St', city: 'Austin', state: 'Texas', zip: '78702', npn: '', past: '', start: '' }
// P1301: what Eterna shows about somebody's start. {} = nothing about them yet. kept = when the last update came in.
const FIX = 'Needs Agent Correction', SHOWS = (st, ago, x) => ({ packet: { st, at: dayOf(-ago), kept: at(0.1), read: at(0.1), ...x } }), IN = SHOWS('Onboarding Complete', 5, { signed: dayOf(-9), outside: 0 })
const TO_FIX = SHOWS(FIX, 1, { asked: at(1), fix: 'Your voided check is blurry. Upload a clear photo of it, or the deposit form from your bank.' })
const base = {
  packet: {},
  id: 'me', name: 'Marcus Dunn', leader: 'Casey Rivers', leader_phone: '(512) 555-0170', team: 'Saint Imperial Group', st: 'TX', info: INFO,
  can_say: true, fingerprints: true, files: [], checkins: [], agreed_at: at(4), path_link: { sent_at: at(6), opened_at: at(6), mailed: true, email: 'marcus.dunn@example.com' },
}
const DONE12 = run(12, 1)

export const RECRUITS46 = {
  first: { ...base, hello: true, step: 'studying', dates: {}, done: {}, course: null, agreed_at: null, info: { ...INFO, email: '', street: '', city: '', zip: '' } },
  day1: { ...base, step: 'studying', dates: { course_start: dayOf(0) }, done: did(...START), course: courseOf([]) },
  day5: { ...base, step: 'studying', dates: { course_start: dayOf(-4) }, done: did(...START), course: courseOf([4, 3, 2, 1], { at: 1 }), checkins: says(4, 3, 2, 1) },
  booked: { ...base, step: 'studying', dates: { course_start: dayOf(-4), exam_at: dayOf(12, '10:30') }, done: did(...START, 'exam_booked'), course: courseOf([4, 3, 2, 1], { at: 1 }), checkins: says(4, 3, 2, 1), files: [FILES.Test] },
  behind: { ...base, step: 'studying', dates: { course_start: dayOf(-6) }, done: did(...START), course: courseOf([6, 5, 4, 3], { at: 3 }), checkins: says(6, 5, 4, 3) },
  chapters: { ...base, step: 'studying', dates: { course_start: dayOf(-12) }, done: did(...START), course: courseOf(DONE12, { at: 1 }), checkins: says(...DONE12) },
  practice: { ...base, step: 'exam', dates: { course_start: dayOf(-13), exam_at: dayOf(4, '10:30') }, done: did(...COURSE, 'fingerprints_booked'), course: courseOf(run(13, 2), { at: 1 }), checkins: says(...run(13, 1)), files: [FILES.Test, FILES.Certificate] },
  failed: { ...base, step: 'studying', dates: { course_start: dayOf(-16), exam_at: dayOf(-1, '10:30'), exam_result: 'failed', said_result: true }, done: did(...START, 'course_exam', 'fingerprints_booked'), course: courseOf(run(16, 5)), checkins: says(...run(16, 1)), files: [FILES.Certificate] },
  license: { ...base, step: 'npn', dates: { course_start: dayOf(-19), exam_at: dayOf(-2, '10:30'), exam_result: 'passed', said_result: true, license_at: dayOf(-1) }, done: did(...PASSED), course: courseOf(run(19, 8)), checkins: says(...run(19, 1)), files: [FILES.Receipt, FILES.Test, FILES.Certificate] },
  form: { ...base, ...IN, step: 'signoff', info: { ...INFO, npn: '20010046' }, dates: { course_start: dayOf(-34), exam_result: 'passed', said_result: true }, done: did(...FORM), course: courseOf(run(34, 23)), checkins: says(...run(34, 1)), files: [FILES.Receipt, FILES.Test, FILES.Certificate] },
  almost: { ...base, ...IN, step: 'signoff', info: { ...INFO, npn: '20010046' }, dates: { course_start: dayOf(-41), exam_result: 'passed', said_result: true }, done: did(...JOINED, ...RECS.slice(0, 4)), course: courseOf(run(41, 30)), checkins: says(...run(41, 1)), files: [FILES.Receipt, FILES.Test, FILES.Certificate] },
  ready: { ...base, ...IN, step: 'signoff', info: { ...INFO, npn: '20010046' }, dates: { course_start: dayOf(-44), exam_result: 'passed', said_result: true }, done: did(...JOINED, ...RECS, 'mocks', 'sign_off', 'cleared'), course: courseOf(run(44, 33)), checkins: says(...run(44, 1)), files: [FILES.Receipt, FILES.Test, FILES.Certificate] },
}
// P1254: Dana already had a license. licensed = not asked yet; moved = four carriers, no release; free = never with another agency; nonpn = we don't
// have the number yet (P1276).
const DANA = { ...base, name: 'Dana Ortiz', path: 'licensed', step: 'contracting', st: 'TX', info: { ...INFO, first: 'Dana', last: 'Ortiz', email: 'dana.ortiz.vtr@example.com', npn: '20010044' }, dates: {}, done: did('info', 'new_email', 'eo', 'aml', 'profile'), course: null }
export const BEFORE46 = { had: true, agency: 'Bright Path Life', release: 'no', at: at(1), carriers: [['Americo', 'AM4418', dayOf(-40).slice(0, 7)], ['Mutual of Omaha', '', dayOf(-100).slice(0, 7)], ['Transamerica', 'TA-90122', 'older'], ['American-Amicable', '', 'never']].map(([name, number, last]) => ({ name, number, last })) }
const asked = before => ({ ...DANA, before, past_carriers: oldContracts(before), done: { ...DANA.done, ...did('before') } })
Object.assign(RECRUITS46, { licensed: DANA, nonpn: { ...DANA, info: { ...DANA.info, npn: '' } }, moved: asked(BEFORE46), free: asked({ had: false, at: at(1) }) })
// P1300: with a contract for each of Eterna's words. signing = one waits for their signature; stuck = they said so, and asked for the training time.
export const CARS46 = [['Americo', 'Sent to Producer', 4], ['TransAmerica', 'Sent to Producer', 2], ['Royal Neighbors', 'Rejected', 1], ['Foresters', 'Partial', 3], ['Aetna', 'Sent to Carrier', 9], ['American-Amicable', 'Sent to Carrier', 6], ['Ethos', 'Not Started'], ['Mutual of Omaha', 'Partial', 5], ['Corebridge', 'Completed', 2], ['North American', 'N/A']]
  .map(([name, status, ago]) => ({ name, status, ...(ago ? { at: dayOf(-ago) } : null) }))
const GOING = { ...RECRUITS46.free, ...IN, npn: '20010044', states: ['TX', 'AZ', 'FL'], agreed: true, turn_who: 'Casey', read_at: at(0.1), carriers: CARS46 }, inDone = (p, ...k) => ({ ...p, done: { ...p.done, ...did('npn_issued', 'groups', 'eterna', 'vtr', ...k) } })
Object.assign(RECRUITS46, { signing: inDone(GOING), stuck: { ...inDone({ ...GOING, step: 'academy', carriers: CARS46.map(c => (c.status === 'Sent to Producer' ? { ...c, status: 'Completed' } : c)) }, 'contracts', 'lessons', 'expectations', 'carrier_proof', 'academy_exam'), turns: { stuck: { since: at(1), note: 'I can’t get into the Academy' }, 'need:training_time': { since: at(3) } } } })
// The licensed agent's card on Overview (?way=start, form, agree, fix, sign, leader, train, orient, ready, call, sale): the same person, on the agent's side.
// ?way=sells = they sell already, and Eterna wants something fixed (P1301): only that, on top of a normal Overview.
const ON = { ...GOING, way: 'new', first_call: null }, READY46 = { ...inDone({ ...ON, step: 'signoff', carriers: CARS46.map(c => ({ ...c, status: c.status === 'N/A' ? 'N/A' : 'Completed' })) }, ...FORM, 'prework', 'lessons', 'dialpad', 'upline', 'orientation', 'states', 'state_proof', ...RECS, 'mocks', 'sign_off', 'cleared') }
export const WAY46 = {
  start: { ...DANA, way: 'new', info: { first: 'Dana', last: 'Ortiz', phone: '(512) 555-0142' }, sign_in: 'dana.ortiz@example.com', done: {}, before: null, agreed_at: null, turn_who: 'Casey', carriers: [] },
  sign: inDone(ON), leader: { ...ON, packet: {}, carriers: [], done: { ...ON.done, ...did('npn_issued', 'groups') }, turns: { eterna: { since: at(3) }, vtr: { since: at(3) } } },
  train: inDone({ ...ON, step: 'academy', carriers: CARS46.map(c => (c.status === 'Sent to Producer' ? { ...c, status: 'Sent to Carrier' } : c)) }, 'contracts'), call: READY46, sale: { ...READY46, first_call: at(1) },
}
// P1301: from Eterna's form to the two doors. form = they fill it in, agree = they sign Eterna's agreement, fix = Eterna sent it back, orient = ready for
// orientation, ready = ready for calls, and only their leader's yes is missing. The first three are in the recruit's own portal too (eterna, agree, fix), and calls.
const START46 = (x, shows) => ({ ...inDone({ ...x, states: ['TX'], carriers: [] }), ...shows }), not = (p, ...k) => ({ ...p, done: Object.fromEntries(Object.entries(p.done).filter(([x]) => !k.includes(x))) })
const ORIENT46 = inDone({ ...WAY46.train, ...IN }, 'lessons', 'expectations', 'carrier_proof', 'academy_exam', 'crm', 'dialpad', 'upline'), CALLS46 = { ...not(READY46, 'cleared'), dates: { ...READY46.dates, orientation_at: dayOf(-7, '15:00'), signoff_session_at: dayOf(-1, '12:00') } }
Object.assign(WAY46, { form: START46(ON, SHOWS('Pending Agent Action', 2)), agree: START46(ON, SHOWS('DocuSign Sent to Agent', 1)), fix: START46(ON, TO_FIX), orient: ORIENT46, ready: CALLS46, sells: { ...ON, ...TO_FIX, sells: true } })
Object.assign(RECRUITS46, { eterna: START46(GOING, SHOWS('Pending Agent Action', 2)), agree: START46(GOING, SHOWS('DocuSign Sent to Agent', 1)), fix: START46(GOING, TO_FIX), calls: { ...CALLS46, way: undefined, first_call: undefined } })
// Already cut down to a first name and one letter, like the server sends it.
export const CLASS46 = [['c1', 'Alana P.', 9], ['c2', 'Joel V.', 7], ['c3', 'Priya N.', 5], ['c4', 'Sam W.', 3], ['c5', 'Keisha B.', 1]].map(([id, name, done]) => ({ id, name, done }))
export const NEWS46 = [
  { id: 'n1', title: 'Study room tonight, 7 PM Central', body: 'Casey is in Discord for an hour. Bring the chapter you’re on.', by: 'Casey Rivers', at: at(0.2) },
  { id: 'n2', title: 'Joel passed his state test', body: 'First try. Say congrats when you see him.', by: 'Casey Rivers', at: at(2) },
]

// What one tap changes, on this sample only.
export function sampleChange(p, c) {
  const now = new Date().toISOString(), today = dayOf(0)
  const n = { ...p, done: { ...p.done }, dates: { ...p.dates } }
  if (c.hello) n.hello = false
  if (c.said) n.checkins = [...(p.checkins || []).filter(x => x.on !== today), { on: today, said: c.said, by: c.by || null }]
  if (c.chapters != null) {
    const have = new Map((p.course?.list || []).map(x => [x.n, x])), list = []
    for (let i = 1; i <= Math.min(12, c.chapters + 1); i++) { const h = have.get(i); list.push(i <= c.chapters ? { ...h, n: i, start: h?.start || today, end: h?.end || today } : { n: i, start: today, end: null }) }
    n.course = { src: 'self', at: now, list }
  }
  if (c.info) n.info = { ...p.info, ...c.info }
  if (c.agree) n.agreed_at = now
  if (c.before) { n.before = { ...c.before, at: now, ...(c.by ? { by: c.by } : null) }; n.past_carriers = oldContracts(c.before); n.done.before = { at: now, by: c.by || null } }
  // their info counts as done once we can reach them and they agreed to share it
  if ((c.info || c.agree) && n.agreed_at && ['first', 'last', 'phone', 'email', 'state'].every(k => n.info[k])) { n.done.info ||= { at: now, by: c.by || null }; n.done.new_email ||= { at: now } }
  if (c.info && ['street', 'city', 'zip'].every(k => n.info[k])) n.done.profile ||= { at: now, by: c.by || null }
  if (c.reminders != null) n.reminders = c.reminders
  // P1300: what the server answers to these, on this sample only
  const turn = (k, v) => { n.turns = { ...n.turns }; if (v) n.turns[k] = { since: now, ...n.turns[k], ...v }; else delete n.turns[k] }
  if (c.stuck) turn('stuck', { note: c.stuck })
  if (c.unstuck) turn('stuck')
  for (const k of [c.ask || []].flat()) turn(`need:${k}`, {})
  if (c.remind) turn(c.remind, { asked_at: now })
  if (c.answer) n.answer = null
  if (c.states) n.states = c.states
  if (c.fixed != null) n.packet = { ...p.packet, fixed: c.fixed ? now : undefined } // P1301
  if (c.signed) n.carriers = (p.carriers || []).map(x => (x.name === c.signed.name ? { ...x, signed: c.signed.on ? today : undefined } : x))
  if (c.info?.email && p.sign_in && c.info.email !== p.sign_in) n.mail_wait = c.info.email
  if (c.agree) n.agreed = true
  if (c.recording) { if (c.on) n.done[`rec_${c.recording}`] = { at: now }; else delete n.done[`rec_${c.recording}`] }
  if (c.done) {
    n.done[c.done] = { at: now, by: c.by || null }
    if (c.done === 'course_start') { n.dates.course_start = today; n.course = courseOf([]) }
    if (c.done === 'exam_booked') { delete n.dates.said_result; if (p.step === 'studying' && n.dates.exam_result) n.dates.retake_at = c.date; else { n.dates.exam_at = c.date; if (!courseOpen(n)) n.step = 'exam' } }
    if (c.done === 'course_exam' && n.step === 'studying' && n.dates.exam_at && !n.dates.exam_result) n.step = 'exam'
    if (c.done === 'fingerprints_booked') n.dates.fingerprints_at = c.date
    if (c.done === 'npn_issued') n.step = 'contracting'
  }
  if (c.result) {
    n.dates.said_result = true; n.dates.exam_result = c.result
    if (c.result === 'passed') { n.done.exam_passed = { at: now }; n.step = 'passed' } else { delete n.done.exam_booked; delete n.dates.retake_at; n.step = 'studying' }
  }
  return n
}
