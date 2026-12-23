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
const INFO = { name: 'Marcus Reed', email: 'marcus.reed.vtr@example.com', phone: '(512) 555-0142', address: '418 Pecan St, Austin, TX 78702', state: 'Texas', npn: '', past: '', start: 'As soon as I’m licensed' }
const base = { id: 'me', name: 'Marcus Reed', leader: 'Nate', team: 'Saint Imperial Group', st: 'TX', info: INFO, streak: 5, fingerprints: true, files: [] }

export const RECRUITS = {
  new: { ...base, step: 'studying', dates: { course_start: null }, done: {}, course: null, streak: 0, info: { ...INFO, email: '', address: '', start: '' } },
  marcus: { ...base, step: 'studying', dates: { course_start: dayOf(-5) }, done: did(...START), course: courseOf([4, 3, 2, 1]) },
  booked: { ...base, step: 'exam', streak: 11, dates: { course_start: dayOf(-12), exam_at: dayOf(3, '10:30') }, done: did(...COURSE), course: courseOf(ALL12), files: ['Certificate', 'Test confirmation'] },
  result: { ...base, step: 'exam', streak: 12, dates: { course_start: dayOf(-15), exam_at: dayOf(-1, '14:00') }, done: did(...COURSE, 'fingerprints_booked'), course: courseOf(ALL12), asking: true, files: ['Certificate', 'Test confirmation'] },
  failed: { ...base, step: 'studying', streak: 12, dates: { course_start: dayOf(-16), exam_at: dayOf(-1, '10:30'), exam_result: 'failed', said_result: true }, done: did(...START, 'course_exam', 'fingerprints_booked'), course: courseOf(ALL12), files: ['Certificate'] },
  passed: { ...base, step: 'passed', streak: 13, dates: { course_start: dayOf(-15), exam_at: dayOf(-1, '10:30'), exam_result: 'passed', said_result: true }, done: did(...COURSE, 'fingerprints_booked', 'exam_passed'), course: courseOf(ALL12), files: ['Certificate', 'Test confirmation'] },
  licensed: { ...base, name: 'Dana Ortiz', path: 'licensed', step: 'contracting', streak: 0, past_carriers: true, dates: {}, done: did('info', 'new_email', 'eo', 'aml'), course: null, info: { ...INFO, name: 'Dana Ortiz', email: 'dana.ortiz.vtr@example.com', npn: '20010044', past: 'Americo, Foresters' }, files: ['E&O certificate', 'AML certificate'] },
  gone: { ...base, out: true },
}
// The rest of the class, for the board.
export const CLASS = [
  ['c1', 'Alana Price', [6, 6, 5, 4, 3, 2, 1, 0]], ['c2', 'Joel Vance', [5, 4, 4, 3, 2, 1]], ['c3', 'Priya Nair', [3, 2, 1, 0]],
  ['c4', 'Sam Whitlock', [2, 1, 0]], ['c5', 'Keisha Bell', [1]],
].map(([id, name, ends]) => ({ id, name, step: 'studying', dates: {}, course: courseOf(ends) }))
// Nothing here is confirmed yet, so nothing shows a number.
const ASK = 'Being confirmed'
export const COSTS = [
  { label: 'Course', sub: 'Price and deposit still being set', wait: ASK }, { label: 'State test', sub: 'You pay this one', wait: ASK },
  { label: 'State license and fingerprints', sub: 'Depends on your state', wait: ASK }, { label: 'Your first 10 states', sub: 'After you’re licensed', wait: ASK },
]
