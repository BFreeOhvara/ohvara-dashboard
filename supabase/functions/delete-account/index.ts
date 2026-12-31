// delete-account — Prompt 775. The logic is core.ts; this wires Deno.
//
// Deploy WITH jwt verification (a signed-in user calls it; core.ts checks the
// user again itself — see Gotchas: verify_jwt alone doesn't keep anyone out):
//   npx.cmd supabase functions deploy delete-account --project-ref jjextitmbptoaolacocs
//
// Secrets: STRIPE_SECRET_KEY (already set for agent-billing).
import { createClient } from 'npm:@supabase/supabase-js'
import { stripeClient } from '../_shared/fulfillmentPayouts.ts'
import { stopCharges } from '../_shared/stopCharges.ts'
import { batches, handle, stripeCancel } from './core.ts'
import { lookOnly } from '../_shared/ghost.ts'

const KEY = Deno.env.get('STRIPE_SECRET_KEY')
// One slow answer from Stripe never leaves them waiting: after 20 seconds it counts as not reached.
const stripe = KEY ? stripeClient(KEY, (url, init) => fetch(url, { ...init, signal: AbortSignal.timeout(20_000) })) : null
const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

Deno.serve(lookOnly(req => handle(req, {
  async userFromJwt(jwt) {
    const { data } = await admin.auth.getUser(jwt)
    return data.user?.id ?? null
  },
  async profile(id) {
    const { data } = await admin.from('profiles')
      .select('id, role, is_demo, is_owner, billing_exempt, billing_status, stripe_subscription_id, stripe_customer_id, deleted_at')
      .eq('id', id).maybeSingle()
    return data
  },
  stripeReady: !!KEY,
  cancelSubscription: subId => stripeCancel(KEY!, subId),
  async stops(id) {
    const { data, error } = await admin.rpc('account_stop_on', { p_uid: id })
    if (error?.code === 'PGRST202') return false   // 407 isn't in the database (or was taken back out): the way it was
    if (error) throw new Error(error.message)
    return data === true
  },
  stopCharges: at => stopCharges(stripe!, at),
  async also(id) {
    const { data, error } = await admin.rpc('account_also', { p_uid: id })
    if (error) throw new Error(error.message)
    return data ?? []
  },
  async files(id) {
    const { data, error } = await admin.rpc('account_files', { p_uid: id })
    if (error) throw new Error(error.message)
    return data ?? []
  },
  async removeFiles(files) {
    for (const [bucket, paths] of batches(files)) {
      const { error } = await admin.storage.from(bucket).remove(paths)
      if (error) throw new Error(`${bucket}: ${error.message}`)
    }
  },
  async deleteData(id) {
    const { data, error } = await admin.rpc('account_delete', { p_uid: id })
    if (error) throw new Error(error.message)
    return data ?? {}
  },
  async removePhoto(id) {
    const { data: files, error } = await admin.storage.from('avatars').list(id)
    if (error) throw new Error(error.message)   // logged: a public photo must not stay behind unnoticed
    if (!files?.length) return
    const { error: stuck } = await admin.storage.from('avatars').remove(files.map(f => `${id}/${f.name}`))
    if (stuck) throw new Error(stuck.message)
  },
  async deleteLogin(id) {
    // Soft delete: the login can never be used again and its email/phone are
    // scrambled, but the row stays so pay and call records keep their id.
    const { error } = await admin.auth.admin.deleteUser(id, true)
    if (error) throw new Error(error.message)
  },
})))
