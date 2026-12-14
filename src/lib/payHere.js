// P1160 — every purchase is paid right inside the portal. There is never a separate "Add a card" step.
//
// A purchase whose server answer is { status: 'pay', charge_id } (no saved card yet) opens the payment window: Stripe's
// own Payment Element in our own window (PayWindow.jsx), for exactly that charge. Stripe saves the card as part of paying,
// only for things that bill again later. The server (lead-spend pay_check / the webhook / the 15-minute run) decides it
// was paid, never this page. Closing the window cancels it: nothing turns on, nothing is charged.
//
//   openPay({ charge_id, title, then?, amount_cents? })  → Promise<{ status: 'paid' | 'processing', card? }>, or throws
//                                                          { code: 'closed', message: 'Nothing was charged.' }
//   openCard({ title, then?, line? })                     the same window with a card form (SetupIntent), for a purchase
//                                                          that charges later (a Team Leader paying for agents).
//   openMethods()                                         Billing › Payment method › Change (saved cards, default, remove).
//   payIfAsked(r, opts)                                   r.status === 'pay' → openPay, then r with status paid.
import { useSyncExternalStore } from 'react'
import { onAccountReset } from './accountScope.js'

let state = null
const subs = new Set()
const emit = () => subs.forEach(f => f())
const set = s => { state = s; emit() }
// P1173: a payment window never stays open into another account.
onAccountReset(() => { if (state) set(null) })
export const usePayWindow = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, () => state)

// Sample data only: has the sample card been "saved" by paying in the window yet (?card=none starts without one).
export const sampleCard = { saved: typeof window === 'undefined' || new URLSearchParams(window.location.search).get('card') !== 'none' }

export const closedError = () => Object.assign(new Error('Nothing was charged.'), { code: 'closed' })

function open(kind, opts) {
  return new Promise((resolve, reject) => {
    // One window at a time: a second purchase while one is open waits its turn by closing the first.
    if (state?.reject) state.reject(closedError())
    set({ kind, ...opts, id: Math.random().toString(36).slice(2), resolve, reject })
  })
}
export const openPay = opts => open('pay', opts)
export const openCard = opts => open('card', opts)
export const openMethods = () => open('methods', {}).catch(() => null)
// The window reports how it ended; the host clears it.
export function settle(id, ok, value) {
  if (!state || state.id !== id) return
  const s = state
  set(null)
  if (ok) s.resolve(value)
  else s.reject(value || closedError())
}

export async function payIfAsked(r, opts = {}) {
  if (r?.status !== 'pay' || !r.charge_id) return r
  const done = await openPay({ ...opts, charge_id: r.charge_id, amount_cents: r.total_cents ?? r.price_cents ?? opts.amount_cents })
  return { ...r, status: done?.status === 'processing' ? 'processing' : 'paid', failure: null, card: done?.card ?? null }
}

// lead-spend for the window (pay_open / pay_check / pay_cancel), with the server's sentence on a refusal.
export async function invokeLeadSpend(action, extra = {}) {
  const { supabase } = await import('./supabase') // loaded on use, so node unit tests can import this file
  const { data, error } = await supabase.functions.invoke('lead-spend', { body: { action, ...extra } })
  if (!error) return data
  let payload = null
  try { payload = await error.context?.json() } catch { /* not JSON */ }
  const err = new Error(payload?.error || error.message || 'Request failed')
  err.code = payload?.code
  throw err
}

export const usd2 = cents => `$${((cents || 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday']
// "Then $149 every Tuesday." from the weekly price and the day it renews (YYYY-MM-DD, same weekday as today's start).
export function weeklyThen(cents, renews) {
  const d = renews ? new Date(`${String(renews).slice(0, 10)}T12:00:00`) : null
  return `Then ${usd2(cents).replace(/\.00$/, '')} every ${d && !Number.isNaN(d.getTime()) ? DAYS[d.getDay()] : 'week'}.`
}
