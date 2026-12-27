// P1248: a VA's day. The two results a booked call can have: nobody picked up, and the old policy is cancelled.
import { COMPUTER, PHONE, Size, addClient, dayOf, go, kept, no, read, small, step, use, words, worker } from './kit.mjs'
import { LESSONS } from '../../../src/fulshell/training/lessons.js'
import { emptyProgress, endsInQuiz, recordAttempt, recordPractice, recordTry } from '../../../src/fulshell/training/model.js'

// P1275: a VA's lessons, all done but the ones named. Start call waits for all of them.
const lessons = (open = []) => LESSONS.filter(l => !open.includes(l.id)).reduce((p, l) => { const q = recordPractice(p, l.id); return endsInQuiz(l) ? recordAttempt(q, l.id, { correct: l.check.length, total: l.check.length, pass: true }) : recordTry(q, l.id) }, emptyProgress)
const trained = (ctx, id) => { const { results, practised } = lessons(); return read(ctx.db.from('training_progress').upsert({ rep_id: id, va_lessons: { results, practised } }).select('rep_id'), 'training') }

const vacall = { area: 'va', does: 'gives booked calls their result: no answer, old policy cancelled, and passed on to another VA', async run(ctx, wide) {
  const S = Size(wide), agent = await worker(ctx), va = await ctx.fresh('va', { as: `caller${S.toLowerCase()}` }), other = await ctx.fresh('va', { as: `taker${S.toLowerCase()}` }), say = `Robot test on a ${S.toLowerCase()}: the carrier confirmed it`
  await read(ctx.db.from('profiles').update({ is_test: false }).in('id', [va.id, other.id]), 'VA')   // one that's marked a test sees sample pages
  // two calls that are due now. The new policy is issued: the old one can't be cancelled before that
  const booked = first => addClient(ctx.run, agent, { first: `${first} ${S}`, fulfillment_assigned: true, assigned_fulfillment_id: va.id, replaced_old_policy: true, new_issued_on: dayOf(new Date().toISOString()), fulfillment_stage: 'Pending', is_sample: false, scheduled_call_at: new Date(Date.now() - 60e3).toISOString() })
  const [nat, cam, pia] = await Promise.all([booked('Nat'), booked('Cam'), booked('Pia')]), at = id => `/fulfillment/calendar/${id}`, there = l => l.waitFor({ timeout: 8e3 }).then(() => true, () => false)
  const open = async (page, id) => { await go(page, at(id)); if (small(wide) && !await there(page.locator('.va-brief-h').first())) no('the Calendar, but the call itself didn\'t open') }
  const tap = async (page, name) => { const b = page.locator('button:visible', { hasText: new RegExp(`^${name}$`) }).first(); if (!await there(b)) no(`the booked call has no "${name}" button`); await b.click() }
  const now = id => read(ctx.db.from('policies').select('fulfillment_stage, last_call_outcome, call_attempts, cancellation_notes, assigned_fulfillment_id').eq('id', id).single(), 'client')
  await use(ctx, 'vacall', va, { wide, allow: [{ rpc: ['fulfillment_start_call', 'fulfillment_end_call', 'fulfillment_mark_cancelled', 'fulfillment_pass_on'] }], path: '/fulfillment/calendar' }, async page => {
    await step(page, 'said a client didn\'t answer', async () => { await open(page, nat); await tap(page, 'No answer'); await kept('that they didn\'t answer', () => now(nat), p => p.last_call_outcome === 'no_answer' && p.call_attempts === 1, page) })
    await step(page, 'said the old policy is cancelled', async () => {
      await open(page, cam); await tap(page, 'Cancelled'); await page.getByPlaceholder('Anything worth knowing about the call').fill(say); await tap(page, 'Save')
      await kept('that it\'s cancelled, with the note', () => now(cam), p => p.fulfillment_stage === 'Complete' && (p.cancellation_notes || '').includes(say), page)
    })
    await step(page, 'passed a call on', async () => { await open(page, pia); await tap(page, 'Pass on'); await tap(page, 'Pass it on'); await kept('who has it now', () => now(pia), p => p.assigned_fulfillment_id && p.assigned_fulfillment_id !== va.id, page) })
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
  await trained(ctx, va.id)
  const t = await task(), day = t.due_at.slice(0, 10), rpc = ['va_servicing_claim', 'va_servicing_outcome', 'va_servicing_done', 'va_servicing_queue', 'va_servicing_schedule', 'va_servicing_release']
  await use(ctx, 'vasave', va, { wide, allow: [{ rpc }], path: '/fulfillment/calendar' }, async page => {
    await step(page, 'looked for the save call on the calendar', async () => {
      if (small(wide)) { const d = page.locator('.va-mday:not([disabled])', { hasText: new RegExp(`^${+day.slice(8)}(?!\\d)`) }).first(); await d.click() } else await go(page, `/fulfillment/calendar?day=${day}`)
      await words(page, new RegExp(`Sam ${S}`), 'the save call isn\'t on the calendar')
    })
    if (small(wide)) {   // on the phone: Start call, hang up, pick how it went
      await step(page, 'called from the phone and nobody picked up', async () => {
        await page.route('**/rest/v1/recovery_config*', r => r.fulfill({ headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }, json: [{ voice_live: false }] }))   // no real phone line: the robot never rings anyone
        await go(page, `/fulfillment/calendar/${t.id}`); await page.getByRole('button', { name: 'Start call' }).last().click(); await page.getByRole('button', { name: 'End call' }).click(); await page.locator('[data-result="no_answer"]').click()
        await kept('the next try', task, x => x.outcome === 'no_answer' && x.status !== 'done' && x.due_at > t.due_at, page)
      })
      return
    }
    const say = async word => { await go(page, `/fulfillment/calendar/${t.id}`); await page.getByRole('button', { name: 'Start', exact: true }).click(); await page.getByRole('button', { name: 'Record the result' }).click(); await page.getByRole('radio', { name: word }).click(); await page.getByRole('button', { name: /^Save/ }).last().click() }
    await step(page, 'said nobody picked up', async () => { await say(/^No answer/); await kept('the next try', task, x => x.outcome === 'no_answer' && x.status !== 'done' && x.due_at > t.due_at, page) })
    await step(page, 'said the policy was saved', async () => { await say(/^Saved/); await kept('the result', task, x => x.outcome === 'saved' && x.status === 'done', page) })
  })
} }

// P1275: a VA finishes training on a computer, and their phone knows. The computer's browser already had the rest (that's how it was kept before),
// so this also shows nothing already done is lost.
const vatrain = { area: 'va', does: 'finishes the last lesson on a computer, then opens a call on the phone', async run(ctx, wide) {
  const S = Size(wide), agent = await worker(ctx), va = await ctx.fresh('va', { as: `learner${S.toLowerCase()}` }), last = LESSONS.find(l => l.id === 'never')
  await read(ctx.db.from('profiles').update({ is_test: false }).eq('id', va.id), 'VA')
  const id = await addClient(ctx.run, agent, { first: `Lou ${S}`, fulfillment_assigned: true, assigned_fulfillment_id: va.id, replaced_old_policy: true, new_issued_on: dayOf(new Date().toISOString()), fulfillment_stage: 'Pending', is_sample: false, scheduled_call_at: new Date(Date.now() + 6e4).toISOString() })
  const mine = () => read(ctx.db.from('training_progress').select('va_lessons').eq('rep_id', va.id).maybeSingle(), 'training'), all = r => LESSONS.every(l => r.va_lessons.results?.[l.id]?.pass), save = [{ rpc: ['save_va_training'] }]
  const ok = await use(ctx, 'vatrain', va, { wide: COMPUTER, allow: save, path: '/fulfillment/training' }, page => step(page, 'passed the last lesson on a computer', async () => {
    const name = (await read(ctx.db.from('profiles').select('full_name').eq('id', va.id).single(), 'VA')).full_name, before = lessons([last.id]); before.practised = { ...before.practised, [last.id]: new Date().toISOString() }
    await page.evaluate(([n, p]) => localStorage.setItem('ful-training:v1', JSON.stringify({ people: { [n]: p }, edits: {} })), [name, before]); await go(page, `/fulfillment/training/${last.id}`)
    await page.getByRole('button', { name: 'Take the check' }).click()
    for (const [i, q] of last.check.entries()) await page.locator(`.tr-check input[name="q${i}"]`).nth(q.answer).check({ force: true })
    await page.getByRole('button', { name: 'Check my answers' }).click(); await kept('their lessons', mine, all, page)
  }))
  if (ok) await use(ctx, 'vatrain', va, { wide: PHONE, allow: save, path: '/fulfillment/calendar' }, async page => {
    await step(page, 'looked at Training on their phone', async () => { await go(page, '/fulfillment/more?s=training'); await words(page, /All lessons done/, 'the phone doesn\'t know the lessons are done') })
    await step(page, 'opened a call on their phone', async () => { await go(page, `/fulfillment/calendar/${id}`); await words(page, /Start call/, 'no Start call'); if (/Finish training/.test(await page.locator('body').innerText())) no('Start call is off: "Finish training to start taking calls"') })
  })
} }

export const jobs = { vacall, vawrites, vasave, vatrain }
