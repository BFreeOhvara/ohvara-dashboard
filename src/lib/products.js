// P955 — pick what you need: Leads, Servicing, Reactivation, any mix (Brayden, Nov 11). Prices unchanged (price book
// v3 + the P952 reactivation price). No imports beyond the price sources, so node --test loads it as is. The database
// is the one that counts (migration 268_products.sql: agent_billing_plans.picked, billing_product_* functions); this
// file holds the words, the order and the rules the screens share.
//
//   Leads         P1116 (price book v4): one plan a month + the daily spend ($50-$500, one slider) + the booking desk (10%
//                 on top) + $299 setup. Servicing is NOT included any more.
//   Servicing     $499 a month up to 100 clients (all count), +$299 per extra 100. $299 setup (once per account).
//   Reactivation  free to upload, $15 per appointment or hot lead we deliver (texting). No monthly plan, no setup fee.
// Everyone gets the portal. Leads + Servicing = both plans, one $299 setup.

import { PRICES } from './priceBook.js'
import { REACT_DEFAULTS } from './reactivation.js'

export const ORDER = ['leads', 'servicing', 'reactivation']

const money = n => `$${Number(n).toLocaleString('en-US')}`

export const PRODUCTS = {
  leads: {
    key: 'leads', label: 'Leads',
    line: 'New people who asked about mortgage protection, booked on your calendar or sent to you live.',
    price: `${PRICES.oneTier ? '' : 'from '}${money(PRICES.tiers[0].monthly)} a month`,
    sub: `plus your daily lead spend · ${money(PRICES.setupFee)} setup`,
  },
  servicing: {
    key: 'servicing', label: 'Servicing',
    line: 'Our team looks after the clients you already have: payments, changes, cancellations.',
    price: `${money(PRICES.servicingOnly)} a month`,
    sub: `up to ${PRICES.servicingBase} clients · ${money(PRICES.setupFee)} setup`,
  },
  reactivation: {
    key: 'reactivation', label: 'Your own leads',
    line: 'Got your own leads? Import them and we\'ll text every one for you.',
    price: `${money(REACT_DEFAULTS.deliveredCents / 100)} per appointment or hot lead`,
    sub: 'free to upload · no monthly plan, no setup fee',
  },
}

// One order, no repeats, only known keys.
export const norm = list => ORDER.filter(k => (list || []).includes(k))
export const has = (picked, key) => norm(picked).includes(key)
// Leads or Servicing = a monthly plan (and a setup fee once). Reactivation only = nothing monthly.
export const monthly = picked => has(picked, 'leads') || has(picked, 'servicing')
export const label = picked => norm(picked).map(k => PRODUCTS[k].label).join(' + ') || 'Nothing yet'

// Which agent tabs show. P1114b (Brayden): every tab for every agent, whatever they bought, even with nothing on; each
// page shows its own empty state (Submit a sale and Clients show Start Servicing until they can serve). Kept as a
// function so the screens keep one door; picked and clients no longer change it.
export const NAV_KEYS = ['overview', 'leads', 'clients', 'calendar', 'activity', 'billing']
export function navFor() {
  return new Set(NAV_KEYS)
}

// P959: sold leads go to Servicing only with Servicing (v3: Leads included servicing of what's sold). Without it a sold
// lead stays on the Leads board, Sold. Unknown picks (old accounts) = can serve.
// P1114: strict (a self-signup) = nothing on can't serve. P1116: Leads alone serves only on a v3 book.
export const canServe = (picked, { strict = false } = {}) =>
  (!strict && (!Array.isArray(picked) || picked.length === 0)) || has(picked, 'servicing') || (PRICES.leadsIncludeServicing && has(picked, 'leads'))

// The small "Add …" suggestion for an account (none when they have everything worth adding). Not pushy: one card.
export function suggestion(picked) {
  const p = norm(picked)
  if (!p.includes('leads')) return 'leads'
  // P1116: Servicing is sold apart now, so a Leads agent without it gets the one small Servicing card.
  if (!p.includes('servicing')) return PRICES.leadsIncludeServicing ? null : 'servicing'
  return null
}

// After a removal: what's left from the next bill date (nothing monthly left → Reactivation, the portal stays).
export function afterRemove(picked, key) {
  const left = norm(picked).filter(k => k !== key)
  return monthly(left) ? left : norm([...left, 'reactivation'])
}

// What a picked set needs in the sign-up (Leads: plan, states, hours; Servicing: clients after paying; card always).
export const signupNeeds = picked => ({
  plan: has(picked, 'leads'),
  details: has(picked, 'leads'),
  clientsAfter: has(picked, 'servicing'),
  charge: monthly(picked),
})

// P1107: the agent's + (Create) menu: only what their plan includes. Submit a policy with servicing (canServe), Book a
// call always (their own calendar), Add a note to a client once they have clients. Empty = no + at all.
// P1126: the + menu adds people, never what the rail already has (Book a call sits right under +). Add a lead and Import
// leads for everyone (uploading is free, P1114b); Add a client (a policy they already have) only with Servicing.
export const createItems = ({ serve } = {}) => ['lead', 'import', serve && 'client'].filter(Boolean)
