// P1166 — what the agent pays for, for the Overview (desktop and phone) and its head chips: Fresh leads from their
// products (portal access), the Dialer + Text campaign from my_dialer, and the weekly numbers (my_campaign_weeks,
// migration 329). Sample mode: the sample's products (?products=) and Dialer (?dialer=none), and sample weeks.
import { useEffect, useState } from 'react'
import { readCampaignWeeks, cachedCampaignWeeks } from '../hooks/campaignReal'
import { useDataSource, useDialerSide } from './data'
import { useProducts } from './useProducts'
import { dialerOn, overviewMode, sampleWeeks, weekStats } from './campaignWeek1166.js'

export function useCampaign() {
  const real = useDataSource() === 'real'
  const { has } = useProducts()
  const { data: d } = useDialerSide().useDialer()
  const fresh = has('leads')
  const dialer = dialerOn(d)
  const mode = overviewMode({ fresh, dialer })
  const [weeks, setWeeks] = useState(() => (real ? cachedCampaignWeeks() : sampleWeeks()))
  useEffect(() => {
    if (!real || !dialer) return undefined
    let alive = true
    readCampaignWeeks().then(w => { if (alive) setWeeks(w) })
    return () => { alive = false }
  }, [real, dialer])
  const list = weeks || []
  const now = weekStats(list[list.length - 1] || {}, d?.usage || null)
  return { mode, fresh, dialer, weeks: list, now, loading: real && dialer && !weeks }
}
