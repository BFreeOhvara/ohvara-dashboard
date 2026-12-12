// P884 — the one price source. Every price lives in the database as versioned data (billing_price_book; price_book()
// returns the version in effect). This file mirrors the database books for sample mode and the tests, and turns any
// book into the shapes the screens use. Never put a price in a component: read it from a book. No imports, so Deno
// and the tests can share it.
//
// P901 (Brayden, Nov 7): version 2 was FINAL — three packages by daily lead spend, servicing only $499, a $299 setup
// fee once, month to month (no minimum term). supabase/migrations/247_price_book_v2.sql adds it (effective the day
// it's applied); src/p901.test.js checks this file matches it number for number. Version 1 (the P884 draft) stays
// in the database, append-only, and here only so its parity test keeps holding.

export const BOOK_V1 = {
  version: 1, status: 'draft', effective_from: '2026-11-01',
  tiers: [
    { key: 'starter', label: 'Starter', from: 0, to: 50, monthly_cents: 99700 },
    { key: 'growth', label: 'Growth', from: 51, to: 100, monthly_cents: 179700 },
    { key: 'pro', label: 'Pro', from: 101, to: 200, monthly_cents: 349700 },
    { key: 'scale', label: 'Scale', from: 201, to: null, monthly_cents: null },
  ],
  servicing_only_cents: 49700,
  paid_min_daily_cents: 5000,
  setup: { mode: 'fee', fee_cents: 29700, min_months: 3 },
  grace_days: 3,
  card_fee_rate: 0.03,
  low_days: 2,
}

// Version 2 (P901): final on Nov 7, replaced by version 3 a day later. Kept for its parity test (src/p901.test.js).
export const BOOK_V2 = {
  version: 2, status: 'final', effective_from: null,
  tiers: [
    { key: 'starter', label: 'Starter', from: 0, to: 50, monthly_cents: 79900 },
    { key: 'growth', label: 'Growth', from: 51, to: 200, monthly_cents: 169900 },
    { key: 'pro', label: 'Pro', from: 201, to: null, monthly_cents: 299900 },
  ],
  servicing_only_cents: 49900,
  paid_min_daily_cents: 5000,
  setup: { mode: 'fee', fee_cents: 29900, min_months: 0 },
  grace_days: 3,
  card_fee_rate: 0.03,
  low_days: 2,
}

// P909 (Brayden, Nov 8, model B): version 3 was FINAL until P1116. Plans by daily spend band, plus 12% of lead spend,
// Leads included servicing (+50 added clients), servicing only by book size, $299 setup once. Kept for its parity test
// (src/p909.test.js) and for any agent whose founding lock holds version 3.
export const BOOK_V3 = {
  version: 3, status: 'final', effective_from: null,
  tiers: [
    { key: 'starter', label: 'Starter', from: 50, to: 75, monthly_cents: 69900 },
    { key: 'growth', label: 'Growth', from: 76, to: 200, monthly_cents: 149900 },
    { key: 'pro', label: 'Pro', from: 201, to: 500, monthly_cents: 299900 },
  ],
  lead_fee_rate: 0.12,
  servicing_only_cents: 49900,
  servicing_base_clients: 100,
  servicing_step_clients: 100,
  servicing_step_cents: 20000,
  included_added_clients: 50,
  paid_min_daily_cents: 5000,
  setup: { mode: 'fee', fee_cents: 29900, min_months: 0, refundable: false },
  grace_days: 3,
  card_fee_rate: 0.03,
  low_days: 2,
}

// P1116 (Brayden, Dec 2): version 4 is FINAL and the prices in effect. ONE Fresh leads plan: $699 a month + the daily
// spend the agent picks on one slider ($50-$500) + 10% on top of the spend. Servicing is its own plan now (not included
// with Fresh leads): $499 up to 100 clients (all clients count), +$299 per extra 100. One $299 setup per account.
// supabase/migrations/295_p1116_new_pricing.sql adds it; src/p1116.test.js checks this file matches it.
// card_fee_rate is what Stripe costs Ohvara (the admin Money page); agents pay no card fee.
export const BOOK = {
  version: 4, status: 'final', effective_from: null,
  tiers: [
    { key: 'leads', label: 'Fresh leads', from: 50, to: 500, monthly_cents: 69900 },
  ],
  lead_fee_rate: 0.10,
  servicing_only_cents: 49900,
  servicing_base_clients: 100,
  servicing_step_clients: 100,
  servicing_step_cents: 29900,
  included_added_clients: null,
  paid_min_daily_cents: 5000,
  setup: { mode: 'fee', fee_cents: 29900, min_months: 0, refundable: false },
  grace_days: 3,
  card_fee_rate: 0.03,
  low_days: 2,
}

// P1120: team prices (agent_team_settings as migration 298 seeds them; admin can change them on Agent teams). A team
// agent's bills use them automatically (billing_book_for overlays them). ohvara.com's "Join our team" reads these.
// servicing_cap_clients null = no client cap (the default).
export const TEAM_PRICES = {
  delivered_cents: 1000, leads_monthly_cents: 49900,   // delivered_cents: unused since P1157 (no per-appointment charge) setup_fee_cents: 0, servicing_cents: 39900,
  servicing_cap_clients: null, servicing_step_cents: 0,   // P1157: our team's Servicing is $399 flat (no extra-100 blocks)
}

// The admin billing settings (billing_settings, one row) as the migration seeds them.
export const BILLING_SETTINGS = {
  charge_mode: 'nightly', max_daily_cents: 50000, charge_hour: 20, retry_hour: 8, days_ahead: 4, upgrade_nudge_after: 20,
}

const dollars = c => (c == null ? null : c / 100)

// The screens' tier shape (whole dollars a day, monthly price in dollars).
export const tiersOf = (book = BOOK) =>
  book.tiers.map(t => ({ key: t.key, label: t.label, from: t.from, to: t.to, monthly: dollars(t.monthly_cents) }))

export const pricesOf = (book = BOOK) => ({
  version: book.version, draft: book.status !== 'final',
  tiers: tiersOf(book),
  servicingOnly: dollars(book.servicing_only_cents),
  paidMinDaily: dollars(book.paid_min_daily_cents),
  setupFee: dollars(book.setup?.fee_cents),
  setupMode: book.setup?.mode || 'fee',
  minMonths: book.setup?.min_months ?? 0,
  graceDays: book.grace_days,
  cardFee: book.card_fee_rate,
  lowDays: book.low_days,
  leadFee: book.lead_fee_rate ?? 0,
  setupRefundable: book.setup?.refundable ?? false,
  servicingBase: book.servicing_base_clients ?? null,
  servicingStep: book.servicing_step_clients ?? 100,
  servicingStepPrice: dollars(book.servicing_step_cents ?? 0),
  includedAdded: book.included_added_clients ?? null,
  // v3 and earlier: Leads included servicing of what's sold (+ included added clients). v4: two separate plans.
  leadsIncludeServicing: book.included_added_clients != null,
  oneTier: (book.tiers || []).length === 1,
  // P1120: a team agent's book (billing_book_for overlays the team prices).
  team: !!book.team,
})

export const settingsOf = (st = BILLING_SETTINGS) => ({
  maxDaily: st.max_daily_cents / 100, chargeHour: st.charge_hour, retryHour: st.retry_hour,
  daysAhead: st.days_ahead ?? 4, nudgeAfter: st.upgrade_nudge_after ?? null,
})

// P1135 (Brayden, Dec 8; 311_p1135_four_days_ahead.sql): billing_settings.days_ahead = 4. The first payment pays the
// first live day (the day after the money lands in Stripe) and the 3 after; from the night the ads go live each evening
// pays one more day, so 4 days are always paid ahead. (P1119 had 2: tomorrow and the day after.)
// "first day" / "first 2 days" for the screens, from the setting.
export const firstDays = (n = SETTINGS.daysAhead) => (n === 1 ? 'first day' : `first ${n} days`)

// The plan for a saved tier key; an old key (v3's starter/growth/pro) reads as the first plan.
export const tierFor = (key, p = PRICES) => p.tiers.find(t => t.key === key) || p.tiers[0]
export const SETTINGS = settingsOf(BILLING_SETTINGS)

export const PRICES = pricesOf(BOOK)

// "Starter · $50 to $75 a day", "Growth · $76 to $200 a day", "Pro · $201 to $500 a day" (v2: "up to $50", "over $200").
export const bandText = t => (t.from === 0 ? `up to $${t.to} a day` : t.to == null ? `over $${t.from - 1} a day` : `$${t.from} to $${t.to} a day`)

// "8 PM" from an hour of the day (the nightly charge, the morning retry).
export const hourText = h => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`

// The nightly charge (P909): tomorrow's spend minus credit, plus the fee rate on that. Whole cents, like the database.
export function nightlyCharge({ daily, credit = 0, rate = PRICES.leadFee }) {
  const spend = Math.round((Number(daily) || 0) * 100)
  const net = Math.max(0, spend - Math.round((Number(credit) || 0) * 100))
  const fee = Math.round(net * rate)
  return { spend: spend / 100, credit: (spend - net) / 100, net: net / 100, fee: fee / 100, total: (net + fee) / 100, rate }
}

// Extra clients: +step price for each started step over the included count (0 when none over).
export function extraClients(count, included, p = PRICES) {
  if (included == null) return { over: 0, extra: 0 }
  const over = Math.max(0, (Number(count) || 0) - included)
  return { over, extra: over ? Math.ceil(over / p.servicingStep) * p.servicingStepPrice : 0 }
}

// Servicing only: base price up to servicingBase clients, then extra.
export const servicingOnlyPrice = (clients, p = PRICES) => p.servicingOnly + extraClients(clients, p.servicingBase, p).extra
