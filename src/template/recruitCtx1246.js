// P1246 — what every piece of the recruit portal reads: who it is, today's plan, and how to save.
import { createContext, useContext } from 'react'
import { dayDate } from '../lib/tracker1223.js'
import { firstName } from '../lib/path1234.js'

export const Ctx = createContext(null)
export const useRecruit = () => useContext(Ctx)
export const TABS = [['today', 'Today'], ['steps', 'My steps'], ['info', 'My info'], ['team', 'My team']]
export const filledBy = who => (who ? `${firstName(who)} filled this in` : '')

// My info: a few questions at a time
export const GROUPS = [
  { key: 'name', label: 'Your name', ask: 'What’s your name?', sub: 'As it’s on your ID', f: [['first', 'First name', 'given-name'], ['last', 'Last name', 'family-name']] },
  { key: 'live', label: 'Where you live', ask: 'Where do you live?', sub: 'Your state decides your test and your license', f: [['street', 'Street address', 'street-address'], ['city', 'City', 'address-level2'], ['state', 'State'], ['zip', 'ZIP code', 'postal-code']] },
  { key: 'reach', label: 'How to reach you', ask: 'How do we reach you?', sub: 'Use a new email just for insurance', f: [['phone', 'Cell phone', 'tel'], ['email', 'Insurance email', 'email']] },
  { key: 'work', label: 'Your license', ask: 'About your license', sub: 'Leave these blank until you have them', f: [['npn', 'NPN'], ['past', 'Past carriers'], ['start', 'When you can start']], later: true },
  { key: 'share', label: 'Who can see this', ask: 'Who can see this?' },
  { key: 'files', label: 'Your files', ask: 'Your files', sub: 'Certificates and receipts, in one place' },
  { key: 'remind', label: 'Reminders', ask: 'Reminders' },
]
export const groupWord = (g, me) => {
  if (g.key === 'share') return me.agreed_at ? `Shared ${dayDate(me.agreed_at)}` : 'Not shared yet'
  if (g.key === 'files') return me.files.length ? `${me.files.length} ${me.files.length === 1 ? 'file' : 'files'}` : 'Nothing added yet'
  if (g.key === 'remind') return me.reminders === false ? 'Off' : 'On'
  const have = g.f.filter(([k]) => me.info[k]).length
  return have === g.f.length ? g.f.slice(0, 2).map(([k]) => me.info[k]).join(g.key === 'name' ? ' ' : ', ') : g.later && !have ? 'When you have it' : have ? `${g.f.length - have} to go` : 'Not filled in yet'
}
export const groupDone = (g, me) => (g.f ? g.f.every(([k]) => me.info[k]) : g.key === 'share' ? !!me.agreed_at : g.key === 'files' ? me.files.length > 0 : true)
