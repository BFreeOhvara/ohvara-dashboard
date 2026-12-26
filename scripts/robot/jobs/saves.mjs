// P1248: the everyday saves: settings, a message, a client who lapsed, and a policy handed to our team. The portal says "saved" or "sent" the moment
// you tap, before the database has answered, so only the database can tell whether it's true.
import { Size, addClient, go, gone, kept, must, no, phone, pick, read, small, step, until, use, words, worker } from './kit.mjs'

// Save under a settings form: greyed out until something changed.
const save = async page => { const b = page.locator('.fx-form-f .tp-primary, .ma-savebar .ma-btn').first(); await until(page, 'Save stayed greyed out after a change', () => b.isEnabled(), 5e3); await b.click() }

const hours = { area: 'settings', does: 'changes when their Sunday starts, and it\'s still there after a refresh', async run(ctx, wide) {
  const who = await worker(ctx), path = small(wide) ? '/settings?set=calls' : '/settings?tab=calls'
  await use(ctx, 'hours', who, { wide, allow: [{ rpc: ['save_my_agent_settings'] }], path }, async page => {
    const sunday = page.locator('.hr-day', { hasText: 'Sun' }).locator('.fx-sel').first()
    const at = await step(page, 'changed when their Sunday starts in Settings', async () => {
      const [says, kept_] = (await sunday.innerText()).includes('9:00 AM') ? ['10:00 AM', '10:00'] : ['9:00 AM', '09:00']
      await pick(page, sunday, says); await save(page)
      await kept('the new hours', () => read(ctx.db.from('agent_working_hours').select('start_time').eq('agent_id', who.id).eq('weekday', 7).maybeSingle(), 'working hours'), h => h.start_time.startsWith(kept_), page)
      return says
    })
    await step(page, 'opened their working hours again', async () => { await go(page, path); await until(page, `Sunday doesn't start at ${at} any more`, async () => (await sunday.innerText()).includes(at)) })
  })
} }

const carriers = { area: 'settings', does: 'adds a carrier they write with, and it\'s still there after a refresh', async run(ctx, wide) {
  const who = await worker(ctx), path = small(wide) ? '/settings?set=carriers' : '/settings?tab=profile'
  await use(ctx, 'carriers', who, { wide, allow: [{ rpc: ['save_my_profile'] }], path }, async page => {
    const add = page.locator('.fx-sel[aria-label^="Add a carrier"]').first(), mine = page.locator('.fx-carrier, .ma-set .ma-row')
    const name = await step(page, 'added a carrier in Settings', async () => {
      const had = (await mine.allInnerTexts()).join(), one = ['Mutual of Omaha', 'Transamerica', 'Foresters', 'Aetna'].find(x => !had.includes(x))
      await add.waitFor(); await pick(page, add, one, one); await save(page)
      await kept('the new carrier', () => read(ctx.db.from('profiles').select('carriers').eq('id', who.id).single(), 'profile'), p => (p.carriers || []).includes(one), page)
      return one
    })
    await step(page, 'opened their carriers again', async () => { await go(page, path); await until(page, `${name} isn't on their list any more`, () => mine.filter({ hasText: name }).first().isVisible()) })
  })
} }

// About a client our team works (fulfillment_assigned): the database takes no message about any other.
const message = { area: 'messages', does: 'writes to our team on a client\'s page, and finds it in Messages', async run(ctx, wide) {
  const who = await worker(ctx), S = Size(wide), id = await addClient(ctx.run, who, { first: `Meg ${S}`, fulfillment_assigned: true }), say = `Robot test on a ${S.toLowerCase()}: can you call Meg after 3?`
  await use(ctx, 'message', who, { wide, allow: [{ table: ['POST policy_messages'] }], path: `/agent/clients/${id}` }, async page => {
    await step(page, 'wrote to our team on a client\'s page', async () => {
      await page.locator('textarea[aria-label="Message the team"]:visible').fill(say); await page.getByRole('button', { name: 'Send', exact: true }).click()
      await kept('the message', () => read(ctx.db.from('policy_messages').select('body, sender_id').eq('policy_id', id).maybeSingle(), 'message'), m => m.body === say && m.sender_id === who.id, page)
    })
    await step(page, 'looked for that message in Messages', async () => { await go(page, '/messages'); await words(page, /can you call Meg after 3/, 'the message isn\'t in Messages') })
  })
} }

const support = { area: 'messages', does: 'writes to Ohvara Support, and the message is still there after a refresh', async run(ctx, wide) {
  const S = Size(wide), say = `Robot test from a ${S.toLowerCase()}, no answer needed`, who = await ctx.fresh('empty', { as: `asker${S.toLowerCase()}` })
  await read(ctx.db.from('profiles').update({ is_demo: false }).eq('id', who.id), 'a real agent')   // the database keeps made-up people off this line, on purpose
  await use(ctx, 'support', who, { wide, allow: [{ table: ['POST direct_messages'] }], path: '/messages' }, async page => {
    const line = page.locator('.tp-thread.is-support, .ma-thread:has-text("Ohvara Support")').first(), box = page.locator('.tp-conv-f input, .ma-compose input').first()
    await step(page, 'wrote to Ohvara Support', async () => {
      await line.click(); await box.fill(say); await page.getByRole('button', { name: 'Send', exact: true }).click()
      await kept('the message to Support', () => read(ctx.db.from('direct_messages').select('body, sender_id').eq('agent_id', who.id).eq('body', say).limit(1).maybeSingle(), 'message to Support'), m => m.sender_id === who.id, page)
    })
    await step(page, 'opened Ohvara Support again', async () => { await go(page, '/messages'); await line.click(); await until(page, 'the message isn\'t there any more', () => page.locator('.tp-bub, .ma-bub', { hasText: say }).first().isVisible()) })
  })
} }

const lapsed = { area: 'clients', does: 'marks a client Lapsed, and our team gets a call to save it', async run(ctx, wide) {
  const who = await worker(ctx), id = await addClient(ctx.run, who, { first: `Lee ${Size(wide)}` })
  await use(ctx, 'lapsed', who, { wide, allow: [{ rpc: ['agent_mark_lapsed'] }], path: `/agent/clients/${id}` }, page => step(page, 'marked a client Lapsed', async () => {
    const b = small(wide) ? page.getByRole('button', { name: /^Mark lapsed/ }).first() : page.getByRole('button', { name: 'Lapsed', exact: true }).last()   // the list behind has them too
    await b.click(); await page.getByRole('button', { name: 'Yes, it lapsed', exact: true }).click()
    await words(page, /Our team is calling to get it back on/, 'it never said our team is calling')
    await kept('a call for our team to save it', () => read(ctx.db.from('servicing_tasks').select('status').eq('policy_id', id).eq('kind', 'lapse_save').limit(1).maybeSingle(), 'save call'), t => t.status === 'requested', page)
  }))
} }

// P1273: three clients (welcomed: before that nobody is asked), two draft dates, one of them fell off. The page asks in one box; the database takes one draft date at a time.
const books = { area: 'clients', does: 'answers "Still on the books?" for clients with different draft dates', async run(ctx, wide) {
  const who = await worker(ctx), S = Size(wide), ago = n => new Date(Date.now() - n * 864e5).toISOString().slice(0, 10)
  const due = async (first, n) => {
    const id = await addClient(ctx.run, who, { first: `${first} ${S}`, draft_day: +ago(n).slice(8), check_from: ago(20), welcomed_at: new Date(Date.now() - 15 * 864e5).toISOString(), is_sample: false })
    await read(ctx.db.from('servicing_tasks').insert({ policy_id: id, agent_id: who.id, kind: 'welcome_call', status: 'done', outcome: 'welcomed', done_at: new Date(Date.now() - 15 * 864e5).toISOString(), requested_by: 'system' }).select('id').single(), 'their welcome call')
    return id
  }
  const [ned, ola, pat] = [await due('Ned', 5), await due('Ola', 5), await due('Pat', 8)], box = '[data-check-box]'
  const now = id => read(ctx.db.from('policies').select('checked_through, fixing_reason').eq('id', id).single(), 'client')
  await use(ctx, 'books', who, { wide, allow: [{ rpc: ['agent_books_check'] }], path: '/agent/clients' }, async page => {
    await step(page, 'said which policies are still on the books', async () => {
      await page.locator(box).first().waitFor(); if (await page.locator('[data-check-more]').isVisible()) await page.locator('[data-check-more]').click()
      if (small(wide)) {
        await page.getByRole('button', { name: new RegExp(`^Robot Ned ${S}.*: fell off$`) }).click()
        await kept('the one that fell off', () => now(ned), p => p.fixing_reason === 'off_books', page)
        await page.locator(box).getByRole('button', { name: /^(All \d+ s|S)till on the books$/ }).click()
      } else { await page.locator(`${box} li`, { hasText: `Robot Ned ${S}` }).locator('input').check(); await page.locator(`${box} footer button`).click() }
      for (const id of [ola, pat]) await kept('a policy that is still on the books', () => now(id), p => p.checked_through && !p.fixing_reason, page)
      await kept('the one that fell off', () => now(ned), p => p.fixing_reason === 'off_books', page)
      await kept('a call for our team to save it', () => read(ctx.db.from('servicing_tasks').select('status').eq('policy_id', ned).eq('kind', 'lapse_save').limit(1).maybeSingle(), 'save call'), t => t.status === 'requested', page)
    })
    await step(page, 'opened their clients again', async () => { await go(page, '/agent/clients'); await gone(page, `${box} :text("Robot Ola ${S}")`, 'it asks again about a policy they already answered') })
  })
} }

// The client, the policy, "no old policy", and off to our team. The computer asks for it in 3 steps, the phone on one page.
const submit = { area: 'clients', does: 'hands our team a policy they sold', async run(ctx, wide) {
  const who = await worker(ctx), last = `Sam ${Size(wide)} ${ctx.run.id}`, num = phone()
  await read(ctx.db.from('agent_lead_settings').upsert({ agent_id: who.id, states: ['TX'] }), 'their licensed state')
  // Submit is switched off on live, on purpose. The job switches it on for itself, and back
  const live = on => read(ctx.db.from('app_settings').update({ submit_live: on }).eq('id', 1).select('submit_live').single(), 'the Submit switch'), was = (await read(ctx.db.from('app_settings').select('submit_live').eq('id', 1).single(), 'the Submit switch')).submit_live
  if (!was) await live(true)
  try { await use(ctx, 'submit', who, { wide, allow: [{ rpc: ['agent_submit_deal', 'agent_policy_details', 'policy_sale_set'] }], path: '/agent/submit' }, page => step(page, 'handed our team a policy they sold', async () => {
    const f = name => page.locator('.tp-field').filter({ has: page.locator('span', { hasText: new RegExp(`^${name}$`) }) }).first(), type = (name, v) => f(name).locator('input').first().fill(v), choose = (name, v, find) => pick(page, f(name).locator('.fx-sel').first(), v, find)
    const next = async () => { await page.getByRole('button', { name: 'Next', exact: true }).click(); if (await page.locator('.fx-sub-err:visible').count()) no(`"${(await page.locator('.fx-sub-err:visible').first().innerText()).trim()}"`) }
    await type(small(wide) ? 'Client name' : 'Full name', `Robot ${last}`); await type(small(wide) ? 'Phone' : 'Best phone', num.slice(2)); await type('City', 'Austin'); await choose('State', 'Texas')
    if (!small(wide)) await next()
    await choose('Carrier', 'Transamerica', 'Transamerica'); await choose('Draft day', '10', '10'); await type('Monthly premium', '98')
    if (small(wide)) await page.getByRole('button', { name: 'Send to the team', exact: true }).click()
    else { await page.locator('[data-ap-input]').fill('1176'); await page.locator('.sb-before').getByText('No', { exact: true }).click(); await next(); await page.getByRole('button', { name: 'Submit policy', exact: true }).click() }
    await words(page, /on your books/, 'it never said they\'re on your books')
    const p = await kept('the policy', () => read(ctx.db.from('policies').select('client_phone, client_city, state, carrier_name, new_carrier_name, draft_day, monthly_premium, sale_ap').eq('agent_id', who.id).eq('client_last_name', last).maybeSingle(), 'policy'), r => r.draft_day && r.monthly_premium, page)
    must(p.client_phone === num && p.client_city === 'Austin' && p.state === 'TX', 'it saved, but not the phone, city or state typed')
    must([p.carrier_name, p.new_carrier_name].includes('Transamerica') && p.draft_day === 10 && Number(p.monthly_premium) === 98, 'it saved, but not the carrier, draft day or premium typed')
    if (!small(wide)) await kept('its yearly premium', () => read(ctx.db.from('policies').select('sale_ap').eq('agent_id', who.id).eq('client_last_name', last).single(), 'policy'), r => Number(r.sale_ap) === 1176, page)
  })) } finally { if (!was) await live(was) }
} }

export const jobs = { hours, carriers, message, support, lapsed, books, submit }
