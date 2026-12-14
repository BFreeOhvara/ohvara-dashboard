// P1166 (Brayden, Dec 12) — the agent's Overview follows what they pay for. The pure part (no React, so node --test reads it):
//   fresh  Fresh leads on (portal access `leads`)       → the Delivered this week card and its chips, as before
//   dialer the Dialer + Text campaign on, no Fresh leads → a This week card: texts sent, replies / hot leads, calls made,
//                                                         connect rate, appointments booked, Dialer hours used of 25
//   both   both on                                       → one card with a Fresh leads / Dialer + Text switch
//   none   neither                                       → a short getting-started card, never an empty zero chart
// Never $0 lead spend for someone without Fresh leads. The weeks come from my_campaign_weeks (migration 329).

// The weekly plan counts as on while active, and through the paid week once cancelled.
export const dialerOn = d => ['active', 'canceling', 'past_due'].includes(d?.subscription?.status)

export function overviewMode({ fresh, dialer }) {
  if (fresh && dialer) return 'both'
  if (fresh) return 'fresh'
  if (dialer) return 'dialer'
  return 'none'
}

const n = v => Math.max(0, Number(v) || 0)
// Hours from minutes: one decimal under 10 ("3.5"), whole numbers above ("12").
export const hoursOf = min => { const h = n(min) / 60; return h >= 10 || Number.isInteger(h) ? String(Math.round(h)) : h.toFixed(1) }
// Connected ÷ dialed as a whole percent; null with no dials (shown as "–", never 0%).
export const connectRate = (connects, dials) => (n(dials) ? Math.round((n(connects) / n(dials)) * 100) : null)

// One week's row from my_campaign_weeks, in the card's words. `usage` (my_dialer) is the live count for the running
// week's hours and the allowance (1,500 minutes = 25 h).
export function weekStats(row = {}, usage = null) {
  const minutes = usage ? n(usage.minutes) : n(row.minutes)
  const included = usage?.included ? n(usage.included) : 1500
  return {
    texts: n(row.texts), replies: n(row.replies), hot: n(row.hot), dials: n(row.dials), connects: n(row.connects),
    rate: connectRate(row.connects, row.dials), booked: n(row.booked),
    hours: hoursOf(minutes), included: hoursOf(included), left: hoursOf(Math.max(0, included - minutes)),
  }
}

// 'YYYY-MM-DD' (a Monday) → 'Dec 7'
const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
export const weekLabel = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || '')); return m ? `${MON[Number(m[2]) - 1]} ${Number(m[3])}` : String(iso || '') }

// The chart's series (one line each, by week) and its rows. Finished weeks and the running one, oldest first.
export const CAMPAIGN_SERIES = [
  { key: 'texts', label: 'Texts sent', color: 'var(--ox-1)' },
  { key: 'dials', label: 'Calls made', color: 'var(--ox-2)' },
  { key: 'hot', label: 'Hot leads', color: 'var(--ox-3)' },
  { key: 'booked', label: 'Booked', color: 'var(--ox-4)' },
]
export const chartRows = (weeks = []) => weeks.map(w => ({
  name: weekLabel(w.week), full: `Week of ${weekLabel(w.week)}`,
  texts: n(w.texts), dials: n(w.dials), hot: n(w.hot), booked: n(w.booked),
}))
// Something worth a chart: any week with any activity.
const active = w => n(w.texts) + n(w.dials) + n(w.hot) + n(w.booked) + n(w.replies) > 0
export const hasActivity = (weeks = []) => weeks.some(active)

// P1175 (Brayden, Dec 14): the chart always shows. Finished weeks of data = the finished weeks (the running one doesn't
// count) from the first with any activity. Under 2: this week by day; 2 or more: by week, as P1166.
export function finishedWeeks(weeks = []) {
  const done = weeks.slice(0, -1)
  const first = done.findIndex(active)
  return first < 0 ? 0 : done.length - first
}
export const chartMode = (weeks = []) => (finishedWeeks(weeks) >= 2 ? 'weeks' : 'days')
// This week Mon-Sun from my_campaign_days (migration 336, the agent's time zone): the days so far with their real
// numbers, the days ahead at 0 (the line drops and runs flat to Sunday). No rows (a new account, or not read): all 0.
export const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
export const dayRows = (days = []) => DOW.map((name, i) => {
  const d = days[i] || {}
  const z = d.ahead ? 0 : 1
  return { name, full: d.day ? `${name}, ${weekLabel(d.day)}` : name,
    texts: z * n(d.texts), dials: z * n(d.dials), hot: z * n(d.hot), booked: z * n(d.booked) }
})

// The sample's weeks (template and test accounts): eight Mondays back from `today`, the running week last.
export function sampleWeeks(today = new Date(), count = 8) {
  const d = new Date(today.getFullYear(), today.getMonth(), today.getDate())
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7))
  const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  const BASE = [[310, 22, 6, 118, 21, 3, 1080], [420, 31, 9, 160, 30, 4, 1320], [380, 27, 7, 141, 25, 3, 1190], [455, 35, 11, 172, 33, 5, 1410],
    [400, 29, 8, 150, 27, 4, 1260], [470, 38, 12, 181, 36, 6, 1460], [430, 33, 10, 166, 31, 5, 1350], [212, 16, 5, 74, 14, 2, 645]]
  return BASE.slice(-count).map((r, i, all) => {
    const w = new Date(d); w.setDate(d.getDate() - 7 * (all.length - 1 - i))
    return { week: iso(w), texts: r[0], replies: r[1], hot: r[2], dials: r[3], connects: r[4], booked: r[5], minutes: r[6] }
  })
}

// P1175 — the sample's running week by day (template preview of a new campaign, ?agent=first / ?agent=empty): real-looking
// days up to `today`, the days ahead at 0. `zero` = a brand-new account (every day 0).
export function sampleDays(today = new Date(), zero = false) {
  const idx = (today.getDay() + 6) % 7
  const mon = new Date(today.getFullYear(), today.getMonth(), today.getDate() - idx)
  const iso = x => `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`
  const BASE = [[64, 5, 2, 24, 4, 1], [71, 6, 2, 28, 5, 0], [58, 4, 1, 22, 4, 1], [80, 7, 3, 31, 6, 1], [66, 5, 2, 25, 5, 0], [22, 2, 1, 0, 0, 0], [12, 1, 0, 0, 0, 0]]
  return DOW.map((_, i) => {
    const d = new Date(mon); d.setDate(mon.getDate() + i)
    const r = zero || i > idx ? [0, 0, 0, 0, 0, 0] : BASE[i]
    return { day: iso(d), ahead: i > idx, texts: r[0], replies: r[1], hot: r[2], dials: r[3], connects: r[4], booked: r[5] }
  })
}
// The sample's weeks for a campaign in its first week: every week 0 but the running one (the days so far added up).
export function sampleFirstWeeks(today = new Date(), zero = false) {
  const days = sampleDays(today, zero)
  const sum = k => days.reduce((t, d) => t + d[k], 0)
  return sampleWeeks(today).map((w, i, all) => (i < all.length - 1
    ? { ...w, texts: 0, replies: 0, hot: 0, dials: 0, connects: 0, booked: 0, minutes: 0 }
    : { ...w, texts: sum('texts'), replies: sum('replies'), hot: sum('hot'), dials: sum('dials'), connects: sum('connects'), booked: sum('booked'), minutes: zero ? 0 : sum('dials') * 3 }))
}
