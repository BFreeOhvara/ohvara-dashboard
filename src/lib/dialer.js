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

// Price (P1130, set by Raven on Brayden's go): $99/mo public, $79/mo team, 25 hours included, $5 per extra hour.
export const DIALER_DEFAULTS = { public_cents: 9900, team_cents: 7900, included_minutes: 1500, overage_cents_per_hour: 500 }
export const usd = cents => `$${((cents || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: cents % 100 ? 2 : 0, maximumFractionDigits: 2 })}`
export const hours = minutes => {
  const h = (minutes || 0) / 60
  return h >= 10 || Number.isInteger(h) ? String(Math.floor(h)) : h.toFixed(1)
}
export function priceLine(price = {}) {
  const p = { ...DIALER_DEFAULTS, ...price }
  const cents = price.cents ?? (price.team ? p.team_cents : p.public_cents)
  return `${usd(cents)}/mo · ${hours(p.included_minutes)} hours of dialing a month · extra time ${usd(p.overage_cents_per_hour)} an hour · no setup fee · cancel any time`
}

// "18 of 25 hours used", and how loud to say it: ok under 80%, warn at 80%, over at 100%.
export function usageOf(u = {}) {
  const used = u.minutes || 0, inc = u.included || 0
  const pct = inc > 0 ? Math.round((used / inc) * 100) : 0
  const level = pct >= 100 ? 'over' : pct >= 80 ? 'warn' : 'ok'
  return { pct, level, line: `${hours(used)} of ${hours(inc)} hours used`, extraMin: Math.max(0, used - inc) }
}
export function usageBanner(u, sub) {
  const x = usageOf(u)
  if (!sub || x.level === 'ok') return null
  const per = usd(sub.overage_cents_per_hour ?? DIALER_DEFAULTS.overage_cents_per_hour)
  return x.level === 'over'
    ? { level: 'over', title: 'You’ve used all your Dialer hours', line: `Extra time is ${per} an hour, billed at month end. Your hours reset on ${shortDay(sub.period_end)}.` }
    : { level: 'warn', title: `${x.pct}% of your Dialer hours used`, line: `${x.line}. Extra time is ${per} an hour.` }
}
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

// P1139: an agent without a verified cell can't dial at all (the Dialer shows this in red with the connect box).
export const NO_CELL = 'Connect your phone number to start dialing.'

// P1143 (Brayden, Dec 11): on a computer we always ring the verified cell; the agent answers and presses 1. If the
// session ends while we were still ringing them (no answer, or a voicemail that never pressed 1), the Dialer says this.
export const NO_PRESS = 'We couldn’t reach you. Answer your phone and press 1 to start.'
export const DESKTOP_HINT = cell => `We ring your cell${cell ? `, ${cell},` : ''} once. Answer it and press 1 to start dialing.`

// Why Start dialing can't go yet, in words (null = it can).
export function startBlock(d = {}, { source = 'real' } = {}) {
  if (source === 'real' && !d.live) return 'The Dialer opens soon.'
  const sub = d.subscription
  if (!sub || sub.status === 'ended') return 'Add the Dialer first.'
  if (sub.status === 'past_due') return 'Your Dialer payment didn’t go through. Update your card in Billing.'
  if (!d.cell) return NO_CELL
  if (!(d.campaigns || []).some(c => c.mode === 'dialer' || c.mode === 'both')) return 'Switch a campaign to Dialer or Both first.'
  return null
}
