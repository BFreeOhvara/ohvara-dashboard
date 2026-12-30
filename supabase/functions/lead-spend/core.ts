// lead-spend (Prompt 884; P909 nightly) — charges lead spend to the card on file. index.ts wires Deno; all the logic is here, free
// of Deno globals, so it runs against a mocked Stripe and an in-memory store in core.test.ts.
//
// The money rules live in the database (supabase/migrations/237_billing_engine.sql): what a week needs, rollover,
// delivered spend capped at the balance, what stops when. This function only moves money for charges the database
// has already made (lead_spend_charges), and reports each result back (lead_spend_charge_result).
//
// P909 (final pricing): the database makes one 'nightly' charge per agent each evening (8 PM Central): tomorrow's
// spend minus their credit, plus the booking desk (P1116: 10%) on lead plans. No weekly or mid-week raise charges are made any more, and no bank
// transfer: cards only. The statement descriptor reads OHVARA LEADS (the account prefix OHVARA + suffix LEADS).
//
//   POST (signed-in agent, Bearer JWT)
//     { action: 'set_spend', appts_cents, live_cents }  lead_spend_set (from tomorrow; the next nightly charge picks it
//                                                       up). Under $50 → 400 { code: 'min_daily' }; over the agent's
//                                                       max ($500) → 400 { code: 'max_daily' }.
//     { action: 'card_check' }                          reads the customer's default card from Stripe and records it
//                                                       (billing_card_saved: brand + last 4 only). Leads need one.
//     { action: 'pay_now' }                             after a card update: failed charges back to due, charged now.
//     { action: 'pause', paused }                       lead_spend_pause.
//     { action: 'plan_change', tier, daily_cents? }     P921 billing_plan_change. Up: the price difference (P990, no days) is
//                                                       charged now (a 'plan_upgrade' charge, run straight away) and
//                                                       the plan changes only when it's paid; declined → nothing
//                                                       changes. Down: from the next bill. Same plan: Undo.
//                                                       Busy → 409 { code: 'busy' }; over the band → 400 'over_plan'.
//   POST (pg_cron, header x-ohvara-cron)
//     { action: 'run' }                                 every 15 minutes: charges everything due, re-checks processing.
//
// Each charge is an off-session PaymentIntent on the customer's default card (saved through agent-billing; card numbers
// are only ever in Stripe). The idempotency key is the
// charge's key plus its attempt number, so a crash and a re-run never charge twice; a retry after a decline is a new
// attempt. Statement descriptor suffix "LEADS" (shows as OHVARA LEADS).
//
// P933 LIVE CHARGING: an sk_test_ key charges as before (test mode). A live key (sk_live_ / rk_live_) charges only
// while Admin > Settings > Billing > Live charging is on (billing_settings.live_charging, default off; turning it on is
// Brayden's yes). Off: nothing is charged or sent to Stripe; charges stay due. A livemode PaymentIntent is accepted
// only while live charging is on. Test accounts (profiles.is_demo) are never claimed (lead_spend_claim_charges).
//
// P933 actions (signed-in agent):
//     { action: 'signup_quote', tier, daily_cents }     billing_signup_quote: setup + first month + first paid days + booking desk.
//     { action: 'signup', tier, daily_cents }           billing_signup_start, then the charge runs straight away:
//                                                       { status: paid | failed | processing | due, skipped? }.
//   P955 (signed-in agent): signup_quote / signup take products: ['leads'|'servicing'|'reactivation', ...] (any mix;
//                                                       reactivation only = no charge, status paid at once).
//                           { action: 'product_add', product, tier?, daily_cents? }  billing_product_add, then the charge
//                                                       runs straight away (reactivation: added, no charge).
//   P952 (signed-in agent): { action: 'reactivation_pay', list_id }  reactivation_charge_start (the agent's own unpaid
//                                                       list: $2 x callable leads, one charge, OHVARA LEADS), then the
//                                                       charge runs straight away: { status: paid | failed | processing | due }.
//                                                       On a live key it needs recovery_config.reactivation_live too.
//   Cron 'run' also pays back what the reactivation scrub took off a paid list (reactivation_refunds_due), on the
//   same PaymentIntent, idempotent per list and amount.
//   P957: uploading a list is free. P1157: no per-appointment charge any more; campaigns need the weekly plan
//   'reactivation_delivery' charge made by the database (reactivation_bill), which pg_net hands straight to
//     cron { action: 'reactivation_charge', agent_id }  runs that agent's due charges now (the 15-minute 'run' is the
//                                                       fallback). The lead shows only once it's paid (269).
//   'reactivation_pay' is retired (410 retired). Instead, signed-in agent:
//     { action: 'reactivation_start', list_id, pi? }    the card check, then reactivation_start_list (free):
//        default card -> not prepaid -> its fingerprint not on another account -> a $1 hold (manual capture, 3-D Secure
//        when the bank asks, Stripe Radar on) released at once. 3-D Secure: { code: 'needs_action', client_secret, pi }
//        -> the portal runs stripe.handleNextAction and calls again with pi. Every check is kept (reactivation_cards).
//   A transfer reported under 30 s after it was charged is paid back like the scrub refunds (delivery_id rows).
//   Admin: { action: 'live_check' }                     $1 on the admin's own saved card, refunded straight away. Runs on a
//                                                       test or a live key (Brayden's yes in chat); shows in Revenue.
//
// P1160 — paid inside the portal, never "Add a card first". A purchase by an agent with no card makes its charge
// 'awaiting' (324). The portal's payment window then:
//     { action: 'pay_open', charge_id }    an on-session PaymentIntent for exactly that charge (card, Apple Pay, Google Pay;
//                                          setup_future_usage off_session when it bills again later) → { client_secret,
//                                          publishable_key, amount_cents, words }. The page confirms it in Stripe's
//                                          Payment Element (3-D Secure as Stripe's in-page pop-up, redirect only if required,
//                                          never for card payments).
//     { action: 'pay_check', charge_id }   re-reads the PaymentIntent from Stripe (never the page's word): succeeded → the
//                                          charge is paid (the product turns on as an off-session charge would), the card
//                                          becomes the customer's default and is recorded (billing_card_saved).
//     { action: 'pay_cancel', charge_id }  the window was closed: if Stripe says it was paid after all, recorded paid;
//                                          otherwise the PaymentIntent and the charge are cancelled and nothing turns on.
//   signup / product_add answer { status: 'pay', charge_id } when the charge waits for the window.
//   Cron 'run' also re-reads every awaiting PaymentIntent (billing_pay_awaiting): paid → recorded; 24 h unpaid → cancelled.
//   agent-billing's webhook (payment_intent.succeeded, metadata pay_here) uses the same payFinish.

import { type Stripe, StripeError } from '../_shared/fulfillmentPayouts.ts'
import { endPayment } from '../_shared/stopCharges.ts'

export type Charge = {
  id: string; agent_id: string; key: string
  kind: 'weekly' | 'change' | 'va_cost' | 'nightly' | 'plan_upgrade' | 'signup' | 'plan_month' | 'live_check' | 'reactivation' | 'product_add' | 'reactivation_delivery' | 'dialer_month' | 'dialer_overage' | 'agency_month' | 'agency_sponsor'; amount_cents: number
  team_id?: string | null; payer_id?: string | null
  attempts: number; stripe_pi: string | null; week_start: string; note: string | null; customer: string | null; recheck: boolean
  status?: string; pay_here?: boolean
  gone?: boolean   // P1272: whoever pays it deleted their account (407)
  for_day?: string | null; spend_cents?: number | null; fee_cents?: number | null
  note?: string | null; tier_to?: string | null
  setup_cents?: number | null; plan_cents?: number | null; extra_cents?: number | null
}

export type Store = {
  userFromJwt(jwt: string): Promise<string | null>
  cronOk(secret: string): Promise<boolean>
  isAdmin(id: string): Promise<boolean>
  // A service-role RPC. Throws { message, hint?, code? } like PostgREST.
  rpc(name: string, args: Record<string, unknown>): Promise<any>
}

export const isTestKey = (key: string | undefined) => !!key && (key.startsWith('sk_test_') || key.startsWith('rk_test_'))
export const isLiveKey = (key: string | undefined) => !!key && (key.startsWith('sk_live_') || key.startsWith('rk_live_'))
// May this key charge right now? Test: yes. Live: only with the Admin switch on (P933).
export async function chargingAllowed(store: Store, key: string | undefined): Promise<{ ok: boolean; live: boolean }> {
  if (isTestKey(key)) return { ok: true, live: false }
  if (!isLiveKey(key)) return { ok: false, live: false }
  return { ok: (await store.rpc('billing_live_charging', {})) === true, live: true }
}

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const cents = (v: unknown) => (Number.isInteger(v) && (v as number) >= 0 && (v as number) <= 100000 ? (v as number) : null)

// What one Stripe answer means for the charge.
export function outcomeOf(pi: any, liveOk = false): { status: 'paid' | 'processing' | 'failed'; failure?: string } {
  if (pi?.livemode && !liveOk) return { status: 'failed', failure: 'Live payments are off (test mode only)' }
  switch (pi?.status) {
    case 'succeeded': return { status: 'paid' }
    case 'processing': return { status: 'processing' }
    case 'requires_action': return { status: 'failed', failure: 'Your bank wants you to confirm this payment. Update your card to try again.' }
    default: return { status: 'failed', failure: pi?.last_payment_error?.message || 'The payment was declined' }
  }
}

export const DESCRIPTOR_SUFFIX = 'LEADS'
// P921: a plan upgrade shows as OHVARA PLAN, its line "Upgrade to Pro, 15 days".
// P933: the monthly plan shows as OHVARA PLAN too; the sign-up as OHVARA LEADS, the live check as OHVARA CHECK.
// P1130: the Dialer add-on (month and extra time) shows as OHVARA DIALER.
// P1131: the Agency plan ($299) and what an owner pays for his agents show as OHVARA TEAM, on the owner's card.
export const suffixOf = (c: Charge) => (c.kind === 'agency_month' || c.kind === 'agency_sponsor' ? 'TEAM' : c.kind === 'dialer_month' || c.kind === 'dialer_overage' ? 'DIALER' : c.kind === 'plan_upgrade' || c.kind === 'plan_month' ? 'PLAN' : c.kind === 'live_check' ? 'CHECK' : DESCRIPTOR_SUFFIX)
const usd = (cents: number | null | undefined) => `$${((cents ?? 0) / 100).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
// P1116: a plan key from the price book (v4: 'leads'; v3: starter/growth/pro). The shape is checked here; the database
// checks it against the agent's book (bad_tier) so a new price book never needs this file changed.
export const isTierKey = (t: unknown) => typeof t === 'string' && /^[a-z][a-z_]{1,19}$/.test(t) && t !== 'servicing'

// The receipt line. P933: the fee (P1116: 10%) is the "booking desk", never a bare "+ 10%".
export const words = (c: Charge) =>
  c.kind === 'plan_upgrade' ? (c.note || `Upgrade to ${c.tier_to}`)
  : c.kind === 'va_cost' ? 'Team time (pilot)'
    : c.kind === 'nightly' ? `Lead spend for ${c.for_day}: ${usd(c.spend_cents)} to your ads${c.fee_cents ? ` + ${usd(c.fee_cents)} booking desk` : ''}`
      : c.kind === 'signup' || c.kind === 'plan_month' || c.kind === 'product_add' ? (c.note || 'Ohvara plan')
        : c.kind === 'live_check' ? 'Ohvara live check ($1, refunded)'
          : c.kind === 'reactivation' || c.kind === 'reactivation_delivery' ? (c.note || 'Reactivation')
          : c.kind === 'dialer_month' ? (c.note || 'Ohvara Dialer, one month')
          : c.kind === 'dialer_overage' ? (c.note || 'Ohvara Dialer, extra time')
          : c.kind === 'agency_month' ? (c.note || 'Ohvara Agency plan, one month')
          : c.kind === 'agency_sponsor' ? (c.note || 'Paid for your team')
          : c.kind === 'change' ? 'Lead spend (raised this week)' : 'Lead spend, week of ' + c.week_start
// Which catalog product a charge belongs to (P933 stripe_catalog), for Stripe's own reports.
export const productOf = (c: Charge) =>
  c.kind === 'signup' || c.kind === 'product_add' ? 'ohvara_signup' : c.kind === 'plan_month' || c.kind === 'plan_upgrade' ? `ohvara_plan_${c.tier_to || 'servicing'}`
    : c.kind === 'live_check' ? 'ohvara_live_check' : c.kind === 'reactivation' || c.kind === 'reactivation_delivery' ? 'ohvara_reactivation'
    : c.kind === 'dialer_month' || c.kind === 'dialer_overage' ? 'ohvara_dialer'
    : c.kind === 'agency_month' ? 'ohvara_agency' : c.kind === 'agency_sponsor' ? 'ohvara_agency_team' : 'ohvara_lead_spend'

// P1135: when the money from a payment lands in our Stripe balance (the balance transaction's available_on, a UTC date).
// Fresh leads go live the day after it lands. Only the start payments need it (sign-up, adding Fresh leads), and
// only when they carry lead spend. Any trouble reading it gives null: the database then estimates 2 business days.
export const needsLanding = (c: Charge) => (c.kind === 'signup' || c.kind === 'product_add') && (c.spend_cents ?? 0) > 0
export async function fundsLandOn(stripe: Stripe, pi: any): Promise<string | null> {
  try {
    let bt = pi?.latest_charge?.balance_transaction
    if (!bt?.available_on) {
      const id = typeof pi?.latest_charge === 'string' ? pi.latest_charge : pi?.latest_charge?.id
      if (!id) return null
      bt = (await stripe('GET', `charges/${id}`, { 'expand[]': 'balance_transaction' }))?.balance_transaction
    }
    const t = Number(bt?.available_on)
    return Number.isFinite(t) && t > 0 ? new Date(t * 1000).toISOString().slice(0, 10) : null
  } catch { return null }
}

// P1272: whoever pays this deleted their account, so no payment is ever made for it. One that was on its way when they
// did is looked up: gone through -> recorded (the database tells an admin); still on its way -> read again next run;
// anything else -> cancelled at Stripe, and the database turns 'failed' into 'cancelled' without a word to anyone.
async function endGone(store: Store, stripe: Stripe, c: Charge) {
  try {
    let pi: any = null
    try {
      if (c.stripe_pi) pi = await stripe('GET', `payment_intents/${c.stripe_pi}`)
      // The answer never reached us: Stripe has it under this charge's id, if it was made at all.
      else if (c.customer) pi = ((await stripe('GET', 'payment_intents', { customer: c.customer, limit: 100 }))?.data ?? []).find((p: any) => p?.metadata?.charge_id === c.id) ?? null
    } catch (e) {
      if (!(e instanceof StripeError && (e.status === 404 || e.code === 'resource_missing'))) throw e
    }
    const was = pi ? await endPayment(stripe, pi) : 'canceled'
    if (was === 'processing') return { left: c.id, gone: true }
    const status = was === 'succeeded' ? 'paid' : 'failed'
    const said = await store.rpc('lead_spend_charge_result', { p_id: c.id, p_status: status, p_pi: pi?.id ?? c.stripe_pi ?? null, p_failure: status === 'paid' ? null : 'Account deleted' })
    return { ...(said || {}), status: said?.status ?? status, gone: true, pi: pi?.id ?? null }
  } catch (e) {
    return { left: c.id, gone: true, error: String((e as Error)?.message || e) }
  }
}

async function chargeOne(store: Store, stripe: Stripe, c: Charge, liveOk = false) {
  if (c.gone) return endGone(store, stripe, c)
  let pi: any = null
  try {
    if (c.recheck && c.stripe_pi) {
      pi = await stripe('GET', `payment_intents/${c.stripe_pi}`)
    } else {
      if (!c.customer) return store.rpc('lead_spend_charge_result', { p_id: c.id, p_status: 'failed', p_failure: 'No card on file' })
      const customer = await stripe('GET', `customers/${c.customer}`)
      const method = customer?.invoice_settings?.default_payment_method
      const pm = typeof method === 'string' ? method : method?.id
      if (!pm) return store.rpc('lead_spend_charge_result', { p_id: c.id, p_status: 'failed', p_failure: 'No card on file' })
      pi = await stripe('POST', 'payment_intents', {
        amount: c.amount_cents, currency: 'usd', customer: c.customer, payment_method: pm,
        off_session: true, confirm: true, description: words(c), statement_descriptor_suffix: suffixOf(c),
        payment_method_types: ['card'],
        metadata: { ohvara: 'lead_spend', charge_id: c.id, agent_id: c.agent_id, kind: c.kind, week_start: c.week_start,
          for_day: c.for_day ?? '', spend_cents: String(c.spend_cents ?? ''), fee_cents: String(c.fee_cents ?? ''), tier_to: c.tier_to ?? '',
          setup_cents: String(c.setup_cents ?? ''), plan_cents: String(c.plan_cents ?? ''), extra_cents: String(c.extra_cents ?? ''),
          product: productOf(c) },
      }, { idempotencyKey: `lead_spend:${c.key}:${c.attempts}` })
    }
  } catch (e) {
    if (e instanceof StripeError) {
      // A decline comes back as an error that still names the PaymentIntent.
      const err = (e as StripeError).raw || {}
      return store.rpc('lead_spend_charge_result', {
        p_id: c.id, p_status: 'failed', p_pi: err.payment_intent?.id ?? null, p_failure: err.message || e.message || 'The payment was declined',
      })
    }
    // Network or Stripe outage: leave it processing; the next run retries with the same idempotency key.
    return { left: c.id, error: String((e as Error)?.message || e) }
  }
  const o = outcomeOf(pi, liveOk)
  if (o.status === 'paid' && needsLanding(c)) {
    const on = await fundsLandOn(stripe, pi)
    // never let this stop the result being recorded (the money is already taken)
    if (on) await Promise.resolve(store.rpc('lead_spend_funds_landing', { p_id: c.id, p_available_on: on })).catch(() => null)
  }
  const r = await store.rpc('lead_spend_charge_result', { p_id: c.id, p_status: o.status, p_pi: pi?.id ?? null, p_failure: o.failure ?? null })
  // P1160: a window payment that was still processing, now paid: its card is saved like any window payment.
  if (o.status === 'paid' && c.pay_here && pi) await Promise.resolve(saveCard(store, stripe, c.payer_id || c.agent_id, c.customer, pi)).catch(() => null)
  return { ...(r || {}), status: r?.status ?? o.status, pi: pi?.id ?? null, failure: o.failure ?? null }
}

export async function runCharges(store: Store, stripe: Stripe | null, key: string | undefined, agent: string | null = null) {
  if (!stripe) return { skipped: 'Stripe not set up', charged: 0 }
  const gate = await chargingAllowed(store, key)
  if (!gate.ok) return { skipped: gate.live ? 'live charging is off' : 'no Stripe key', charged: 0 }
  const claimed: Charge[] = (await store.rpc('lead_spend_claim_charges', { p_limit: 25, p_agent: agent })) || []
  const results = []
  for (const c of claimed) results.push({ id: c.id, result: await chargeOne(store, stripe, c, gate.live) })
  return { charged: claimed.length, results }
}

// P952: what the reactivation scrub took off a paid list goes back on the same PaymentIntent (removed numbers are free).
export async function reactivationRefunds(store: Store, stripe: Stripe | null, key: string | undefined) {
  if (!stripe) return { skipped: 'Stripe not set up', refunded: 0 }
  const gate = await chargingAllowed(store, key)
  if (!gate.ok) return { skipped: gate.live ? 'live charging is off' : 'no Stripe key', refunded: 0 }
  const got = await store.rpc('reactivation_refunds_due', {})
  const due: { list_id?: string; delivery_id?: string; charge_id: string; pi: string; cents: number; key: string }[] = Array.isArray(got) ? got : []
  let refunded = 0
  for (const r of due) {
    if (!(r.cents > 0) || !r.pi) continue
    try {
      // P957: a delivered live call that turned out under 30 s is paid back the same way.
      const meta = r.delivery_id ? { ohvara: 'reactivation_short_transfer', delivery_id: r.delivery_id, charge_id: r.charge_id }
        : { ohvara: 'reactivation_scrub', list_id: r.list_id, charge_id: r.charge_id }
      await stripe('POST', 'refunds', { payment_intent: r.pi, amount: r.cents, metadata: meta }, { idempotencyKey: r.key })
      if (r.delivery_id) await store.rpc('reactivation_delivery_refunded', { p_delivery: r.delivery_id, p_cents: r.cents })
      else await store.rpc('reactivation_refunded', { p_list: r.list_id, p_cents: r.cents })
      refunded++
    } catch { /* left due; the next run tries again with the same key */ }
  }
  return { refunded }
}

// The $1 live check: charged on the admin's own saved card (any key; Brayden's yes in chat), then refunded in full.
export async function liveCheck(store: Store, stripe: Stripe, key: string | undefined, me: string) {
  const { charge_id } = await store.rpc('billing_live_check_start', { p_admin: me })
  const claimed: Charge[] = (await store.rpc('lead_spend_claim_charges', { p_limit: 5, p_agent: me })) || []
  const c = claimed.find(x => x.id === charge_id)
  if (!c) return { status: 'due', refunded: false }
  const r: any = await chargeOne(store, stripe, c, isLiveKey(key))
  const status = r?.status ?? 'processing'
  let refunded = false
  if (status === 'paid' && r?.pi) {
    await stripe('POST', 'refunds', { payment_intent: r.pi, metadata: { ohvara: 'live_check', charge_id: c.id } }, { idempotencyKey: `live_check_refund:${c.id}` })
    await store.rpc('billing_charge_refunded', { p_id: c.id, p_cents: c.amount_cents })
    refunded = true
  }
  return { status, refunded, mode: isLiveKey(key) ? 'live' : 'test', failure: r?.failure ?? null }
}

// -- P957: the card check before a reactivation list starts --------------------------------------------------------
// Nobody gets leads without a real, chargeable card: not prepaid/gift, not already backing another account, and a $1
// hold that clears (the bank's 3-D Secure when it asks; Radar decides like any payment). The hold is released at once.
// Returns { ok: true, card } or { ok: false, code, error, client_secret?, pi? }.
export const CHECK_CENTS = 100
// P1160: never "Add a card first". The card is saved when they pay for the Dialer + Text campaign in the portal.
export const NO_CARD_YET = 'Start your Dialer + Text campaign first. Paying for it saves your card.'
const ucBrand = (b: unknown) => { const x = String(b || 'Card'); return x.charAt(0).toUpperCase() + x.slice(1) }
export async function reactivationCardCheck(store: Store, stripe: Stripe, key: string | undefined, me: string, piId: string | null = null) {
  const off = { ok: false, code: 'reactivation_off', error: 'Reactivation opens soon. Nothing was charged.' }
  const gate = await chargingAllowed(store, key)
  if (!gate.ok) return off
  if (gate.live && (await store.rpc('reactivation_is_live', {})) !== true) return off
  const record = (pm: any, status: string, failure: string | null = null) => store.rpc('reactivation_card_record', {
    p_agent: me, p_pm: pm?.id ?? null, p_fingerprint: pm?.card?.fingerprint ?? null, p_funding: pm?.card?.funding ?? null,
    p_brand: pm?.card?.brand ?? null, p_last4: pm?.card?.last4 ?? null, p_status: status, p_failure: failure })
  const customer = await store.rpc('billing_customer_of', { p_agent: me })
  if (!customer) { await record(null, 'no_card'); return { ok: false, code: 'no_card', error: NO_CARD_YET } }
  const cu = await stripe('GET', `customers/${customer}`)
  const method = cu?.invoice_settings?.default_payment_method
  const pmId = typeof method === 'string' ? method : method?.id
  if (!pmId) { await record(null, 'no_card'); return { ok: false, code: 'no_card', error: NO_CARD_YET } }
  const pm = typeof method === 'object' && method?.card ? method : await stripe('GET', `payment_methods/${pmId}`)
  if (pm?.type && pm.type !== 'card') { await record(pm, 'no_card'); return { ok: false, code: 'no_card', error: 'Add a credit or debit card.' } }
  const label = `${ucBrand(pm?.card?.brand)} ending ${pm?.card?.last4 || '••••'}`
  if (pm?.card?.funding === 'prepaid') {
    await record(pm, 'prepaid', 'Prepaid card')
    return { ok: false, code: 'prepaid', error: `Prepaid and gift cards can't be used for reactivation. Add a credit or debit card. (${label})` }
  }
  if (await store.rpc('reactivation_card_shared', { p_agent: me, p_fingerprint: pm?.card?.fingerprint ?? null })) {
    await record(pm, 'shared', 'On another account')
    return { ok: false, code: 'shared_card', error: 'This card is already on another Ohvara account. Use a different card, or contact us.' }
  }
  let pi: any
  try {
    if (piId) {
      // After 3-D Secure in the portal: the same hold, read back (it must be ours, for this agent).
      pi = await stripe('GET', `payment_intents/${piId}`)
      if (pi?.metadata?.ohvara !== 'reactivation_card_check' || pi?.metadata?.agent_id !== me) return { ok: false, code: 'bad_check', error: 'Start the card check again.' }
    } else {
      pi = await stripe('POST', 'payment_intents', {
        amount: CHECK_CENTS, currency: 'usd', customer, payment_method: pm.id, capture_method: 'manual', confirm: true,
        payment_method_types: ['card'], payment_method_options: { card: { request_three_d_secure: 'automatic' } },
        description: 'Ohvara card check ($1 hold, released)', statement_descriptor_suffix: 'CHECK',
        metadata: { ohvara: 'reactivation_card_check', agent_id: me, product: 'ohvara_reactivation' },
      }, { idempotencyKey: `react_card:${me}:${pm.id}:${Math.floor(Date.now() / 600000)}` })
    }
  } catch (e) {
    if (e instanceof StripeError) {
      const msg = (e as StripeError).message || 'The card was declined.'
      await record(pm, 'declined', msg)
      return { ok: false, code: 'declined', error: `${msg} Try another card.` }
    }
    throw e
  }
  if (pi?.livemode && !gate.live) { await record(pm, 'declined', 'Live card on test mode'); return { ok: false, code: 'declined', error: 'Live payments are off (test mode only).' } }
  if (pi?.status === 'requires_action') {
    await record(pm, 'needs_action', 'Bank asked to confirm')
    return { ok: false, code: 'needs_action', error: 'Your bank wants you to confirm the card.', client_secret: pi.client_secret, pi: pi.id }
  }
  if (pi?.status !== 'requires_capture' && pi?.status !== 'succeeded') {
    const msg = pi?.last_payment_error?.message || 'The card was declined.'
    await record(pm, 'declined', msg)
    return { ok: false, code: 'declined', error: `${msg} Try another card.` }
  }
  // Passed: release the hold (the $1 never stays on the card).
  try { if (pi.status === 'requires_capture') await stripe('POST', `payment_intents/${pi.id}/cancel`, {}, { idempotencyKey: `react_card_release:${pi.id}` }) }
  catch { /* an uncaptured hold falls off by itself within 7 days */ }
  await record(pm, 'ok')
  return { ok: true, card: label }
}

// The customer's default card, as words ("Visa ending 4242"), or null. Never the number.
export async function cardOf(stripe: Stripe, customer: string | null): Promise<string | null> {
  if (!customer) return null
  const cu = await stripe('GET', `customers/${customer}`)
  const method = cu?.invoice_settings?.default_payment_method
  const id = typeof method === 'string' ? method : method?.id
  if (!id) return null
  const pm = typeof method === 'object' && method?.card ? method : await stripe('GET', `payment_methods/${id}`)
  if (pm?.type && pm.type !== 'card') return null
  const brand = String(pm?.card?.brand || 'Card')
  return `${brand.charAt(0).toUpperCase()}${brand.slice(1)} ending ${pm?.card?.last4 || '••••'}`
}

// P955: the products picked (leads, servicing, reactivation). null = not sent (the P933 way); false = not valid.
export function productsOf(v: unknown): string[] | null | false {
  if (v == null) return null
  if (!Array.isArray(v) || !v.length || v.length > 3) return false
  return v.every(x => ['leads', 'servicing', 'reactivation'].includes(x as string)) ? [...new Set(v as string[])] : false
}

export async function handle(req: Request, store: Store, stripe: Stripe | null, key: string | undefined, pk?: string): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  let body: any = {}
  try { body = await req.json() } catch { return json({ error: 'Bad JSON' }, 400) }

  const cron = req.headers.get('x-ohvara-cron')
  if (cron) {
    if (!(await store.cronOk(cron))) return json({ error: 'Not allowed' }, 401)
    // P957: a delivered appointment or live call charges straight away (269 reactivation_bill -> pg_net).
    if (body.action === 'reactivation_charge') {
      if (typeof body.agent_id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.agent_id)) return json({ error: 'agent_id' }, 400)
      return json(await runCharges(store, stripe, key, body.agent_id))
    }
    if (body.action !== 'run') return json({ error: 'Unknown action' }, 400)
    const ran = await runCharges(store, stripe, key)
    return json({ ...ran, refunds: await reactivationRefunds(store, stripe, key), windows: await payAwaitingSweep(store, stripe, key) })
  }

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  const me = jwt ? await store.userFromJwt(jwt) : null
  if (!me) return json({ error: 'Not signed in' }, 401)

  try {
    switch (body.action) {
      case 'set_spend': {
        const a = cents(body.appts_cents), l = cents(body.live_cents)
        if (a == null || l == null) return json({ error: 'Spend must be whole cents, $0 to $1,000 a day' }, 400)
        const set = await store.rpc('lead_spend_set', { p_appts_cents: a, p_live_cents: l, p_agent: me })
        const charged = set?.charge_id ? await runCharges(store, stripe, key, me) : null
        return json({ ...set, charged })
      }
      case 'card_check': {
        // Reading the card charges nothing, so it works on either key (P933).
        if (!stripe) return json({ card: null, skipped: 'Stripe not set up' })
        const customer = await store.rpc('billing_customer_of', { p_agent: me })
        const label = await cardOf(stripe, customer)
        await store.rpc('billing_card_saved', { p_agent: me, p_label: label })
        return json({ card: label })
      }
      case 'pay_now': {
        const retried = await store.rpc('lead_spend_retry', { p_agent: me })
        return json({ retried, charged: await runCharges(store, stripe, key, me) })
      }
      case 'plan_change': {
        if (!isTierKey(body.tier)) return json({ error: 'Pick a plan' }, 400)
        const d = body.daily_cents == null ? null : cents(body.daily_cents)
        if (body.daily_cents != null && d == null) return json({ error: 'Spend must be whole cents, $0 to $1,000 a day' }, 400)
        const q = await store.rpc('billing_plan_change', { p_tier: body.tier, p_daily_cents: d, p_agent: me })
        const charged = q?.charge_id ? await runCharges(store, stripe, key, me) : null
        const result = q?.charge_id ? (charged as any)?.results?.find((r: any) => r.id === q.charge_id)?.result?.status ?? 'due' : null
        return json({ ...q, charged, result })
      }
      case 'signup_quote': {
        const d = body.daily_cents == null ? null : cents(body.daily_cents)
        const products = productsOf(body.products)
        if (products === false) return json({ error: 'Pick Leads, Servicing or Reactivation' }, 400)
        return json(await store.rpc('billing_signup_quote', { p_tier: String(body.tier || ''), p_daily_cents: d, p_agent: me, p_products: products }))
      }
      case 'signup': {
        // P955: products = any mix of leads, servicing, reactivation (not sent = the P933 way: tier 'servicing' or a lead plan).
        const products = productsOf(body.products)
        if (products === false) return json({ error: 'Pick Leads, Servicing or Reactivation' }, 400)
        const leads = products ? products.includes('leads') : body.tier !== 'servicing'
        if (leads && !isTierKey(body.tier)) return json({ error: 'Pick a plan' }, 400)
        if (!products && !(isTierKey(body.tier) || body.tier === 'servicing')) return json({ error: 'Pick a plan' }, 400)
        const d = leads ? cents(body.daily_cents) : null
        if (leads && d == null) return json({ error: 'Spend must be whole cents, $0 to $1,000 a day' }, 400)
        // P941: a lead plan is charged only once the sign-up has everything the campaign needs (states + licence tick,
        // time zone, hours; save_signup_details). Nothing is charged while anything is missing.
        if (leads) {
          const missing = await store.rpc('signup_details_missing', { p_agent: me })
          if (Array.isArray(missing) && missing.length) {
            return json({ error: `Finish your details first: ${missing.join(', ')}. Nothing was charged.`, code: 'details_missing', missing }, 400)
          }
        }
        const q = await store.rpc('billing_signup_start', { p_tier: leads ? body.tier : 'servicing', p_daily_cents: d, p_agent: me, p_products: products })
        // Reactivation only: nothing to charge; the portal is open.
        if (q?.free) return json({ ...q, status: 'paid', failure: null, skipped: null })
        // P1160: no card yet → paid in the portal's window (pay_open), never charged off-session.
        if (q?.status === 'awaiting') return json({ ...q, status: 'pay', pay: true, failure: null, skipped: null })
        const charged: any = await runCharges(store, stripe, key, me)
        const mine = charged?.results?.find((r: any) => r.id === q.charge_id)?.result
        return json({ ...q, status: mine?.status ?? q.status ?? 'due', failure: mine?.failure ?? null, skipped: charged?.skipped ?? null })
      }
      case 'product_add': {
        // P955: add Leads or Servicing in Billing (charged now: setup when due, the full first month or the difference from Servicing (P990), the first days of leads);
        // Reactivation is added with no charge. Leads needs the sign-up details saved first (states, hours).
        if (!['leads', 'servicing', 'reactivation'].includes(body.product)) return json({ error: 'Pick a product' }, 400)
        const leads = body.product === 'leads'
        if (leads && !isTierKey(body.tier)) return json({ error: 'Pick a plan' }, 400)
        const d = leads ? cents(body.daily_cents) : null
        if (leads && d == null) return json({ error: 'Spend must be whole cents, $0 to $1,000 a day' }, 400)
        if (leads) {
          const missing = await store.rpc('signup_details_missing', { p_agent: me })
          if (Array.isArray(missing) && missing.length) {
            return json({ error: `Finish your details first: ${missing.join(', ')}. Nothing was charged.`, code: 'details_missing', missing }, 400)
          }
        }
        const q = await store.rpc('billing_product_add', { p_product: body.product, p_tier: leads ? body.tier : null, p_daily_cents: d, p_agent: me })
        if (q?.status === 'added') return json({ ...q, status: 'paid', failure: null, skipped: null })
        if (q?.status === 'awaiting') return json({ ...q, status: 'pay', pay: true, failure: null, skipped: null }) // P1160
        const charged: any = await runCharges(store, stripe, key, me)
        const mine = charged?.results?.find((r: any) => r.id === q.charge_id)?.result
        return json({ ...q, status: mine?.status ?? q.status ?? 'due', failure: mine?.failure ?? null, skipped: charged?.skipped ?? null })
      }
      case 'reactivation_pay':
        // P952's pay-per-list is retired (P957): lists are free; each delivered appointment or live call is charged.
        return json({ error: 'Lists are free to start. Campaigns run on your weekly Dialer + Text campaign.', code: 'retired' }, 410)
      case 'reactivation_start': {
        if (typeof body.list_id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.list_id)) return json({ error: 'Pick a list' }, 400)
        const pi = typeof body.pi === 'string' && /^pi_[A-Za-z0-9_]+$/.test(body.pi) ? body.pi : null
        if (!stripe) return json({ error: "Billing isn't set up yet.", code: 'reactivation_off' }, 503)
        // P1157: campaigns run on the weekly Dialer + Text campaign; no per-appointment charge. Off → start it first.
        if ((await store.rpc('dialer_plan_on', { p_agent: me })) === false) {
          return json({ error: 'Start the Dialer + Text campaign first. Your campaigns run on it.', code: 'no_weekly' }, 409)
        }
        const chk: any = await reactivationCardCheck(store, stripe, key, me, pi)
        if (!chk.ok) return json(chk, chk.code === 'needs_action' ? 202 : chk.code === 'reactivation_off' ? 409 : 402)
        const started = await store.rpc('reactivation_start_list', { p_list: body.list_id, p_agent: me })
        return json({ ok: true, card: chk.card, ...started })
      }
      case 'pay_open':
      case 'pay_check':
      case 'pay_cancel': {
        if (typeof body.charge_id !== 'string' || !/^[0-9a-f-]{36}$/.test(body.charge_id)) return json({ error: 'Which payment?' }, 400)
        if (!stripe) return json({ error: "Billing isn't set up yet. Nothing was charged.", code: 'payments_off' }, 503)
        const out: any = body.action === 'pay_open' ? await payOpen(store, stripe, key, me, body.charge_id, pk)
          : body.action === 'pay_check' ? await payCheck(store, stripe, key, me, body.charge_id)
            : await payCancel(store, stripe, key, me, body.charge_id)
        return json(out, out.code === 'gone' ? 410 : out.code === 'payments_off' ? 503 : 200)
      }
      case 'live_check': {
        if (!(await store.isAdmin(me))) return json({ error: 'Admins only' }, 403)
        if (!stripe) return json({ error: 'Stripe not set up' }, 503)
        return json(await liveCheck(store, stripe, key, me))
      }
      case 'pause':
        if (typeof body.paused !== 'boolean') return json({ error: 'paused must be true or false' }, 400)
        await store.rpc('lead_spend_pause', { p_paused: body.paused, p_agent: me })
        return json({ paused: body.paused })
      default:
        return json({ error: 'Unknown action' }, 400)
    }
  } catch (e: any) {
    if (['min_daily', 'max_daily', 'over_plan', 'servicing_only', 'bad_tier', 'no_products', 'bad_product', 'details_missing'].includes(e?.hint)) return json({ error: e.message, code: e.hint }, 400)
    if (['busy', 'test_account', 'comped', 'already_paid', 'no_card', 'empty', 'already_have', 'pending_removal', 'not_signed_up', 'card_owed', 'over_limit', 'retired', 'no_weekly'].includes(e?.hint)) return json({ error: e.message, code: e.hint }, 409)
    if (e?.code === '42501') return json({ error: e.message || 'Not allowed' }, 403)
    return json({ error: e?.message || 'Something went wrong' }, 500)
  }
}

// ── P1160: paid inside the portal ────────────────────────────────────────────────────────────────────────────────
// The charge the window pays: billing_pay_get (324) returns it only to the agent who pays it (or the owner it was
// handed to), with the payer's Stripe customer, email and name and whether the card is kept (save).
type PayCharge = Charge & { payer: string; email?: string | null; name?: string | null; save?: boolean; card?: string | null; status: string }
const idOf = (x: any): string | null => (typeof x === 'string' ? x : x?.id ?? null)
const GONE = { status: 'gone', code: 'gone', error: 'That payment is no longer open. Nothing was charged. Start again.' }

async function payCharge(store: Pick<Store, 'rpc'>, me: string, id: string): Promise<PayCharge | null> {
  const c = await store.rpc('billing_pay_get', { p_charge: id, p_agent: me })
  return c && c.id ? { ...c, customer: c.customer ?? null } : null
}

// After a window payment: the card it used becomes the customer's default (renewals, extra hours/texts, ad spend) when
// none is set yet, and its words are recorded for Billing ("Visa ending 4242"). One-time items (no setup_future_usage)
// keep nothing. Never throws past here: the money is already taken.
export async function saveCard(store: Pick<Store, 'rpc'>, stripe: Stripe, payer: string, customer: string | null, pi: any): Promise<string | null> {
  try {
    if (!customer || !pi?.setup_future_usage) return null
    const pm = idOf(pi.payment_method)
    if (!pm) return null
    const cu = await stripe('GET', `customers/${customer}`)
    if (!idOf(cu?.invoice_settings?.default_payment_method)) {
      await stripe('POST', `customers/${customer}`, { invoice_settings: { default_payment_method: pm } })
    }
    const label = await cardOf(stripe, customer)
    await store.rpc('billing_card_saved', { p_agent: payer, p_label: label })
    return label
  } catch { return null }
}

// Stripe's answer for a window payment → the charge. Only a PaymentIntent made for this charge counts.
export async function payFinish(store: Pick<Store, 'rpc'>, stripe: Stripe, c: PayCharge, pi: any, liveOk: boolean) {
  if (!pi || pi.metadata?.charge_id !== c.id) return { status: 'open' }
  if (c.status === 'paid') return { status: 'paid', card: c.card ?? null }
  if (c.status !== 'awaiting' && c.status !== 'processing') return GONE
  if (pi.livemode && !liveOk) return { status: 'open', failure: 'Live payments are off (test mode only).' }
  if (pi.status === 'succeeded') {
    if (needsLanding(c)) {
      const on = await fundsLandOn(stripe, pi)
      if (on) await Promise.resolve(store.rpc('lead_spend_funds_landing', { p_id: c.id, p_available_on: on })).catch(() => null)
    }
    await store.rpc('lead_spend_charge_result', { p_id: c.id, p_status: 'paid', p_pi: pi.id, p_failure: null })
    return { status: 'paid', card: await saveCard(store, stripe, c.payer, c.customer, pi) }
  }
  if (pi.status === 'processing') {
    // A slow payment: the 15-minute run re-reads it (recheck) and records it, card included.
    await store.rpc('lead_spend_charge_result', { p_id: c.id, p_status: 'processing', p_pi: pi.id, p_failure: null })
    return { status: 'processing' }
  }
  return { status: 'open', failure: pi.last_payment_error?.message ?? null }
}

export async function payOpen(store: Store, stripe: Stripe, key: string | undefined, me: string, id: string, pk?: string) {
  const gate = await chargingAllowed(store, key)
  if (!gate.ok) return { status: 'off', code: 'payments_off', error: "Payments aren't open yet. Nothing was charged." }
  if (!pk) return { status: 'off', code: 'payments_off', error: "Billing isn't fully set up yet. Nothing was charged." }
  const c = await payCharge(store, me, id)
  if (!c) return GONE
  if (c.status === 'paid') return { status: 'paid', card: c.card ?? null }
  if (c.status !== 'awaiting') return GONE
  let customer = c.customer
  if (!customer) {
    const cu = await stripe('POST', 'customers', { email: c.email || undefined, name: c.name || undefined, metadata: { ohvara: 'agent_billing', profile_id: c.payer } },
      { idempotencyKey: `ohvara_customer_pay:${c.payer}` })
    customer = cu.id
    await store.rpc('billing_customer_set', { p_agent: c.payer, p_customer: customer })
  }
  let pi: any = null
  if (c.stripe_pi) { try { pi = await stripe('GET', `payment_intents/${c.stripe_pi}`) } catch { pi = null } }
  if (pi?.status === 'succeeded' || pi?.status === 'processing') return payFinish(store, stripe, { ...c, customer }, pi, gate.live)
  if (!pi || pi.status === 'canceled' || pi.amount !== c.amount_cents || idOf(pi.customer) !== customer) {
    pi = await stripe('POST', 'payment_intents', {
      amount: c.amount_cents, currency: 'usd', customer,
      // Card only (Apple Pay and Google Pay are cards): renewals and the reactivation card check charge cards.
      payment_method_types: ['card'],
      ...(c.save ? { setup_future_usage: 'off_session' } : {}),
      description: words(c), statement_descriptor_suffix: suffixOf(c),
      metadata: { ohvara: 'lead_spend', pay_here: '1', charge_id: c.id, agent_id: c.agent_id, payer: c.payer, kind: c.kind,
        week_start: c.week_start, for_day: c.for_day ?? '', spend_cents: String(c.spend_cents ?? ''), fee_cents: String(c.fee_cents ?? ''),
        tier_to: c.tier_to ?? '', setup_cents: String(c.setup_cents ?? ''), plan_cents: String(c.plan_cents ?? ''), product: productOf(c) },
    }, { idempotencyKey: `pay_here:${c.key}:${c.amount_cents}:${pi?.id ?? 'first'}` })
    await store.rpc('billing_pay_pi', { p_charge: c.id, p_pi: pi.id })
  }
  return { status: 'open', client_secret: pi.client_secret, publishable_key: pk, amount_cents: c.amount_cents, words: words(c), save: !!c.save, live: !!pi.livemode }
}

export async function payCheck(store: Store, stripe: Stripe, key: string | undefined, me: string, id: string) {
  const c = await payCharge(store, me, id)
  if (!c) return GONE
  if (c.status === 'paid') return { status: 'paid', card: c.card ?? null }
  if (!c.stripe_pi) return { status: 'open' }
  const gate = await chargingAllowed(store, key)
  return payFinish(store, stripe, c, await stripe('GET', `payment_intents/${c.stripe_pi}`), gate.live)
}

// The window was closed. Stripe is asked first, so a payment that went through is never thrown away.
export async function payCancel(store: Pick<Store, 'rpc'> & Partial<Store>, stripe: Stripe, key: string | undefined, me: string, id: string) {
  const c = await payCharge(store, me, id)
  if (!c) return GONE
  if (c.status === 'paid') return { status: 'paid', card: c.card ?? null }
  if (c.status !== 'awaiting') return { status: c.status }
  if (c.stripe_pi) {
    const pi = await stripe('GET', `payment_intents/${c.stripe_pi}`)
    if (pi?.status === 'succeeded' || pi?.status === 'processing') {
      return payFinish(store, stripe, c, pi, (await chargingAllowed(store as Store, key)).live)
    }
    if (pi?.status !== 'canceled') {
      try { await stripe('POST', `payment_intents/${c.stripe_pi}/cancel`, {}, { idempotencyKey: `pay_here_cancel:${c.stripe_pi}` }) }
      catch (e) {
        // It went through between the two calls: record it instead.
        const again = await stripe('GET', `payment_intents/${c.stripe_pi}`)
        if (again?.status === 'succeeded' || again?.status === 'processing') return payFinish(store, stripe, c, again, (await chargingAllowed(store as Store, key)).live)
        throw e
      }
    }
  }
  await store.rpc('billing_pay_cancel', { p_charge: c.id, p_agent: me })
  return { status: 'cancelled' }
}

// Cron: every awaiting PaymentIntent re-read (a payment the page never reported is still recorded); 24 h unpaid → cancelled.
export async function payAwaitingSweep(store: Store, stripe: Stripe | null, key: string | undefined) {
  if (!stripe) return { skipped: 'Stripe not set up' }
  const gate = await chargingAllowed(store, key)
  if (!gate.ok) return { skipped: gate.live ? 'live charging is off' : 'no Stripe key' }
  const got = await store.rpc('billing_pay_awaiting', { p_limit: 50 })
  const rows: { id: string; pi: string; payer: string; expired: boolean }[] = Array.isArray(got) ? got : []
  let paid = 0, cancelled = 0
  for (const r of rows) {
    try {
      const c = await payCharge(store, r.payer, r.id)
      if (!c || !c.stripe_pi) continue
      const pi = await stripe('GET', `payment_intents/${c.stripe_pi}`)
      const out: any = await payFinish(store, stripe, c, pi, gate.live)
      if (out.status === 'paid') { paid++; continue }
      if (r.expired && out.status === 'open') { if ((await payCancel(store, stripe, key, r.payer, r.id)).status === 'cancelled') cancelled++ }
    } catch { /* left for the next run */ }
  }
  return { checked: rows.length, paid, cancelled }
}
