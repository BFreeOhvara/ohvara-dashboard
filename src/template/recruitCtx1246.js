// P1246 — what every piece of the recruit portal reads: who it is, today's plan, and how to save.
import { createContext, useContext } from 'react'
import { dayDate } from '../lib/tracker1223.js'
import { board, firstName, forState, pathView } from '../lib/path1234.js'
import { formsToAsk, myForms } from '../lib/forms1239.js'
import { streakOf, todayOf } from '../lib/plan1246.js'
import { US_STATES } from '../lib/usStates.js'
import { MUST, filled as has, infoScreens } from '../lib/way1300.js'
import { contractsOf } from '../lib/contracts1300.js'

export const Ctx = createContext(null)
export const useRecruit = () => useContext(Ctx)
export const TABS = [['today', 'Today'], ['steps', 'My steps'], ['info', 'My info'], ['team', 'My team']]
export const COURSE_LINK = 'https://www.xcelsolutions.com/customer/account/login/' // until a leader sets their own in the Tracker's settings
export const filledBy = who => (who ? `${firstName(who)} filled this in` : '')
// P1300: who has their steps right now (their leader, or the team's owner once that one is gone), and how to call them.
export const whoHas = me => me.turn_who || firstName(me.leader) || 'Your leader'
export const telOf = p => `tel:${String(p).replace(/[^\d+]/g, '')}`
// "I'm stuck", from any check-in: it goes out the moment they tap it, with what it's about.
export const stuckOn = (t, n) => (t.kind === 'course' ? `Chapter ${n || t.chapter?.n || 1} of the course` : t.kind === 'practice' ? 'The practice exams' : t.next?.label || 'Something’s in the way')
// "Your carriers": what waits for their signature is today's one thing already, so it isn't there twice.
export const upAlready = c => (c.t.kind === 'sign' && !c.own?.ask ? 'sign' : null)
export const showCarriers = c => contractsOf(c.me, { rules: c.rules }).some(x => x.tone !== upAlready(c))

// P1300: what they told us when they signed up is filled in already: their state, and for somebody licensed the email they sign in with (they can
// change it). known = those, saved with the next thing that needs them.
export function knownOf({ info = {}, st, sign_in, path, covered = [] }) {
  const state = !info.state && !covered.includes('state') && US_STATES.find(s => s.code === st)?.name, email = !info.email && !covered.includes('email') && path === 'licensed' && sign_in
  return { ...(state ? { state } : null), ...(email ? { email } : null) }
}
// What both the preview and the real portal hand to every piece, worked out from one person's row.
export function portalOf({ me: raw, rules, group = [], news = [], own = null }, by = null) {
  const known = knownOf({ ...raw, info: raw.info || {} })
  const me = forState({ covered: [], ...raw, info: { ...raw.info, ...known }, files: raw.files || [], dates: raw.dates || {}, done: raw.done || {} }), v = pathView(me, rules), t = todayOf(me, rules)
  return { me, by, rules, known, course: rules?.path?.course_link || COURSE_LINK, t, run: streakOf(me, new Date(), t.kind === 'practice'), where: v.step ? `Step ${v.step.n} of ${v.step.of} · ${v.step.label}` : 'Every step done', board: board([...group, me], me.id), news, own }
}
const COUNT = ['', 'One step', 'Two steps', 'Three steps', 'Four steps', 'Five steps', 'Six steps', 'Seven steps']
// "Your seven steps", or four for somebody who came with a license.
export const stepsTitle = t => `Your ${(COUNT[t.view.stages.length] || `${t.view.stages.length} steps`).toLowerCase()}`
// Under their name.
export const whoWord = me => (me.path === 'licensed' || me.way ? 'On the way to your first sale' : 'Getting licensed')

// My info: a few questions at a time
export const GROUPS = [
  { key: 'name', label: 'Your name', ask: 'What’s your name?', sub: 'As it’s on your ID', f: [['first', 'First name', 'given-name'], ['last', 'Last name', 'family-name']] },
  { key: 'live', label: 'Where you live', ask: 'Where do you live?', sub: 'Your state decides your test and your license', f: [['street', 'Street address', 'street-address'], ['city', 'City', 'address-level2'], ['state', 'State'], ['zip', 'ZIP code', 'postal-code']] },
  { key: 'reach', label: 'How to reach you', ask: 'How do we reach you?', sub: 'Use a new email just for insurance', f: [['phone', 'Cell phone', 'tel'], ['email', 'Insurance email', 'email']] },
  { key: 'work', label: 'Your license', ask: 'About your license', sub: 'Leave these blank until you have them', f: [['npn', 'NPN'], ['past', 'Past carriers'], ['start', 'When you can start']], later: true },
  { key: 'before', label: 'Your last agency', ask: 'Were you with another agency?', licensed: true },
  { key: 'share', label: 'Who can see this', ask: 'Who can see this?' },
  { key: 'forms', label: 'Forms we send for you', ask: 'Let us send your forms', forms: true }, // P1239
  { key: 'files', label: 'Your files', ask: 'Your files', sub: 'Certificates and receipts, in one place' },
  { key: 'remind', label: 'Reminders', ask: 'Reminders' },
]
// Their last agency is only asked of someone who already has a license, and then it replaces the "Past carriers" line.
const LICENSED = GROUPS.map(g => (g.key === 'work' ? { ...g, sub: 'The number is on your license', f: g.f.filter(([k]) => k !== 'past') } : g.key === 'reach' ? { ...g, sub: 'The email your carriers write to' } : g.key === 'live' ? { ...g, sub: 'It goes on your contracts' } : g)), LEARNING = GROUPS.filter(g => !g.licensed)
export const groupsOf = me => (me.path === 'licensed' ? LICENSED : LEARNING).filter(g => !g.forms || me.forms?.on)
export const groupWord = (g, me) => {
  if (g.key === 'before') return !me.before ? 'Not answered yet' : me.before.covered ? 'Answered, not shared yet' : me.before.had ? me.before.agency : 'No other agency'
  if (g.key === 'share') return me.agreed_at ? `Shared ${dayDate(me.agreed_at)}` : 'Not shared yet'
  if (g.key === 'forms') { const l = myForms(me), n = k => l.filter(x => k.includes(x.state)).length; return n(['ask']) ? (n(['ask']) === l.length ? 'Not answered yet' : `${n(['ask'])} to answer`) : [n(['yes', 'going']) && `${n(['yes', 'going'])} to go`, n(['sent', 'done']) && `${n(['sent', 'done'])} sent`, n(['no']) && `${n(['no'])} you’ll send yourself`].filter(Boolean).join(', ') }
  if (g.key === 'files') return me.files.length ? `${me.files.length} ${me.files.length === 1 ? 'file' : 'files'}` : 'Nothing added yet'
  if (g.key === 'remind') return me.reminders === false ? 'Off' : 'On'
  if (g.later) return has(me, 'npn') ? `NPN ${me.info?.npn || me.npn}` : 'When you have it' // nothing in here has to be filled in, so nothing is "to go"
  const have = g.f.filter(([k]) => has(me, k)).length
  return have === g.f.length ? (me.covered || []).some(k => g.f.some(([x]) => x === k)) ? 'Filled in, not shared yet' : g.f.slice(0, 2).map(([k]) => me.info[k]).join(g.key === 'name' ? ' ' : ', ') : have ? `${g.f.length - have} to go` : 'Not filled in yet'
}
// P1300: the first time through, "Next" goes to the next screen that's still open, and every screen says which one it is ("2 of 3"). After that it's the
// next one down the list. Nothing after the last one: then it's "Done".
const FIRST = [...Object.keys(MUST), 'share']
export const firstScreen = me => infoScreens(me)[0] || 'name'
export function nextGroup(g, me) {
  const all = groupsOf(me), open = infoScreens(me), at = FIRST.indexOf(g?.key)
  if (!g || (g.key === 'before' && !me.before)) return null
  if (!me.agreed_at && (at >= 0 || g.key === 'before')) return all.find(x => x.key === FIRST.slice(at + 1).find(k => open.includes(k))) || null
  if (g.key === 'share') return all.find(x => x.key === 'forms' && formsToAsk(me).length) || null
  return g.f || g.key === 'before' ? all[all.indexOf(g) + 1] || null : null
}
const run = new Map() // whose first time through this is, and which screens were open when it started
export function screenNo(g, me) {
  const was = run.get(me.id) || []
  if (!me.agreed_at) run.set(me.id, FIRST.filter(k => was.includes(k) || infoScreens(me).includes(k)))
  const l = run.get(me.id) || [], n = l.indexOf(g.key)
  return n < 0 || l.length < 2 ? '' : `${n + 1} of ${l.length}`
}
export const groupDone = (g, me) => (g.f ? g.f.every(([k]) => has(me, k)) : g.key === 'before' ? !!me.before : g.key === 'share' ? !!me.agreed_at : g.key === 'forms' ? !formsToAsk(me).length : g.key === 'files' ? me.files.length > 0 : true)
