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
