// P1272 — after somebody deletes their account, for real on the test copy: what the window says, what still gets charged when the next bill comes round,
// who's told, and a client left between two policies. Made-up people delete by hand in the portal; the timers and lead-spend run after that; the copy's
// stand-in Stripe writes down every call. Takes everything away again. Never live: the robot's core refuses it.
//   npm run copy -- keep supabase/migrations/407_p1272_after_delete.sql ; npm run copy -- functions delete-account lead-spend ; npm run copy -- portal
//   node scripts/p1272-copy.mjs [part]      part: before dialer owner plain down client   (nothing = all). SHOTS=folder keeps pictures
import { createClient } from '@supabase/supabase-js'
import { chromium } from 'playwright'
import { holding } from './copy/turn.mjs'
import { keys, onlyOnCopy, q } from './copy/db.mjs'
import { TEAM, cleanup, db, make, newRun, open, read, settle, signIn, sleep, sql } from './robot/lib.mjs'

const k = await keys(); onlyOnCopy('Deleting made-up people', k.url, k.service)
const only = process.argv.slice(2), run = newRun(), W = run.id[0].toUpperCase() + run.id.slice(1), people = [], teams = [], customers = [], SHOTS = process.env.SHOTS
let n = 0, bad = 0
const ok = (what, pass, more = '') => { n++; if (!pass) bad++; console.log(`${pass ? 'ok ' : 'BAD'}  ${what}${pass ? '' : `  ->  ${String(more).slice(0, 500)}`}`) }
const as = async who => { const s = await signIn(who); return createClient(k.url, k.anon, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false }, global: { headers: { Authorization: `Bearer ${s.access_token}` } } }) }
const one = async s => (await sql(s))[0]

// ── people ── real: not on the test team and no sample account, so they can be charged like anyone
async function person(as_, { kind = 'empty', real = true, stripe = 'cus_card' } = {}) {
  const w = await make(run, kind, { as: as_ }); people.push(w.id)
  if (stripe) customers.push(w.customer = `${stripe}${run.id}${as_}`)
  await sql(`update profiles set stripe_customer_id = ${w.customer ? q(w.customer) : 'null'} ${real ? ', is_demo = false, is_test = false' : ''} where id = ${q(w.id)};${real ? `delete from agent_team_members where agent_id = ${q(w.id)};` : ''} select 1 as ok`)
  return w
}
const dialer = who => sql(`insert into dialer_subscriptions (agent_id, status, price_cents, included_minutes, overage_cents_per_hour, period_start, period_end) values (${q(who.id)}, 'active', 14900, 1200, 500, billing_today() - 7, billing_today()); select 1 as ok`)
const everyone = on => sql(`update app_settings set delete_stops_charges = ${on} where id = 1; select 1 as ok`)
// The next bill comes round, and the card charger runs, like the timers do it.
async function bills() {
  await sql('select dialer_tick(); select agency_tick(); select 1 as ok')
  await sql(`select fulfillment_cron_post('lead-spend', '{"action":"run"}'::jsonb); select 1 as ok`); await sleep(9000)
}
const charges = async who => (await one(`select coalesce(string_agg(kind || ' $' || amount_cents / 100 || ' ' || status, ', ' order by created_at), '') l from lead_spend_charges where ${q(who.id)} in (agent_id, payer_id)`)).l
const stripe = async who => (await one(`select coalesce(string_agg(replace(said, ${q(who.customer)}, 'them'), ' | ' order by id), '') l from copy.caught where to_whom = ${q(who.customer)}`)).l
const cancels = async () => (await one(`select count(*)::int c from copy.caught where said like 'DELETE /v1/subscriptions/sub_copyplan%' and at > now() - interval '10 minutes'`)).c
const took = l => (l.match(/POST \/v1\/payment_intents \$[\d.]+/g) || []).join(', ')
const gone = async who => (await one(`select deleted_at is not null as d from profiles where id = ${q(who.id)}`)).d
const bells = async (id, type) => (await one(`select coalesce(string_agg(title || ' // ' || detail, ' ## ' order by created_at), '') l from notifications where profile_id = ${q(id)} and type = ${q(type)}`)).l

// ── the portal ──
const b = await chromium.launch()
const shot = async (p, name) => { if (SHOTS) { await sleep(350); await p.screenshot({ path: `${SHOTS}/${name}.png`, animations: 'disabled' }) } }
async function visit(who, o, f) { const p = await open(b, who, { allow: 'all', ...o }); try { p.setDefaultTimeout(20e3); await settle(p); const r = await f(p); const wrong = p.problems.filter(x => !(o.fine?.test(x.saw) || /auth\/v1\/logout answered 403/.test(x.saw))); // the sign-in is gone before the page signs out: that's fine
  if (wrong.length) ok(`${who.as}: nothing broke on the page`, false, JSON.stringify(wrong)); return r } catch (e) { if (SHOTS) await p.screenshot({ path: `${SHOTS}/broke-${who.as}.png` }).catch(() => {}); throw e } finally { await p.leave() } }
const windowOf = async (who, phone, f, o = {}) => visit(who, { ...(phone ? { wide: 390, path: '/settings?set=account' } : { path: '/settings' }), ...o }, async p => {
  if (phone) await p.locator('.ma-quiet-danger').click()
  else { const x = p.locator('button:visible', { hasText: /Delete my account/ }); if (!await x.count()) { const t = p.getByRole('button', { name: /^(Profile|Account)/ }).first(); if (await t.count()) await t.click(); await settle(p) } await x.first().click() }
  await p.waitForSelector('#del-title'); await p.waitForFunction(() => document.querySelector('.ov-invite .ov-invite-note'), null, { timeout: 15e3 })
  return f(p)
})
const says = p => p.evaluate(() => [...document.querySelectorAll('[data-delete-stops] li')].map(e => e.innerText.trim()).join(' / ') || document.querySelector('.ov-invite .ov-invite-note p')?.innerText.trim())
const press = async p => { await p.fill('.ov-invite input', 'DELETE'); await p.click('.ov-invite button[type=submit]') }
const deleted = p => p.waitForFunction(() => /account was deleted/i.test(document.body.innerText), null, { timeout: 60e3 })
const OLD = 'Your plan is cancelled right away. Bookings you made stay on the calls Fulfillment already handled, without your name.', KEPT = 'Bookings you made stay on the calls Fulfillment already handled, without your name.'

const go = {
  async before() {      // how it is today, for somebody it isn't on for. Then it's turned on, and the ones who already left are caught up with
    await everyone(false); const w = await person('before'); await dialer(w)
    await windowOf(w, false, async p => { const t = await says(p); ok('before: off for them, the window says what it always did', t === OLD, t); await press(p); await deleted(p) })
    await bills(); const l = await stripe(w); ok('before: today $149 is still charged after the delete (the bug)', took(l) === 'POST /v1/payment_intents $149.00', `${l} :: ${await charges(w)}`)
    await everyone(true); await sql(`update dialer_subscriptions set period_start = billing_today() - 7, period_end = billing_today() where agent_id = ${q(w.id)}; select 1 as ok`)
    await bills(); const l2 = await stripe(w); ok('before: turned on, the next week isn’t charged any more', took(l2) === took(l), `${took(l2)} :: ${await charges(w)}`)
    ok('before: and their Dialer has ended', (await one(`select status s from dialer_subscriptions where agent_id = ${q(w.id)}`)).s === 'ended')
  },
  async dialer() {      // a Dialer, a saved card and an old plan at Stripe. On a phone
    await everyone(true); const w = await person('dialer'), had = await cancels(); await dialer(w); await sql(`insert into agent_billing_plans (agent_id, card_on_file_at) values (${q(w.id)}, now()) on conflict (agent_id) do update set card_on_file_at = now(); select 1 as ok`)
    await windowOf(w, true, async p => { const t = await says(p); ok('dialer: the window says what stops', t === `Nothing is charged to you again, and your card comes off. Time you already paid for isn’t refunded. / Your Dialer stops right away. / ${KEPT}`, t); await shot(p, 'delete-dialer-phone-dark'); await press(p); await deleted(p) }, { theme: 'dark' })
    const l = await stripe(w); ok('dialer: the plan ended at Stripe', await cancels() > had, l); ok('dialer: the card was asked for and taken off', /GET \/v1\/customers\/them\/payment_methods/.test(l) && (await one(`select count(*)::int c from copy.caught where said like 'POST /v1/payment_methods/pm_copycard/detach%' and at > now() - interval '3 minutes'`)).c > 0, l)
    await bills(); ok('dialer: the next bill comes round and nothing is charged', took(await stripe(w)) === '' && !/ (due|paid|processing|awaiting|failed)/.test(await charges(w)), `${await stripe(w)} :: ${await charges(w)}`)
  },
  async owner() {      // runs a paid team with two agents, and pays for one agent's Dialer
    await everyone(true); const w = await person('owner'), a = await person('agenta'), c = await person('agentb'); await dialer(a)
    const id = teams[teams.push((await one(`insert into agent_teams (name, leader_id, created_by, kind, status, active, period_start, period_end, plan_cents) values ('Robot Crew ${W}', ${q(w.id)}, ${q(w.id)}, 'agency', 'active', true, billing_today() - 20, billing_today() + 10, 29900) returning id`)).id) - 1]
    for (const x of [w, a, c]) await read(db.rpc('agent_team_put', { p_agent: x.id, p_team: id, p_how: 'admin', p_by: w.id }), 'team'); await sql(`insert into agency_sponsorships (team_id, product, agent_id) values (${q(id)}, 'dialer', ${q(a.id)}); select 1 as ok`)
    const day = (await one("select to_char(billing_today() + 10, 'Mon FMDD') d")).d
    await windowOf(w, false, async p => { const t = await says(p); ok('owner: the window names the team, the day and who is told', t === `Nothing is charged to you again. Time you already paid for isn’t refunded. / Robot Crew ${W} ends ${day}. Its 2 agents are told. / You stop paying for your agents. What they keep goes on their own bills. / ${KEPT}`, t); await shot(p, 'delete-owner-desk-light'); await press(p); await deleted(p) })
    ok('owner: the team is on its last days', (await one(`select status s from agent_teams where id = ${q(id)}`)).s === 'canceling'); const t = await bells(c.id, 'agency_notice'); ok('owner: the agents are told once', t.startsWith(`Robot Crew ${W} ends ${day} // Your team owner closed their account.`) && !t.includes('##'), t)
    await sql(`update agent_teams set period_end = billing_today() where id = ${q(id)}; select 1 as ok`); await bills()
    ok('owner: a month later the team has ended and the owner paid nothing', took(await stripe(w)) === '' && (await one(`select status s from agent_teams where id = ${q(id)}`)).s === 'ended', `${await stripe(w)} :: ${await charges(w)}`)
  },
  async plain() {      // nothing to pay for, on the test team, where it's on whatever the switch says
    await everyone(false); const w = await person('plain', { kind: 'full', real: false, stripe: null }), had = (await one("select coalesce(max(id), 0) m from copy.caught")).m
    await windowOf(w, true, async p => { const t = await says(p); ok('plain: two lines and no more', t === `Nothing is charged to you again. Time you already paid for isn’t refunded. / ${KEPT}`, t); await press(p); await deleted(p) })
    ok('plain: deleted, and Stripe was never asked', await gone(w) && (await one(`select count(*)::int c from copy.caught where id > ${q(had)} and url like '%api.stripe.com%' and sent_by = 'delete-account'`)).c === 0)
  },
  async down() {      // Stripe can't be reached: nothing is deleted, it says so, and a second try works
    await everyone(true); const w = await person('down', { stripe: 'cus_down' }); await dialer(w)
    await windowOf(w, true, async p => {
      await press(p); await p.waitForFunction(() => /nothing was deleted/i.test(document.querySelector('.ov-invite')?.innerText || ''), null, { timeout: 60e3 }); const t = await p.evaluate(() => document.querySelector('.ov-invite').innerText); await shot(p, 'delete-stripe-down-phone-light')
      ok('down: it says what happened', /Couldn’t stop your charges, so nothing was deleted\. Try again in a minute\./.test(t), t)
      ok('down: nothing was deleted', !await gone(w) && (await one(`select status s from dialer_subscriptions where agent_id = ${q(w.id)}`)).s === 'active')
      customers.push(w.customer = `cus_card${run.id}back`); await sql(`update profiles set stripe_customer_id = ${q(w.customer)} where id = ${q(w.id)}; select 1 as ok`); await p.click('.ov-invite button[type=submit]'); await deleted(p); ok('down: Stripe is back, and the same button works', await gone(w))
    }, { fine: /delete-account answered 502/ })
  },
  async client() {      // two clients between two policies. Their agent deletes; an admin gives them away, on a computer and on a phone
    const w = await person('leaver', { kind: 'full', real: false, stripe: null }), h = await person('helper', { kind: 'full', real: false, stripe: null }), ada = await make(run, 'admin'), [gus, hal] = w.policies, who = `Robot Gus ${W}`
    await sql(`update policies set replaced_old_policy = true, new_issued_on = billing_today() - 3 where id in (${q(gus)}, ${q(hal)});
      insert into old_policies (agent_id, policy_id, first, last, phone, car, old_car, old_num, issued_on) select ${q(w.id)}, id, client_first_name, client_last_name, client_phone, 'Americo', 'Globe Life', 'GL-' || right(client_phone, 4), billing_today() - 3 from policies where id in (${q(gus)}, ${q(hal)}); select 1 as ok`)
    const held = async id => (await one(`select replacement_gate_closed(p) h from policies p where id = ${q(id)}`)).h; ok('client: our team is held back before', await held(gus))
    await windowOf(w, false, async p => { await press(p); await deleted(p) }); ok('client: and still after their agent is gone (the bug was: no)', await held(gus) && await held(hal))
    const bell = await bells(ada.id, 'client_alone'); ok('client: the admin gets one bell', bell === '2 clients need an agent // Between two policies, and their agent deleted their account. Our team won\'t cancel the old one until the new one is paid. Test team.', bell)
    const save = { allow: [{ rpc: ['admin_give_old_policy'] }] }, card = (p, id) => p.locator(`[data-alone="${id}"]`), giveTo = async (p, id, to) => { await card(p, id).locator('[data-alone-open]').click(); await p.locator(`[data-alone-agent="${to.id}"]`).click(); await p.waitForSelector(`[data-alone-given="${id}"]`) }
    await visit(ada, { ...save, path: '/admin' }, async p => {
      const row = p.getByText('2 clients need an agent').first(); await row.scrollIntoViewIfNeeded(); ok('client: it’s on the admin’s list of things to do', await row.count() === 1); await shot(p, 'admin-todo-desk-light')
      await p.locator('a, button').filter({ hasText: /^Look$/ }).first().click(); await p.waitForSelector('[data-alone-list]'); const t = await card(p, gus).innerText(); ok('client: the card says who, how it stands and when their agent left', [who, 'Test team', 'Globe Life', 'Their agent left', '(512) 555-'].every(x => t.includes(x)), t)
      await card(p, gus).locator('[data-alone-open]').click(); await shot(p, 'admin-list-desk-light'); await card(p, gus).locator('[data-alone-open]').click()
      await giveTo(p, gus, h); await shot(p, 'admin-given-desk-light'); ok('client: given away, with Undo', (await p.locator(`[data-alone-given="${gus}"]`).innerText()).includes(`Given to Robot Helper ${W}`))
      await p.locator('[data-alone-undo]').click(); await card(p, gus).waitFor(); ok('client: Undo brings them back', (await one(`select agent_id from old_policies where policy_id = ${q(gus)}`)).agent_id === w.id)
      await giveTo(p, gus, h)
    })
    ok('client: the new agent has them now', (await one(`select agent_id from old_policies where policy_id = ${q(gus)}`)).agent_id === h.id); const told = await bells(h.id, 'old_policy'); ok('client: and was told what to do', /needs you \/\/ Their agent left\. Make sure the old policy stays until the new one is paid\./.test(told), told)
    await visit(ada, { ...save, wide: 390, theme: 'dark', path: '/admin' }, async p => {
      const c = p.locator('.ma-need', { hasText: `Robot Hal ${W} needs an agent` }); await c.scrollIntoViewIfNeeded(); await shot(p, 'admin-home-phone-dark'); await c.getByRole('button', { name: 'Look' }).click(); await p.waitForSelector('[data-alone-list]'); await card(p, hal).locator('[data-alone-open]').click(); await shot(p, 'admin-list-phone-dark')
      await p.locator(`[data-alone-agent="${h.id}"]`).click(); await p.waitForSelector(`[data-alone-given="${hal}"]`); ok('client: the same on a phone', true); await shot(p, 'admin-given-phone-dark')
    })
    await visit(ada, { ...save, path: '/admin?alone=1' }, async p => { await p.waitForSelector('[data-alone-none]'); ok('client: the bell’s link opens an empty list once everybody has an agent', true) })
    await visit(h, { wide: 390, path: '/agent/clients?old=1' }, async p => {
      await p.waitForSelector('[data-old-list]'); const c = p.locator('[data-old]').filter({ hasText: who }).first(); if (!await c.isVisible()) await p.locator('[data-old-fold="wait"] > button').click(); await c.scrollIntoViewIfNeeded(); const t = await c.innerText(); ok('client: the new agent’s card has their name, phone and the warning', t.includes('Their agent left, so this one is yours now.') && t.includes('(512) 555-') && /Don’t cancel/i.test(t), t); await shot(p, 'agent-given-phone-light')
      await c.locator('[data-old-paid]').click(); await p.locator('[data-old-form="paid"] button[type=submit]').first().click(); await p.waitForSelector('[data-old-fold="ours"]'); await p.locator('[data-old-fold="ours"] > button').click(); ok('client: they say it’s paid, and our team may cancel the old one', (await p.locator('[data-old="ok"]').first().innerText()).includes(who))
    })
    ok('client: only now may our team cancel the old one', !await held(gus) && await held(hal))
  },
}
async function tidy() {
  const ids = q(`{${[...people, ...teams, ...run.leads, ...run.policies].join(',')}}`), theirs = customers.length ? `or to_whom in (${customers.map(q).join(',')})` : ''
  await sql(`set session_replication_role = replica; do $$ declare r record; begin
    delete from public.notifications where type = 'client_alone' and created_at > now() - interval '3 hours' and link like '/admin?alone=1%';
    for r in select c.table_name t, string_agg(format('%I = any (%L::uuid[])', c.column_name, ${ids}), ' or ') w from information_schema.columns c join information_schema.tables b using (table_schema, table_name) where b.table_type = 'BASE TABLE' and c.table_schema = 'public' and c.data_type = 'uuid' group by 1 loop execute format('delete from public.%I where %s', r.t, r.w); end loop;
    delete from public.admin_audit_log where target_id = any (${ids}::text[]); delete from auth.users where id = any (${ids}::uuid[]); delete from public.pending_signups where email like 'robot.${run.id}.%'; delete from copy.caught where to_whom like '%robot.${run.id}.%' ${theirs}; end $$; reset session_replication_role; select 1 as ok`)
  await cleanup(run)
}
try { await holding('deleting made-up accounts, and what is charged after (P1272)', async () => {
  const [{ was }] = await sql('select delete_stops_charges as was from app_settings where id = 1')
  try { for (const [name, f] of Object.entries(go)) if (!only.length || only.includes(name)) await f().catch(e => ok(name, false, e.message.split('\n').slice(0, 4).join(' '))) }
  finally { await everyone(!!was).catch(() => console.log('THE SWITCH ON THE COPY IS NOT PUT BACK')); await tidy().catch(e => console.log(`Not all taken away: ${e.message.slice(0, 300)}`)) }
}) } finally { await b.close() }
console.log(`${n} checks, ${bad} bad`); process.exit(bad ? 1 : 0)
