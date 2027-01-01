// P1234 — My Path's reminder emails: every word, and which one is due. Pure. One a day at most, 9 AM to 8 PM on the
// recruit's own clock, and none once they tap Stop reminders. Texts are off. Nothing is sent from here.
import { daysSince, examDay, failedExam, isItemDone, shortDate, toDate } from './tracker1223.js'
import { SIGN_AFTER, inEterna, toSign } from './contracts1300.js'
import { needOf } from './need1300.js'
import { ORIENT_DAYS, fixOf, lookingAt } from './packet1301.js'
import { bookEarly, bringList, chaptersDone, courseDay, currentChapter, dayTime, firstName, licenseCost, paceLine, CHAPTERS } from './path1234.js'
import { US_STATES } from './usStates.js'
import { STATES } from './states1234.js'

// P1246: from the leader, plain, like a person wrote it. "Casey at Saint Imperial". P1300: with the name of their own team, whichever it is, and
// without the letters that mean something else in an address. Nobody leads them right now = it's from the team.
export const writer = leader => (/^your leader$/i.test(String(leader || '').trim()) ? '' : firstName(leader)) || 'Your team'
export const mailFrom = (leader, team) => [writer(leader), String(team || '').replace(/[<>"\\,;:@()[\]\s]+/g, ' ').trim()].filter(Boolean).join(' at ')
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
export const PORTAL = 'portal.ohvara.com' // P1300: one address in every email
const words = a => (a.length < 2 ? a.join('') : `${a.slice(0, -1).join(', ')} and ${a[a.length - 1]}`)
const ahead = p => (p.path === 'licensed' ? 'what’s next, from your contracts to your first sale' : 'what to do each day until you’re licensed')
const signIn = p => (p.sign_in ? [`You sign in at ${PORTAL} with ${p.sign_in}.`] : [])
export const MAILS = {
  // P1300: it also goes by itself, right after somebody signs up (p.auto). Other words for somebody who has a license, and the email they sign in with.
  page: p => ['Your portal is ready', [`${p.auto ? 'Good to have you. This is your portal.' : 'I set up your portal.'} It shows you ${ahead(p)}, and it takes about a minute to look around.`, LINK, 'It’s just for you, so please don’t forward it. If you get stuck, tap I need help and I’ll reach out.', ...signIn(p)]],
  again: () => ['Your new link', ['Here’s a new link to your portal. Everything you did is still there.', LINK]],
  // P1245: one question, each answer its own link. Then two friendly nudges. p.ask = the question, p.n = how many times it went out.
  ask: p => [p.ask.text, [[`Tap the answer that fits. It opens your portal and saves it there.`, 'Just checking in on this one. One tap is all it takes.', 'Last time I’ll ask about this one. Tap the answer that fits, or tell me what’s in the way.'][Math.min(p.n || 0, 2)], ...p.ask.answers.map(a => ({ id: a.id, label: a.label }))]],
  nudge: () => ['Checking in', ['I haven’t seen you in a couple of days. Is something in the way? Tell me and we’ll sort it out.', LINK]],
  // P1246: the day they become an agent. The link signs them in and asks for a password there, so nobody needs Forgot password.
  agent: p => ['You’re in', [p.auto ? `Good to have you at ${p.team}. Your page shows you ${ahead(p)}.` : `You’re an agent at ${p.team} now. Your steps and your files came with you.`, LINK, p.pass ? 'That link signs you in. It works once, for 7 days. After that, use your password.' : 'That link signs you in and asks you to pick a password. It works once, for 7 days.', ...signIn(p)]],
  // P1300: a carrier waits for their signature. All of them in one email, after 2 days and again after 5. p.sign = { list, n }
  sign: p => { const l = p.sign.list, one = l.length === 1, on = c => (c.at ? ` on ${shortDate(c.at)}` : '')
    return [one ? `${l[0].name} is waiting for you to sign` : `${l.length} contracts are waiting for you to sign`, [
      p.sign.n ? `Still waiting for your signature: ${words(l.map(c => `${c.name}${c.at ? ` (since ${shortDate(c.at)})` : ''}`))}.` : one ? `${l[0].name} emailed you${on(l[0])}. Open that email and sign it there.` : `These carriers emailed you: ${words(l.map(c => `${c.name}${on(c)}`))}. Open each email and sign it there.`,
      `You can’t sell for ${one ? l[0].name : 'a carrier'} until it’s signed. Can’t find the email? Check your spam folder, then answer this one and tell me.`, 'When you signed, tap I signed it on your page:', LINK]] },
  // P1300: the insurance email isn't the one they sign in with. Nobody has shown it's theirs yet, so it says nothing about them but their first name.
  confirm: p => ['Is this your insurance email?', ['You typed this email on your page. Tap the link and we know it’s yours:', LINK, `${p.eterna ? 'Then your contracts from Eterna find your page by themselves. ' : ''}You keep signing in the way you do now.`, 'Didn’t type it? Then do nothing. Nothing else comes here.']],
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
  contracts: (p, r) => ['Your contracts are ready to sign', [`Look for ${r?.eterna === false ? 'the emails about them' : 'emails from Eterna and SureLC'}, and check your spam folder. Only you can sign them.`, 'Try to finish within 48 hours so nothing slows you down.']],
  signoff: (p, r) => ['Your sign off is tomorrow', [`${dayTime(p.dates.signoff_session_at)}, your time. Send in your 6 recordings first.`, ...(needOf(r, 'signoff_link') ? [`Join here: ${needOf(r, 'signoff_link')}`] : ['Not sure how to join? Ask me.'])]],
  orient: p => ['Orientation is tomorrow', [`${dayTime(p.dates.orientation_at)}. Be on time and somewhere quiet.`, ORIENT_DAYS]],
  // P1301 (Brayden: "yes to one line in the daily email"): Eterna sent their form back. One line, once for each time Eterna asks, in whatever goes out that
  // day; a day with nothing else due, it goes by itself. It never says what Eterna wrote: that's on their page.
  fix: () => ['Eterna needs something from you', ['They sent your form back. What to change is on top of your page. When it’s done, tap I fixed it there.', LINK]],
}

export const FIX_LINE = 'Also: Eterna needs something from you. It’s on top of your page.'

// How an email is remembered, so each goes once. One about a day goes once per day it is about: a moved or second test gets its own.
const ABOUT = { exam3: testAt, exam1: testAt, exam0: testAt, result: testAt, retake: p => p.dates?.exam_result_at, prints: p => p.dates?.fingerprints_at, orient: p => p.dates?.orientation_at, signoff: p => p.dates?.signoff_session_at }
// P1300: one about contracts is remembered by the day it went out. Every contract that waited that day was in it, so that's how
// often somebody heard about each (told). Twice at most, three days apart; after that it's the leader's (path_turns).
// A contract Eterna gave no date for counts from the day we first read it.
const since = c => c.at || c.on
const signs = sent => Object.entries(sent || {}).filter(([k]) => k.startsWith('sign:')).map(([, at]) => String(at)).sort()
const told = (c, sent) => signs(sent).filter(at => at.slice(0, 10) >= String(since(c) || '').slice(0, 10)).length
export function signDue(p, sent, now = new Date()) {
  const last = signs(sent).at(-1), left = toSign(p, now).map(c => ({ c, n: told(c, sent) })).filter(x => x.n < SIGN_AFTER.length)
  const due = left.filter(x => daysSince(since(x.c), now) >= SIGN_AFTER[x.n] && !(x.n && daysSince(last, now) < SIGN_AFTER[1] - SIGN_AFTER[0]))
  return due.length ? { list: left.map(x => x.c), n: Math.max(...due.map(x => x.n)) } : null
}
const today = now => { const d = toDate(now), two = n => String(n).padStart(2, '0'); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}` }
// The day Eterna asked is in its key, so a second thing they want gets its own line. fixDue = the key, when it still has to go out.
const fixKey = p => { const f = p.packet?.st === 'Needs Agent Correction' && p.packet.asked; return f ? `fix:${String(f).slice(0, 10)}` : null }
export const fixDue = (p, r, sent) => { const k = p.flow && p.fix_new ? fixKey(p) : null; return k && !sent?.[k] && fixOf(p, r) && !fixOf(p, r).said ? k : null }
export const mailKey = (k, p) => (k === 'fix' ? fixKey(p) : k === 'sign' ? `sign:${today(p.now || new Date())}` : k === 'ask' ? `ask:${p.ask.key}:${p.n || 0}` : ABOUT[k]?.(p) ? `${k}:${String(ABOUT[k](p)).slice(0, 10)}` : k)

// Which one is due right now, or null. sent = { mailKey: when } plus anything else sent (one a day of any kind).
// now and hour = the recruit's own clock. "How did today go" can come 3 evenings in a row; after that it's the leader's call.
// own (P1245, a team whose agents update themselves) = { ask, n } or {}: that question goes instead of the emails that ask the same thing.
const TIMED = ['exam0', 'exam1', 'exam3', 'prints', 'orient', 'signoff', 'day1'], ASKS = ['result', 'retake', 'license', 'contracts']
export function dueMail(p, r, { now = new Date(), hour = now.getHours(), sent = {}, own = null } = {}) {
  if (p.out || p.reminders === false || hour < 9 || hour >= 20) return null
  if (Object.values(sent).some(at => daysSince(at, now) === 0)) return null
  // P1300: only for somebody who signed up after this went live (p.flow). An agent gets this one and no other.
  const sign = p.flow && signDue(p, sent, now), fix = fixDue(p, r, sent) ? 'fix' : null // P1301: goes along with whatever is due (recruit-path), by itself when nothing is
  if (p.agent) return sign ? 'sign' : fix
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
  const formIn = r?.eterna === false || isItemDone(p, 'eterna_sign') // P1301: no carrier sends a contract before Eterna's own form is filled in and signed
  if (p.step === 'contracting' && p.done?.eterna && !p.done?.contracts && !inEterna(p) && formIn && !lookingAt(p)) due.push('contracts') // once Eterna shows them, `sign` names the ones that wait
  const pick = l => l.filter(Boolean).find(k => k === 'quiet' || !sent[mailKey(k, p)]) || null
  const timed = pick(due.filter(k => TIMED.includes(k)))
  if (timed || sign) return timed || 'sign'
  if (!own) return pick(due) || fix
  return own.ask ? 'ask' : pick(due.filter(k => !ASKS.includes(k))) || fix
}
