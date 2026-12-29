// P1246 — what every piece of the recruit portal reads: who it is, today's plan, and how to save.
import { createContext, useContext } from 'react'
import { dayDate } from '../lib/tracker1223.js'
import { board, firstName, forState, pathView } from '../lib/path1234.js'
import { formsToAsk, myForms } from '../lib/forms1239.js'
import { todayOf } from '../lib/plan1246.js'

export const Ctx = createContext(null)
export const useRecruit = () => useContext(Ctx)
export const TABS = [['today', 'Today'], ['steps', 'My steps'], ['info', 'My info'], ['team', 'My team']]
export const COURSE_LINK = 'https://www.xcelsolutions.com/customer/account/login/' // until a leader sets their own in the Tracker's settings
export const filledBy = who => (who ? `${firstName(who)} filled this in` : '')

// What both the preview and the real portal hand to every piece, worked out from one person's row.
export function portalOf({ me: raw, rules, group = [], news = [], own = null }, by = null) {
  const me = forState({ covered: [], ...raw, info: raw.info || {}, files: raw.files || [], dates: raw.dates || {}, done: raw.done || {} }), v = pathView(me, rules)
  return { me, by, rules, course: rules?.path?.course_link || COURSE_LINK, t: todayOf(me, rules), where: v.step ? `Step ${v.step.n} of ${v.step.of} · ${v.step.label}` : 'All 7 steps', board: board([...group, me], me.id), news, own }
}
// Filled in: they can see it, or it's covered until its owner shares it.
const has = (me, k) => !!me.info[k] || (me.covered || []).includes(k)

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
const LICENSED = GROUPS.map(g => (g.key === 'work' ? { ...g, f: g.f.filter(([k]) => k !== 'past') } : g)), LEARNING = GROUPS.filter(g => !g.licensed)
export const groupsOf = me => (me.path === 'licensed' ? LICENSED : LEARNING).filter(g => !g.forms || me.forms?.on)
export const groupWord = (g, me) => {
  if (g.key === 'before') return !me.before ? 'Not answered yet' : me.before.covered ? 'Answered, not shared yet' : me.before.had ? me.before.agency : 'No other agency'
  if (g.key === 'share') return me.agreed_at ? `Shared ${dayDate(me.agreed_at)}` : 'Not shared yet'
  if (g.key === 'forms') { const l = myForms(me), n = k => l.filter(x => k.includes(x.state)).length; return n(['ask']) ? (n(['ask']) === l.length ? 'Not answered yet' : `${n(['ask'])} to answer`) : [n(['yes', 'going']) && `${n(['yes', 'going'])} to go`, n(['sent', 'done']) && `${n(['sent', 'done'])} sent`, n(['no']) && `${n(['no'])} you’ll send yourself`].filter(Boolean).join(', ') }
  if (g.key === 'files') return me.files.length ? `${me.files.length} ${me.files.length === 1 ? 'file' : 'files'}` : 'Nothing added yet'
  if (g.key === 'remind') return me.reminders === false ? 'Off' : 'On'
  const have = g.f.filter(([k]) => has(me, k)).length
  return have === g.f.length ? (me.covered || []).some(k => g.f.some(([x]) => x === k)) ? 'Filled in, not shared yet' : g.f.slice(0, 2).map(([k]) => me.info[k]).join(g.key === 'name' ? ' ' : ', ') : g.later && !have ? 'When you have it' : have ? `${g.f.length - have} to go` : 'Not filled in yet'
}
export const groupDone = (g, me) => (g.f ? g.f.every(([k]) => has(me, k)) : g.key === 'before' ? !!me.before : g.key === 'share' ? !!me.agreed_at : g.key === 'forms' ? !formsToAsk(me).length : g.key === 'files' ? me.files.length > 0 : true)
