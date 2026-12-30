// What only an admin does. P1272: a client whose agent deleted their account between two policies gets another agent.
import { Size, addClient, dayOf, kept, must, read, shows, step, until, use, worker } from './kit.mjs'
import { nameFor } from '../lib.mjs'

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

// P1285: Our team on Agents is the Team Leaders' own page. What the admin does there is saved as the admin, and a leader of that team sees it.
const ours = { area: 'admin', does: 'on Our team, adds somebody and writes a note about them; a leader of that team sees both. Then opens a row of What\'s new and comes back', async run(ctx, wide) {
  const db = ctx.db, admin = await ctx.fresh('admin'), team = await read(db.rpc('agent_team_ours'), 'our team'), word = wide < 768 ? 'oursphone' : 'oursdesk', name = nameFor(ctx.run, word), note = `Met at the fair, ${ctx.run.id}`
  const lead = await ctx.fresh('leader', { as: `lead${word}` })
  await read(db.rpc('agent_team_put', { p_agent: lead.id, p_team: team, p_how: 'admin', p_by: admin.id }), 'our team'); await read(db.from('agent_team_members').update({ role: 'leader' }).eq('agent_id', lead.id).eq('team_id', team), 'leader')
  const row = () => read(db.from('team_people').select('id, team_id, team_people_log(by_id, kind, text)').eq('name', name).maybeSingle(), 'the person'), find = page => page.locator('[data-tab="agents"] input[type="search"]').first()
  let who
  const done = await use(ctx, 'ours', admin, { wide, allow: [{ rpc: ['team_tracker_add', 'team_tracker_change'] }], path: '/admin/agents' }, async page => {
    await step(page, 'added somebody to our team by hand', async () => {
      await shows(page, '[data-tab="agents"]', 'our team\'s list never showed'); await page.locator('[data-add-open]').first().click(); await page.locator('[data-add="add"]').click()
      const box = page.locator('[role="dialog"]').last(); await box.getByLabel('Name').fill(name); await box.locator('.tp-primary').last().click()
      who = await kept('the person on our team', row, r => r.team_id === team)
    })
    await step(page, 'wrote a note about them', async () => {
      await find(page).fill(name); await page.locator(`[data-person="${who.id}"]`).first().click()
      const box = page.locator(`[data-tracker-person="${who.id}"]`); await box.getByLabel(`Add a note about ${name}`).fill(note); await box.locator('.t23-note button').click()
      await kept('the note, with the admin\'s name on it', row, r => r.team_people_log.some(l => l.text === note && l.by_id === admin.id))
      await page.keyboard.press('Escape')
    })
    await step(page, 'opened a row of What\'s new and came back', async () => {
      const flip = page.locator('[data-whats-new-flip]'); await shows(page, '[data-whats-new-flip]', 'What\'s new isn\'t there'); if (await flip.getAttribute('aria-expanded') !== 'true') await flip.click()
      await page.locator('[data-new-row]').first().click(); await shows(page, '[data-look-back] a', 'the sample page has no way back')
      await page.locator('[data-look-back] a').click(); await shows(page, '[data-tab="agents"]', 'it didn\'t come back to our team')
    })
  })
  if (done) await use(ctx, 'ours', lead, { wide, path: '/agent/team?tab=agents' }, async page => step(page, 'looked for the person the admin added', async () => {
    await shows(page, '[data-tab="agents"]', 'the leader\'s list never showed'); await find(page).fill(name); await shows(page, `[data-person="${who.id}"]`, 'they aren\'t on the leader\'s list')
    await page.locator(`[data-person="${who.id}"]`).first().click(); const box = page.locator(`[data-tracker-person="${who.id}"]`); await box.locator('.t23-log summary').click()
    await until(page, 'the note the admin wrote isn\'t there', async () => (await box.innerText()).includes(note))
  }))
} }

export const jobs = { alone, ours }
