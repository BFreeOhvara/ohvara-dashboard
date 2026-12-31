// P1286 — somebody who turned their payments off and then leaves, comes back or deletes their account; somebody with an account on another team; and what of a payment line
// is about a deal at all. From the second review of 417: each of these was a way around. In memory, made-up people.
//   node scripts/p1286-left.mjs
import { C, L, NAME, O, P, R, T, T2, U, as, call, db, day, items, mo, ok, okRun, post, score, send, sql } from './p1284-kit.mjs'

const G = P.gus, GUS = '20000099', month = mo(day(-6)), NOT = /You can’t open that one/
const team = (u, m = month) => call(u, 'pay_team', m), one = (u, who, m = month) => call(u, 'pay_agent', who, m), row = (t, re) => t.people.filter(p => re.test(p.name))
const shut = async (u, who) => { try { await one(u, who); return false } catch (e) { return NOT.test(e.message) } }
const all = async (q, a) => { await sql('alter table profiles disable trigger user'); await sql(q, a); await sql('alter table profiles enable trigger user') }
const idOf = async name => (await sql('select id from team_people where team_id = $1 and name = $2 and agent_id is null order by created_at limit 1', [T, name]))[0]?.id
const read = async (rows, kind = 'contracting') => { const r = await send(kind, rows); if (/waiting|held/.test(r.body.result)) await okRun(); return r }
const page = async (k, rows, x = {}) => (await send('slips', rows, { agent: NAME[k] || k, range: 'All time', ...x })).body, reads = async () => ((await post({ type: 'payments' })).body.read || []).map(x => x.agent)
const lines = async n => (await sql(`select count(*)::int c from pay_slips s left join team_people q on q.id = s.person_id left join profiles f on f.id = s.agent_id where coalesce(q.name, f.full_name) ~ $1`, [n]))[0].c
const ROWE = '20000061', MOSS = '20000062', KAY = '20000063', OTTO = '20000011'
const con = (...x) => [C('ana', '110'), C('ben', '80'), C('cy', '100'), C('dot', '90'), C('eve', '75'), C('lia', '120'), C('bo', '125', { You: 'yes' }), C('Gus Noaccount', '70', { 'Agent NPN': GUS }), C('Robert Rowe', '95', { 'Agent NPN': ROWE }), C('Mia Moss', '85', { 'Agent NPN': MOSS }), C('Zed Kay', '95', { 'Agent NPN': KAY }), C('Otto Off', '140', { 'Agent NPN': OTTO }),
  ...[...x, ['Lead Financial LLC', '20000042'], ['Zoe Leadley', '20000043'], ['Nadia Leadley', '20000044']].map(([n, npn]) => C(n, '95', { 'Agent NPN': npn }))]
const policy = (n, k, ap = 1000) => R(n, k, 'Acorn Life', 'Shelter Level', ap), book = [policy('AN-1', 'ana', 1200), policy('BE-1', 'ben', 800), policy('CY-1', 'cy', 900), policy('GU-1', 'Gus Noaccount'), policy('RO-1', 'Robert Rowe'), policy('MO-1', 'Mia Moss'), policy('ZK-1', 'Zed Kay'), policy('OT-1', 'Otto Off')]
// Onboarding says whose email it is, Contracting that nobody else has the name: the bot reads both every morning
const match = async (...x) => { await read([...known, ...x], 'onboarding'); await read(con()) }
const known = ['ana', 'ben', 'cy', 'dot', 'eve', 'lia'].map(k => O(k)), bobby = { ...O('ana'), 'Agent Name': 'Robert Rowe', NPN: ROWE, Email: 'bobby@example.invalid' }
const paid = (k, n, x) => [L(k, n, 'Acorn Life', 'Shelter Level', 1000, 475, { rate: '95%', ...x })]
const signUp = async (k, uid, name, mail) => {
  U[k] = uid; NAME[k] = name
  await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, email_confirmed_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '{"provider":"email","role":"agent"}', $3, now(), now(), now())`, [uid, mail, JSON.stringify({ full_name: name })])
  await sql(`update profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id = $1`, [uid]); await joins(uid)
}
const joins = async (uid, to = T) => { await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'member', 'link') on conflict (agent_id) do update set team_id = excluded.team_id`, [to, uid]); await sql('select team_people_sync($1)', [to]) }
const deletes = async uid => { await sql('insert into app_settings default values on conflict do nothing').catch(() => 0); await sql('update app_settings set delete_clears_all = true'); await as(undefined, 'select account_delete($1)', [uid]); await sql(`update auth.users set email = 'gone-' || id, deleted_at = now() where id = $1`, [uid]) }
const week = () => sql('update pay_persons set read_on = read_on - 7 where read_on is not null')

await sql(`insert into pay_teams (team_id, is_on) values ($1, true) on conflict (team_id) do update set is_on = true`, [T])
await read(book, 'policies'); await match(); await call(U.bo, 'pay_real_set', T, true); await page('ana', [L('ana', 'AN-1', 'Acorn Life', 'Shelter Level', 1200, 660)]); await call(U.bo, 'pay_real_ok', T)

// ── A. he turns his payments off, and leaves ─────────────────────────────────────────────────────────────────────────────────────
const E = await idOf('Robert Rowe'); await signUp('rob', 'e1284000-0000-4000-8000-000000000041', 'Bobby Rowe', 'bobby@example.invalid'); await match(bobby); let r = await page('Robert Rowe', paid('Robert Rowe', 'RO-1')), t = await team(U.nate)
ok('a1 one person on two rows, with what Eterna paid', row(t, /Rowe/).length === 1 && Number(row(t, /Rowe/)[0].paid) === 427.5 && r.ok, [row(t, /Rowe/), r]); await call(U.rob, 'my_pay_real', false)
ok('a2 he turns it off', Number(row(await team(U.nate), /Rowe/)[0].paid) === 0 && await lines('Rowe') === 0); await call(U.nate, 'team_remove_member', U.rob); await week()
const nothing = async () => !row(await team(U.nate), /Rowe/).length && await shut(U.nate, E) && await shut(U.nate, U.rob) && await shut(U.bo, E) && !(await reads()).some(n => /Rowe/.test(n))
ok('a3 Nate takes him off the team: his own row in Eterna isn’t on the list either, and isn’t read', await nothing(), row(await team(U.nate), /Rowe/)); await read(con()); await read(book, 'policies'); r = await page('Robert Rowe', paid('Robert Rowe', 'RO-1')); ok('a4 the same after the next read, and a page that’s sent anyway isn’t kept', await nothing() && await lines('Rowe') === 0, r)
await joins(U.rob, T2); ok('a5 he’s on another team: still nothing', await nothing()); await joins(U.rob); t = await team(U.nate); ok('a6 back on the team: on the list, and his payments are still off', row(t, /Bobby/).length === 1 && !(await reads()).some(n => /Rowe/.test(n)) && (await items(U.rob, month)).real.yes === false, row(t, /Rowe/))
await match(bobby); ok('a7 matched again: one person, still not read', row(await team(U.nate), /Rowe/).length === 1 && !(await reads()).some(n => /Rowe/.test(n))); await call(U.rob, 'my_pay_real', true); ok('a8 he turns it on: read again', (await reads()).some(n => /Rowe/.test(n)), await reads())
r = await page('Robert Rowe', paid('Robert Rowe', 'RO-1')); ok('a9 and his leaders see it', Number(row(await team(U.nate), /Rowe/)[0].paid) === 427.5, r); await call(U.nate, 'team_remove_member', U.rob); ok('a10 taken off with his payments on: nothing just the same', await nothing() && await lines('Rowe') === 0)
await joins(U.rob); await match(bobby); ok('a10b back, and matched', row(await team(U.nate), /Rowe/).length === 1); await joins(U.rob, T2); ok('a10c straight to another team, without leaving first: nothing', await nothing())
await joins(U.rob); await match(bobby); await call(U.rob, 'my_pay_real', false); await deletes(U.rob); await match(); await read(book, 'policies'); t = await team(U.nate)
ok('a11 he turns it off and deletes his account: Eterna still has him, so he’s there like anybody without one', row(t, /Rowe/).length === 1 && row(t, /Rowe/)[0].account === false && row(t, /Rowe/)[0].level === 95, row(t, /Rowe/)); r = await page('Robert Rowe', paid('Robert Rowe', 'RO-1'))
ok('a12 but his payments stay off: not read, and not kept when a page is sent', !(await reads()).some(n => /Rowe/.test(n)) && await lines('Rowe') === 0 && (await one(U.nate, row(t, /Rowe/)[0].id)).real.here === false, r)
const kept = () => sql('select who, agent_id, off, gone from pay_left order by 1'), left = await kept(); ok('a13 what stays for that is the number and “off”, not who it was', left.length === 1 && left[0].who === ROWE && left[0].agent_id === null && left[0].off === true && left[0].gone === false, left)
await signUp('rob2', 'e1284000-0000-4000-8000-000000000051', 'Bobby Rowe', 'bobby2@example.invalid'); await match({ ...bobby, Email: 'bobby2@example.invalid' }); ok('a14 he signs up again: what the new account says counts', row(await team(U.nate), /Rowe/).length === 1 && (await reads()).some(n => /Rowe/.test(n)), [row(await team(U.nate), /Rowe/), await reads()])
await deletes(U.rob2); ok('a15 deleted with his payments on: nothing about him stays', !(await sql('select 1 from pay_left')).length, await kept())
// off the team first, and then he deletes his account: Eterna's row for him comes in again, and nobody here gets his pay back with it
const here = async () => row(await team(U.nate), /Rowe/).length, again = async (k, i, how) => {
  const mail = `bobby${i}@example.invalid`; await signUp(k, `e1284000-0000-4000-8000-0000000000${i}`, 'Bobby Rowe', mail); await match({ ...bobby, Email: mail }); const was = await here()
  await how(U[k]); await deletes(U[k]); await match(); await read(book, 'policies'); await week(); const sent = await page('Robert Rowe', paid('Robert Rowe', 'RO-1')), Q = await idOf('Robert Rowe'); return { was, now: await here(), shut: await shut(U.nate, Q) && await shut(U.bo, Q), read: (await reads()).some(n => /Rowe/.test(n)), lines: await lines('Rowe'), sent, Q }
}
let g = await again('rob3', 61, u => call(U.nate, 'team_remove_member', u)); ok('a20 taken off the team, and then he deletes his account: still nothing, for a leader and for the owner', g.was === 1 && !g.now && g.shut && !g.read && !g.lines, g)
ok('a21 kept for that: the number, and that he was off the team', JSON.stringify(await kept()) === JSON.stringify([{ who: ROWE, agent_id: null, off: false, gone: true }]), await kept())
await call(U.nate, 'eterna_set', g.Q, 'follow'); ok('a22 Nate follows him again himself: there like anybody without an account', await here() === 1 && (await reads()).some(n => /Rowe/.test(n)), await here())
await call(U.nate, 'eterna_set', g.Q, 'quiet'); g = await again('rob4', 62, u => joins(u, T2)); ok('a23 the same for somebody who went to another team and deletes there', g.was === 1 && !g.now && g.shut && !g.read && !g.lines, [g, await kept()])
g = await again('rob5', 63, async () => {}); ok('a24 back on the team when he deletes: like anybody without an account again, and nothing is kept', g.was === 1 && g.now === 1 && !(await kept()).length, [g, await kept()])
// he was taken off before this was live: nothing was written down then
await signUp('rob6', 'e1284000-0000-4000-8000-000000000064', 'Bobby Rowe', 'bobby6@example.invalid'); await match({ ...bobby, Email: 'bobby6@example.invalid' }); await call(U.nate, 'team_remove_member', U.rob6); await sql('delete from pay_left')
ok('a25 taken off before this was live: his email says who he is, so nothing either', !(await here()) && !(await reads()).some(n => /Rowe/.test(n)))
await deletes(U.rob6); await match(); await sql('delete from pay_left')

// one row, no second one: the account and Eterna on the same line
await call(U.cy, 'my_pay_real', false); await deletes(U.cy); await read(con()); await read(book, 'policies'); t = await team(U.nate); r = await page('Cy Hand', paid('Cy Hand', 'CY-1'))
ok('a16 the same for somebody with one row', row(t, /Cy Hand/).length === 1 && row(t, /Cy Hand/)[0].account === false && row(t, /Cy Hand/)[0].level === 100 && !(await reads()).includes('Cy Hand') && await lines('Cy Hand') === 0, [row(t, /Cy/), r]); await deletes(U.ben); await read(con()); await read(book, 'policies'); await week()
ok('a17 and somebody who deletes with their payments on is read once a week, like anybody without an account', (await reads()).includes('Ben Mate'), await reads())
// an admin was asked "is that them?", they said no to their payments, and left before anybody answered
await signUp('mia', 'e1284000-0000-4000-8000-000000000052', 'Mia Rosa Moss', 'mia@example.invalid'); await sql(`insert into pay_ties (team_id, agent_id, key, name, names, npn, twin, status) values ($1, $2, $3, 'Mia Moss', '{Mia Moss}', $3, false, 'ask') on conflict (agent_id, team_id, key) do nothing`, [T, U.mia, MOSS]); await call(U.mia, 'my_pay_real', false)
ok('a18 it may be her: not read', !(await reads()).includes('Mia Moss')); await call(U.nate, 'team_remove_member', U.mia); t = await team(U.nate); ok('a19 off the team before anybody answered: not read', !(await reads()).includes('Mia Moss'), [row(t, /Moss/), await reads()]); await all(`update profiles set full_name = 'Mia Moss' where id = $1`, [U.mia]); t = await team(U.nate); ok('a26 the very same name: not on the list either', !row(t, /Moss/).length, row(t, /Moss/))

// ── B, E. an account on another team ──────────────────────────────────────────────────────────────────────────────────────────────
const otto = async () => row(await team(U.nate), /Otto/).length, set = (npn, st) => all(`update profiles set npn = $2, npn_status = $3 where id = $1`, [U.off, npn, st])
ok('b1 the very same name on another team, with no number there: shut, and not read', !(await otto()) && await shut(U.nate, await idOf('Otto Off')) && !(await reads()).includes('Otto Off')); await set('20000077', 'verified'); ok('b2 the license registry says his number is another one: somebody else, so open', await otto() === 1)
await set('20000077', 'unchecked'); ok('b3 a number he only typed doesn’t say so', await otto() === 0); await all(`update profiles set full_name = 'Oscar Offenbach' where id = $1`, [U.off]); ok('b4 another name: open', await otto() === 1); await week(); await page('Gus Noaccount', [L('Gus Noaccount', 'GU-1', 'Acorn Life', 'Shelter Level', 1000, 350, { rate: '70%' })])
await set(GUS, 'mismatch'); ok('b5 he types somebody else’s number: that one stays open', row(await team(U.nate), /Gus/)[0]?.level === 70); await read(con()); ok('b6 and what he was paid isn’t erased with the next read', await lines('Gus') === 1 && Number(row(await team(U.nate), /Gus/)[0].paid) === 315)
await set(GUS, 'verified'); ok('b7 the registry says that number is his: shut', !row(await team(U.nate), /Gus/).length); await set(null, 'unchecked')

// ── C. a leader in Eterna under a company's name, or with the last name first ──────────────────────────────────────────────────────────
t = await team(U.lia); ok('c1 his last name anywhere in it: shut until it’s known who he is', !row(t, /Lead Financial/).length && !row(t, /Nadia/).length, t.people.map(p => p.name)); ok('c2 somebody whose last name only starts the same: open', row(t, /Zoe Leadley/).length === 1)
await read(con(['Lead, Nate', '20000041'])); t = await team(U.lia); ok('c3 Eterna has him as “Lead, Nate”: that one is his, and the others are somebody else', !row(t, /Lead, Nate|Nate Lead/).length && row(t, /Lead Financial|Nadia/).length === 2, t.people.map(p => p.name)); await read(con())

// ── D. a line that isn't about a deal, whatever is filled in on it ─────────────────────────────────────────────────────────────────────
const car = 'Acorn Life', pr = 'Shelter Level', odd = k => [L(k, '', car, '', 0, 44, { kind: 'Debt transfer', entry: 'Adjustment', paid: '$39.60', held: '$4.40' }), L(k, 'X-1', car, pr, 0, 61, { entry: 'Debt transfer', paid: '$54.90', held: '$6.10' }), L(k, 'X-1', car, pr, 0, -210, { entry: 'Debt payment', paid: '-$210.00', held: '$0.00' }), L(k, '', car, '', 0, 0, { kind: 'Override', paid: '$77.00', held: '-$77.00' }),
  L(k, '', '', '', 0, 0, { kind: 'Override', paid: '$88.00', held: '-$88.00' }), L(k, '', car, '', 0, 0, { kind: 'Override', entry: 'Rolled up debt', paid: '-$99.00', held: '$0.00' }), L(k, '', car, '', 0, 0, { kind: 'Override', paid: '-$66.00', held: '$0.00' }), { ...L(k, 'X-1', car, pr, 1000, 0, { paid: '$55.00', held: '-$55.00' }), 'Gross Amount': '' }, L(k, 'X-1', car, pr, 1000, 111, { kind: 'Reserve', paid: '$99.90', held: '$11.10' })]
await week(); r = await page('Gus Noaccount', [L('Gus Noaccount', 'GU-1', car, pr, 1000, 350, { rate: '70%' }), L('Gus Noaccount', '', car, '', 0, 0, { kind: 'Override', paid: '$45.00', held: '$5.00' }), L('Gus Noaccount', 'GU-8', car, pr, 300, -90, { entry: 'Chargeback', paid: '-$81.00', held: '-$9.00' }), L('Gus Noaccount', 'GU-9', car, pr, 200, 20, { entry: 'Renewal', paid: '$20.00', held: '$0.00' }), ...odd('Gus Noaccount')])
let d = await one(U.nate, G); const amts = x => x.paid.map(p => Number(p.amt)).sort((a, b) => a - b)
ok('d1 a leader sees the deal, what was taken back on one, the renewal and the override: nothing about what they owe or their reserve', JSON.stringify(amts(d)) === '[-81,20,45,315]' && Number(d.sums.paid) === 299, [d.paid, r]); await page('ana', [L('ana', 'AN-1', car, pr, 1200, 660), ...odd('ana')]); d = await one(U.nate, P.ana)
ok('d2 the same with an account', JSON.stringify(amts(d)) === '[594]', d.paid); d = await items(U.ana, month); ok('d3 her own page still has every line', d.paid.length === 10, d.paid.map(p => p.amt))
// kept before the door knew the word: it said "their own line" then, with something earned on it
await sql(`update pay_slips set kind = 'own', gross = 61 where agent_id = $1 and paid = 54.9`, [U.ana]); d = await one(U.nate, P.ana); const old = amts(d); await page('ana', [L('ana', 'AN-1', car, pr, 1200, 660), ...odd('ana')]); d = await one(U.nate, P.ana); ok('d4 an older line about a debt is out as soon as her page is read again', old.length === 2 && JSON.stringify(amts(d)) === '[594]', [old, amts(d)])

// ── F. a leader gets a share of one person who's on two rows, and picked both ───────────────────────────────────────────────────────────
await sql(`insert into team_wa_senders (team_id, sender_key, wa_name) values ($1, '+15550001111', 'Zed K')`, [T]); const K = await idOf('Zed Kay'); await sql(`update team_people set out = null, followed_at = now(), sender_keys = array['+15550001111'] where id = $1`, [K])
await sql(`insert into team_wins (team_id, source, source_msg_id, sender_key, carrier, product, ap, posted_at) values ($1, 'whatsapp', 'm1', '+15550001111', 'Acorn Life', 'Shelter Level', 2222, now() - interval '6 days')`, [T])
await signUp('zed', 'e1284000-0000-4000-8000-000000000053', 'Zeddy Kay', 'zed@example.invalid'); const A = (await sql('select id from team_people where agent_id = $1', [U.zed]))[0].id, share = () => sql(`insert into pay_fit (carrier, ok, n) values ('Overrides', true, 3) on conflict (carrier) do update set ok = true`)
await share(); await call(U.nate, 'my_pay_set', { level: 130, program: 'SparkX' }); await call(U.nate, 'my_pay_set', { over: { [K]: 1, [A]: 1 } }); const his = async () => (await items(U.nate, month)).items.filter(i => i.kind === 'override').map(i => i.ap).sort((a, b) => a - b)
ok('f1 before anybody knows it’s one person: each deal once', JSON.stringify(await his()) === '[1000,2222]', await his()); await match({ ...bobby, 'Agent Name': 'Zed Kay', NPN: KAY, Email: 'zed@example.invalid' }); await share(); ok('f2 one person now, both rows picked: still once', JSON.stringify(await his()) === '[1000,2222]', await his())
// ── G. what was posted from the second row's own WhatsApp number ─────────────────────────────────────────────────────────────────────
t = await team(U.nate); const own = await items(U.zed, month); ok('g1 the deal they posted on WhatsApp before they signed up is theirs, on both pages', row(t, /Kay/).length === 1 && Number(row(t, /Kay/)[0].sold) === 3222 && own.items.map(i => i.ap).sort((a, b) => a - b).join() === '1000,2222', [row(t, /Kay/), own.items.map(i => i.ap)])
await sql(`update team_people set out = 'left', out_at = now() where id = $1`, [K]); t = await team(U.nate); ok('g2 a leader takes that extra line off the list: the person and the deals are still there', row(t, /Kay/).length === 1 && Number(row(t, /Kay/)[0].sold) === 3222, row(t, /Kay/))

// ── H. an admin matched the account to a name Eterna shows without a number ─────────────────────────────────────────────────────────────
await sql('delete from pay_ties where agent_id = $1', [U.zed]); await sql(`update team_people set agent_id = null where agent_id = $1`, [U.zed]); await sql(`update team_people set agent_id = $1, out = null where id = $2`, [U.zed, K]); await sql(`update pay_persons set real_at = now(), read_on = door_today() where person_id = $1`, [K])
await sql(`insert into pay_slips (person_id, same, day, kind, entry, num, carrier, product, ap, gross, paid, reserve) values ($1, 'zk', door_today() - 6, 'own', 'advance', 'ZK-1', 'Acorn Life', 'Shelter Level', 1000, 475, 427.5, 47.5)`, [K])
await db.transaction(async x => { await x.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.hal, role: 'authenticated' })]); await x.query(`select pay_said($1, $2, 'zachary kaye', 'Zachary Kaye', null)`, [T, U.zed]) }); let z = await items(U.zed, month)
ok('h1 a yes for “Zachary Kaye” doesn’t bring Zed Kay’s payments onto his page', z.real.here !== true && !z.paid.length, [z.real, z.paid]); await sql(`update pay_ties set name = 'Zed Kay', names = '{Zed Kay}' where agent_id = $1`, [U.zed]); z = await items(U.zed, month); ok('h2 a yes for his own name does, also before the number is known', z.real.here === true && z.paid.length === 1, [z.real, z.paid])

// ── I. an admin said who somebody is that Eterna shows no number for, under another name ─────────────────────────────────────────────────
const WYE = '20000071', wye = async () => row(await team(U.nate), /Wye/).map(p => p.name); await signUp('walt', 'e1284000-0000-4000-8000-000000000071', 'Ollie Overton', 'walt@example.invalid'); await read(con(['Walt Wye', ''])); await read(con(['Walt Wye', '']))
ok('i1 before anybody knows: both there', JSON.stringify(await wye()) === '["Walt Wye"]' && row(await team(U.nate), /Ollie/).length === 1, await wye()); await db.transaction(async x => { await x.query(`select set_config('request.jwt.claims', $1, true)`, [JSON.stringify({ sub: U.hal, role: 'authenticated' })]); await x.query(`select pay_said($1, $2, 'walt wye', 'Walt Wye', null)`, [T, U.walt]) })
await call(U.nate, 'team_remove_member', U.walt); ok('i2 taken off the team: his row in Eterna is off too, by its name', !(await wye()).length && (await kept()).some(k => k.who === 'walt wye' && k.agent_id === U.walt), [await wye(), await kept()])
await read(con(['Walt Wye', WYE])); await read(con(['Walt Wye', WYE])); ok('i3 Eterna shows his number: still off, and kept by the number now', !(await wye()).length && (await kept()).some(k => k.who === WYE && k.agent_id === U.walt) && !(await kept()).some(k => /[a-z]/.test(k.who)), [await wye(), await kept()])
await deletes(U.walt); await read(con(['Walt Wye', WYE])); ok('i4 he deletes his account: still off, and no name is kept', !(await wye()).length && (await kept()).some(k => k.who === WYE && k.agent_id === null && k.gone) && !(await kept()).some(k => /[a-z]/.test(k.who)), [await wye(), await kept()])

for (const f of [`pay_left_note('${U.ana}', '${T}', true)`, `pay_person_gone('${G}')`]) for (const who of [U.nate, undefined]) { let e = ''; try { await as(who, `select ${f}`) } catch (x) { e = x.message } ok(`z1 ${f.split('(')[0]} can’t be called from outside`, /permission denied/.test(e), e) }
for (const who of [U.nate, U.bo, undefined, null]) { let e = ''; try { await as(who, 'select * from pay_left') } catch (x) { e = x.message } ok('z2 nobody reads that list', /permission denied/.test(e), e) }
score()
