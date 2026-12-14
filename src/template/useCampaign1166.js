// P1166 — what the agent pays for, for the Overview (desktop and phone) and its head chips: Fresh leads from their
// products (portal access), the Dialer + Text campaign from my_dialer, and the weekly numbers (my_campaign_weeks,
// migration 329). Sample mode: the sample's products (?products=) and Dialer (?dialer=none), and sample weeks.
import { useEffect, useState } from 'react'
import { readCampaignWeeks, cachedCampaignWeeks, readCampaignDays, cachedCampaignDays } from '../hooks/campaignReal'
import { useDataSource, useDialerSide, useSampleBilling } from './data'
import { useProducts } from './useProducts'
import { dialerOn, overviewMode, sampleWeeks, sampleDays, sampleFirstWeeks, weekStats } from './campaignWeek1166.js'

// P1175: the sample previews a campaign in its first week with ?agent=first (days so far) or ?agent=empty (all 0).
const sampleAge = () => (typeof window !== 'undefined' ? new URLSearchParams(window.location.search).get('agent') : null)
const firstWeek = () => ['first', 'empty'].includes(sampleAge())

export function useCampaign() {
  const real = useDataSource() === 'real'
  const { has } = useProducts()
  const { isLoading: billingLoading } = useSampleBilling()
  const { data: d, loading: dialerLoading } = useDialerSide().useDialer()
  const fresh = has('leads')
  const dialer = dialerOn(d)
  // P1173: until both answers are in, the mode is 'loading' (a plain card the hero's size), never 'none': that drew the
  // "Welcome, … Let's get your first leads talking" Get started card for a beat on every visit back to Overview.
  const pending = real && ((dialerLoading && !d) || !!billingLoading)
  const mode = pending ? 'loading' : overviewMode({ fresh, dialer })
  const [weeks, setWeeks] = useState(() => (real ? cachedCampaignWeeks() : firstWeek() ? sampleFirstWeeks(new Date(), sampleAge() === 'empty') : sampleWeeks()))
  // P1175: this week by day, for the chart under 2 finished weeks (the sample has 8 weeks, so it charts by week)
  const [days, setDays] = useState(() => (real ? cachedCampaignDays() : sampleDays(new Date(), sampleAge() === 'empty')))
  useEffect(() => {
    if (!real || !dialer) return undefined
    let alive = true
    readCampaignWeeks().then(w => { if (alive) setWeeks(w) })
    readCampaignDays().then(x => { if (alive) setDays(x) })
    return () => { alive = false }
  }, [real, dialer])
  const list = weeks || []
  const now = weekStats(list[list.length - 1] || {}, d?.usage || null)
  return { mode, fresh, dialer, weeks: list, days: days || [], now, loading: real && dialer && !weeks }
}
