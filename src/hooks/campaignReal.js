// P1166 — the real side of the Overview's Dialer + Text week: my_campaign_weeks (migration 329), the signed-in agent's
// own weeks (texts, replies, hot leads, dials, connects, booked, Dialer minutes), oldest first, the running week last.
// Read at most once a minute; never throws (not applied yet or an error = no weeks, the card shows this week live).
import { supabase } from '../lib/supabase'
import { onAccountReset, scopeUser } from '../lib/accountScope.js'

// P1173: the cache is one user's: another user (or a read that finishes after a switch) never sees it.
const cache = { at: 0, weeks: null, uid: null }
onAccountReset(() => { cache.at = 0; cache.weeks = null; cache.uid = null })
export const cachedCampaignWeeks = () => (cache.uid === scopeUser() ? cache.weeks : null)
export async function readCampaignWeeks(weeks = 8) {
  const uid = scopeUser()
  if (cache.weeks && cache.uid === uid && Date.now() - cache.at < 60_000) return cache.weeks
  const { data, error } = await supabase.rpc('my_campaign_weeks', { p_weeks: weeks })
  const rows = error || !Array.isArray(data) ? [] : data
  if (uid !== scopeUser()) return [] // signed out or switched while it read
  cache.at = Date.now(); cache.weeks = rows; cache.uid = uid
  return rows
}

// P1175 — this week by day (my_campaign_days, migration 336, the agent's time zone), for the chart under 2 finished
// weeks. Same one-user cache and minute; an error (or not applied yet) = no days, the chart draws the week flat at 0.
const dayCache = { at: 0, days: null, uid: null }
onAccountReset(() => { dayCache.at = 0; dayCache.days = null; dayCache.uid = null })
export const cachedCampaignDays = () => (dayCache.uid === scopeUser() ? dayCache.days : null)
export async function readCampaignDays() {
  const uid = scopeUser()
  if (dayCache.days && dayCache.uid === uid && Date.now() - dayCache.at < 60_000) return dayCache.days
  const { data, error } = await supabase.rpc('my_campaign_days')
  const rows = error || !Array.isArray(data) ? [] : data
  if (uid !== scopeUser()) return []
  dayCache.at = Date.now(); dayCache.days = rows; dayCache.uid = uid
  return rows
}
