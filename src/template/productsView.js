// P955 — Billing → Your products, the pure part (no React, so node --test reads it). The words, prices and rules come
// from src/lib/products.js; this works out each product's state for one billing record, the quote lines, the remove
// confirm words, the sample quote (the server's billing_product_quote shape, in cents) and the nav filter.

import { aheadLine } from '../lib/liveDay.js'
import { PRICES, SETTINGS, servicingOnlyPrice, tierFor } from '../lib/priceBook.js'
import { ORDER, PRODUCTS, norm, monthly, navFor, afterRemove } from '../lib/products.js'
import { billDay } from '../lib/planChange.js'

// What the agent bought. A record from before P955 has only products (one word): servicing = Servicing only.
// P1114: a self-signup's picks are exactly what's on (b.self): nothing on = [], never a Leads default.
export function pickedOf(b) {
  if (Array.isArray(b?.picked) && (b.picked.length || b.self)) return norm(b.picked)
  return b?.products === 'servicing' ? ['servicing'] : ['leads']
}
// The old one-word products, as the server's trigger keeps it (Leads in = both, else servicing).
export const productsWord = picked => (norm(picked).includes('leads') ? 'both' : 'servicing')

const iso = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
const at = s => new Date(`${String(s).slice(0, 10)}T12:00:00`)
// '2026-12-01' → 'Tue, Dec 1'
export const dayWords = s => (s ? at(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '')

// One product's state: on, off, ending (a removal waits for the next bill date: Keep undoes it) or starting (Reactivation
// comes in when the last monthly product ends).
export function stateOf(b, key) {
  const picked = pickedOf(b)
  const next = Array.isArray(b?.next) ? norm(b.next) : null
  if (picked.includes(key)) return next && !next.includes(key) ? { kind: 'ending', on: b.nextFrom } : { kind: 'on' }
  if (next && next.includes(key)) return { kind: 'starting', on: b.nextFrom }
  return { kind: 'off' }
}

const money = n => `$${Number(n).toLocaleString('en-US', { minimumFractionDigits: Number.isInteger(Number(n)) ? 0 : 2, maximumFractionDigits: 2 })}`
export const cents = c => money((Number(c) || 0) / 100)

// What an On product costs, in the words of its row.
export function costOf(b, key) {
  if (key === 'leads') {
    const t = tierFor(b?.tier)
    return { big: `${money(t.monthly)} a month`, sub: PRICES.oneTier ? 'Plus your daily lead spend and the booking desk' : `${t.label} plan, plus your daily lead spend` }
  }
  if (key === 'servicing') {
    const n = b?.clients?.total || 0
    return { big: `${money(servicingOnlyPrice(n))} a month`, sub: n > PRICES.servicingBase ? `${n} clients` : `Up to ${PRICES.servicingBase} clients` }
  }
  return { big: 'Free to upload', sub: 'Campaigns run on the Dialer + Text campaign. No charge per appointment' }
}

// The rows of the products card, in the shared order.
export const productRows = b => ORDER.map(key => ({ ...PRODUCTS[key], state: stateOf(b, key) }))

// Remove: never the last product (the server refuses: Reactivation alone is the account).
export const canRemove = (b, key) => stateOf(b, key).kind === 'on' && !(key === 'reactivation' && pickedOf(b).length === 1)

// The remove confirm, in plain words. ends = the next bill date (iso), for Leads or Servicing.
export function removeWords(b, key, ends = b?.planMonth?.next || b?.nextFrom) {
  if (key === 'reactivation') return { title: 'Remove Your own leads?', lines: ['Lists already started keep running on your Dialer + Text campaign.', 'You can add it again any time.'], button: 'Remove now' }
  const left = afterRemove(Array.isArray(b?.next) ? b.next : pickedOf(b), key)
  const lines = [`Ends on ${dayWords(ends)}. You keep it until then.`]
  if (!monthly(left)) lines.push('After that nothing is charged monthly. You keep your portal and Your own leads: free to upload, run on the weekly Dialer + Text campaign.')
  if (key === 'leads') lines.push(`New leads stop then. The ${money(PRICES.setupFee)} setup fee isn’t refunded.`)
  return { title: `Remove ${PRODUCTS[key].label}?`, lines, button: `Remove on ${dayWords(ends)}` }
}

// The server's quote as rows: [label, cents, sub?]. The last one is the total. P990: no days left: a new plan is its
// full first month; Leads while Servicing runs is the difference from Servicing (same billing day).
export function quoteLines(q) {
  if (!q) return []
  const out = []
  if (q.setup_cents > 0) out.push({ key: 'setup', label: 'Setup (one time)', cents: q.setup_cents })
  if (q.plan_cents > 0 || q.monthly_cents > 0) {
    out.push(q.upgrade
      ? { key: 'plan', label: `${q.label}, the difference from ${q.from_label || 'Servicing'}`, cents: q.plan_cents,
          sub: `${q.label} ${cents(q.monthly_cents)} − ${q.from_label || 'Servicing'} ${cents(q.from_cents || 0)}. ${q.from_label || 'Servicing'} stops: it’s included` }
      : { key: 'plan', label: q.days_left ? `${q.label}, rest of ${monthOf(q.bill_to, q.days_left)}` : `${q.label}, first month`, cents: q.plan_cents })
  }
  // P1114b: the leads row split in two: the lead spend for the first days, and the booking desk on it. (P878: never
  // "ads" to an agent: it's lead spend.)
  const days = q.days?.length || 0
  if (days > 0) {
    const spend = q.spend_cents || 0
    const fee = q.fee_cents || 0
    const rate = Number(q.fee_rate) > 0 ? Number(q.fee_rate) : spend > 0 ? fee / spend : 0
    // P1135: the first charge pays the first 4 days the ads run (they start the day after the money lands).
    const which = days === 1 ? 'first day' : `first ${days} days`
    out.push({ key: 'spend', label: `Lead spend, ${which}`, cents: spend })
    if (fee > 0) out.push({ key: 'desk', label: `Booking desk (${Math.round(rate * 100)}% of lead spend)`, cents: fee })
  }
  out.push({ key: 'total', label: 'Charged today', cents: q.total_cents || 0 })
  return out
}

// P1119 (Brayden, Dec 3): under "Charged today" on a quote with lead spend: the nightly rhythm, and what a failed
// payment means. Nothing when there's no lead spend (Servicing).
export const FAIL_KEEPS_RUNNING = 'If a payment fails, your leads keep running through the days already paid while you fix it.'
export function aheadLines(q) {
  if (!q?.days?.length) return []
  const spend = q.spend_cents || 0
  const rate = Number(q.fee_rate) > 0 ? Number(q.fee_rate) : spend > 0 ? (q.fee_cents || 0) / spend : 0
  return [
    { key: 'nightly', text: `Then each night: 1 more day${rate > 0 ? ` + ${Math.round(rate * 100)}%` : ''}` },
    // P1135: the one line that explains it
    { key: 'ahead', text: aheadLine(q.days_ahead || q.days.length) },
    { key: 'failed', text: FAIL_KEEPS_RUNNING },
  ]
}

// P1157: the cost before they confirm, in one sentence: "Today: $258 for the rest of December. Then $1,198 every month
// on the 1st." Everything monthly is one bill on one date: then_cents is the whole bill (this product + what already
// runs), bill_to the next bill date. A first monthly product sets the date (today's day of the month). Lead spend and
// the booking desk are nightly, so said apart. Nothing monthly: no line.
const MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December']
function monthOf(day, left) {
  if (!day) return 'the month'
  const [y, m, d] = String(day).slice(0, 10).split('-').map(Number)
  // bill_to is next month's date: the days left belong to the month before it.
  const t = left ? new Date(y, m - 1, d - left) : new Date(y, m - 1, d)
  return MONTHS[t.getMonth()] || 'the month'
}
export function thenSentence(q, now = new Date()) {
  if (!q) return ''
  const monthlyC = q.then_cents > 0 ? q.then_cents : q.monthly_cents > 0 ? q.monthly_cents : q.lead_plan_cents > 0 ? q.lead_plan_cents : q.plan_cents > 0 ? q.plan_cents : 0
  if (!monthlyC) return ''
  const day = billDay(q.bill_to || nextMonth(iso(now)))
  const today = q.total_cents != null ? `Today: ${cents(q.total_cents)}${q.days_left ? ` for the rest of ${monthOf(q.bill_to, q.days_left)}` : ''}. ` : ''
  return `${today}Then ${cents(monthlyC)} every month on the ${day}${q.days?.length ? ', plus your daily lead spend and booking desk each night' : ''}.`
}

// P990: which of the three Billing states an agent is in. lead = a lead plan (P1116: Servicing apart); servicing = Servicing
// only; none = no monthly plan (Your own leads only, or just the portal).
export function billState(picked) {
  const p = norm(picked)
  if (p.includes('leads')) return 'lead'
  if (p.includes('servicing')) return 'servicing'
  return 'none'
}

// The sample's quote, in the server's shape (273_no_proration.sql; P1157 320: prorated to the one bill date). Nothing monthly running: the full price today,
// renewing on today's date each month. v3 only: Leads while Servicing runs was the difference, same billing day.
// P1116 (v4): Servicing stays its own plan beside Leads, one setup per account. First days = SETTINGS.daysAhead (2: P1119, Dec 3).
export function sampleQuote(b, { product, tier = null, daily = null }, now = new Date()) {
  if (product === 'reactivation') return { product, label: 'Your own leads', setup_cents: 0, plan_cents: 0, monthly_cents: 0, days: [], spend_cents: 0, fee_cents: 0, total_cents: 0, prorated: false, upgrade: false }
  const picked = pickedOf(b)
  if (product === 'servicing' && picked.includes('leads') && PRICES.leadsIncludeServicing) throw Object.assign(new Error('Servicing is included with your Fresh leads'), { code: 'included' })
  const m = b?.planMonth || { start: '2026-11-01', next: '2026-12-01' }
  const today = iso(now)
  const svcC = Math.round(PRICES.servicingOnly * 100)
  const setupC = Math.round(PRICES.setupFee * 100)
  let monthlyC, label, setup, extra = { days: [], spend_cents: 0, fee_cents: 0 }, tierKey = 'servicing'
  if (product === 'servicing') {
    monthlyC = svcC; label = 'Servicing'
    setup = b?.setupPaid ? 0 : setupC
  } else {
    const t = tierFor(tier)
    tierKey = t.key; monthlyC = Math.round(t.monthly * 100); label = t.label
    setup = b?.leadsSetupPaid || (!PRICES.leadsIncludeServicing && b?.setupPaid) ? 0 : setupC
    const d = Math.max(PRICES.paidMinDaily, Math.min(t.to, Number(daily) || t.from))
    const ahead = SETTINGS.daysAhead
    const spend = d * 100 * ahead
    extra = { days: Array.from({ length: ahead }, (_, i) => iso(new Date(now.getFullYear(), now.getMonth(), now.getDate() + i + 1))), spend_cents: spend, fee_cents: Math.round(spend * PRICES.leadFee), daily_cents: d * 100 }
  }
  const up = product === 'leads' && picked.includes('servicing') && PRICES.leadsIncludeServicing
  // P1157: something monthly already runs → this one is prorated to the bill date, then rides on the one bill.
  const running = picked.includes('leads') || picked.includes('servicing')
  const dayN = s => Date.UTC(...String(s).slice(0, 10).split('-').map((v, i) => Number(v) - (i === 1 ? 1 : 0)))
  const left = running && !up && m.next > today ? Math.round((dayN(m.next) - dayN(today)) / 864e5) : null
  const span = left ? Math.round((dayN(m.next) - dayN(m.start)) / 864e5) || 30 : null
  const runningC = (picked.includes('leads') ? Math.round(tierFor(b?.tier).monthly * 100) : 0) + (picked.includes('servicing') ? svcC : 0)
  const plan = up ? Math.max(0, monthlyC - svcC) : left ? Math.round(monthlyC * Math.min(left, span) / span) : monthlyC
  const to = up || left ? m.next : nextMonth(today)
  return { product, tier: tierKey, label, monthly_cents: monthlyC, plan_cents: plan, prorated: !!left, upgrade: up,
    from_label: up ? 'Servicing' : null, from_cents: up ? svcC : null, days_left: left, days_in_month: span,
    then_cents: (left || up ? runningC : 0) + monthlyC - (up ? svcC : 0),
    bill_from: up || left ? m.start : today, bill_to: to, setup_cents: setup, fee_rate: PRICES.leadFee, ...extra,
    total_cents: setup + plan + extra.spend_cents + extra.fee_cents }
}

// Same day next month, clamped to the month's last day (Jan 31 → Feb 28), as Postgres `date + interval '1 month'`.
export function nextMonth(day) {
  const [y, mo, d] = String(day).slice(0, 10).split('-').map(Number)
  const last = new Date(y, mo + 1, 0).getDate()
  return iso(new Date(y, mo, Math.min(d, last)))
}

// The daily spend range of a plan band (never under the paid minimum).
export const bandRange = t => ({ lo: Math.max(t.from, PRICES.paidMinDaily), hi: t.to })
export const clampDaily = (t, d) => { const { lo, hi } = bandRange(t); return Math.max(lo, Math.min(hi, Number(d) || lo)) }

// Failure words (SignupCheckout's FAIL_WORDS, for adding a product). Every one says nothing was charged.
export const FAIL_WORDS = {
  details_missing: 'Finish your details above first. Nothing was charged.',
  already_have: 'You already have it. Nothing was charged.',
  pending_removal: 'It’s set to end on your next bill date. Press Keep instead. Nothing was charged.',
  no_card: 'Pay for it right here. Nothing was charged.',
  closed: 'Nothing was charged.',
  test_account: 'This is a test account. Test accounts are never charged.',
  not_signed_up: 'Finish signing up first. Nothing was charged.',
  only_product: 'It’s your only product. Add another first.',
  included: 'Servicing is already included with your Fresh leads. Nothing was charged.',
}
export const failWords = e => FAIL_WORDS[e?.code || e?.hint] || (e?.message ? `${e.message.replace(/\.?$/, '.')} Nothing was charged.` : 'Something went wrong. Nothing was charged.')
// productAdd's result, for a note or the drawer's error.
export function addResultWords(r, label) {
  if (!r) return { ok: false, text: 'Something went wrong. Nothing was charged.' }
  if (r.status === 'paid' || r.status === 'added') return { ok: true, text: `${label} added.` }
  if (r.status === 'failed') return { ok: false, text: r.failure || 'Your card was declined. Nothing was charged. Update your card and try again.' }
  if (r.skipped) return { ok: false, text: 'Payments aren’t switched on yet. Nothing was charged.' }
  return { ok: true, text: `${label} is being added. It shows here once the payment goes through.` }
}

// The nav for what they bought: tabs without a key always show.
export const tabsFor = (tabs, picked, opts) => { const on = navFor(picked, opts); return tabs.filter(t => !t.key || on.has(t.key)) }
