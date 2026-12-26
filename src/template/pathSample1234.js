// P1234 — made-up recruits for My Path's preview (/template/path/<who>). 555 numbers, in memory only.
const pad = n => String(n).padStart(2, '0')
export const dayOf = (n, t = '') => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${t && `T${t}`}` }
const back = n => new Date(Date.now() - n * 86400000).toISOString()
// ends[i] = how many days ago chapter i+1 was finished; the chapter after the last one started that day.
export const courseOf = (ends, { src = 'self', at = 0, mins = [], quiz = [] } = {}) => {
  const list = ends.map((e, i) => ({ n: i + 1, start: dayOf(-(i ? ends[i - 1] : ends[0] + 1)), end: dayOf(-e), mins: src === 'xcel' ? mins[i] ?? null : null, quiz: src === 'xcel' ? quiz[i] ?? null : null }))
  if (ends.length < 12) list.push({ n: ends.length + 1, start: dayOf(-(ends.length ? ends[ends.length - 1] : 0)), end: null, mins: null, quiz: null })
  return { src, at: back(at), list }
}
const ALL12 = [13, 12, 11, 10, 9, 8, 7, 6, 5, 4, 3, 2]
const did = (...k) => Object.fromEntries(k.map(x => [x, { at: back(1) }]))
const START = ['info', 'new_email', 'course_start']
const COURSE = [...START, 'course_exam', 'exam_booked']
const INFO = { first: 'Marcus', last: 'Reed', email: 'marcus.reed.vtr@example.com', phone: '(512) 555-0142', street: '418 Pecan St', city: 'Austin', state: 'Texas', zip: '78702', npn: '', past: '', start: 'As soon as I’m licensed' }
const base = { id: 'me', name: 'Marcus Reed', leader: 'Nate', team: 'Saint Imperial Group', st: 'TX', info: INFO, streak: 5, fingerprints: true, files: [] }

export const RECRUITS = {
  new: { ...base, step: 'studying', dates: { course_start: null }, done: {}, course: null, streak: 0, info: { ...INFO, email: '', street: '', city: '', zip: '', start: '' } },
  marcus: { ...base, step: 'studying', dates: { course_start: dayOf(-5) }, done: did(...START), course: courseOf([4, 3, 2, 1]) },
  booked: { ...base, step: 'exam', streak: 11, dates: { course_start: dayOf(-12), exam_at: dayOf(3, '10:30') }, done: did(...COURSE), course: courseOf(ALL12), files: [{ id: 'Certificate', kind: 'Certificate' }, { id: 'Test confirmation', kind: 'Test confirmation' }] },
  result: { ...base, step: 'exam', streak: 12, dates: { course_start: dayOf(-15), exam_at: dayOf(-1, '14:00') }, done: did(...COURSE, 'fingerprints_booked'), course: courseOf(ALL12), files: [{ id: 'Certificate', kind: 'Certificate' }, { id: 'Test confirmation', kind: 'Test confirmation' }] },
  failed: { ...base, step: 'studying', streak: 12, dates: { course_start: dayOf(-16), exam_at: dayOf(-1, '10:30'), exam_result: 'failed', said_result: true }, done: did(...START, 'course_exam', 'fingerprints_booked'), course: courseOf(ALL12), files: [{ id: 'Certificate', kind: 'Certificate' }] },
  passed: { ...base, step: 'passed', streak: 13, dates: { course_start: dayOf(-15), exam_at: dayOf(-1, '10:30'), exam_result: 'passed', said_result: true }, done: did(...COURSE, 'fingerprints_booked', 'exam_passed'), course: courseOf(ALL12), files: [{ id: 'Certificate', kind: 'Certificate' }, { id: 'Test confirmation', kind: 'Test confirmation' }] },
  licensed: { ...base, name: 'Dana Ortiz', path: 'licensed', step: 'contracting', streak: 0, past_carriers: true, dates: {}, done: did('info', 'new_email', 'eo', 'aml'), course: null, info: { ...INFO, first: 'Dana', last: 'Ortiz', email: 'dana.ortiz.vtr@example.com', npn: '20010044', past: 'Americo, Foresters' }, files: [{ id: 'E&O certificate', kind: 'E&O certificate' }, { id: 'AML certificate', kind: 'AML certificate' }] },
  gone: { ...base, out: true },
  studied: { ...base, step: 'studying', streak: 11, dates: { course_start: dayOf(-12) }, done: did(...START, 'course_exam'), course: courseOf(ALL12), files: [{ id: 'Certificate', kind: 'Certificate' }] },
}
// The sign off, and the same moments for someone in Connecticut and in Michigan.
const JOINED = ['info', 'new_email', 'eo', 'aml', 'profile', 'groups', 'eterna', 'vtr', 'contracts', 'old_contracts', 'expectations', 'carrier_proof', 'academy_exam', 'crm', 'upline', 'orientation', 'states', 'state_proof', 'mocks']
RECRUITS.recordings = { ...RECRUITS.licensed, step: 'signoff', done: did(...JOINED, 'rec_script', 'rec_ssn') }
RECRUITS.signoff = { ...RECRUITS.licensed, step: 'signoff', done: did(...JOINED, ...['script', 'ssn', 'bank', 'think', 'family', 'paper'].map(k => `rec_${k}`)) }
for (const [k, st, state, first, last] of [['ct', 'CT', 'Connecticut', 'Cora', 'Bell'], ['mi', 'MI', 'Michigan', 'Mitch', 'Lane'], ['ga', 'GA', 'Georgia', 'Gina', 'Cole'], ['co', 'CO', 'Colorado', 'Cody', 'Hart']]) {
  const who = p => ({ ...p, name: `${first} ${last}`, st, info: { ...INFO, first, last, state } })
  RECRUITS[k] = who(RECRUITS.studied); RECRUITS[`${k}-prints`] = who(RECRUITS.booked); RECRUITS[`${k}-failed`] = who(RECRUITS.failed); RECRUITS[`${k}-licensed`] = who({ ...RECRUITS.passed, done: did(...COURSE, 'exam_passed', 'license') })
}
// The rest of the class, for the board.
export const CLASS = [
  ['c1', 'Alana Price', [6, 6, 5, 4, 3, 2, 1, 0]], ['c2', 'Joel Vance', [5, 4, 4, 3, 2, 1]], ['c3', 'Priya Nair', [3, 2, 1, 0]],
  ['c4', 'Sam Whitlock', [2, 1, 0]], ['c5', 'Keisha Bell', [1]],
].map(([id, name, ends]) => ({ id, name, step: 'studying', dates: {}, course: courseOf(ends) }))
