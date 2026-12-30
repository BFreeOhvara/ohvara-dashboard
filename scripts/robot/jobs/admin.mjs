// P1272: what only an admin does. A client whose agent deleted their account between two policies gets another agent.
import { Size, addClient, dayOf, kept, must, read, shows, step, until, use, worker } from './kit.mjs'

const alone = { area: 'admin', does: 'gives a client between two policies to another agent, after theirs deleted their account', async run(ctx, wide) {
  const S = Size(wide), left = await ctx.fresh('empty', { as: `left${S.toLowerCase()}` }), next = await worker(ctx), admin = await ctx.fresh('admin'), issued = dayOf(Date.now() - 3 * 864e5)
  const client = await addClient(ctx.run, left, { first: `Ola ${S}`, replaced_old_policy: true, new_issued_on: issued }), had = () => read(ctx.db.from('old_policies').select('agent_id').eq('policy_id', client).single(), 'old policy')
  await read(ctx.db.from('old_policies').insert({ agent_id: left.id, policy_id: client, first: `Robot Ola ${S}`, last: ctx.run.id, car: 'Americo', old_car: 'Globe Life', issued_on: issued }), 'old policy')
  await read(ctx.db.rpc('account_delete', { p_uid: left.id }), 'their agent deleting their account')
  must((await had()).agent_id === left.id, 'the "don\'t cancel the old policy yet" went away together with their agent')
  await use(ctx, 'alone', admin, { wide, allow: [{ rpc: ['admin_give_old_policy'] }], path: '/admin' }, async page => {
    const card = page.locator(`[data-alone="${client}"]`)
    await step(page, 'tapped Look on "needs an agent"', async () => {
      await until(page, 'the list of things to do says nothing about a client who needs an agent', async () => /needs? an agent/.test(await page.evaluate(() => document.body.innerText)))
      await page.locator('.ma-need, li, .fx-tile').filter({ hasText: /needs? an agent/ }).last().locator('a, button').filter({ hasText: /^Look$/ }).first().click()
      await shows(page, `[data-alone="${client}"]`, 'their client isn\'t on the list of clients who need an agent')
    })
    await step(page, 'gave the client to another agent', async () => {
      await card.locator('[data-alone-open]').click(); await page.locator(`[data-alone-agent="${next.id}"]`).click()
      await shows(page, `[data-alone-given="${client}"]`, 'it never said who they were given to'); await kept('who has them now', had, r => r.agent_id === next.id)
    })
    await step(page, 'tapped Undo, and gave them away again', async () => {
      await page.locator('[data-alone-undo]').last().click(); await shows(page, `[data-alone="${client}"]`, 'Undo didn\'t bring them back to the list'); await kept('taken back', had, r => r.agent_id === left.id)
      await card.locator('[data-alone-open]').click(); await page.locator(`[data-alone-agent="${next.id}"]`).click(); await kept('who has them now', had, r => r.agent_id === next.id)
    })
  })
  await use(ctx, 'alone', next, { wide, path: '/agent/clients?old=1' }, async page => step(page, 'looked at the client they were given', async () => {
    await shows(page, '[data-old-list]', 'nothing about old policies on Clients')
    const mine = page.locator('[data-old]').filter({ hasText: `Robot Ola ${S}` }).first(), fold = page.locator('[data-old-fold="wait"] > button'); if (!await mine.isVisible() && await fold.count()) await fold.click()
    await until(page, 'the client they were given isn\'t there, or not what to do', async () => /Their agent left[\s\S]*don’t cancel/i.test(await mine.innerText()))
  }))
} }

export const jobs = { alone }
