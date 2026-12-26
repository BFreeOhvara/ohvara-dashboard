// P1248: a VA's day. The two results a booked call can have: nobody picked up, and the old policy is cancelled.
import { Size, addClient, dayOf, go, kept, no, read, small, step, use, words, worker } from './kit.mjs'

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
    })
  })
} }

// P1273: the first message about a client. There's no chat yet, so this is the one that used to say "Sent" and go nowhere.
const vawrites = { area: 'va', does: 'writes the first message about a client to their agent, and finds it in Messages', async run(ctx, wide) {
  const S = Size(wide), agent = await worker(ctx), va = await ctx.fresh('va', { as: `writer${S.toLowerCase()}` }), say = `Robot test on a ${S.toLowerCase()}: when is a good time?`
  await read(ctx.db.from('profiles').update({ is_test: false }).eq('id', va.id), 'VA')
  const id = await addClient(ctx.run, agent, { first: `Wes ${S}`, fulfillment_assigned: true, assigned_fulfillment_id: va.id, is_sample: false })
  await use(ctx, 'vawrites', va, { wide, allow: [{ table: ['POST policy_messages'] }], path: `/fulfillment/pipeline/${id}` }, async page => {
    await step(page, 'wrote to the agent on a client\'s page', async () => {
      if (small(wide)) { await page.getByRole('button', { name: /^Message / }).first().click(); await page.locator('.ma-compose input').fill(say) } else await page.locator('textarea[aria-label^="Message "]:visible').fill(say)
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await kept('the message', () => read(ctx.db.from('policy_messages').select('body, sender_id').eq('policy_id', id).maybeSingle(), 'message'), m => m.body === say && m.sender_id === va.id, page)
    })
    await step(page, 'looked for that message in Messages', async () => { await go(page, '/messages'); await words(page, /when is a good time/, 'the message isn\'t in Messages') })
  })
} }

// P1273: an agent's "Lapsed" lands on the VA's calendar, can be called at once, and its result ends it.
const vasave = { area: 'va', does: 'finds the save call for a policy an agent marked lapsed, and saves how it went', async run(ctx, wide) {
  const S = Size(wide), agent = await worker(ctx), va = await ctx.fresh('va', { as: `saver${S.toLowerCase()}` })
  await read(ctx.db.from('profiles').update({ is_test: false }).eq('id', va.id), 'VA')
  const id = await addClient(ctx.run, agent, { first: `Sam ${S}`, is_sample: false }), task = () => read(ctx.db.from('servicing_tasks').select('id, status, outcome, due_at').eq('policy_id', id).eq('kind', 'lapse_save').maybeSingle(), 'save call')
  await use(ctx, 'vasave', agent, { wide: 1280, allow: [{ rpc: ['agent_mark_lapsed'] }], path: `/agent/clients/${id}` }, page => step(page, 'marked a policy lapsed', async () => {
    await page.getByRole('button', { name: 'Lapsed', exact: true }).last().click(); await page.getByRole('button', { name: 'Yes, it lapsed' }).click(); await kept('the save call', task, t => t?.status === 'requested', page)
  }))
  const t = await task(), day = t.due_at.slice(0, 10), rpc = ['va_servicing_claim', 'va_servicing_outcome', 'va_servicing_done', 'va_servicing_queue', 'va_servicing_schedule', 'va_servicing_release']
  await use(ctx, 'vasave', va, { wide, allow: [{ rpc }], path: '/fulfillment/calendar' }, async page => {
    await step(page, 'looked for the save call on the calendar', async () => {
      if (small(wide)) { const d = page.locator('.va-mday:not([disabled])', { hasText: new RegExp(`^${+day.slice(8)}(?!\\d)`) }).first(); await d.click() } else await go(page, `/fulfillment/calendar?day=${day}`)
      await words(page, new RegExp(`Sam ${S}`), 'the save call isn\'t on the calendar')
    })
    if (small(wide)) return // the phone's Start call waits for training, and this VA hasn't done it
    const say = async word => { await go(page, `/fulfillment/calendar/${t.id}`); await page.getByRole('button', { name: 'Start', exact: true }).click(); await page.getByRole('button', { name: 'Record the result' }).click(); await page.getByRole('radio', { name: word }).click(); await page.getByRole('button', { name: /^Save/ }).last().click() }
    await step(page, 'said nobody picked up', async () => { await say(/^No answer/); await kept('the next try', task, x => x.outcome === 'no_answer' && x.status !== 'done' && x.due_at > t.due_at, page) })
    await step(page, 'said the policy was saved', async () => { await say(/^Saved/); await kept('the result', task, x => x.outcome === 'saved' && x.status === 'done', page) })
  })
} }

export const jobs = { vacall, vawrites, vasave }
