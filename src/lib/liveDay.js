// P1135 (Brayden, Dec 8): Fresh leads start once the first payment's money lands in Stripe. The ads go live at
// 12:00 AM Central on the day after it lands (agent_billing_plans.fresh_live_on, sent as my_billing.leads_live_on and
// agent_launch_facts.liveOn), and the agent always stays 4 days paid ahead (billing_settings.days_ahead).
// Agent words never carry a time or "midnight" (people read midnight differently): only the day.

const YMD = /^(\d{4})-(\d{2})-(\d{2})/

// '2026-12-11' -> 'Fri, Dec 11' (the day as written, no time zone shift).
export function liveDayWord(ymd) {
  const m = YMD.exec(String(ymd || ''))
  if (!m) return ''
  const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12))
  return d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric', timeZone: 'UTC' })
}

export const liveLine = ymd => `Your ads go live ${liveDayWord(ymd)}. You’ll start getting leads that day.`
export const aheadLine = (n = 4) => `You’re always paid ${n} day${n === 1 ? '' : 's'} ahead so your ads never stop.`

// Today as 'YYYY-MM-DD' in Central (where the ads' day starts).
export function centralToday(now = new Date()) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', year: 'numeric', month: '2-digit', day: '2-digit' })
    .formatToParts(now).map(x => [x.type, x.value]))
  return `${p.year}-${p.month}-${p.day}`
}

// The go-live line while the first live day is still to come; null once the ads are live (or no day is known).
export function goLiveLine(liveOn, today = centralToday()) {
  const m = YMD.exec(String(liveOn || ''))
  if (!m) return null
  return m[0] > String(today).slice(0, 10) ? liveLine(m[0]) : null
}

// For a billing view (useSampleBilling): real = today in Central; sample = the sample's own today.
export const goLiveOf = b => goLiveLine(b?.liveOn, b?.real ? centralToday() : (b?.planMonth?.today || centralToday()))
