// P1248: call sheets, the quick log, booking a call and marking a result.
import { SHEET, Size, addClient, addLead, dayOf, go, gone, inDays, kept, leadNow, must, near, no, oldPolicy, phone, pick, read, sheet, sheetNow, shows, small, step, until, use, words, worker } from './kit.mjs'
import { sql } from '../lib.mjs'

const typed = p => p.slice(2)   // +15125550101 -> 5125550101

// Their card on Clients. Not just the name anywhere: a phone keeps its other tabs in the page, and Home may name them too.
const clientCard = (page, name) => page.locator(page.size === 'phone' ? '.ma-lead.is-client' : '.fx-ccard', { hasText: name }).first()

const sold = { area: 'leads', does: 'fills in a call sheet, marks it Sold and finds the new client', async run(ctx, wide) {
  const who = await worker(ctx), S = Size(wide), num = `RB-${S}-${Date.now() % 1e6}`
  await use(ctx, 'sold', who, { wide, allow: [SHEET], path: '/agent/leads' }, async page => {
    const { cs, id } = await sheet(ctx, page, who, { name: `Robot Sol ${S}`, num: phone() })
    await step(page, 'marked a call sheet Sold', async () => {
      await cs.locator('[data-sheet-sold]').click()
      await cs.locator('[data-sold-ap]').fill('1176')
      await pick(page, cs.locator('.tp-field', { hasText: 'Carrier' }).first().locator('button').first(), 'Transamerica', 'Transamerica')
      await cs.locator('[data-sold-number]').fill(num)
      await cs.locator('[data-sold-draft]').fill(inDays(10).slice(0, 10))
      await cs.getByText('Approved', { exact: true }).click()
      await oldPolicy(page, cs, false); await cs.locator('[data-sold-save]').click()
      await shows(page, '.cs [data-sold-done="approved"]', 'it never said it was sold')
      const s = await kept('the sheet marked Sold', () => sheetNow(ctx, id), r => r.status === 'sold')
      must(s.lead_id, 'the sheet is Sold but made no lead'); must(s.policy_id, 'the sheet is Sold but made no client')
      const l = await leadNow(ctx, s.lead_id), p = await read(ctx.db.from('policies').select('agent_id, source, carrier_name, policy_number').eq('id', s.policy_id).single(), 'client')
      must(l.outcome === 'sold' && Number(l.sale_ap) === 1176 && l.assigned_rep_id === who.id, 'the lead isn\'t marked Sold with its $1,176')
      must(p.agent_id === who.id && p.source === 'call_sheet' && p.carrier_name === 'Transamerica' && p.policy_number === num, 'the new client doesn\'t have the carrier and policy number typed')
    })
    await step(page, 'looked for the new client after a sale', async () => { await go(page, '/agent/clients'); await until(page, 'the new client isn\'t on the Clients page', () => clientCard(page, `Robot Sol ${S}`).isVisible(), 12e3) })
  })
} }

// Looks for somebody under Follow up on Leads: a column on a computer, a tab on a phone (inside More when the tabs don't fit).
async function underFollowUp(page, name) {
  if (page.size === 'phone') {
    const bar = page.locator('.ma-seg.is-stages'), tab = bar.locator('[data-key="follow"]')
    if (await tab.isVisible()) await tab.click()
    else { await bar.locator('[data-ft-more]').click(); await page.locator('.ft-sheet button', { hasText: 'Follow up' }).click() }
  }
  const spot = page.locator(page.size === 'phone' ? '.ma-lead' : '[data-lane="follow"]', { hasText: name }).first()
  await until(page, 'they aren\'t under Follow up on Leads', () => spot.isVisible())
}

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
    await step(page, 'looked for them under Follow up after Not sold', async () => { await cs.locator('[data-sheet-close]').click(); await underFollowUp(page, `Robot Nia ${Size(wide)}`) })
  })
} }

// The same number twice: the second time it knows who they are, and both calls end up on one sheet.
const quicklog = { area: 'leads', does: 'quick logs two calls from the same number', async run(ctx, wide) {
  const who = await worker(ctx), name = `Robot Quinn ${Size(wide)}`, num = phone()
  await use(ctx, 'quicklog', who, { wide, allow: [SHEET], path: '/agent/leads' }, async page => {
    const cs = page.locator('.cs'), box = cs.locator('[data-quick-name]')
    const mine = () => read(ctx.db.from('call_sheets').select('id, info, status, log').eq('agent_id', who.id).eq('phone', num), 'call sheets')
    const number = async () => { const el = cs.locator('[data-quick] input').first(); await el.click(); await el.pressSequentially(typed(num), { delay: 3 }) }
    const save = async (why, end, done) => {
      await cs.locator(`[data-for="${why}"]`).click(); await cs.locator(`[data-end="${end}"]`).click(); await cs.locator('[data-quick-save]').click()
      await shows(page, `[data-quick-done="${done}"]`, done === 'joined' ? 'it never said the call was added to the sheet they already have' : 'it never said Logged')
    }
    const first = await step(page, 'quick logged a call', async () => {
      await page.locator('[data-quick-log]:visible').first().click(); await number(); await box.fill(name); await save('cash_out', 'covered', 'new')
      const [s] = await kept('the quick log', mine, r => r.length === 1 && r[0].log.length === 1)
      must(s.info.name === name && s.info.call_for === 'cash_out' && s.log[0].for === 'cash_out' && s.log[0].end === 'Already covered', 'the sheet doesn\'t have the name, the reason and how it ended')
      return s.id
    })
    await step(page, 'quick logged a second call from the same number', async () => {
      await cs.locator('[data-quick-again]').click(); await number()
      await until(page, 'the name didn\'t fill itself in for a number it knows', async () => await box.inputValue() === name)
      await save('payment', 'helped', 'joined')
      const all = await kept('the second call', mine, r => r.some(s => s.log.length > 1) || r.length > 1)
      must(all.length === 1 && all[0].id === first, 'the second call made a second sheet for the same person')
      must(all[0].log.map(l => l.for).join() === 'cash_out,payment', 'the sheet doesn\'t list both calls with their own reason')
    })
    await step(page, 'opened the full sheet after two quick logs', async () => {
      await cs.locator('[data-quick-full]').click(); await shows(page, '.cs [data-log="2"]', 'the sheet doesn\'t show both calls')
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

// Picks the person, their time zone if it asks, the first day with an open time, that time, and Book it. Gives back whether it asked.
async function bookIt(page, name) {
  await bookButton(page).click()
  await pick(page, page.locator('button[aria-label^="Who:"]'), name)
  await gone(page, '.fx-tzwait', 'it never stopped looking for their time zone'); await page.waitForTimeout(200)
  const zone = page.locator('button[aria-label="Client\'s time zone"]'), asked = await zone.isVisible()
  if (asked) await pick(page, zone, 'Central')
  const time = page.locator('button[aria-label^="Time (the client"]'), days = page.getByRole('radiogroup', { name: 'Day', exact: true }).getByRole('radio'), n = await days.count()
  let open = false
  for (let i = 0; i < n && !open; i++) { if (await days.nth(i).getAttribute('aria-checked') !== 'true') await days.nth(i).click(); await page.waitForTimeout(150); open = await time.isEnabled() }   // the day that's picked can't be tapped
  must(open, 'no day had an open time')
  await pick(page, time)
  await page.getByRole('button', { name: 'Book it', exact: true }).click()
  await until(page, 'the pop-up stayed open and said nothing', async () => !await page.getByRole('button', { name: 'Book it', exact: true }).count())
  return asked
}
const book = { area: 'calendar', does: 'books a call with a follow-up lead', async run(ctx, wide) {
  const who = await worker(ctx), name = `Bea ${Size(wide)}`, lead = await addLead(ctx.run, who, { name, stage: 'follow_up', outcome: 'follow_up', follow_up_at: inDays(1) })
  await use(ctx, 'book', who, { wide, allow: [{ rpc: ['agent_book_lead'] }], path: bookPath(wide) }, page => step(page, 'booked a call with a follow-up lead', async () => {
    await bookIt(page, name)
    await kept('the booked call', () => leadNow(ctx, lead), l => l.inbound_stage === 'booked' && !l.outcome)
    const ev = await read(ctx.db.from('inbound_events').select('detail').eq('lead_id', lead).eq('kind', 'booked').order('at', { ascending: false }).limit(1), 'booking')
    must(Date.parse(ev[0]?.detail?.at) > Date.now(), 'the booking has no time ahead of now')
  }))
} }
const bookclient = { area: 'calendar', does: 'books a check-in call with a client', async run(ctx, wide) {
  const who = await worker(ctx), first = `Cal ${Size(wide)}`, id = await addClient(ctx.run, who, { first })
  await use(ctx, 'bookclient', who, { wide, allow: [{ rpc: ['agent_book_client_call'] }], path: bookPath(wide) }, page => step(page, 'booked a check-in call with a client', async () => {
    const asked = await bookIt(page, `Robot ${first}`)
    await kept('the check-in call', () => read(ctx.db.from('agent_calendar_calls').select('at').eq('agent_id', who.id).eq('policy_id', id).maybeSingle(), 'calendar call'), c => Date.parse(c.at) > Date.now())
    must(!asked, 'it booked, but it asked for the time zone of a client whose city Ohvara has')
  }))
} }

// The same with no working hours saved, as most new agents are: any time from 8 AM to 8 PM their time, and a line that says why (P1274).
const booknohours = { area: 'calendar', does: 'books a call as a new agent who never set working hours', async run(ctx, wide) {
  const who = await ctx.fresh('empty', { as: `bookno${small(wide) ? 'phone' : 'desk'}` }), name = `Ned ${Size(wide)}`, lead = await addLead(ctx.run, who, { name, stage: 'follow_up', outcome: 'follow_up', follow_up_at: inDays(1) })
  await use(ctx, 'booknohours', who, { wide, allow: [{ rpc: ['agent_book_lead'] }], path: bookPath(wide) }, page => step(page, 'booked a call with no working hours set', async () => {
    await bookButton(page).click()
    await words(page, /set your working hours/, 'it never said the working hours aren\'t set')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await until(page, 'Cancel didn\'t close it', async () => !await page.locator('[data-no-hours]').count())
    await bookIt(page, name)
    await kept('the booked call', () => leadNow(ctx, lead), l => l.inbound_stage === 'booked' && !l.outcome)
  }))
} }

// ── mark a result ── the "How did it go?" pop-up on a lead they met yesterday. Sold is in the call sheet job.
const MARK = { rpc: ['set_inbound_outcome'] }
const metLead = (ctx, who, name) => addLead(ctx.run, who, { name, stage: 'met', at: inDays(-1) })
const card = (page, k) => page.locator(`[data-sheet="result"] button[data-result="${k}"]`)
const howItWent = async (page, k) => { await page.getByRole('button', { name: /How did it go/ }).first().click(); await card(page, k).click(); await page.locator('[data-result-save]').waitFor() }
const saveResult = async page => { const go = page.locator('[data-result-save]'); await go.click(); await until(page, 'the pop-up stayed open and said nothing', async () => !await go.count()) }
// No time found for them? Pick a day, as the pop-up says to. Still greyed out: a person is stuck here too.
async function markFollowUp(ctx, page, lead) {
  await howItWent(page, 'follow_up')
  const save = page.locator('[data-result-save]'), days = page.getByRole('radiogroup', { name: 'Follow up day' }).getByRole('radio')
  for (let i = 1, n = await days.count(); i < n && await save.isDisabled(); i++) { await days.nth(i).click(); await page.waitForTimeout(150) }
  if (await save.isDisabled()) no(`"${(await page.locator('[data-follow-slot]').innerText()).trim()}" It says that whatever day they pick, and Save follow-up stays greyed out`)
  await saveResult(page)
  await kept('the lead as a follow up', () => leadNow(ctx, lead), l => l.outcome === 'follow_up' && Date.parse(l.follow_up_at) > Date.now(), page)
}
const result = { area: 'leads', does: 'marks a lead they met Follow up, and another Not interested', async run(ctx, wide) {
  const who = await worker(ctx), S = Size(wide), [max, moe] = await Promise.all([metLead(ctx, who, `Max ${S}`), metLead(ctx, who, `Moe ${S}`)])
  await use(ctx, 'result', who, { wide, allow: [MARK], path: `/agent/inbounds/${max}` }, page => step(page, 'marked a lead they met Follow up', () => markFollowUp(ctx, page, max)))
  await use(ctx, 'result', who, { wide, allow: [MARK], path: `/agent/inbounds/${moe}` }, page => step(page, 'marked a lead they met Not interested, too expensive', async () => {
    await howItWent(page, 'not_interested')
    await page.getByRole('radio', { name: 'Too expensive' }).click(); await saveResult(page)
    await kept('the lead as not interested', () => leadNow(ctx, moe), l => l.outcome === 'not_interested' && /too expensive/i.test(l.outcome_reason || ''), page)
  }))
} }
// Most new agents have never set working hours. They still have to be able to say "call them back".
const resultnohours = { area: 'leads', does: 'marks a lead Follow up as a new agent who never set working hours', async run(ctx, wide) {
  const who = await ctx.fresh('empty', { as: `nohours${small(wide) ? 'phone' : 'desk'}` }), lead = await metLead(ctx, who, `Nel ${Size(wide)}`)
  await use(ctx, 'resultnohours', who, { wide, allow: [MARK], path: `/agent/inbounds/${lead}` }, page => step(page, 'marked a lead Follow up with no working hours set', () => markFollowUp(ctx, page, lead)))
} }

// P1282: a sale with no phone, waiting on the carrier, then approved: counted only then, once, on the leaderboard and as one client.
const deal = { area: 'leads', does: 'submits a deal that waits on the carrier, then says it\'s approved', async run(ctx, wide) {
  const who = await worker(ctx), last = `Deal${Size(wide)}${Date.now() % 1e4}`, ap = 2000 + Date.now() % 7000   // its own number, so it's found again among their other sales
  await sql(`insert into deal_teams (team_id, form_on, form_at) select agent_team_of('${who.id}'), true, now() on conflict (team_id) do update set form_on = true, form_at = coalesce(deal_teams.form_at, now())`)
  await use(ctx, 'deal', who, { wide, allow: [{ rpc: ['deal_submit', 'deal_approved'] }], path: '/agent' }, async page => {
    const mine = () => read(ctx.db.from('deals').select('id, status, lead_id, policy_id').eq('agent_id', who.id).eq('last', last), 'deals')
    const sales = () => sql(`select ap from team_sales_all(agent_team_of('${who.id}')) where agent = '${who.id}' and ap = ${ap}`)
    await step(page, 'submitted a deal that waits on the carrier', async () => {
      await page.locator('[data-submit-deal]:visible').first().click()
      await page.locator('[data-deal="first"]').fill('Robot'); await page.locator('[data-deal="last"]').fill(last); await page.locator('[data-deal="ap"]').fill(String(ap))
      await pick(page, page.locator('.sd .tp-field', { hasText: 'Carrier' }).locator('button').first(), 'Transamerica', 'Transamerica')
      await page.locator('.sd-seg').getByText('Waiting on the carrier').click(); await oldPolicy(page, page.locator('[data-deal-form]'), false); await page.locator('[data-deal-send]').click()
      await shows(page, '[data-deal-sent="waiting"]', 'it never said the deal was saved')
      const [d] = await kept('the deal', mine, r => r.length === 1); must(d.status === 'waiting' && !(await sales()).length, 'a deal that waits on the carrier already counts')
    })
    await step(page, 'said the carrier approved it', async () => {
      await page.waitForTimeout(700); await page.locator('[data-deal-done]').click()
      const w = page.locator('[data-deal-card] [data-waiting]', { hasText: last }); await w.locator('[data-its-approved]').click(); await w.locator('[data-draft-now]').click(); await w.locator('[data-approve-save]').click()
      await shows(page, '[data-deal-sent="approved"]', 'it never said the deal counts')
      const [d] = await kept('the approved deal', mine, r => r.length === 1 && r[0].status === 'approved'); must(d.policy_id || d.lead_id, 'the approved deal belongs to nobody on their lists')
      const counted = await sales(); must(counted.length === 1, `the team's sales have it ${counted.length} times, not once`)
    })
    await step(page, 'opened Your deals after a refresh', async () => { await go(page, '/agent'); await page.locator('[data-my-deals]:visible').click(); await until(page, 'the approved deal isn\'t in Your deals', () => page.locator('[data-deal-row="approved"]', { hasText: last }).isVisible(), 12e3) })
  })
} }

// P1281: the old policy question at the sale, and the call it puts on their calendar.
const oldcall = { area: 'leads', does: 'says a new sale has an old policy to cancel, finds the call on their calendar, says not yet, and takes it off', async run(ctx, wide) {
  const who = await ctx.fresh('empty', { as: `old${Size(wide).toLowerCase()}` }), first = `Old${Size(wide)}${Date.now() % 1e4}`   // its own: it turns Servicing off
  await sql(`update profiles set has_servicing = false where id = '${who.id}';
    insert into deal_teams (team_id, form_on, form_at) select agent_team_of('${who.id}'), true, now() on conflict (team_id) do update set form_on = true, form_at = coalesce(deal_teams.form_at, now());
    insert into old_call_teams (team_id, is_on) select agent_team_of('${who.id}'), true on conflict (team_id) do update set is_on = true`)
  const row = () => read(ctx.db.from('old_policies').select('id, old_car, best, moves, want_call').eq('agent_id', who.id).eq('first', first), 'old policy')
  const calls = () => read(ctx.db.from('agent_calendar_calls').select('at, old_id, who').eq('agent_id', who.id).ilike('who', `${first}%`).is('cancelled_at', null), 'calls')
  await use(ctx, 'oldcall', who, { wide, allow: [{ rpc: ['deal_submit', 'old_policy_act'] }], path: '/agent' }, async page => {
    let was
    await step(page, 'said a new sale has an old policy to cancel', async () => {
      await page.locator('[data-submit-deal]:visible').first().click(); const form = page.locator('[data-deal-form]')
      await page.locator('[data-deal="first"]').fill(first); await page.locator('[data-deal="last"]').fill('Robot'); await page.locator('[data-deal="phone"]').fill(`512555${String(1000 + Date.now() % 9000)}`); await page.locator('[data-deal="ap"]').fill('1200')
      await pick(page, form.locator('.tp-field', { hasText: 'Carrier' }).locator('button').first(), 'Transamerica', 'Transamerica')
      await form.locator('.sd-seg').getByText('Approved', { exact: true }).click(); await form.locator('[data-deal="draft"]').fill(dayOf(inDays(10)))
      must(await oldPolicy(page, form, true), 'the form never asked about an old policy')
      await pick(page, form.locator('[data-old-ask] .tp-field', { hasText: 'Who is the old policy with' }).locator('button').first(), 'Mutual of Omaha', 'Mutual of Omaha')
      await shows(page, '[data-old-line="booked"]', 'the time of the call never showed before saving'); await page.locator('[data-deal-send]').click()
      await shows(page, '[data-sent-old] [data-old-booked]', 'it never said when the call is')
      const [o] = await kept('the old policy', row, r => r.length === 1 && r[0].want_call); must(o.old_car === 'Mutual of Omaha' && o.best === 'afternoon', 'the old policy has the wrong carrier or time')
      const [c] = await kept('the call', calls, r => r.length === 1); must(Date.parse(c.at) > Date.now() + 10 * 864e5, 'the call is before the first payment'); was = c.at
    })
    const [{ id }] = await row(), card = page.locator(`[data-old-drawer] [data-old-id="${id}"]`)
    await step(page, 'opened that call after a refresh', async () => { await go(page, `/agent/calendar?oldcall=${id}`); await until(page, 'the call never opened its card', () => card.isVisible(), 12e3) })
    await step(page, 'moved it to another time', async () => {
      await card.locator('[data-old-move]').click(); await shows(page, '[data-old-drawer] [data-old-pick]', 'the times never showed')
      await card.locator('[data-old-pick] [role="radio"]').nth(1).click(); await pick(page, card.locator('[data-old-pick] button[aria-haspopup="listbox"]').first()); await card.locator('[data-old-pick-save]').click()
      await kept('the new time', calls, r => r.length === 1 && r[0].at !== was)
    })
    await step(page, 'took it off their calendar', async () => { await card.locator('[data-old-more]').click(); await card.locator('[data-old-off]').click(); await kept('that it\'s off', calls, r => !r.length) })
  })
} }

export const jobs = { deal, oldcall, sold, notsold, quicklog, bookempty, book, bookclient, booknohours, result, resultnohours }
