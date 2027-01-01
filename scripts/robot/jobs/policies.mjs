// P1248: policies that need saving, and when an old policy is safe to cancel.
import { nameFor } from '../lib.mjs'
import { SHEET, Size, addClient, boss, dayOf, go, gone, inDays, kept, must, oldPolicy, phone, pick, read, sheet, sheetNow, shows, small, step, until, use } from './kit.mjs'

// ── policies that need saving ── they come from Eterna through a door, so the robot writes its own the way the door does.
const row = id => `[data-saving-item="${id}"]`
// An agent's row on the Tracker: Eterna's policies hang on that, not on the account.
async function writer(ctx, as) {
  const who = await ctx.fresh('empty', { as })
  who.person = ctx.track('team_people', (await read(ctx.db.from('team_people').insert({ team_id: ctx.team, agent_id: who.id, name: who.name, step: 'contracting' }).select('id').single(), 'their row on the Tracker')).id)
  return who
}
// days: how long nobody has touched it. 6 or more = their leader has to pick.
async function needsSaving(ctx, who, first, { days = 0, cls = 'lapsed', word = 'UW Lapsed', worst = 6, ap = 1200 } = {}) {
  const on = dayOf(inDays(-days)), num = `RB-${who.as}-${first}`
  return (await read(ctx.db.from('save_policies').insert({ team_id: ctx.team, person_id: who.person, key: `RB${ctx.run.id}${who.as}${first}`.toUpperCase(), num, first: `Robot ${first}`, last1: 'K', carrier: 'Americo', st: 'TX', ap, word, cls, cls_on: on, open_on: on, times: 1, worst, moved_at: inDays(-days) }).select('id').single(), 'policy that needs saving')).id
}
const savedNow = (ctx, id) => read(ctx.db.from('save_policies').select('acted, moved_at, fixed_at, offer_to, closed_on').eq('id', id).single(), 'policy that needs saving')
const logged = (ctx, id, act, who) => kept(`who tapped it (${act})`, () => read(ctx.db.from('save_log').select('act, by_id').eq('item_id', id).order('id', { ascending: false }).limit(1).maybeSingle(), 'what was tapped'), l => l.act === act && l.by_id === who.id)
const today = iso => !!iso && dayOf(iso) === dayOf(new Date())

const saving = { area: 'clients', does: 'opens the policies that need saving from Home, taps Working on it and Fixed', async run(ctx, wide) {
  const who = await writer(ctx, `saver${Size(wide).toLowerCase()}`)
  const lou = await needsSaving(ctx, who, 'Lou', { days: 1 }), mo = await needsSaving(ctx, who, 'Mo', { days: 1, cls: 'missed', word: 'Past Due', worst: 5, ap: 800 })
  await use(ctx, 'saving', who, { wide, allow: [{ rpc: ['save_act'] }], path: '/agent' }, async page => {
    const line = page.locator('[data-saving="line"]')
    await step(page, 'opened the policies that need saving from Home', async () => {
      await shows(page, '[data-saving="line"]', 'Home says nothing about the 2 policies that need saving')
      const said = await line.innerText(); must(/2 policies need saving/.test(said) && /\$2,000 AP/.test(said), `Home says "${said.replace(/\s+/g, ' ')}" and not 2 policies and $2,000`)
      await line.click()
      await shows(page, `[data-saving="mine"] ${row(lou)}`, 'the list of policies that need saving never opened')
      must(await page.locator(`[data-saving="mine"] ${row(mo)}`).isVisible(), 'only one of the two policies is on the list')
    })
    await step(page, 'tapped Working on it on a policy that needs saving', async () => {
      await page.locator(row(lou)).getByRole('button', { name: 'Working on it', exact: true }).click()
      await until(page, 'it never said "Working on it, today"', async () => /Working on it, today/.test(await page.locator(row(lou)).innerText()))
      await kept('Working on it', () => savedNow(ctx, lou), s => s.acted && today(s.moved_at) && !s.fixed_at && !s.closed_on)
      await logged(ctx, lou, 'working', who)
    })
    await step(page, 'tapped Fixed on a policy that needs saving', async () => {
      await page.locator(row(mo)).getByRole('button', { name: 'Fixed', exact: true }).click()
      const wait = page.locator('[data-saving-fold="wait"]')
      await gone(page, row(mo), 'it stayed on the list after Fixed')
      await shows(page, '[data-saving-fold="wait"]', 'there is no "Waiting for Eterna to show it"')
      await wait.locator('button').first().click()
      await until(page, 'it isn\'t under Waiting for Eterna', async () => /Mo K\.[\s\S]*You said it’s fixed/.test(await wait.innerText()))
      await kept('Fixed', () => savedNow(ctx, mo), s => s.acted && today(s.fixed_at) && !s.closed_on)   // still open: only Eterna can say it's saved
      await logged(ctx, mo, 'fixed', who)
    })
    await step(page, 'went back to Home after tapping Fixed', async () => {
      await go(page, '/agent')
      await until(page, 'Home doesn\'t say 1 policy needs saving', async () => /1 policy needs saving/.test(await line.innerText()))
    })
  })
} }

const savingpick = { area: 'clients', does: 'as a leader, says who tries next on two policies nobody touched for 6 days', async run(ctx, wide) {
  const S = Size(wide).toLowerCase(), lead = await boss(ctx), who = await writer(ctx, `late${S}`), mate = await ctx.fresh('empty', { as: `mate${S}` })
  await read(ctx.db.from('agent_licenses').insert({ profile_id: mate.id, state: 'TX' }), 'the teammate\'s license')
  const pat = await needsSaving(ctx, who, 'Pat', { days: 6 }), rae = await needsSaving(ctx, who, 'Rae', { days: 8 })
  await use(ctx, 'savingpick', lead, { wide, allow: [{ rpc: ['save_choose', 'save_takers'] }], path: '/agent/team' }, async page => {
    const inPick = id => `[data-saving-team] [data-saving-group="pick"] ${row(id)}`
    await step(page, 'opened the team\'s policies that need saving', async () => {
      if (!await page.locator('section[data-tab="agents"]').count()) await page.getByRole('tab', { name: /^Agents/ }).first().click()   // the tab that's open can't be tapped
      await shows(page, '[data-saving="team"]', 'the Agents tab says nothing about policies that need saving')
      const said = await page.locator('[data-saving="team"]').innerText(); must(/policies need saving/.test(said) && /for you to pick/.test(said), `the line says "${said.replace(/\s+/g, ' ')}" and not that there are some to pick`)
      await page.locator('[data-saving="team"]').click()
      for (const id of [pat, rae]) await shows(page, inPick(id), 'a policy nobody touched for 6 days isn\'t under Pick who tries next')
    })
    await step(page, 'let the agent keep trying on a policy', async () => {
      await page.locator(`${inPick(pat)} .s40-open`).click()
      await page.locator(inPick(pat)).getByRole('button', { name: /keeps trying$/ }).click()
      await gone(page, inPick(pat), 'it stayed under Pick who tries next')
      await kept('keeps trying', () => savedNow(ctx, pat), s => s.acted && today(s.moved_at) && !s.offer_to && !s.closed_on)
      await logged(ctx, pat, 'keep', lead)
    })
    await step(page, 'offered a policy to a teammate', async () => {
      await page.locator(`${inPick(rae)} .s40-open`).click()
      await page.locator(inPick(rae)).getByRole('button', { name: 'Offer to a teammate', exact: true }).click()
      await shows(page, `${inPick(rae)} [data-saving-who]`, 'it never showed who can take it')
      const them = page.locator(`${inPick(rae)} [data-saving-who]`).getByRole('button', { name: mate.name, exact: true })
      must(await them.count(), 'the teammate licensed in that state isn\'t there to pick')
      await them.click()
      await gone(page, inPick(rae), 'it stayed under Pick who tries next')
      await kept('the offer to the teammate', () => savedNow(ctx, rae), s => s.offer_to === mate.id && s.acted && today(s.moved_at) && !s.closed_on)
      await logged(ctx, rae, 'offer', lead)
    })
  })
} }

// ── the old policy a client is replacing ──
const OLD = 'Mutual of Omaha', OLDSAVE = [SHEET, { rpc: ['old_policy_act'] }]
const oldNow = (ctx, sheetId) => read(ctx.db.from('old_policies').select('id, policy_id, old_car, issued_on, paid_on, said_by, ok_at, vas_at, task_id, done_on').eq('sheet_id', sheetId).eq('main', true).maybeSingle(), 'old policy')
// A new call with someone who cancels their old policy for the new one, sold. The card under the sale has to say: not yet.
async function sellOver(ctx, page, who, name, num) {
  const { cs, id } = await sheet(ctx, page, who, { name, num, fill: async (cs, box) => {
    await box('replacing').getByText('Yes', { exact: true }).click()
    await pick(page, box('old_carrier').locator('button').first(), OLD, OLD)
    await box('old_plan').getByText('Cancel it', { exact: true }).click()
    await shows(page, '.cs [data-old-wait]', 'the sheet never said to tell them not to cancel yet')
  } })
  return step(page, 'sold someone who is replacing an old policy', async () => {
    await cs.locator('[data-sheet-sold]').click()
    await cs.locator('[data-sold-ap]').fill('1176')
    await pick(page, cs.locator('.tp-field', { hasText: 'Carrier' }).first().locator('button').first(), 'Transamerica', 'Transamerica')
    await cs.locator('[data-sold-draft]').fill(dayOf(inDays(10)))
    await cs.getByText('Approved', { exact: true }).click(); await oldPolicy(page, cs, true)
    await cs.locator('[data-sold-save]').click()
    await shows(page, '.cs [data-sold-done="approved"]', 'it never said it was sold')
    await shows(page, '.cs [data-old="wait"]', 'the sale says nothing about the old policy')
    must(/don’t cancel yet/.test(await cs.locator('[data-old]').innerText()), 'it doesn\'t say not to cancel the old policy yet')
    const o = await kept('the old policy', () => oldNow(ctx, id), r => r.old_car === OLD)
    must(!o.ok_at && !o.paid_on, 'the old policy is OK to cancel before the new one is paid')
    return { cs, id, old: o.id, client: (await sheetNow(ctx, id)).policy_id }
  })
}
// Says the new one is issued and paid, with both days, on whichever page the card is.
async function paid(ctx, page, card, sheetId) {
  const issued = dayOf(inDays(-3)), cleared = dayOf(inDays(-1))
  await card.locator('[data-old-paid]').click()
  await card.locator('[data-old-issued]').fill(issued); await card.locator('[data-old-cleared]').fill(cleared)
  await card.locator('[data-old-form="paid"] [type="submit"]').click()
  return kept('the two days', () => oldNow(ctx, sheetId), r => r.issued_on === issued && r.paid_on === cleared && r.said_by === 'agent' && !!r.ok_at && !r.done_on)
}
// A made-up agent starts with Servicing on, like every free account.
const servicing = (ctx, who, on) => read(ctx.db.from('profiles').update({ has_servicing: on, billing_exempt: true }).eq('id', who.id), 'Servicing')
const something = async (page, card) => {
  await card.locator('[data-old-more]').click()
  await until(page, 'More shows nothing to say', async () => (await card.locator('[data-old-menu] button').allInnerTexts()).some(t => /They’re keeping it/.test(t)))
}

const oldpolicy = { area: 'clients', does: 'sells someone who replaces an old policy, says the new one is paid, and gets the number to cancel the old one', async run(ctx, wide) {
  const S = Size(wide), who = await ctx.fresh('empty', { as: `selfie${S.toLowerCase()}` })
  await servicing(ctx, who, false)
  await use(ctx, 'oldpolicy', who, { wide, allow: OLDSAVE, path: '/agent/leads' }, async page => {
    const { cs, id, old, client } = await sellOver(ctx, page, who, `Robot Ola ${S}`, phone())
    const [{ line }] = await ctx.sql(`select coalesce(nullif(servicing_path('${OLD}', 'cancel') ->> 'phone', ''), (select service_phone from carriers where name = '${OLD}')) line`), digits = String(line).replace(/\D/g, '').slice(-10)
    const calls = async card => String(await card.locator('[data-old-call]').getAttribute('href')).replace(/\D/g, '').slice(-10) === digits
    await step(page, 'said the new policy is paid', async () => {
      const o = await paid(ctx, page, cs.locator(`[data-old-id="${old}"]`), id)
      must(client && o.policy_id === client, 'the old policy isn\'t tied to the new client')
      await shows(page, `.cs [data-old-id="${old}"][data-old="ok"]`, 'it never said OK to cancel now')
      const card = cs.locator(`[data-old-id="${old}"]`)
      must(/OK to cancel now/.test(await card.innerText()), 'it never said OK to cancel now'); must(await calls(card), 'the button doesn\'t call the old carrier')
    })
    await step(page, 'looked for the old policy on Clients', async () => {
      await go(page, '/agent/clients')
      const at = `[data-old-list] [data-old-id="${old}"][data-old="ok"]`
      await shows(page, at, 'the old policy isn\'t on Clients as OK to cancel'); must(await calls(page.locator(at)), 'the button on Clients doesn\'t call the old carrier')
    })
    await step(page, 'tapped More on an old policy', () => something(page, page.locator(`[data-old-list] [data-old-id="${old}"]`)))
  })
} }

// With Servicing our team makes the call: there's nothing to dial, and a step for a VA.
const oldpolicyours = { area: 'clients', does: 'the same with Servicing: our team cancels the old one', async run(ctx, wide) {
  const S = Size(wide), who = await ctx.fresh('empty', { as: `served${S.toLowerCase()}` }), num = phone()
  await servicing(ctx, who, true)
  await use(ctx, 'oldpolicyours', who, { wide, allow: OLDSAVE, path: '/agent/leads' }, async page => {
    const { id, old, client: made } = await sellOver(ctx, page, who, `Robot Vic ${S}`, num)
    // while Submit a policy is open to agents, a sale with Servicing leads on to it and that page makes the client; while it's closed the sale does
    must(made || await page.locator('.cs [data-to-submit]').isVisible(), 'the sale made no client and doesn\'t lead on to the servicing details')
    const client = made || await addClient(ctx.run, who, { first: 'Vic', last: S, client_phone: num, carrier_name: 'Transamerica', sold: 0 })
    await step(page, 'said the new policy is paid, on Clients', async () => {
      await go(page, '/agent/clients')
      const card = page.locator(`[data-old-list] [data-old-id="${old}"]`)
      await shows(page, `[data-old-list] [data-old-id="${old}"][data-old="wait"]`, 'the old policy isn\'t on Clients as don\'t cancel yet')
      const o = await paid(ctx, page, card, id)
      must(o.policy_id === client, 'the old policy isn\'t tied to the new client')
      await shows(page, `[data-old-fold="ours"] [data-old-id="${old}"][data-old="ok"]`, 'it isn\'t under Our team is cancelling')
      must(/Our team makes this call/.test(await card.innerText()), 'it doesn\'t say our team makes the call')
      must(!await card.locator('[data-old-call], [data-old-done]').count(), 'it still asks the agent to call the old carrier')
      const t = o.vas_at && o.task_id && await read(ctx.db.from('servicing_tasks').select('kind, status, policy_id').eq('id', o.task_id).single(), 'our team\'s step')
      must(t && t.kind === 'carrier_call' && t.status === 'requested' && t.policy_id === client, 'our team has no step to cancel the old policy')
    })
    await step(page, 'tapped More on an old policy', () => something(page, page.locator(`[data-old-list] [data-old-id="${old}"]`)))
  })
} }

// ── somebody who came in from Eterna by themselves (P1289) ── set aside until a leader follows them, so the robot writes the row the way the door does.
const eternapeople = { area: 'team', does: 'as a leader, finds somebody who came in from Eterna, reads what they sold, follows them, takes that back, and takes them off the list', async run(ctx, wide) {
  const S = Size(wide).toLowerCase(), lead = await boss(ctx), name = nameFor(ctx.run, `eterna${S}`), on = dayOf(new Date())
  const who = ctx.track('team_people', (await read(ctx.db.from('team_people').insert({ team_id: ctx.team, name, step: 'selling', out: 'eterna', eterna_new: new Date().toISOString(), program: 'Limitless', states: ['TX'] }).select('id').single(), 'their row')).id)
  await read(ctx.db.from('save_policies').insert({ team_id: ctx.team, person_id: who, key: `RBE${ctx.run.id}${S}`.toUpperCase(), num: `RB-E-${S}`, first: 'Robot Uma', last1: 'K', carrier: 'Americo', product: 'Robot Term', st: 'TX', ap: 1440, word: 'Active', cls: 'ok', cls_on: on, sold_on: on, times: 0, worst: 0 }).select('id').single(), 'their policy')
  const row = () => read(ctx.db.from('team_people').select('out').eq('id', who).single(), 'their row'), told = () => read(ctx.db.from('notifications').select('id').ilike('title', `%${name}%`), 'alerts')
  await use(ctx, 'eternapeople', lead, { wide, allow: [{ rpc: ['eterna_set'] }], path: '/agent/team?tab=agents' }, async page => {
    const one = page.locator(`[data-quiet-person="${who}"]`)
    await step(page, 'looked for somebody who came in from Eterna', async () => {
      await shows(page, '[data-tab="agents"]', 'the Agents tab never showed'); await page.locator('[data-tab="agents"] input[type="search"]').first().fill(name)
      await shows(page, `[data-person="${who}"][data-quiet]`, 'search doesn\'t find them'); await page.locator(`[data-person="${who}"]`).first().click()
      await shows(page, `[data-quiet-person="${who}"] [data-policy]`, 'their policy isn\'t on their page')
      const said = (await one.innerText()).replace(/\s+/g, ' '); must(/\$1,440/.test(said) && /Americo, Robot Term/.test(said), 'their page has no $1,440 and no product')
    })
    await step(page, 'followed them', async () => {
      await one.locator('[data-follow-them]').click(); await kept('that a leader follows them', row, r => r.out === null)
      await shows(page, '[data-followed]', 'it never said that they are on the list now')
    })
    await step(page, 'took that back', async () => {
      await page.locator('[data-follow-undo]').click(); await kept('that nobody follows them', row, r => r.out === 'eterna')
      await shows(page, `[data-quiet-person="${who}"]`, 'their page didn\'t go back')
    })
    await step(page, 'took them off the list', async () => {
      await one.locator('[data-off-ask]').click(); await one.locator('[data-off-yes]').click(); await kept('that they\'re off the list', row, r => r.out === 'left')
      await gone(page, `[data-person="${who}"]`, 'they\'re still on the list')
    })
    must(!(await told()).length, 'somebody got an alert about them')
  })
} }

// P1301: Eterna's name for who invited somebody isn't quite a leader's. One question on top of Agents, and whoever it is has them from then on.
const whoinvited = { area: 'team', does: 'as a leader, says who invited somebody new in Eterna, and that\'s their leader from then on', async run(ctx, wide) {
  const S = Size(wide).toLowerCase(), lead = await boss(ctx), name = nameFor(ctx.run, `newby${S}`), on = dayOf(new Date()), up = `${small(wide) ? 'Ro' : 'Rob'} ${lead.name.split(' ').pop()}`, ask = `[data-upline-ask="${up.toLowerCase()}"]`
  const who = ctx.track('team_people', (await read(ctx.db.from('team_people').insert({ team_id: ctx.team, name, step: 'contracting', eterna: { status: 'Pending Agent Action', at: on, on }, eterna_kept: { onboarding: new Date().toISOString() }, eterna_more: { upline: up } }).select('id').single(), 'their row')).id)
  await use(ctx, 'whoinvited', lead, { wide, allow: [{ rpc: ['upline_answer'] }], path: '/agent/team?tab=agents' }, page => step(page, 'said who invited somebody new in Eterna', async () => {
    await shows(page, ask, 'it never asked who invited them'); must((await page.locator(ask).innerText()).includes(name), 'it doesn\'t say who it\'s about')
    await page.locator(`${ask} [data-upline-pick="${lead.id}"]`).click()
    await kept('that this leader has them now', () => read(ctx.db.from('team_people').select('handler').eq('id', who).single(), 'their row'), r => r.handler === lead.id)
    await gone(page, ask, 'it still asks'); must(!(await read(ctx.db.from('notifications').select('id').ilike('title', `%${name}%`), 'alerts')).length, 'somebody got an alert about them')
  }))
} }

export const jobs = { saving, savingpick, oldpolicy, oldpolicyours, eternapeople, whoinvited }
