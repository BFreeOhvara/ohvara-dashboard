// P1147 (Brayden, Dec 11) — Leads as four tabs, like Admin › Agents: Hot leads · Campaigns · Live transfers · All leads.
// The tab rides in the URL (?tab=hot|campaigns|live|all) and each agent's last pick is kept on this device, so Leads
// opens where they left it. With nothing picked yet: Hot leads when someone is waiting, else All leads.
import { useEffect } from 'react'
import { useOptionalAuth } from '../hooks/authContext.js'

export const LEADS_TABS = [['hot', 'Hot leads'], ['campaigns', 'Campaigns'], ['live', 'Live transfers'], ['all', 'All leads']]
const KEYS = new Set(LEADS_TABS.map(([k]) => k))
export const isLeadsTab = k => KEYS.has(k)

const storeKey = uid => `ohv.leadsTab.${uid || 'sample'}`
export const readLeadsTab = uid => { try { const v = localStorage.getItem(storeKey(uid)); return isLeadsTab(v) ? v : null } catch { return null } }
export const keepLeadsTab = (uid, k) => { try { localStorage.setItem(storeKey(uid), k) } catch { /* private window: remembered for this visit only */ } }

// Which tab shows: the URL's, else the agent's last, else Hot leads if any are open, else All leads. ?react=1 (Billing →
// Start a campaign) lands on Campaigns.
export function pickLeadsTab(params, remembered, hotOpen) {
  const q = params.get('tab')
  if (isLeadsTab(q)) return q
  if (params.get('react') === '1') return 'campaigns'
  if (remembered) return remembered
  return hotOpen > 0 ? 'hot' : 'all'
}

export function useLeadsTab(params, setParams, hotOpen) {
  const auth = useOptionalAuth()
  const uid = auth?.user?.id || auth?.profile?.id || null
  const tab = pickLeadsTab(params, readLeadsTab(uid), hotOpen)
  // A tab named in the URL (a link, ?react=1) counts as picked, so opening a lead (its own URL) and closing it comes
  // back to the same tab.
  const named = isLeadsTab(params.get('tab')) || params.get('react') === '1'
  useEffect(() => { if (named) keepLeadsTab(uid, tab) }, [named, uid, tab])
  const pick = k => {
    keepLeadsTab(uid, k)
    setParams(prev => { const p = new URLSearchParams(prev); p.set('tab', k); return p }, { replace: true })
  }
  return [tab, pick]
}

// The tab badges: hot leads still open, campaigns running or waiting, every live transfer, every lead. 0 shows nothing.
export const badge = n => (n > 0 ? n : null)
export const openHot = (hot = []) => hot.filter(h => (h.status || 'hot') === 'hot' && !h.outcome)
export const liveCampaigns = (lists = []) => lists.filter(l => l.status !== 'cancelled' && l.status !== 'merged')
export const transfers = (leads = []) => leads.filter(l => l.kind === 'live_call')
