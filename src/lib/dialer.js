// P1130 — the Dialer's words and numbers, no React (node --test reads it). Used by template/Dialer.jsx, the campaign
// cards (Texts / Dialer / Both) and admin Settings › Dialer.

export const MODES = [['texts', 'Texts'], ['dialer', 'Dialer'], ['both', 'Both']]
export const MODE_HINT = {
  texts: 'We text them for you.',
  dialer: 'We call them two at a time while you’re on the Dialer. No texts.',
  both: 'We text them and call them. Once you’ve talked with someone, the texts stop.',
}
export const modeLabel = m => (MODES.find(([k]) => k === m) || MODES[0])[1]

// The outcome taps after a connected call (same words as P1126 hot leads).
export const OUTCOMES = [['no_answer', 'No answer'], ['follow_up', 'Follow up'], ['not_interested', 'Not interested'], ['sold', 'Sold']]

// Price (P1157, Brayden + Nate, Dec 12): Dialer + Text campaign is ONE weekly plan. $149 a week public, $129 agency,
// $109 our team (Saint Imperial). 25 dialer hours + 2,000 texts a week, reset every bill day (the day they started), no
// roll-over. Extra: $5 an hour, $10 per 1,000 texts, added to the next weekly charge. (P1130 was $99/$79 a month.)
export const PLAN_NAME = 'Dialer + Text campaign'
export const DIALER_DEFAULTS = {
  public_cents: 14900, agency_cents: 12900, team_cents: 10900, included_minutes: 1500, overage_cents_per_hour: 500,
  texts_included: 2000, text_block: 1000, text_block_cents: 1000,
}
export const usd = cents => `$${((cents || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
export const hours = minutes => {
  const h = (minutes || 0) / 60
  return h >= 10 || Number.isInteger(h) ? String(Math.floor(h)) : h.toFixed(1)
}
export const count = n => Number(n || 0).toLocaleString('en-US')
// The agent's weekly price: what the server said, else by their team (agency / our team / public).
export function weekCents(price = {}) {
  if (price.cents != null) return price.cents
  return price.agency ? DIALER_DEFAULTS.agency_cents : price.team ? DIALER_DEFAULTS.team_cents : DIALER_DEFAULTS.public_cents
}
// "25 dialer hours + 2,000 texts a week"
export function includesLine(price = {}) {
  const p = { ...DIALER_DEFAULTS, ...price }
  return `${hours(p.included_minutes)} dialer hours + ${count(p.texts_included)} texts a week`
}
// "$5 an extra hour · $10 per extra 1,000 texts"
export function extraLine(price = {}) {
  const p = { ...DIALER_DEFAULTS, ...price }
  return `${usd(p.overage_cents_per_hour)} an extra hour · ${usd(p.text_block_cents)} per extra ${count(p.text_block)} texts`
}
export function priceLine(price = {}) {
  return `${usd(weekCents(price))} a week · ${includesLine(price)} · ${extraLine(price)} · no setup fee · cancel any time`
}
// The cost before they confirm: "Today: $149. Then $149 every Tuesday." (weekday = the server's, else today's).
export function weekQuoteWords(q = {}, now = new Date()) {
  const day = q.weekday || now.toLocaleDateString('en-US', { weekday: 'long' })
  const today = q.today_cents ?? weekCents(q)
  const then = q.then_cents ?? weekCents(q)
  if (q.team_pays) return `Today: $0, your team pays. Then your team pays ${usd(then)} every ${day}.`
  return `Today: ${usd(today)}. Then ${usd(then)} every ${day}.`
}

// "18 of 25 hours used", and how loud to say it: ok under 80%, warn at 80%, over at 100%.
export function usageOf(u = {}) {
  const used = u.minutes || 0, inc = u.included || 0
  const pct = inc > 0 ? Math.round((used / inc) * 100) : 0
  const level = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok'
  return { pct, level, line: `${hours(used)} of ${hours(inc)} hours used`, extraMin: Math.max(0, used - inc) }
}
// "1,240 of 2,000 texts sent"
export function textsOf(t = {}) {
  const sent = t.sent || 0, inc = t.included || DIALER_DEFAULTS.texts_included
  const pct = inc > 0 ? Math.round((sent / inc) * 100) : 0
  const level = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok'
  return { pct, level, line: `${count(sent)} of ${count(inc)} texts sent`, extra: Math.max(0, sent - inc) }
}
export function usageBanner(u, sub) {
  const x = usageOf(u)
  if (!sub || x.level === 'ok') return null
  const per = usd(sub.overage_cents_per_hour ?? DIALER_DEFAULTS.overage_cents_per_hour)
  return x.level === 'over'
    ? { level: 'over', title: 'You’ve used all your Dialer hours this week', line: `Extra time is ${per} an hour, added to your next weekly charge. Your hours reset on ${shortDay(sub.period_end)}.` }
    : { level: 'warn', title: `${x.pct}% of your Dialer hours used`, line: `${x.line} this week. Extra time is ${per} an hour.` }
}
export function textsBanner(t, sub) {
  const x = textsOf(t)
  if (!sub || x.level === 'ok') return null
  const per = `${usd(sub.text_block_cents ?? DIALER_DEFAULTS.text_block_cents)} per ${count(sub.text_block ?? DIALER_DEFAULTS.text_block)}`
  return x.level === 'over'
    ? { level: 'over', title: 'You’ve used all your texts this week', line: `Extra texts are ${per}, added to your next weekly charge. Your texts reset on ${shortDay(sub.period_end)}.` }
    : { level: 'warn', title: `${x.pct}% of your texts used`, line: `${x.line} this week. Extra texts are ${per}.` }
}
// Until texting is approved (sms_live off) the text half says so; the dialer works.
export const TEXTS_SOON = 'Texting turns on soon'
export function shortDay(iso) {
  if (!iso) return ''
  const d = new Date(`${String(iso).slice(0, 10)}T12:00:00`)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}
export const talkTime = secs => {
  const s = Math.max(0, Math.round(secs || 0))
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60)
  return h ? `${h}h ${m}m` : `${m}m`
}

// What the agent sees about the session.
// nextOpen (P1136): "Eastern opens at 7:00 AM" from callZones.nextOpenWords, for the nobody-callable line.
export function sessionWords(d = {}, nextOpen = null) {
  const s = d.session, c = d.call
  if (!s) return null
  if (s.status === 'dial_wait') return { tone: 'blue', title: 'Your phone is dialing in', line: 'Let it connect. You don’t need to answer anything.' }
  if (s.status === 'ringing_agent') return { tone: 'blue', title: 'Answer your cell', line: 'We’re calling your verified cell. Answer it and press 1 to start dialing.' }
  if (s.status === 'paused') return { tone: 'stone', title: 'Paused', line: 'Nobody new is dialed. You’re still on the line.' }
  if (c?.status === 'connected') return { tone: 'green', title: `You’re talking with ${c.name || 'your lead'}`, line: 'When you’re done, tap how it went. The next call starts after.' }
  if (c?.status === 'completed') return { tone: 'apricot', title: 'How did it go?', line: 'Tap one. The next call starts after.' }
  if (c?.status === 'dialing') return { tone: 'blue', title: c.ringing > 1 ? `Ringing ${c.ringing} people…` : 'Dialing…', line: 'Machines and no-answers are skipped. You’re connected the moment someone picks up.' }
  if (d.ready === 0) return { tone: 'stone', title: 'No one on your list can be called right now', line: nextOpen ? `${nextOpen}.` : 'We call 8 AM to 9 PM in each lead’s time zone, up to 3 tries on different days.' }
  return { tone: 'blue', title: 'Finding the next lead…', line: 'Machines and no-answers are skipped.' }
}

// P1182 (Brayden, Dec 14): the Dialer shows who it is calling. my_dialer 'lines' = one row per line being dialed (and the
// ones that just ended): name (or "Unknown name"), state, the number with only its last four showing, and where it stands.
export const LINE_WORDS = {
  dialing: ['Ringing', 'blue'], no_answer: ['No answer', 'stone'], machine: ['Voicemail, skipped', 'stone'],
  busy: ['Busy', 'apricot'], failed: ['Couldn’t connect', 'stone'],
}
export const lineWords = status => LINE_WORDS[status] || LINE_WORDS.dialing
export const maskedPhone = last4 => (last4 ? `(•••) •••-${String(last4).slice(-4)}` : '')
export const lineName = l => l?.name || 'Unknown name'
// "Try 2 of 3": dial_tries counts this one (the claim adds it before the phone rings).
export const tryWords = (tries, max) => (tries > 0 ? (max > 0 ? `Try ${tries} of ${max}` : `Try ${tries}`) : null)

// P1139: an agent without a verified cell can't dial at all (the Dialer shows the card with the box).
export const NO_CELL = 'Connect your phone number to start dialing.'
export const VERIFY_TITLE = 'Verify your number'   // P1176: the card's title when the number is already on file

// P1143 (Brayden, Dec 11): on a computer we always ring the verified cell; the agent answers and presses 1. If the
// session ends while we were still ringing them (no answer, or a voicemail that never pressed 1), the Dialer says this.
export const NO_PRESS = 'We couldn’t reach you. Answer your phone and press 1 to start.'
export const DESKTOP_HINT = cell => `We ring your cell${cell ? `, ${cell},` : ''} once. Answer it and press 1 to start dialing.`

// Why Start dialing can't go yet, in words (null = it can).
export function startBlock(d = {}, { source = 'real' } = {}) {
  if (source === 'real' && !d.live) return 'The Dialer opens soon.'
  const sub = d.subscription
  if (!sub || sub.status === 'ended') return `Start ${PLAN_NAME} first.`
  if (sub.status === 'past_due') return 'Your weekly payment didn’t go through. Update your card in Billing.'
  if (!d.cell) return NO_CELL
  if (!(d.campaigns || []).some(c => c.mode === 'dialer' || c.mode === 'both')) return 'Switch a campaign to Dialer or Both first.'
  return null
}
