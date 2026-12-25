// P1248: call sheets, booking a call and marking a result.
import { SHEET, Size, addLead, go, inDays, kept, leadNow, must, near, phone, pick, read, sheet, sheetNow, shows, small, step, until, use, words, worker } from './kit.mjs'

const sold = { area: 'leads', does: 'fills in a call sheet, marks it Sold and finds the new client', async run(ctx, wide) {
  const who = await worker(ctx), S = Size(wide), num = `RB-${S}-44821`
  await use(ctx, 'sold', who, { wide, allow: [SHEET], path: '/agent/leads' }, async page => {
    const { cs, id } = await sheet(ctx, page, who, { name: `Robot Sol ${S}`, num: phone() })
    await step(page, 'marked a call sheet Sold', async () => {
      await cs.locator('[data-sheet-sold]').click()
      await cs.locator('[data-sold-ap]').fill('1176')
      await pick(page, cs.locator('.tp-field', { hasText: 'Carrier' }).first().locator('button').first(), 'Transamerica', 'Transamerica')
      await cs.locator('[data-sold-number]').fill(num)
      await cs.locator('[data-sold-draft]').fill(inDays(10).slice(0, 10))
      await cs.getByText('Approved', { exact: true }).click()
      await cs.locator('[data-sold-save]').click()
      await shows(page, '.cs [data-sold-done="approved"]', 'it never said it was sold')
      const s = await kept('the sheet marked Sold', () => sheetNow(ctx, id), r => r.status === 'sold')
      must(s.lead_id, 'the sheet is Sold but made no lead'); must(s.policy_id, 'the sheet is Sold but made no client')
      const l = await leadNow(ctx, s.lead_id), p = await read(ctx.db.from('policies').select('agent_id, source, carrier_name, policy_number').eq('id', s.policy_id).single(), 'client')
      must(l.outcome === 'sold' && Number(l.sale_ap) === 1176 && l.assigned_rep_id === who.id, 'the lead isn\'t marked Sold with its $1,176')
      must(p.agent_id === who.id && p.source === 'call_sheet' && p.carrier_name === 'Transamerica' && p.policy_number === num, 'the new client doesn\'t have the carrier and policy number typed')
    })
    await step(page, 'looked for the new client after a sale', async () => { await go(page, '/agent/clients'); await words(page, new RegExp(`Robot Sol ${S}`), 'the new client isn\'t on the Clients page', 12e3) })
  })
} }

const notsold = { area: 'leads', does: 'fills in a call sheet and marks it Not sold with a day to call back', async run(ctx, wide) {
  const who = await worker(ctx)
  await use(ctx, 'notsold', who, { wide, allow: [SHEET], path: '/agent/leads' }, async page => {
    const { cs, id } = await sheet(ctx, page, who, { name: `Robot Nia ${Size(wide)}`, num: phone() })
    await step(page, 'marked a call sheet Not sold with a call back in 3 days', async () => {
      await cs.locator('[data-sheet-not-sold]').click()
      await cs.locator('[data-reason="think"]').click(); await cs.locator('[data-when="3"]').click(); await cs.locator('[data-not-sold-save]').click()
      await shows(page, '.cs [data-not-sold]', 'it never said it was saved')
      const s = await kept('the sheet marked Not sold', () => sheetNow(ctx, id), r => r.status === 'not_sold')
      must(s.lead_id && s.next_at && near(s.next_at, 3), 'the call back isn\'t in 3 days')
      const l = await leadNow(ctx, s.lead_id)
      must(l.outcome === 'follow_up' && l.follow_up_at === s.next_at && l.assigned_rep_id === who.id, 'the lead isn\'t a follow up for that day')
    })
  })
} }

// ── book a call ──
const bookButton = page => page.size === 'phone' ? page.getByRole('button', { name: 'Book a call' }).last() : page.locator('button[aria-label="Book a call"]')
const bookPath = wide => small(wide) ? '/agent/calendar' : '/agent'
// A new agent with nobody to call: the pop-up has to open and say so. (Dec 24: it crashed the page.)
const bookempty = { area: 'calendar', does: 'taps Book a call with nobody to call yet', async run(ctx, wide) {
  await use(ctx, 'bookempty', await ctx.person('empty'), { wide, path: bookPath(wide) }, page => step(page, 'tapped Book a call with no leads or clients', async () => {
    await bookButton(page).click()
    await words(page, /Nobody to book yet/, 'it never said "Nobody to book yet"')
    must(await page.getByRole('button', { name: 'Book it', exact: true }).isDisabled(), 'Book it could be tapped with nobody picked')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await until(page, 'Cancel didn\'t close it', async () => !await page.getByText('Nobody to book yet').count())
  }))
} }

const book = { area: 'calendar', does: 'books a call with a follow-up lead', async run(ctx, wide) {
  const who = await worker(ctx), name = `Bea ${Size(wide)}`, lead = await addLead(ctx.run, who, { name, stage: 'follow_up', outcome: 'follow_up', follow_up_at: inDays(1) })
  await use(ctx, 'book', who, { wide, allow: [{ rpc: ['agent_book_lead', 'agent_book_client_call'] }], path: bookPath(wide) }, page => step(page, 'booked a call with a follow-up lead', async () => {
    await bookButton(page).click()
    await pick(page, page.locator('button[aria-label^="Who:"]'), name)
    const time = page.locator('button[aria-label^="Time (the client"]'), days = page.getByRole('radiogroup', { name: 'Day', exact: true }).getByRole('radio'), n = await days.count()
    let open = false
    for (let i = 0; i < n && !open; i++) { await days.nth(i).click(); await page.waitForTimeout(150); open = await time.isEnabled() }
    must(open, 'no day had an open time')
    await pick(page, time)
    await page.getByRole('button', { name: 'Book it', exact: true }).click()
    await until(page, 'the pop-up stayed open and said nothing', async () => !await page.getByRole('button', { name: 'Book it', exact: true }).count())
    await kept('the booked call', () => leadNow(ctx, lead), l => l.inbound_stage === 'booked' && !l.outcome)
    const ev = await read(ctx.db.from('inbound_events').select('detail').eq('lead_id', lead).eq('kind', 'booked').order('at', { ascending: false }).limit(1), 'booking')
    must(Date.parse(ev[0]?.detail?.at) > Date.now(), 'the booking has no time ahead of now')
  }))
} }

export const jobs = { sold, notsold, bookempty, book }
