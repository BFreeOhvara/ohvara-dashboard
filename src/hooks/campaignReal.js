// P1166 — the real side of the Overview's Dialer + Text week: my_campaign_weeks (migration 329), the signed-in agent's
// own weeks (texts, replies, hot leads, dials, connects, booked, Dialer minutes), oldest first, the running week last.
// Read at most once a minute; never throws (not applied yet or an error = no weeks, the card shows this week live).
import { supabase } from '../lib/supabase'

const cache = { at: 0, weeks: null }
export const cachedCampaignWeeks = () => cache.weeks
export async function readCampaignWeeks(weeks = 8) {
  if (cache.weeks && Date.now() - cache.at < 60_000) return cache.weeks
  const { data, error } = await supabase.rpc('my_campaign_weeks', { p_weeks: weeks })
  const rows = error || !Array.isArray(data) ? [] : data
  cache.at = Date.now(); cache.weeks = rows
  return rows
}
