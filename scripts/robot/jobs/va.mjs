// P1248: a VA's day. The two results a booked call can have: nobody picked up, and the old policy is cancelled.
import { Size, addClient, dayOf, go, kept, no, read, small, step, use, worker } from './kit.mjs'

const vacall = { area: 'va', does: 'gives two booked calls their result: no answer, and old policy cancelled', async run(ctx, wide) {
  const S = Size(wide), agent = await worker(ctx), va = await ctx.fresh('va', { as: `caller${S.toLowerCase()}` }), say = `Robot test on a ${S.toLowerCase()}: the carrier confirmed it`
  await read(ctx.db.from('profiles').update({ is_test: false }).eq('id', va.id), 'VA')   // one that's marked a test sees sample pages
  // two calls that are due now. The new policy is issued: the old one can't be cancelled before that
  const booked = first => addClient(ctx.run, agent, { first: `${first} ${S}`, fulfillment_assigned: true, assigned_fulfillment_id: va.id, replaced_old_policy: true, new_issued_on: dayOf(new Date().toISOString()), fulfillment_stage: 'Pending', is_sample: false, scheduled_call_at: new Date(Date.now() - 60e3).toISOString() })
  const [nat, cam] = await Promise.all([booked('Nat'), booked('Cam')]), at = id => `/fulfillment/calendar/${id}`, there = l => l.waitFor({ timeout: 8e3 }).then(() => true, () => false)
  const open = async (page, id) => { await go(page, at(id)); if (small(wide) && !await there(page.locator('.va-brief-h').first())) no('the Calendar, but the call itself didn\'t open') }
  const tap = async (page, name) => { const b = page.locator('button:visible', { hasText: new RegExp(`^${name}$`) }).first(); if (!await there(b)) no(`the booked call has no "${name}" button`); await b.click() }
  const now = id => read(ctx.db.from('policies').select('fulfillment_stage, last_call_outcome, call_attempts, cancellation_notes').eq('id', id).single(), 'client')
  await use(ctx, 'vacall', va, { wide, allow: [{ rpc: ['fulfillment_start_call', 'fulfillment_end_call', 'fulfillment_mark_cancelled'] }], path: '/fulfillment/calendar' }, async page => {
    await step(page, 'said a client didn\'t answer', async () => { await open(page, nat); await tap(page, 'No answer'); await kept('that they didn\'t answer', () => now(nat), p => p.last_call_outcome === 'no_answer' && p.call_attempts === 1, page) })
    await step(page, 'said the old policy is cancelled', async () => {
      await open(page, cam); await tap(page, 'Cancelled'); await page.getByPlaceholder('Anything worth knowing about the call').fill(say); await tap(page, 'Save')
      await kept('that it\'s cancelled, with the note', () => now(cam), p => p.fulfillment_stage === 'Complete' && (p.cancellation_notes || '').includes(say), page)
      await kept('the line that tells the agent', () => read(ctx.db.from('notifications').select('id').eq('profile_id', agent.id).eq('type', 'fulfillment_complete').contains('data', { policy_id: cam }).limit(1).maybeSingle(), 'the agent\'s line'), n => n.id)
    })
  })
} }

export const jobs = { vacall }
