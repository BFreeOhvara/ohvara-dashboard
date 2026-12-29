// Prompt 775 — Delete my account (Apple guideline 5.1.1(v)), for agents and
// Fulfillment, from the app or the website. Admins can't delete themselves
// here. Order matters:
//   1. an agent's Stripe plan is cancelled now (if Stripe can't be reached,
//      nothing is deleted: never leave someone billed with no account).
//      P1272, for whoever account_stop_on (407) says: everything there that
//      could still charge them stops, whatever they pay for (stopCharges);
//   2. P1260: the files they gave us leave storage (recruit files, license
//      photos, bug screenshots, their photo). First, because the rows that say
//      where they are go in the next step. If they can't be removed, nothing
//      else is;
//   3. account_delete() (migration 279) and its clean-up (397) remove their
//      personal data and messages, anonymise the profile, keep pay / call
//      records, and tell the admins (bell + email). 407 ends their Dialer and
//      the team they run in the same step. Then Stripe once more: a payment
//      can have started in between;
//   4. their profile photo is removed from storage (for anyone step 2 is
//      still off for);
//   5. the login is deleted (soft: the auth row stays, scrambled, so records
//      that point at the id keep working; nobody can sign in with it). An
//      agent who was two joined recruit portals has a second one (P1264):
//      it goes with them.
// What's deleted vs kept: brain/Account Deletion.md (vault).

import type { AtStripe, Stopped } from '../_shared/stopCharges.ts'

export type Me = {
  id: string
  role: string
  is_demo: boolean | null
  billing_exempt: boolean | null
  billing_status: string | null
  stripe_subscription_id: string | null
  stripe_customer_id: string | null
  deleted_at: string | null
  // P1017: the owner's account is never deleted from here (an admin who isn't the owner may delete theirs).
  is_owner?: boolean | null
}

export type File = { bucket: string; path: string }

export interface Deps {
  userFromJwt(jwt: string): Promise<string | null>
  profile(id: string): Promise<Me | null>
  // 'cancelled' | 'gone' (already ended / not found); throws when Stripe fails.
  cancelSubscription(subId: string): Promise<'cancelled' | 'gone'>
  stripeReady: boolean
  // P1272: is "nothing is charged after a delete" on for them (407's switch, or the test team)?
  stops(id: string): Promise<boolean>
  // Throws when Stripe can't be reached or something there is still running.
  stopCharges(at: AtStripe): Promise<Stopped>
  // P1264: the other sign-in of the same person. Asked before anything goes.
  also(id: string): Promise<string[]>
  files(id: string): Promise<File[]>
  removeFiles(files: File[]): Promise<void>
  deleteData(id: string): Promise<Record<string, unknown>>
  removePhoto(id: string): Promise<void>
  deleteLogin(id: string): Promise<void>
}

export const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

// A plan that is still charging (or set to end later) is cancelled now.
const LIVE = ['active', 'past_due', 'trialing', 'canceled', 'incomplete', 'unpaid']

export async function handle(req: Request, deps: Deps): Promise<Response> {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (req.method !== 'POST') return json({ error: 'Method not allowed' }, 405)

  const jwt = (req.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '')
  const uid = jwt ? await deps.userFromJwt(jwt) : null
  if (!uid) return json({ error: 'Not signed in' }, 401)

  let body: any = {}
  try { body = await req.json() } catch { /* empty */ }
  if (body?.confirm !== 'DELETE') return json({ error: 'Type DELETE to confirm.' }, 400)

  const me = await deps.profile(uid)
  if (!me) return json({ error: 'No account found.' }, 404)
  if (me.deleted_at) return json({ ok: true, already: true })
  if (me.role === 'admin' && me.is_owner) return json({ error: 'The owner account can’t be deleted.' }, 403)
  if (me.role !== 'agent' && me.role !== 'fulfillment' && me.role !== 'admin') return json({ error: 'This account can’t be deleted from here.' }, 403)

  // 1. Stripe first.
  let plan: 'none' | 'cancelled' | 'gone' = 'none'
  let on: boolean
  try { on = await deps.stops(uid) } catch (e) {
    console.error('[delete-account] stops:', (e as Error).message)
    return json({ error: 'Couldn’t delete your account. Try again in a minute.' }, 502)
  }
  // P1272: everything they could still be charged for. An admin pays for nothing, and the last one is only refused in
  // step 3, so theirs waits for the pass after it.
  const at: AtStripe = { customer: me.stripe_customer_id, subscription: me.stripe_subscription_id }
  const theirs = on && !!(at.customer || at.subscription)
  let stopped: Stopped | null = null
  if (theirs && me.role !== 'admin') {
    if (!deps.stripeReady) return json({ error: 'Billing can’t be reached right now, so nothing was deleted. Try again later.' }, 503)
    try { stopped = await deps.stopCharges(at) } catch (e) {
      console.error('[delete-account] stop charges:', (e as Error).message)
      return json({ error: 'Couldn’t stop your charges, so nothing was deleted. Try again in a minute.' }, 502)
    }
    if (stopped.plans) plan = 'cancelled'
  }
  const stuck = stopped ? 'Your charges are stopped, but your account isn’t deleted yet. Try again in a minute.' : 'Couldn’t delete your account. Try again in a minute.'
  // The way it was (agents only; sample and comped accounts were never billed).
  const billed = !on && me.role === 'agent' && !me.is_demo && !me.billing_exempt && me.billing_status !== 'exempt'
  if (billed && me.stripe_subscription_id && LIVE.includes(me.billing_status || '')) {
    if (!deps.stripeReady) return json({ error: 'Billing can’t be reached right now, so nothing was deleted. Try again later.' }, 503)
    try {
      plan = await deps.cancelSubscription(me.stripe_subscription_id)
    } catch (e) {
      console.error('[delete-account] stripe cancel failed:', (e as Error).message)
      return json({ error: 'Couldn’t cancel your plan, so nothing was deleted. Try again in a minute.' }, 502)
    }
  }

  // 2. Their files.
  let also: string[]
  try {
    also = await deps.also(uid)
    const files = await deps.files(uid)
    if (files.length) await deps.removeFiles(files)
  } catch (e) {
    console.error('[delete-account] files:', (e as Error).message)
    return json({ error: stuck, plan }, 502)
  }

  // 3. The data.
  let removed: Record<string, unknown>
  try {
    removed = await deps.deleteData(uid)
  } catch (e) {
    const msg = (e as Error).message || ''
    console.error('[delete-account] account_delete failed:', msg)
    // P1017: account_delete refuses the last active admin (someone has to be able to run Ohvara).
    if (/last admin/i.test(msg)) return json({ error: 'You’re the last admin, so this account can’t be deleted.', plan }, 409)
    return json({ error: stuck, plan }, 500)
  }
  if (theirs && deps.stripeReady) {
    try { await deps.stopCharges(at) } catch (e) { console.error('[delete-account] stop charges, after:', (e as Error).message) }
  }

  // 4–5. Photo and login. The profile is already anonymous and switched off,
  // so a failure here is logged, not shown: the person is signed out anyway.
  try { await deps.removePhoto(uid) } catch (e) { console.error('[delete-account] photo:', (e as Error).message) }
  // P1017: the soft delete is what frees the email (and Google/Apple sign-in) for a new account, so try twice.
  for (const id of [uid, ...also]) {
    try { await deps.deleteLogin(id) } catch (e) {
      console.error('[delete-account] login:', (e as Error).message)
      try { await deps.deleteLogin(id) } catch (e2) { console.error('[delete-account] login retry:', (e2 as Error).message) }
    }
  }

  return json({ ok: true, plan, removed })
}

// Storage takes one bucket at a time: [bucket, up to `size` paths], in order.
export function batches(files: File[], size = 100): [string, string[]][] {
  const out: [string, string[]][] = []
  for (const bucket of new Set(files.map(f => f.bucket))) {
    const paths = files.filter(f => f.bucket === bucket).map(f => f.path)
    for (let i = 0; i < paths.length; i += size) out.push([bucket, paths.slice(i, i + size)])
  }
  return out
}

// Stripe: cancel now (not at period end). Already-ended or missing = gone.
export async function stripeCancel(key: string, subId: string, f: typeof fetch = fetch): Promise<'cancelled' | 'gone'> {
  const res = await f(`https://api.stripe.com/v1/subscriptions/${encodeURIComponent(subId)}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${key}` },
  })
  if (res.ok) return 'cancelled'
  const data = await res.json().catch(() => ({}))
  const err = data?.error || {}
  if (res.status === 404 || err.code === 'resource_missing' || /cancel/i.test(err.message || '')) return 'gone'
  throw new Error(`stripe ${res.status} ${err.code || err.type || ''}`)
}
