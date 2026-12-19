// P1147 (Brayden, Dec 11) — Leads as tabs, like Admin › Agents. P1161 (Brayden, Dec 12): All leads · Dialer · Message
// campaigns · Hot leads. All leads comes first and is the default (its statuses are filters); Dialer is the only
// Dialer (P1178: the sidebar button opens this tab); Message campaigns are the text campaigns on uploaded lists; Hot leads holds the
// replies from texts AND the live transfers (the old Live transfers tab is gone, ?tab=live opens it).
// P1166 (Brayden, Dec 12): the last tab reads "Hot leads & live transfers", and Leads always opens on All leads: the
// tab picked inside Leads is kept only while the agent stays in Leads (opening a lead and closing it comes back to the
// same tab); leaving Leads (Clients, Overview, anything) forgets it. Nothing is kept on the device.
import { useEffect } from 'react'
import { useOptionalAuth } from '../hooks/authContext.js'
import { isLeadsAddress } from './paths.js'
import { onAccountReset } from '../lib/accountScope.js'
import { OLD_FILTER, pickOutreachFilter, readFilter } from './outreachLogic1212.js'

// P1212 (Brayden, Dec 19): the Dialer and Message campaigns tabs are one tab, Outreach, with an All · Calls · Texts filter
// (outreachLogic1212.js). The product names stay ("Dialer", "Text campaign"); only the tab is Outreach.
export const LEADS_TABS = [['all', 'All leads'], ['outreach', 'Outreach'], ['hot', 'Hot leads & live transfers']]
// Old keys still work: Live transfers now live in the Hot leads & live transfers tab; Dialer and Message campaigns open
// Outreach (on Calls / Texts, outreachLogic1212.js OLD_FILTER).
const OLD = { live: 'hot', dialer: 'outreach', campaigns: 'outreach' }
const keyOf = k => OLD[k] || k
const KEYS = new Set(LEADS_TABS.map(([k]) => k))
export const isLeadsTab = k => KEYS.has(k)

// A Leads address on either shell (paths.js; a lead's own page counts as Leads).
export const isLeadsPath = isLeadsAddress

// The tab picked inside Leads, for this visit to Leads only (in memory, one per signed-in agent).
let kept = null
export const readLeadsTab = uid => (kept && kept.uid === (uid || 'sample') && isLeadsTab(kept.tab) ? kept.tab : null)
export const keepLeadsTab = (uid, k) => { kept = { uid: uid || 'sample', tab: k } }
export const forgetLeadsTab = () => { kept = null }
onAccountReset(forgetLeadsTab) // P1173
// Called as Leads unmounts: by then the router has moved, so the address says whether the agent left Leads.
export const leaveLeads = pathname => { if (!isLeadsPath(pathname)) forgetLeadsTab() }

// Which tab shows: the URL's, else the tab picked earlier in this visit to Leads, else All leads. ?react=1 (Billing →
// Start a campaign) lands on Outreach (Texts).
export function pickLeadsTab(params, remembered) {
  const q = keyOf(params.get('tab'))
  if (isLeadsTab(q)) return q
  if (params.get('react') === '1') return 'outreach'
  if (isLeadsTab(keyOf(remembered))) return keyOf(remembered)
  return 'all'
}

const useUid = () => {
  const auth = useOptionalAuth()
  return auth?.user?.id || auth?.profile?.id || null
}

// P1178/P1212: is Outreach on screen? The frames leave their usage banner off there (Outreach shows its own, once, at
// the top of every filter). showsDialer = Outreach on Calls: the rail's Dialer button lights only then.
export const showsOutreach = (pathname, search, uid) =>
  isLeadsPath(pathname) && pickLeadsTab(new URLSearchParams(search), readLeadsTab(uid)) === 'outreach'
export const showsDialer = (pathname, search, uid) =>
  showsOutreach(pathname, search, uid) && pickOutreachFilter(new URLSearchParams(search), readFilter(uid)) === 'calls'
export function useShowsDialer({ pathname, search }) {
  return showsDialer(pathname, search, useUid())
}
export function useShowsOutreach({ pathname, search }) {
  return showsOutreach(pathname, search, useUid())
}

export function useLeadsTab(params, setParams) {
  const uid = useUid()
  const tab = pickLeadsTab(params, readLeadsTab(uid))
  // A tab named in the URL (a link, ?react=1) counts as picked, so opening a lead (its own URL) and closing it comes
  // back to the same tab.
  const named = isLeadsTab(keyOf(params.get('tab'))) || params.get('react') === '1'
  useEffect(() => { if (named) keepLeadsTab(uid, tab) }, [named, uid, tab])
  // P1212: an old link (?tab=dialer, ?tab=campaigns: bell, emails, the phone app, help) is rewritten in place to
  // ?tab=outreach&show=calls|texts, so the address always names what's on screen.
  const old = OLD_FILTER[params.get('tab')]
  useEffect(() => {
    if (!old) return
    setParams(prev => { const p = new URLSearchParams(prev); p.set('tab', 'outreach'); if (!p.get('show')) p.set('show', old); return p }, { replace: true })
  }, [old, setParams])
  useEffect(() => () => leaveLeads(typeof window === 'undefined' ? '' : window.location.pathname), [])
  const pick = k => {
    keepLeadsTab(uid, k)
    setParams(prev => { const p = new URLSearchParams(prev); p.set('tab', k); return p }, { replace: true })
  }
  return [tab, pick]
}

// The tab badges: every lead, campaigns running or waiting, and Hot leads = replies still open + live transfers waiting
// for a result. 0 shows nothing.
export const badge = n => (n > 0 ? n : null)
export const openHot = (hot = []) => hot.filter(h => (h.status || 'hot') === 'hot' && !h.outcome)
export const liveCampaigns = (lists = []) => lists.filter(l => l.status !== 'cancelled' && l.status !== 'merged')
export const transfers = (leads = []) => leads.filter(l => l.kind === 'live_call')
// P1161: Hot leads' badge: open replies plus the live transfers still waiting for a result (liveCalls, agentView).
export const hotCount = (hot = [], waiting = []) => openHot(hot).length + waiting.length
