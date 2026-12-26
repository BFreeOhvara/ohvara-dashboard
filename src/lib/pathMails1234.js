// P1234 — My Path's reminder emails: every word, and which one is due. Pure. One a day at most, 9 AM to 8 PM on the
// recruit's own clock, and none once they tap Stop reminders. Texts are off. Nothing is sent from here.
import { daysSince, examDay, failedExam, toDate } from './tracker1223.js'
import { bookEarly, bringList, chaptersDone, courseDay, currentChapter, dayTime, firstName, licenseCost, paceLine, CHAPTERS } from './path1234.js'
import { US_STATES } from './usStates.js'
import { STATES } from './states1234.js'

// P1246: from the leader, plain, like a person wrote it. "Casey at Saint Imperial".
export const mailFrom = leader => `${firstName(leader) || 'Your team'} at Saint Imperial`
const time = v => toDate(v).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

const testAt = p => examDay(p) || p.dates?.exam_at
const stateIs = p => US_STATES.find(s => s.code === p.st)?.name || 'Your state'
// What the evening email asks about. p.now = the recruit's own clock, from the server. A chapter is due the day it's their turn (a chapter a day); ahead of that, nothing is.
const evening = p => {
  const c = currentChapter(p.course), n = daysSince(p.dates?.course_start, p.now)
  if (c) return n != null && c.n > n + 1 ? `Did you get to chapter ${c.n} today?` : `Chapter ${c.n} is due today. Did you get to it?`
  return p.done?.course_exam ? 'Did you book your test today?' : 'Did you get to the course exam today?'
}
const afterTest = p => {
  const x = STATES[p.st]
  if (x?.first) return 'You already applied, so your state looks at your license next.'
  const buy = x?.applyIn ? `Buy your state license next. Wait ${x.applyIn.wait} first, so your result can reach the state.` : null
  if (p.fingerprints === false) return buy || 'Buy your state license today.'
  if (x?.fp?.after === 'test') return `Book your fingerprints today. ${buy || 'Your state license comes right after.'}`
  if (x?.fp?.after === 'license') return `${buy || 'Buy your state license today.'} Your fingerprints come right after that.`
  // booked with the test already: the license comes first now, like on their page
  if (p.fingerprints && p.done?.fingerprints_booked) return `${buy || 'Buy your state license today.'} Get your fingerprints done ${buy ? 'while you wait' : 'too'}.`
  if (p.fingerprints) return buy ? `Book your fingerprints today. ${buy}` : 'Book your fingerprints and buy your state license today.'
  return `${buy || 'Buy your state license today.'} Ask me if your state needs fingerprints.`
}
// key: [subject, lines]. p = the recruit, r = the rules. Their leader is the one writing, so it says I and me.
export const LINK = '(link)' // where the link goes, on its own line; after the last line when a mail doesn't say
export const MAILS = {
  page: () => ['Your portal is ready', ['I set up your portal. It shows you what to do each day until you’re licensed, and it takes about a minute to look around.', LINK, 'It’s just for you, so please don’t forward it. If you get stuck, tap I need help and I’ll reach out.']],
  again: () => ['Your new link', ['Here’s a new link to your portal. Everything you did is still there.', LINK]],
  // P1245: one question, each answer its own link. Then two friendly nudges. p.ask = the question, p.n = how many times it went out.
  ask: p => [p.ask.text, [[`Tap the answer that fits. It opens your portal and saves it there.`, 'Just checking in on this one. One tap is all it takes.', 'Last time I’ll ask about this one. Tap the answer that fits, or tell me what’s in the way.'][Math.min(p.n || 0, 2)], ...p.ask.answers.map(a => ({ id: a.id, label: a.label }))]],
  nudge: () => ['Checking in', ['I haven’t seen you in a couple of days. Is something in the way? Tell me and we’ll sort it out.', LINK]],
  // P1246: the day they become an agent. The link signs them in and asks for a password there, so nobody needs Forgot password.
  agent: p => ['You’re in', [`You’re an agent at ${p.team} now. Your steps and your files came with you.`, LINK, p.pass ? 'That link signs you in. It works once, for 7 days. After that, use your password.' : 'That link signs you in and asks you to pick a password. It works once, for 7 days.']],
  // P1276: a chapter a day is expected, and by day 14 the course, its exam and a test date. Nobody is told they could lose their spot.
  day1: (p, r) => ['Here’s the plan', ['One chapter a day is what we expect. Miss a day and the next one asks for two.', `By day ${r.course_days} you’ve finished the course, passed its exam and picked your test date. If something is in the way, tell me early.`, ...(bookEarly(p) ? [`${stateIs(p)} lets you book your test now, so pick a date for right after week 2.`] : [])]],
  quiet: p => ['How did today go?', [`${evening(p)} One tap is all I need, even if the answer is not yet.`, LINK]],
  cutoff4: (p, r) => ['4 days left to book your test', [chaptersDone(p.course) >= CHAPTERS ? paceLine(p, r, p.now) : `You’ve finished ${chaptersDone(p.course)} of ${CHAPTERS} chapters. ${paceLine(p, r, p.now)}`, 'Test dates fill up, so look at them now.']],
  cutoff1: () => ['Book your test by tomorrow', ['Tomorrow is the end of week 2. If you can’t get a date, tell me today and say why.']],
  exam3: p => ['Your test is in 3 days', [`${dayTime(testAt(p))}. Take the practice exams until you pass them easily.`, 'Check that the name on your ID matches your booking.']],
  exam1: p => [`Tomorrow at ${time(testAt(p))}: your test`, [`What to bring: ${bringList(p.st).join('. ')}.`, 'Get some sleep. You’ve done the work.']],
  exam0: p => ['Good luck today', [`Your test is at ${time(testAt(p))}. Leave early.`, 'Tell me how it went when you’re done.']],
  result: () => ['How did the test go?', ['Open your portal and tap one answer. Whatever happened, we go from there.']],
  passed: p => ['You passed! Here’s what’s next', [afterTest(p), ...(STATES[p.st]?.first ? [] : [`What you paid for the test covers only the test. ${licenseCost(p.st).does.replace('This is a second', 'The license is a second')}`]), 'Your license usually comes back in up to 3 business days.']],
  retake: p => ['Let’s get your new test date', ['It happens. Look back at the parts that felt hard, then book a new date.', STATES[p.st]?.retake?.wait || 'Ask me when your state lets you test again.']],
  prints: p => ['Fingerprints tomorrow', [`${dayTime(p.dates.fingerprints_at)}. Bring your photo ID.`]],
  license: p => ['Is your license back yet?', [`It’s been 3 days since you ${STATES[p.st]?.first ? 'passed your test' : 'bought it'}. When it shows up, add your NPN so we can start your contracts.`]],
  contracts: () => ['Your contracts are ready to sign', ['Look for emails from Eterna and SureLC, and check your spam folder. Only you can sign them.', 'Try to finish within 48 hours so nothing slows you down.']],
  signoff: p => ['Your sign off is tomorrow', [`${dayTime(p.dates.signoff_session_at)}, your time. Send in your 6 recordings first.`, 'Not sure how to join? Ask me.']],
  orient: p => ['Orientation is tomorrow', [`${dayTime(p.dates.orientation_at)}. Be on time and somewhere quiet.`, 'Come all four days, Monday to Thursday, 3 to 6 PM Eastern.']],
}

// How an email is remembered, so each goes once. One about a day goes once per day it is about: a moved or second test gets its own.
const ABOUT = { exam3: testAt, exam1: testAt, exam0: testAt, result: testAt, retake: p => p.dates?.exam_result_at, prints: p => p.dates?.fingerprints_at, orient: p => p.dates?.orientation_at, signoff: p => p.dates?.signoff_session_at }
export const mailKey = (k, p) => (k === 'ask' ? `ask:${p.ask.key}:${p.n || 0}` : ABOUT[k]?.(p) ? `${k}:${String(ABOUT[k](p)).slice(0, 10)}` : k)

// Which one is due right now, or null. sent = { mailKey: when } plus anything else sent (one a day of any kind).
// now and hour = the recruit's own clock. "How did today go" can come 3 evenings in a row; after that it's the leader's call.
// own (P1245, a team whose agents update themselves) = { ask, n } or {}: that question goes instead of the emails that ask the same thing.
const TIMED = ['exam0', 'exam1', 'exam3', 'prints', 'orient', 'signoff', 'day1'], ASKS = ['result', 'retake', 'license', 'contracts']
export function dueMail(p, r, { now = new Date(), hour = now.getHours(), sent = {}, own = null } = {}) {
  if (p.out || p.reminders === false || hour < 9 || hour >= 20) return null
  if (Object.values(sent).some(at => daysSince(at, now) === 0)) return null
  const d = p.dates || {}
  const until = v => (v ? -daysSince(v, now) : null)
  const day = courseDay(p, r, now)
  const failed = failedExam(p)
  const exam = examDay(p) // P1276: they can have one while they still study
  const due = []
  if (exam) { const n = until(exam); if (n === 0 && +now < +toDate(exam)) due.push('exam0'); if (n === 1) due.push('exam1'); if (n > 1 && n <= 3) due.push('exam3'); if (+now >= +toDate(exam) + 3 * 3600000 && !d.said_result) due.push('result') }
  if (until(d.fingerprints_at) === 1 && !p.done?.fingerprints_done) due.push('prints')
  if (until(d.orientation_at) === 1) due.push('orient')
  if (until(d.signoff_session_at) === 1 && !p.done?.signoff) due.push('signoff')
  if (failed && !d.retake_at) due.push('retake')
  if (p.step === 'studying' && !failed && day) {
    const left = day.left - 1 // counted like their page: the day they start is Day 1
    if (left === 1 && !exam) due.push('cutoff1')
    if (left > 1 && left <= 4 && !exam) due.push('cutoff4')
    if (day.day <= 1) due.push('day1')
    // no check-in by 7 PM their time: one email that evening. Counted from the day they first got in, and never before that.
    const last = p.opened_at ? Math.min(...(p.checkins || []).map(c => daysSince(c.on, now)), daysSince(p.opened_at, now), day.day) : 0
    if (hour >= (r?.plan?.nudge_hour || 19) && last > 0 && last <= 3) due.push('quiet')
  }
  const back = p.npn || p.done?.npn_issued // the license is back: stop asking about it
  const first = STATES[p.st]?.first, since = first ? d.exam_result_at : d.license_at // where they apply before the test, the wait starts at passing
  if (p.step === 'passed' && !back) due.push(since && daysSince(since, now) >= 3 ? 'license' : first || !since ? 'passed' : null)
  if (p.step === 'npn' && !back && daysSince(since, now) >= 3) due.push('license')
  if (p.step === 'contracting' && p.done?.eterna && !p.done?.contracts) due.push('contracts')
  const pick = l => l.filter(Boolean).find(k => k === 'quiet' || !sent[mailKey(k, p)]) || null
  if (!own) return pick(due)
  return pick(due.filter(k => TIMED.includes(k))) || (own.ask ? 'ask' : pick(due.filter(k => !ASKS.includes(k))))
}
