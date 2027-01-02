// P1293 — the new version's map: which page an address opens, which tab is lit, and how today's addresses land on it. Pure (node --test).
// Every address the portal has today still works, so links in emails, alerts, Help and Athena keep opening the right thing.
import { teamTabFor } from '../../lib/team1120.js'

export const TABS = [
  { key: 'overview', to: '/', label: 'Overview' },
  { key: 'leads', to: '/leads', label: 'Leads' },
  { key: 'clients', to: '/clients', label: 'Clients' },
  { key: 'calendar', to: '/calendar', label: 'Calendar' },
  { key: 'pay', to: '/pay', label: 'Pay' },
  { key: 'outreach', to: '/outreach', label: 'Outreach' },
  { key: 'team', to: '/team', label: 'Team' },
  { key: 'activity', to: '/activity', label: 'Activity' },
  { key: 'settings', to: '/settings', label: 'Settings' },
]
// P1299 — the pages in the left menu (Side.jsx), and which one is lit. What moved under another page lights that page's line; Messages is on top and
// Billing is in their own menu, so nothing is lit there. nameOf: what the bar on top calls the page.
const UNDER = { client: 'clients', submit: 'clients', calls: 'outreach', carriers: 'pay', messages: null, billing: null }
const NAMES = { messages: 'Messages', billing: 'Billing', carriers: 'Carriers', calls: 'Calls' }
export const nameOf = path => { const p = pageOf(path); return NAMES[p] || TABS.find(t => t.key === lineOf(path))?.label || 'Ohvara' }
export const LIVE = '/leads?live=1', TRAINING = '/calendar?show=training', CARRIERS = '/pay?view=carriers', CALLS_LOG = '/calls'
export const lineOf = path => { const p = pageOf(path); return p in UNDER ? UNDER[p] : p }
export const pageOf = path => {
  const p = path.length > 1 ? path.replace(/\/$/, '') : path
  if (p === '/') return 'overview'
  if (p.startsWith('/leads')) return 'leads'
  if (/^\/clients\/./.test(p)) return 'client'
  return p.slice(1).split('/')[0]
}

// Leads: everybody in columns, who's hot, or one list with where they stand. Today's Outreach addresses go to Outreach (outreachFrom).
export const LEAD_TABS = [{ key: 'all', label: 'Everyone' }, { key: 'hot', label: 'Hot' }, { key: 'list', label: 'As a list' }]
export const STANDS = [['all', 'Everybody'], ['booked', 'Booked'], ['follow', 'Follow up'], ['no_show', 'No show'], ['sold', 'Sold'], ['not_interested', 'Not interested']]
export function leadsPlace(search) {
  const q = new URLSearchParams(search), t = q.get('tab'), stand = STANDS.some(([k]) => k === t) && t !== 'all' ? t : 'all'
  return { tab: t === 'hot' ? 'hot' : t === 'list' || stand !== 'all' || q.get('view') === 'list' ? 'list' : 'all', stand, add: q.get('add') === '1' || q.get('react') === '1', type: q.get('type'), live: q.get('live') === '1', spend: q.get('spend') === '1', go: q.get('open') === 'go', find: q.get('q') || '' }
}
// Outreach: calls and texts beside each other. call = they came for the calls. list = one of their lists, opened.
export const CALL = '/outreach?show=calls', LISTS = '/outreach'
export function outreachPlace(search) {
  const q = new URLSearchParams(search)
  return { call: q.get('show') === 'calls', list: q.get('list'), add: q.get('add') === '1' || q.get('react') === '1' }
}
// An address of today's that's on Outreach now: /leads?tab=outreach&show=calls, ?tab=dialer, ?tab=campaigns, /leads?list=…, /dialer. null = it isn't one.
export function outreachFrom(search) {
  const q = new URLSearchParams(search), t = q.get('tab'), list = q.get('list')
  if (!['outreach', 'dialer', 'campaigns'].includes(t) && !list) return null
  const show = t === 'dialer' || q.get('call') === '1' ? 'calls' : q.get('show')
  for (const k of ['tab', 'show', 'call', 'list', 'view']) q.delete(k)
  if (show === 'calls') q.set('show', 'calls'); if (list) q.set('list', list)
  return `/outreach${String(q) ? `?${q}` : ''}`
}
export const TEAM_TABS = [{ key: 'agents', label: 'Agents' }, { key: 'recruit', label: 'Recruiting' }, { key: 'board', label: 'Leaderboard' }]
// Team's links from today (?tab=recruiting, =leaderboard, =invite, =live, =billing …) keep their meaning. page = a page of its own under Team,
// open = the pop-up it opens.
export function teamPlace(search) {
  const q = new URLSearchParams(search), { tab, open = null } = teamTabFor(q.get('tab'))
  return { tab: TEAM_TABS.some(t => t.key === tab) ? tab : 'agents', page: ['retention', 'pays'].includes(tab) ? tab : null, open, app: q.get('who') }
}
