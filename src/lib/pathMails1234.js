// P1234 — My Path's reminder emails: every word, and which one is due. Pure. One a day at most, 9 AM to 8 PM on the
// recruit's own clock, and none once they tap Stop reminders. Texts are off. Nothing is sent from here.
import { daysSince, toDate } from './tracker1223.js'
import { bringList, chaptersDone, courseDay, currentChapter, dayTime, firstName, paceLine, quietState, CHAPTERS } from './path1234.js'
import { STATES } from './states1234.js'

export const MAIL_FROM = 'Saint Imperial Group'
export const FOOT = 'You’re getting this because you’re joining Saint Imperial Group. Stop reminders'
const time = v => toDate(v).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })

const testAt = p => (p.step === 'exam' ? p.dates?.exam_at : p.dates?.retake_at) || p.dates?.exam_at
// key: [subject, lines, button]. p = the recruit, r = the rules.
export const MAILS = {
  page: p => ['Your path to getting licensed', [`${p.leader} set up your own page. It shows your next step, how many days you have, and everything after that.`, 'It’s only for you, so please don’t forward it.'], 'Open my page'],
  day1: (p, r) => ['Day 1: here’s the plan', [`You have ${r.course_days} days to finish 12 chapters and book your state test. One chapter a day gets you there.`, `The team rule: your test is booked by the end of week 2, or you could lose your spot. If something is in the way, tell ${p.leader} early.`], 'See my first step'],
  quiet: p => [`Where are you, ${firstName(p.name)}?`, [`We haven’t heard from you since yesterday. You were on chapter ${currentChapter(p.course)?.n || 1}.`, 'Tap your chapter so we know you’re moving. Stuck? Tell us that too.'], 'Update my chapter'],
  cutoff4: (p, r) => ['4 days left to book your test', [`You’ve finished ${chaptersDone(p.course)} of ${CHAPTERS} chapters. ${paceLine(p, r)}`, 'Test dates fill up, so look at them now.'], 'See my next step'],
  cutoff1: p => ['Book your test by tomorrow', [`Tomorrow is the end of week 2. If you can’t get a date, tell ${p.leader} today and say why.`], 'Book my test'],
  exam3: p => ['Your test is in 3 days', [`${dayTime(testAt(p))}. Take the practice exams until you pass them easily.`, 'Check that the name on your ID matches your booking.'], 'See what to bring'],
  exam1: p => [`Tomorrow at ${time(testAt(p))}: your test`, [`What to bring: ${bringList(p.st).join('. ')}.`, 'Get some sleep. You’ve done the work.'], 'Open my page'],
  exam0: p => ['Good luck today', [`Your test is at ${time(testAt(p))}. Leave early.`, 'Tell us how it went when you’re done.'], 'Open my page'],
  result: p => ['How did the test go?', [`Tap one answer and we’ll tell ${p.leader} for you.`], 'Tell us how it went'],
  passed: p => ['You passed! Here’s what’s next', [STATES[p.st]?.first ? 'You already applied, so your state looks at your license next.' : p.fingerprints === false ? 'Buy your state license today.' : STATES[p.st]?.fp?.after === 'test' ? 'Book your fingerprints today. Your state license comes right after.' : p.fingerprints ? 'Buy your state license today, and get your fingerprints done.' : `Buy your state license today. Ask ${p.leader} if your state needs fingerprints.`, 'Your license usually comes back in up to 3 business days.'], 'See my next step'],
  retake: p => ['Let’s get your new test date', ['It happens. Look back at the parts that felt hard, then book a new date.', STATES[p.st]?.retake?.wait || `Ask ${p.leader} when your state lets you test again.`], 'Book my new date'],
  prints: p => ['Fingerprints tomorrow', [`${dayTime(p.dates.fingerprints_at)}. Bring your photo ID.`], 'Open my page'],
  license: p => ['Is your license back yet?', [`It’s been 3 days since you ${STATES[p.st]?.first ? 'passed your test' : 'bought it'}. When it shows up, add your NPN so we can start your contracts.`], 'Add my NPN'],
  contracts: () => ['Your contracts are ready to sign', ['Look for emails from Eterna and SureLC, and check your spam folder. Only you can sign them.', 'Try to finish within 48 hours so nothing slows you down.'], 'See my next step'],
  signoff: p => ['Your sign off is tomorrow', [`${dayTime(p.dates.signoff_session_at)}, your time. Send Eterna your 6 recordings first.`, `Not sure how to join? Ask ${p.leader}.`], 'Open my page'],
  orient: p => ['Orientation is tomorrow', [`${dayTime(p.dates.orientation_at)}. Be on time and somewhere quiet.`], 'Open my page'],
}

// How an email is remembered, so each goes once. One about a day goes once per day it is about: a moved or second test gets its own.
const ABOUT = { exam3: testAt, exam1: testAt, exam0: testAt, result: testAt, retake: p => p.dates?.exam_result_at, prints: p => p.dates?.fingerprints_at, orient: p => p.dates?.orientation_at, signoff: p => p.dates?.signoff_session_at }
export const mailKey = (k, p) => (ABOUT[k]?.(p) ? `${k}:${String(ABOUT[k](p)).slice(0, 10)}` : k)

// Which one is due right now, or null. sent = { mailKey: when } plus anything else sent (one a day of any kind).
// now and hour = the recruit's own clock. "Where are you" repeats only after a new check-in.
export function dueMail(p, r, { now = new Date(), hour = now.getHours(), sent = {} } = {}) {
  if (p.out || p.reminders === false || hour < 9 || hour >= 20) return null
  if (Object.values(sent).some(at => daysSince(at, now) === 0)) return null
  const d = p.dates || {}
  const until = v => (v ? -daysSince(v, now) : null)
  const day = courseDay(p, r, now)
  const failed = ['failed', 'no_show'].includes(d.exam_result) && p.step === 'studying'
  const exam = p.step === 'exam' ? d.exam_at : failed ? d.retake_at : null
  const due = []
  if (exam) { const n = until(exam); if (n === 0 && +now < +toDate(exam)) due.push('exam0'); if (n === 1) due.push('exam1'); if (n > 1 && n <= 3) due.push('exam3'); if (+now >= +toDate(exam) + 3 * 3600000 && !d.said_result) due.push('result') }
  if (until(d.fingerprints_at) === 1 && !p.done?.fingerprints_done) due.push('prints')
  if (until(d.orientation_at) === 1) due.push('orient')
  if (until(d.signoff_session_at) === 1 && !p.done?.signoff) due.push('signoff')
  if (failed && !d.retake_at) due.push('retake')
  if (p.step === 'studying' && !failed && day) {
    if (day.left === 1) due.push('cutoff1')
    if (day.left > 1 && day.left <= 4) due.push('cutoff4')
    if (day.day <= 1) due.push('day1')
    if (quietState(p, r, now)) due.push('quiet')
  }
  const back = p.npn || p.done?.npn_issued // the license is back: stop asking about it
  const first = STATES[p.st]?.first, since = first ? d.exam_result_at : d.license_at // where they apply before the test, the wait starts at passing
  if (p.step === 'passed' && !back) due.push(since && daysSince(since, now) >= 3 ? 'license' : first || !since ? 'passed' : null)
  if (p.step === 'npn' && !back && daysSince(since, now) >= 3) due.push('license')
  if (p.step === 'contracting' && p.done?.eterna && !p.done?.contracts) due.push('contracts')
  return due.filter(Boolean).find(k => !sent[mailKey(k, p)] || (k === 'quiet' && +toDate(sent.quiet) < +toDate(p.course?.at || 0))) || null
}
