// P1248: a VA's day. The two results a booked call can have: nobody picked up, and the old policy is cancelled. The second is what a VA is paid for.
import { Size, addClient, go, kept, read, step, use, worker } from './kit.mjs'

const vacall = { area: 'va', does: 'gives two booked calls their result: no answer, and old policy cancelled', async run(ctx, wide) {
  const S = Size(wide), agent = await worker(ctx), va = await ctx.fresh('va', { as: `caller${S.toLowerCase()}` }), say = `Robot test on a ${S.toLowerCase()}: the carrier confirmed it`
  await read(ctx.db.from('profiles').update({ is_test: false }).eq('id', va.id), 'VA')   // one that's marked a test sees sample pages
  const booked = first => addClient(ctx.run, agent, { first: `${first} ${S}`, fulfillment_assigned: true, assigned_fulfillment_id: va.id, replaced_old_policy: true, fulfillment_stage: 'Pending', is_sample: false, scheduled_call_at: new Date(Date.now() + 2 * 60e3).toISOString() })
  const [nat, cam] = await Promise.all([booked('Nat'), booked('Cam')]), at = id => `/fulfillment/calendar/${id}`, tap = (page, name) => page.locator('button:visible', { hasText: new RegExp(`^${name}$`) }).first().click()
  const now = id => read(ctx.db.from('policies').select('fulfillment_stage, last_call_outcome, call_attempts, cancellation_notes').eq('id', id).single(), 'client')
  await use(ctx, 'vacall', va, { wide, allow: [{ rpc: ['fulfillment_start_call', 'fulfillment_end_call', 'fulfillment_mark_cancelled'] }], path: at(nat) }, async page => {
    await step(page, 'said a client didn\'t answer', async () => { await tap(page, 'No answer'); await kept('that they didn\'t answer', () => now(nat), p => p.last_call_outcome === 'no_answer' && p.call_attempts === 1, page) })
    await step(page, 'said the old policy is cancelled', async () => {
      await go(page, at(cam)); await tap(page, 'Cancelled'); await page.getByPlaceholder('Anything worth knowing about the call').fill(say); await tap(page, 'Save')
      await kept('that it\'s cancelled, with the note', () => now(cam), p => p.fulfillment_stage === 'Complete' && (p.cancellation_notes || '').includes(say), page)
      await kept('the VA\'s pay for it', () => read(ctx.db.from('fulfillment_cancels').select('rep_id, amount_cents').eq('policy_id', cam).maybeSingle(), 'pay'), c => c.rep_id === va.id && c.amount_cents > 0)
      await kept('the line that tells the agent', () => read(ctx.db.from('notifications').select('id').eq('profile_id', agent.id).eq('type', 'fulfillment_complete').contains('data', { policy_id: cam }).limit(1).maybeSingle(), 'the agent\'s line'), n => n.id)
    })
  })
} }

export const jobs = { vacall }
