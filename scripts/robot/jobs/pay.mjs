// P1284: the Pay page, from a comp level to a deal with its number. The copy has no comp grid, so the job brings a made-up one for a carrier the
// deal form offers. Every rate is invented. clean.sql takes it away again (source 'robot').
import { Size, go, kept, must, pick, read, shows, small, step, until, use } from './kit.mjs'
import { sql } from '../lib.mjs'

const CARRIER = 'Transamerica', PRODUCT = 'Robot Ten'
const grid = who => sql(`insert into pay_teams (team_id, is_on) select agent_team_of('${who.id}'), true on conflict (team_id) do update set is_on = true;
  insert into deal_teams (team_id, form_on, form_at) select agent_team_of('${who.id}'), true, now() on conflict (team_id) do update set form_on = true, form_at = coalesce(deal_teams.form_at, now());
  insert into pay_carriers (name, note) values ('${CARRIER}', 'robot') on conflict (name) do nothing;
  insert into pay_rates (carrier, product, level, pct, from_day, source) select '${CARRIER}', p, l, l, '2020-01-01', 'robot' from unnest(array['${PRODUCT}', 'Robot Twenty']) p, generate_series(50, 145, 5) l on conflict do nothing;
  insert into pay_rules (carrier, kind, val, from_day, source) select '*', k, v, '2020-01-01', 'robot' from (values ('advance', 50), ('reserve', 10), ('limit', 1000), ('lag', 2), ('bank', 1)) x (k, v) where not exists (select 1 from pay_rules r where r.carrier = '*' and r.product is null and r.kind = x.k); select 1 as done`)

const paynumber = { area: 'pay', does: 'picks their comp level, submits a deal with a product from the carrier\'s own list, and Pay has a number for it', async run(ctx, wide) {
  const who = await ctx.fresh('empty', { as: `pay${small(wide) ? 'phone' : 'desk'}` }), last = `Pay${Size(wide)}${Date.now() % 1e4}`, today = new Date().toLocaleDateString('en-CA', { timeZone: 'America/Chicago' })
  await grid(who)
  await use(ctx, 'paynumber', who, { wide, allow: [{ rpc: ['my_pay_set', 'deal_submit'] }], path: '/agent/pay' }, async page => {
    await step(page, 'picked their comp level on Pay', async () => {
      await shows(page, '[data-pay-setup]', 'Pay never asked for their comp level')
      const box = i => page.locator('[data-pay-setup] .tp-field').nth(i).locator('button').first(); await pick(page, box(0), '100'); await pick(page, box(1), 'Spark')
      await page.locator('[data-pay-level]').click(); await until(page, 'it still asks for their comp level', async () => !await page.locator('[data-pay-setup]').isVisible())
      const [p] = await kept('their comp level', () => sql(`select levels from pay_people where agent_id = '${who.id}'`), r => r.length === 1); must(p.levels[0]?.level === 100, 'the level they picked isn\'t the one that was kept')
    })
    await step(page, 'submitted a deal with a product from the carrier\'s own list', async () => {
      await go(page, '/agent'); await page.locator('[data-submit-deal]:visible').first().click()
      await page.locator('[data-deal="first"]').fill('Robot'); await page.locator('[data-deal="last"]').fill(last); await page.locator('[data-deal="ap"]').fill('1000')
      await pick(page, page.locator('.sd .tp-field', { hasText: 'Carrier' }).locator('button').first(), CARRIER, CARRIER)
      await shows(page, '[data-deal-products]', 'the products of that carrier never showed'); await pick(page, page.locator('[data-deal-products] button').first(), PRODUCT)
      await page.locator('.sd-seg').getByText('Approved', { exact: true }).click(); await page.locator('#sd-form input[type="date"]').fill(today); await page.locator('[data-deal-send]').click()
      await shows(page, '[data-deal-sent]', 'it never said the deal was saved')
      const [d] = await kept('the deal', () => read(ctx.db.from('deals').select('product').eq('agent_id', who.id).eq('last', last), 'deals'), r => r.length === 1); must(d.product === PRODUCT, `the deal has "${d.product}", not the product they picked`)
    })
    await step(page, 'looked for that deal\'s number on Pay', async () => {
      await go(page, '/agent/pay'); const expected = async () => Number((await page.locator('[data-pay-expected]').innerText()).replace(/[^0-9.]/g, ''))
      await shows(page, '[data-pay-expected]', 'Pay never opened')
      await until(page, 'the deal has no number on Pay, not this month and not the next', async () => { if (await expected() > 0) return true; const next = page.locator('[aria-label="Month after"]'); if (await next.isEnabled()) await next.click(); await page.waitForTimeout(1500); return await expected() > 0 }, 15e3)
      must(Math.abs(await expected() - 450) < 0.01, `Pay says $${await expected()} for it, and $1,000 at 100%, half up front, less 10%, is $450`)
      await shows(page, '[data-pay-unchecked]', 'it doesn\'t say this one isn\'t checked yet')
    })
  })
} }

export const jobs = { paynumber }
