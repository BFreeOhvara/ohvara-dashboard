// P1286 — the ways a leader could still have got at something that isn't theirs, found in the review of 417. Each one stays shut. In memory, made-up people.
//   node scripts/p1286-holes.mjs
import { C, L, NAME, O, P, R, T, U, as, call, day, items, lastRun, mo, ok, okRun, post, score, send, sql, today, us } from './p1284-kit.mjs'

const G = P.gus, GUS = '20000099', month = mo(day(-6)), NOT = /You can’t open that one/
const team = (u, m = month) => call(u, 'pay_team', m), one = (u, who, m = month) => call(u, 'pay_agent', who, m), row = (t, name) => t.people.find(p => p.name === name)
const shut = async (u, who) => { try { await one(u, who); return false } catch (e) { return NOT.test(e.message) } }
const all = async f => { await sql('alter table profiles disable trigger user'); const r = await f(); await sql('alter table profiles enable trigger user'); return r }
const idOf = async name => (await sql('select id from team_people where team_id = $1 and name = $2 order by created_at limit 1', [T, name]))[0]?.id
const read = async (rows, kind = 'contracting') => { const r = await send(kind, rows); if (/waiting|held/.test(r.body.result)) await okRun(); return r }
const page = (k, rows, x = {}) => send('slips', rows, { agent: NAME[k] || k, range: 'All time', ...x }), reads = async () => ((await post({ type: 'payments' })).body.read || []).map(x => x.agent)
const lines = async (col, id) => (await sql(`select count(*)::int c from pay_slips where ${col} = $1`, [id]))[0].c
const more = [['Nathaniel Lead', '20000003'], ['Nate Leadd', '20000031'], ['Nate Lead-Smith', '20000032'], ['Nathan Leadbetter', '20000033'], ['Olive Leaf', '20000034'], ['Nina Board', '20000035']], ALIKE = more.slice(0, 4).map(x => x[0])
const con = (x = {}) => [C('ana', x.ana || '110'), C('ben', x.ben || '80'), C('cy', '100'), C('dot', '90'), C('eve', '75'), C('lia', '120'), C('bo', '125', { You: 'yes' }), C('Gus Noaccount', x.gus || '70', { 'Agent NPN': GUS }), C('Robert Rowe', '95', { 'Agent NPN': '20000061' }), C('Otto Off', '140', { 'Agent NPN': '20000011' }), ...more.map(([n, npn]) => C(n, '95', { 'Agent NPN': npn }))]
const book = [R('AN-1', 'ana', 'Acorn Life', 'Shelter Level', 1200), R('AN-2', 'ana', 'Acorn Life', 'Shelter Level', 1000), R('AN-3', 'ana', 'Acorn Life', 'Shelter Level', 1400), R('BE-1', 'ben', 'Acorn Life', 'Term 20', 800), R('GU-1', 'Gus Noaccount', 'Acorn Life', 'Shelter Level', 1000), R('RO-1', 'Robert Rowe', 'Acorn Life', 'Shelter Level', 1000), R('OT-1', 'Otto Off', 'Acorn Life', 'Shelter Level', 1000), R('NA-1', 'Nathaniel Lead', 'Acorn Life', 'Term 20', 888), R('OL-1', 'Olive Leaf', 'Acorn Life', 'Term 20', 700)]
await sql(`insert into pay_teams (team_id, is_on) values ($1, true) on conflict (team_id) do update set is_on = true`, [T])

// ── 9. a product Eterna shows before somebody is matched ────────────────────────────────────────────────────────────────────
await read(book, 'policies'); await read(con()); await read(['ana', 'ben', 'cy', 'dot', 'eve', 'lia'].map(k => O(k)), 'onboarding')
const what = i => [i.ap, i.product, i.no, i.est?.net, i.how]
ok('i1 matched: the product Eterna shows counts on her own page too, at once', JSON.stringify((await items(U.ana, month)).items.map(what)) === JSON.stringify((await one(U.nate, P.ana)).items.map(what)) && (await items(U.ana, month)).items.every(i => i.est?.net > 0), (await items(U.ana, month)).items.map(what))

// ── 2. a leader's own row in Eterna, under another spelling, while nobody knows yet it's theirs ──────────────────────────────────────
await call(U.bo, 'pay_real_set', T, true); let t = await team(U.lia)
ok('b1 a nickname, a typo, a second last name: not on the list', ALIKE.every(n => !row(t, n)), t.people.map(p => p.name)); for (const n of ALIKE) ok(`b2 ${n}: not by asking either`, await shut(U.lia, await idOf(n)))
ok('b3 somebody else is', !!row(t, 'Olive Leaf') && !!row(t, 'Nina Board'), t.people.map(p => p.name)); let list = await reads(); ok('b4 and what they were paid isn’t read', ALIKE.every(n => !list.includes(n)) && list.includes('Olive Leaf'), list)
const tie = async (who, key, name, st, npn = key) => sql(`insert into pay_ties (team_id, agent_id, key, name, names, npn, twin, status, how) values ($1, $2, $3, $4, array[$4], $5, false, $6, 'admin') on conflict (agent_id, team_id, key) do update set status = excluded.status`, [T, who, key, name, npn, st])
await tie(U.nate, '20000003', 'Nathaniel Lead', 'no'); ok('b5 an admin said that one isn’t him: open like everybody', row(await team(U.lia), 'Nathaniel Lead')?.level === 95 && !row(await team(U.lia), 'Nate Leadd'))
await tie(U.nate, '20000003', 'Nathaniel Lead', 'ask'); ok('b6 while an admin is still asked about it: shut', !row(await team(U.lia), 'Nathaniel Lead'))
await tie(U.nate, '20000003', 'Nathaniel Lead', 'yes'); t = await team(U.lia); ok('b7 it is him: shut for good, and the others are somebody else now', !row(t, 'Nathaniel Lead') && ALIKE.slice(1).every(n => row(t, n)), t.people.map(p => p.name)); ok('b8 not by asking', await shut(U.lia, await idOf('Nathaniel Lead')) && await shut(U.bo, await idOf('Nathaniel Lead')))
await sql(`update team_people set email = (select upper(email) from profiles where id = $2) where id = $1`, [await idOf('Nate Leadd'), U.nate]); ok('b9 a row with a leader’s own email', !row(await team(U.lia), 'Nate Leadd'))

// ── 4. a leader who's paused, or helps as an admin ──────────────────────────────────────────────────────────────────────────
await all(() => sql(`update profiles set is_active = false where id = $1`, [U.lia])); ok('d1 her account is paused: still nobody’s to open', !row(await team(U.nate), NAME.lia) && await shut(U.nate, U.lia)); await all(() => sql(`update profiles set is_active = true where id = $1`, [U.lia]))
await all(() => sql(`update profiles set role = 'admin' where id = $1`, [U.lia])); ok('d2 she’s an admin too: the same', !row(await team(U.nate), NAME.lia) && await shut(U.nate, U.lia)); await all(() => sql(`update profiles set role = 'agent' where id = $1`, [U.lia]))

// ── 5. in our Eterna, with an account on another team ───────────────────────────────────────────────────────────────────────────
await all(() => sql(`update profiles set full_name = 'Oscar Offenbach' where id = $1`, [U.off])); ok('e1 nobody here knows him: open', row(await team(U.nate), 'Otto Off')?.level === 140); await all(() => sql(`update profiles set npn = '20000011', npn_status = 'verified' where id = $1`, [U.off]))
ok('e2 he’s on another team in Ohvara, by his license number: shut, and not read', !row(await team(U.nate), 'Otto Off') && await shut(U.nate, await idOf('Otto Off')) && !(await reads()).includes('Otto Off'))
await all(() => sql(`update profiles set npn = null, npn_status = 'unchecked' where id = $1`, [U.off])); await sql(`update team_people set email = (select email from profiles where id = $2) where id = $1`, [await idOf('Otto Off'), U.off]); ok('e3 and by his email', !row(await team(U.nate), 'Otto Off')); await sql(`update team_people set email = null where id = $1`, [await idOf('Otto Off')]); await all(() => sql(`update profiles set full_name = 'Otto Off' where id = $1`, [U.off]))   // the very same name: p1286-left

// ── 1. what isn't about a deal is about their balance, whatever Eterna calls the line ──────────────────────────────────────────────
const bal = (k, num) => [L(k, '', '', '', 0, 44, { kind: 'Debt transfer', entry: 'Adjustment' }), L(k, '', '', '', 0, 0, { entry: 'DEBT_PAYMENT', paid: '$210.00', held: '$0.00' }), L(k, '', '', '', 0, 0, { kind: 'RESERVE_RELEASE', entry: 'RESERVE_RELEASE', paid: '$130.00', held: '-$130.00' }),
  L(k, '', '', '', 0, 0, { kind: 'Rolled up debt', entry: 'Rolled up debt', paid: '-$333.00', held: '$0.00' }), L(k, num, 'Acorn Life', 'Shelter Level', 0, 0, { kind: 'Reserve applied', entry: 'Reserve applied', paid: '$77.00', held: '-$77.00', day: day(-5) })]
await page('Gus Noaccount', [L('Gus Noaccount', 'GU-1', 'Acorn Life', 'Shelter Level', 1000, 350, { rate: '70%' }), ...bal('Gus Noaccount', 'GU-1'), L('Gus Noaccount', 'GU-7', 'Acorn Life', 'Shelter Level', 300, -90, { entry: 'Chargeback', paid: '-$81.00', held: '-$9.00' })])
// ── 7. and a line of nothing says where the money went ─────────────────────────────────────────────────────────────────────────
await page('ana', [L('ana', 'AN-1', 'Acorn Life', 'Shelter Level', 1200, 660), L('ana', 'AN-2', 'Acorn Life', 'Shelter Level', 1000, 550, { paid: '$0.00', held: '$550.00' }), ...bal('ana', 'AN-1')]); await call(U.bo, 'pay_real_ok', T)
let d = await one(U.nate, G); const amts = x => x.paid.map(p => Number(p.amt)).sort((a, b) => a - b)
ok('a1 without an account: only the deal and what was taken back', JSON.stringify(amts(d)) === '[-81,315]' && Number(d.sums.paid) === 234, d.paid); d = await one(U.nate, P.ana)
ok('a2 with an account: only her deals', JSON.stringify(amts(d)) === '[495,594]' && Number(d.sums.paid) === 1089, d.paid); let own = await items(U.ana, month); ok('a3 on her own page they’re all there', own.paid.length === 7 && own.paid.some(p => Number(p.amt) === -333) && own.paid.some(p => Number(p.amt) === 0), own.paid.map(p => p.amt))
ok('g1 a deal that all went to what she owes: the amount before that, and no gap that says there was more', d.items.find(i => i.ap === 1000).how === 'paid' && Number(d.paid.find(p => p.ap === 1000).amt) === 495 && d.paid.every((p, i) => p.id === `p${i + 1}`) && d.items.every((x, i) => x.key === `d${i + 1}`), [d.paid, d.items.map(i => i.key)])
await call(U.ana, 'my_pay_set', { owe: 700 }); const k3 = own.items.find(i => i.ap === 1400).key; await call(U.ana, 'my_pay_mark', k3, { paid: 0, on: day(-4) }); d = await one(U.nate, P.ana)
ok('g2 she taps that nothing landed: the same', Number(d.paid.find(p => p.ap === 1400)?.amt) === 693 && d.paid.every(p => Number(p.amt) !== 0) && !/owe/.test(JSON.stringify(d)), d.paid); await call(U.ana, 'my_pay_mark', k3, { unpaid: true }); await call(U.ana, 'my_pay_set', { owe: 0 })

// ── 11. what an agent typed as a product can have a client's name in it ───────────────────────────────────────────────────────────────
await sql(`insert into team_wa_senders (team_id, sender_key, wa_name, agent_id) values ($1, '+15550001111', 'Ana', $2)`, [T, U.ana]); await sql(`insert into team_wins (team_id, source, source_msg_id, sender_key, sender_name, carrier, product, ap, posted_at) values ($1, 'whatsapp', 'm1', '+15550001111', 'Ana', 'Acorn Life', 'Term for Bobby Tables', 555, now() - interval '6 days')`, [T])
d = await one(U.nate, P.ana); own = await items(U.ana, month); ok('k1 it’s on her own page, and not on her leader’s', own.items.some(i => /Bobby Tables/.test(i.said || '')) && d.items.some(i => i.ap === 555 && i.no === 'product') && !/Bobby/.test(JSON.stringify(d)), [own.items.find(i => i.ap === 555), d.items.find(i => i.ap === 555)])

// ── 10. without an account: once a week, whatever the bot sends ─────────────────────────────────────────────────────────────────────
const l1 = L('Gus Noaccount', 'GU-1', 'Acorn Life', 'Shelter Level', 1000, 350, { rate: '70%' }), n0 = await lines('person_id', G); let r = await page('Gus Noaccount', [l1, L('Gus Noaccount', 'GU-3', 'Acorn Life', 'Shelter Level', 500, 175, { rate: '70%', day: day(-3) })])
ok('j1 the same day again: nothing is kept', r.status === 200 && /not their turn yet/.test(r.body.result) && await lines('person_id', G) === n0, r.body); await sql(`update pay_persons set read_on = read_on - 7 where person_id = $1`, [G])
r = await page('Gus Noaccount', [l1], { run: 'g-parts', part: 1, parts: 2, total: 2 }); const r2 = await page('Gus Noaccount', [L('Gus Noaccount', 'GU-3', 'Acorn Life', 'Shelter Level', 500, 175, { rate: '70%', day: day(-3) })], { run: 'g-parts', part: 2, parts: 2, total: 2 })
ok('j2 a week later: read, also in two parts', /part 1 of 2/.test(r.body.result) && /^saved/.test(r2.body.result) && (await sql('select read_on::text r from pay_persons where person_id = $1', [G]))[0].r === today, [r.body, r2.body])

// ── 3. somebody signs up under another name, and their email says who they are ────────────────────────────────────────────────────────
const E = await idOf('Robert Rowe'), rowe = [L('Robert Rowe', 'RO-1', 'Acorn Life', 'Shelter Level', 1000, 475, { rate: '95%' })]; await page('Robert Rowe', rowe); U.rob = 'e1284000-0000-4000-8000-000000000041'; NAME.rob = 'Bobby Rowe'
await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, email_confirmed_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', 'bobby@example.invalid', '{"provider":"email","role":"agent"}', '{"full_name":"Bobby Rowe"}', now(), now(), now())`, [U.rob])
await sql(`update profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id = $1`, [U.rob]); await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'member', 'link')`, [T, U.rob]); await sql('select team_people_sync($1)', [T])
await read([...['ana', 'ben', 'cy', 'dot', 'eve', 'lia'].map(k => O(k)), { ...O('ana'), 'Agent Name': 'Robert Rowe', NPN: '20000061', Email: 'bobby@example.invalid' }], 'onboarding'); t = await team(U.nate); let rob = t.people.filter(p => /Rowe/.test(p.name))
ok('c1 one person: his account, with the level, the deal and the payment Eterna has', rob.length === 1 && rob[0].account === true && rob[0].level === 95 && Number(rob[0].sold) === 1000 && Number(rob[0].paid) === 427.5, rob); own = await items(U.rob, month); d = await one(U.nate, rob[0].id)
ok('c2 and on his own page the same deal and payment, at once', own.items.length === 1 && own.items[0].ap === 1000 && own.real.here === true && Number(own.sums.paid) === Number(d.sums.paid), [own.items.map(what), own.real, own.sums, d.sums]); ok('c3 opened from his other row it’s the same page', JSON.stringify(await one(U.nate, E)) === JSON.stringify(d))
ok('c4 he fixes that deal, and his leader sees it', (await call(U.rob, 'my_pay_mark', own.items[0].key, { state: 'declined' })) && (await one(U.nate, rob[0].id)).items[0].how === 'paid' && (await one(U.nate, rob[0].id)).items[0].state === 'declined'); await call(U.rob, 'my_pay_mark', own.items[0].key, { state: 'fine' })
await page('Robert Rowe', rowe); ok('c5 read for his account now: once, not twice', await lines('agent_id', U.rob) + await lines('person_id', E) === 1, [await lines('agent_id', U.rob), await lines('person_id', E)])
await call(U.rob, 'my_pay_real', false); d = await one(U.nate, rob[0].id); ok('c6 he turns it off: nothing is left, from either row, and he isn’t read', await lines('agent_id', U.rob) + await lines('person_id', E) === 0 && d.real.here === false && d.paid.length === 0 && !(await reads()).some(n => /Rowe/.test(n)), [d.real, d.paid])
await read(con()); t = await team(U.nate); ok('c7 also after the next read', t.people.filter(p => /Rowe/.test(p.name)).length === 1 && !(await reads()).some(n => /Rowe/.test(n)) && await lines('person_id', E) === 0)
await sql(`update pay_ties set status = 'ask' where agent_id = $1`, [U.rob]); ok('c8 an admin still has to say it’s him: his no counts already', !(await reads()).some(n => /Rowe/.test(n)) && (await one(U.nate, E)).real.here === false)
await sql(`update agent_team_members set role = 'leader' where agent_id = $1`, [U.rob]); ok('c9 he becomes a leader: neither row can be opened', !(await team(U.nate)).people.some(p => /Rowe/.test(p.name)) && await shut(U.nate, E) && await shut(U.nate, U.rob)); await sql(`update agent_team_members set role = 'member' where agent_id = $1`, [U.rob])

// ── 6. an admin said that isn't them ──────────────────────────────────────────────────────────────────────────────────────────────
await sql(`update team_people set eterna_seen = '{"npn": true, "contracting": "2026-12-01"}', npn = '20000006' where id = $1`, [P.ben]); await read(con()); ok('f1 his row has Eterna’s data', (await one(U.nate, P.ben)).me.now?.level === 80)
await call(U.hal, 'pay_who_set', (await sql(`select id from pay_ties where agent_id = $1 and status = 'yes'`, [U.ben]))[0].id, false); d = await one(U.nate, P.ben)
ok('f2 “that isn’t him”: the level on that row isn’t his, and nothing is read for him', d.me.set === false && !d.me.now && d.real.here === false && !(await reads()).includes(NAME.ben), [d.me, d.real]); own = await items(U.ben, month); ok('f3 and his own page doesn’t say his leaders see payments', !own.real.team && own.me.set === false, own.real)

// ── 8. one agent starts over: a read can still be undone for everybody else ─────────────────────────────────────────────────────────────
await read(con({ gus: '95', ana: '120' })); const run = (await lastRun()).id; ok('h1 a new level for both', (await one(U.nate, G)).me.now.level === 95 && (await one(U.nate, P.ana)).me.now.level === 120); await call(U.ana, 'my_pay_erase'); await call(U.hal, 'door_run_undo', run)
ok('h2 undone: also for somebody without an account', (await one(U.nate, G)).me.now.level === 70, (await one(U.nate, G)).me)

for (const f of [`pay_never('${T}')`, `pay_tied('${T}')`, `pay_eterna('${T}', null, null)`, `pay_alike('{a}', '{a}', true)`]) { let e = ''; try { await as(U.nate, `select ${f}`) } catch (x) { e = x.message } ok(`z1 ${f.split('(')[0]} can’t be called from outside`, /permission denied/.test(e), e) }
score()
