// P1148 — Billing for pay-for-what-you-need (no plans). P1157: a Weekly section (Dialer + Text campaign) and one Monthly bill. The pure part (no React, so node --test reads it): the real
// charges list from my_billing(), this month's uploaded-lead count and total, the Servicing blocks, and the
// "This month" summary lines. Display only: what is charged and when is still decided by the server.

import { PRICES } from '../lib/priceBook.js'
import { extraClients } from '../lib/priceBook.js'
import { monthlyEstimate } from '../lib/bookingDesk.js'

const dollars = c => (c == null ? null : Number(c) / 100)
const at = s => new Date(`${String(s).slice(0, 10)}T12:00:00`)
// '2026-12-01' → 'Tue, Dec 1' (a date only, never a time)
export const dayOf = s => (s ? at(s).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }) : '')
// '2026-12-01' → 'December'
export const monthName = ym => (ym ? at(`${String(ym).slice(0, 7)}-01`).toLocaleDateString('en-US', { month: 'long' }) : '')

// my_billing().charges kinds → the words on the Charges list. No "plan" words: a note that still says plan is not shown.
export const KIND_WORDS = {
  nightly: 'Lead spend', weekly: 'Lead spend', change: 'Lead spend change', signup: 'First payment', product_add: 'Product added',
  plan_month: 'Monthly products', plan_upgrade: 'Fresh leads change', live_check: 'Card check', va_cost: 'Team time',
  reactivation: 'Uploaded leads', reactivation_delivery: 'Uploaded lead delivered', dialer_month: 'Dialer + Text campaign, weekly',
  dialer_overage: 'Dialer + Text campaign, extra', agency_month: 'Your agency, monthly', agency_sponsor: 'Paid for an agent',
}
const STATUS = { paid: 'paid', succeeded: 'paid', failed: 'declined', declined: 'declined', due: 'scheduled', processing: 'scheduled', refunded: 'refunded' }
// The Charges list's own kinds (billing917 icons): nightly lead spend reads as 'lead', a monthly charge as 'plan'.
const LIST_KIND = { nightly: 'lead', weekly: 'lead', change: 'lead', plan_month: 'plan', signup: 'setup', product_add: 'plan', plan_upgrade: 'plan' }

export function chargeLabel(c) {
  const note = String(c.note || '').trim()
  if (note && !/\bplan\b|starter|growth|\bpro\b/i.test(note)) return note.replace(/^Reactivation/i, 'Uploaded leads')
  const base = KIND_WORDS[c.kind] || 'Charge'
  return (c.kind === 'nightly' || c.kind === 'weekly') && c.for_day ? `${base} for ${dayOf(c.for_day)}` : base
}

// my_billing().charges (newest first, last 30) → rows for the Charges list. Cancelled charges never happened; a nightly
// charge still due is tonight's (chargesOf adds tonight's own row), so it isn't listed twice.
export function chargeRows(list) {
  return (Array.isArray(list) ? list : [])
    .filter(c => c && c.status !== 'cancelled' && !(c.kind === 'nightly' && (c.status === 'due' || c.status === 'processing')))
    .map(c => ({
      id: c.id, kind: LIST_KIND[c.kind] || c.kind, at: dayOf(c.at), on: String(c.at || '').slice(0, 10), label: chargeLabel(c),
      amount: dollars(c.cents) || 0, status: STATUS[c.status] || 'paid',
      ...(c.spend_cents != null ? { spend: dollars(c.spend_cents), fee: dollars(c.fee_cents) } : {}),
    }))
}

// Uploaded leads charged in one month ('2026-11'): how many and the total.
const OWN = new Set(['reactivation', 'reactivation_delivery'])
export function ownMonth(rows, ym) {
  const mine = (rows || []).filter(c => OWN.has(c.kind) && c.status !== 'refunded' && c.status !== 'declined' && String(c.on || '').startsWith(ym))
  return { count: mine.length, total: mine.reduce((t, c) => t + (Number(c.amount) || 0), 0) }
}

// Servicing: the base price up to the base clients, then a block per extra 100. A team book's own prices win.
export function servicingParts(clients, p = PRICES) {
  const n = Number(clients) || 0
  const base = p.servicingOnly
  const x = extraClients(n, p.servicingBase, p)
  const blocks = x.extra && p.servicingStepPrice ? Math.round(x.extra / p.servicingStepPrice) : 0
  const room = p.servicingBase == null ? null : p.servicingBase + blocks * p.servicingStep
  return { clients: n, base, blocks, blockPrice: p.servicingStepPrice, step: p.servicingStep, room, total: base + x.extra }
}

// "Monthly" (P1157: one bill, one date): every monthly product the agent pays for themself, what it costs and the bill
// date, plus the total. A product their team pays for is listed with "Paid by <team>" and isn't added up. Lead spend is
// charged nightly, not on the bill, so it shows as its own estimate line (the slider × the month's days + the booking
// desk). The agency owner's team fee is on the same bill. The Dialer + Text campaign is weekly: see thisWeek.
// lines: [{ key, label, amount, when, estimate?, team? }]
export function thisMonth({ fresh = null, servicing = null, teamFee = null, nextBill = '', team = '' } = {}) {
  const lines = []
  const on = nextBill ? `On ${nextBill}` : 'Each month'
  if (fresh) lines.push({ key: 'fresh', label: 'Fresh leads', amount: fresh.paidByTeam ? null : fresh.monthly, when: fresh.nextBill ? `On ${fresh.nextBill}` : on, team: fresh.paidByTeam ? team : '' })
  if (servicing) lines.push({ key: 'servicing', label: 'Servicing', amount: servicing.paidByTeam ? null : servicing.monthly, when: servicing.nextBill ? `On ${servicing.nextBill}` : on, team: servicing.paidByTeam ? team : '' })
  // P1169: "Team fee" said nothing to Brayden. It's the agency owner's fee, and what it buys is named.
  if (teamFee) lines.push({ key: 'team_fee', label: 'Agency fee', amount: teamFee.monthly, when: `${on} · gives everyone on your team agency prices` })
  const bill = lines.reduce((t, l) => t + (l.amount || 0), 0)
  if (fresh && !fresh.paused) lines.push({ key: 'spend', label: 'Lead spend + booking desk', amount: fresh.spendMonth, when: 'Charged each night, not on the bill', estimate: true })
  const total = lines.reduce((t, l) => t + (l.amount || 0), 0)
  // bill: the one monthly charge; total: with the nightly lead spend (an estimate, "about $X").
  return { lines, bill, total, estimate: lines.some(l => l.estimate) }
}

// "Weekly": the Dialer + Text campaign. price/hours/texts from my_dialer (or my_bills().weekly). Extra hours and texts
// are added to the next weekly charge. texting: false until sms_live is on ("Texting turns on soon").
export function thisWeek(sub, { minutes = 0, texts = 0, texting = false, team = '' } = {}) {
  if (!sub) return null
  const inc = sub.included_minutes || 1500, tInc = sub.texts_included || 2000, block = sub.text_block || 1000
  const extraHours = Math.max(0, Math.ceil(((minutes || 0) - inc) / 60))
  const extraBlocks = Math.max(0, Math.ceil(((texts || 0) - tInc) / block))
  const extra = extraHours * (sub.overage_cents_per_hour ?? 500) / 100 + extraBlocks * (sub.text_block_cents ?? 1000) / 100
  const price = (sub.price_cents || 0) / 100
  return {
    price, extra, next: (sub.status === 'canceling' ? 0 : price) + extra, team,
    day: sub.weekday || (sub.period_end ? at(sub.period_end).toLocaleDateString('en-US', { weekday: 'long' }) : ''),
    renews: dayOf(sub.period_end), status: sub.status, texting,
    hours: { used: minutes || 0, included: inc }, texts: { sent: texts || 0, included: tInc },
  }
}

// About a month of lead spend + the booking desk at a daily spend (the bookingDesk month).
export function spendMonth(daily, rate) {
  const m = monthlyEstimate(daily, rate)
  return (Number(m.ads) || 0) + (Number(m.desk) || 0)
}
