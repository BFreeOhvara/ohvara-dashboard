// P1272 — nobody is charged after they delete their account.
// delete-account runs stopCharges() before anything is deleted; lead-spend uses endPayment() for a payment that was
// already on its way when they did. The database holds its own side (migration 407): no renewal, no new charge.
import { type Stripe, StripeError } from './fulfillmentPayouts.ts'

export type AtStripe = { customer: string | null; subscription: string | null }
export type Stopped = { plans: number; cards: number; payments: number }

// A payment that can still go through once somebody (the bank, the page, us) does something.
export const WAITING = ['requires_payment_method', 'requires_confirmation', 'requires_action', 'requires_capture']
const SCHEDULED = ['not_started', 'active']
const OVER = ['canceled', 'incomplete_expired']

const missing = (e: unknown) => e instanceof StripeError && (e.status === 404 || e.code === 'resource_missing')

// Newest first, every page (2,000 at most). A customer Stripe doesn't know has nothing to stop.
async function all(stripe: Stripe, path: string, params: Record<string, unknown> = {}): Promise<any[]> {
  const out: any[] = []
  for (let page = 0; page < 20; page++) {
    let got: any
    try { got = await stripe('GET', path, { ...params, limit: 100, ...(out.length ? { starting_after: out[out.length - 1].id } : {}) }) }
    catch (e) { if (missing(e)) return out; throw e }
    const rows: any[] = got?.data ?? []
    out.push(...rows)
    if (!got?.has_more || !rows.length) break
  }
  return out
}

// Ends one thing. True: we ended it. False: it was over already. When Stripe says no it's read again, never guessed from
// the words of the error, and if it's still running this throws.
async function end(stripe: Stripe, act: () => Promise<unknown>, path: string, over: (x: any) => boolean): Promise<boolean> {
  try { await act(); return true } catch (e) {
    if (missing(e)) return false
    if (!(e instanceof StripeError) || !over(await stripe('GET', path))) throw e
    return false
  }
}

// What became of a payment that was still waiting: 'canceled', or 'succeeded' / 'processing' when it went through first.
export async function endPayment(stripe: Stripe, pi: any): Promise<string> {
  if (!WAITING.includes(pi?.status)) return pi?.status ?? 'canceled'
  const path = `payment_intents/${pi.id}`
  try { await stripe('POST', `${path}/cancel`, { cancellation_reason: 'requested_by_customer' }); return 'canceled' } catch (e) {
    if (missing(e)) return 'canceled'
    if (!(e instanceof StripeError)) throw e
    const now = await stripe('GET', path)
    if (WAITING.includes(now?.status)) throw e
    return now.status
  }
}

// Everything at Stripe that could still take their money. Throws when Stripe can't be reached, so the delete waits.
// Safe to run twice. The customer stays there with its payments: pay records are kept.
export async function stopCharges(stripe: Stripe, at: AtStripe, now = Date.now()): Promise<Stopped> {
  const done: Stopped = { plans: 0, cards: 0, payments: 0 }
  const { customer, subscription } = at
  // 1. Every plan ends now, with no bill for it and nothing given back for time already paid (a schedule's cancel does
  //    both unless it's told not to). Ending a plan also stops its open bills from being collected.
  if (customer) {
    for (const s of await all(stripe, 'subscription_schedules', { customer })) {
      if (SCHEDULED.includes(s.status) && await end(stripe, () => stripe('POST', `subscription_schedules/${s.id}/cancel`, { invoice_now: false, prorate: false }),
        `subscription_schedules/${s.id}`, x => !SCHEDULED.includes(x?.status))) done.plans++
    }
  }
  const plans = new Set<string>(customer ? (await all(stripe, 'subscriptions', { customer })).filter(s => !OVER.includes(s.status)).map(s => s.id) : [])
  if (subscription) plans.add(subscription)
  for (const id of plans) if (await end(stripe, () => stripe('DELETE', `subscriptions/${id}`), `subscriptions/${id}`, x => OVER.includes(x?.status))) done.plans++
  if (!customer) return done
  // 2. Every saved card comes off, so a charge that's already on its way has nothing to use. Before the payments: after
  //    this no new one can start.
  for (const pm of await all(stripe, `customers/${customer}/payment_methods`)) {
    if (await end(stripe, () => stripe('POST', `payment_methods/${pm.id}/detach`, {}), `payment_methods/${pm.id}`, x => !x?.customer)) done.cards++
  }
  // 3. A payment still waiting (a window left open, a bank's question, a card that was declined) is cancelled. A plan's
  //    own bills went with the plan.
  const waiting = (await all(stripe, 'payment_intents', { customer, created: { gte: Math.floor(now / 1000) - 35 * 86400 } })).filter(p => WAITING.includes(p.status) && !p.invoice)
  for (let i = 0; i < waiting.length; i += 8) {
    done.payments += (await Promise.all(waiting.slice(i, i + 8).map(p => endPayment(stripe, p)))).filter(s => s === 'canceled').length
  }
  return done
}
