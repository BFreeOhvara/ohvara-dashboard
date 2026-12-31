// P1293 — the new version's map: which page an address opens, which tab is lit, and how today's addresses land on it. Pure (node --test).
// Every address the portal has today still works, so links in emails, alerts, Help and Athena keep opening the right thing.
import { teamTabFor } from '../../lib/team1120.js'

export const TABS = [
  { key: 'overview', to: '/', label: 'Overview' },
  { key: 'leads', to: '/leads', label: 'Leads' },
  { key: 'clients', to: '/clients', label: 'Clients' },
  { key: 'calendar', to: '/calendar', label: 'Calendar' },
  { key: 'pay', to: '/pay', label: 'Pay' },
  { key: 'team', to: '/team', label: 'Team', leader: true },
]
export const pageOf = path => {
  const p = path.length > 1 ? path.replace(/\/$/, '') : path
  if (p === '/') return 'overview'
  if (p.startsWith('/leads')) return 'leads'
  if (/^\/clients\/./.test(p)) return 'client'
  return p.slice(1).split('/')[0]
}
export const tabOf = (path, leader) => { const p = pageOf(path) === 'client' ? 'clients' : pageOf(path); return TABS.some(t => t.key === p && (!t.leader || leader)) ? p : p === 'submit' ? 'clients' : null }

// Leads: one row of tabs, and today's Outreach addresses. call = the calling panel is what they came for. list = one of their lists.
export const LEAD_TABS = [
  { key: 'all', label: 'All' }, { key: 'hot', label: 'Hot' }, { key: 'booked', label: 'Booked' }, { key: 'follow', label: 'Follow up' },
  { key: 'no_show', label: 'No show' }, { key: 'sold', label: 'Sold' }, { key: 'not_interested', label: 'Not interested' },
]
export function leadsPlace(search) {
  const q = new URLSearchParams(search), t = q.get('tab'), show = q.get('show')
  const out = t === 'outreach'
  return { tab: LEAD_TABS.some(x => x.key === t) ? t : 'all', call: q.get('call') === '1' || (out && show === 'calls'), lists: out && show !== 'calls', list: q.get('list'), add: q.get('add') === '1' || q.get('react') === '1', type: q.get('type'), board: q.get('view') === 'board', find: q.get('q') || '' }
}
export const CALL = '/leads?tab=outreach&show=calls'          // today's Dialer address, so nothing that points at it changes
export const LISTS = '/leads?tab=outreach&show=all'
export const TEAM_TABS = [{ key: 'agents', label: 'Agents' }, { key: 'recruit', label: 'Recruiting' }, { key: 'board', label: 'Leaderboard' }]
// Team's links from today (?tab=recruiting, =leaderboard, =invite, =live, =billing …) keep their meaning. page = a page of its own under Team,
// open = the pop-up it opens.
export function teamPlace(search) {
  const q = new URLSearchParams(search), { tab, open = null } = teamTabFor(q.get('tab'))
  return { tab: TEAM_TABS.some(t => t.key === tab) ? tab : 'agents', page: ['retention', 'pays'].includes(tab) ? tab : null, open, app: q.get('who') }
}
