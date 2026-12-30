// P1240 — policies that need saving, end to end on a throwaway Ohvara in memory: the real migrations, the real door code, made-up people.
// Nothing touches live and nothing is sent.   node scripts/p1240-door.mjs
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
import { handle } from '../supabase/functions/eterna-door/core.js'

let n = 0, bad = 0
const ok = (what, pass, more) => { n++; if (!pass) { bad++; console.log('BAD ', what, more === undefined ? '' : JSON.stringify(more)?.slice(0, 900)) } }
const db = await PGlite.create({ extensions: EXTENSIONS })
const available = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
await db.exec(SUPABASE_STANDIN)
const rep = await replay(db, available)
const mine = rep.failures.filter(f => /p1240|p1271/.test(f.file)); ok('the migration applies', !mine.length, mine.map(f => f.message || f.error?.message))
await db.exec('set search_path = public, extensions')
const sql = async (q, a) => (await db.query(q, a)).rows
const id = k => `e1240000-0000-4000-8000-00000000000${k}`
const U = { admin: id(1), nate: id(2), sel: id(3), ben: id(4), cara: id(5), other: id(6), gone: id(7) }
const T = 'b1240000-0000-4000-8000-000000000001', T2 = 'b1240000-0000-4000-8000-000000000002'
const NAME = { admin: 'Ada Admin', nate: 'Nate Lead', sel: 'Selena Le', ben: 'Ben Cole', cara: 'Cara Lin', other: 'Oscar Owner', gone: 'Gus Gone' }
for (const [k, u] of Object.entries(U)) await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '{"provider":"email","role":"agent"}', $3, now(), now())`, [u, `p1240_${k}@example.invalid`, JSON.stringify({ full_name: NAME[k] })])
await sql(`update profiles set role = 'agent', is_active = true, is_demo = false, has_servicing = false where id::text like 'e1240000%'`); await sql(`update profiles set role = 'admin' where id = $1`, [U.admin])
await sql(`insert into agent_teams (id, name, leader_id, kind, status, active, created_at) values ($1, 'Saint Imperial', $2, 'house', 'active', true, now() - interval '1 year'), ($3, 'Second', $4, 'house', 'active', true, now())`, [T, U.nate, T2, U.other])
await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'leader', 'admin'), ($1, $3, 'member', 'admin'), ($1, $4, 'member', 'admin'), ($1, $5, 'member', 'admin'), ($1, $6, 'member', 'admin'), ($7, $8, 'leader', 'admin') on conflict do nothing`, [T, U.nate, U.sel, U.ben, U.cara, U.gone, T2, U.other])
await sql(`delete from team_people where team_id = $1`, [T])
const add = async (name, x = {}) => (await sql(`insert into team_people (team_id, name, step, npn, agent_id, states, out) values ($1, $2, 'selling', $3, $4, $5, $6) returning id`, [T, name, x.npn || null, x.agent || null, x.states || null, x.out || null]))[0].id
const P = { sel: await add('Selena Le', { npn: '20010001', agent: U.sel, states: ['TX'] }), ben: await add('Ben Cole', { agent: U.ben, states: ['TX', 'FL'] }), cara: await add('Cara Lin', { agent: U.cara, states: ['OH'] }), gus: await add('Gus Gone', { agent: U.gone, out: 'left' }), pat: await add('Pat Quinn'), jon: await add('Jon Smith'), jony: await add('John Smith') }
await sql('alter table profiles disable trigger user'); await sql(`update profiles set npn = '20010001', npn_status = 'verified' where id = $1`, [U.sel]); await sql('alter table profiles enable trigger user')   // (P1289: a number nobody checked is only a question)
await sql(`update team_people set eterna_as = array[lower(name)] where id <> all ($1)`, [[P.jon, P.jony]])   // P1289: Eterna wrote these names for them before; the two Smiths it never had
await sql(`insert into agent_licenses (profile_id, state) values ($1, 'GA')`, [U.cara])
const as = (u, q, a) => db.transaction(async t => { await t.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [u ? 'authenticated' : 'anon', JSON.stringify(u ? { sub: u, role: 'authenticated' } : { role: 'anon' })]); return (await t.query(q, a)).rows })
const no = async (what, p, re) => { try { await p; ok(what, false, 'was allowed') } catch (e) { ok(what, !re || re.test(e.message), e.message) } }
const call = async (u, fn, ...a) => (await as(u, `select ${fn}(${a.map((_, i) => `$${i + 1}`).join(', ')}) as r`, a))[0].r
const deps = {
  rpc: async (fn, args) => { const k = Object.keys(args); return (await db.transaction(async t => { await t.query(`select set_config('role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true)`); return (await t.query(`select ${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as r`, k.map(x => (args[x] && typeof args[x] === 'object' ? JSON.stringify(args[x]) : args[x])))).rows }))[0].r },
  over: async () => false, admin: async () => false, wake: async () => false,
}
const today = (await sql('select door_today()::text d'))[0].d, back = k => new Date(Date.parse(`${today}T12:00:00Z`) - k * 86400000).toISOString().slice(0, 10)
let KEY, runs = 0
const post = b => handle(deps, { auth: `Bearer ${KEY}`, raw: JSON.stringify(b), ip: '1.1.1.1' })
const send = (rows, x) => post({ type: 'policies', run: `run-${++runs}`, total: rows.length, rows, ...x })
const state = async () => (await call(U.admin, 'door_admin')).find(t => t.team === T)
const okRun = async save => { const x = (await state()).runs[0]; return ['waiting', 'odd'].includes(x.status) ? call(U.admin, 'door_run_answer', x.id, save !== false) : null }
const pol = async num => (await sql('select * from save_policies where num = $1', [num]))[0]
const older = (num, d) => sql(`update save_policies set moved_at = moved_at - make_interval(days => $2), fixed_at = fixed_at - make_interval(days => $2), offer_at = offer_at - make_interval(days => $2), cls_on = cls_on - $2::int, open_on = open_on - $2::int where num = $1`, [num, d])
const bells = async (type, u) => sql(`select title, detail, link from notifications where type = $1 and profile_id = $2 order by created_at`, [type, u])
const clear = () => sql(`delete from notifications`)
const R = (num, client, agent, status, x = {}) => ({ STATUS: status, 'POLICY #': num, 'CLIENT NAME': client, AGENT: agent, CARRIER: 'Americo', PRODUCT: 'Term', ST: 'TX', AP: '$1,200.00', FACE: '$100,000', REPORTED: back(10), ...x })

// a. shut unless this team has it on; nobody reads the tables
await call(U.admin, 'door_set', T, true); KEY = (await call(U.admin, 'door_key_new', T)).key
let r = await send([R('AM100', 'Maria Gomez', 'Selena Le', 'Lapsed')])
ok('a1 off: refused, nothing kept', r.status === 409 && (await sql('select count(*)::int c from save_policies'))[0].c === 0, r)
ok('a2 off: an agent and a leader see nothing', (await call(U.sel, 'save_mine')) === null && (await call(U.nate, 'save_team')) === null)
for (const u of [U.nate, U.sel]) await no('a3 only an admin turns it on', call(u, 'save_set', T, true), /Admins only/)
ok('a4 on', (await call(U.admin, 'save_set', T, true)).find(t => t.team === T).saving === true)
for (const t of ['save_teams', 'save_policies', 'save_log']) for (const u of [U.admin, U.nate, U.sel]) await no(`a5 ${t} can’t be read`, as(u, `select * from ${t}`), /permission denied/)
ok('a6 signed out: none of them', (await sql(`select count(*)::int c from pg_proc where proname like 'save\\_%' and has_function_privilege('anon', oid, 'execute')`))[0].c === 0)
ok('a7 the server’s own stay the server’s', (await sql(`select string_agg(proname, ',') c from pg_proc where proname in ('save_apply','save_run','save_undo','save_ctx','save_daily','save_json','save_owner','save_phone','save_team_of','save_can_take','save_stopped') and has_function_privilege('authenticated', oid, 'execute')`))[0].c === null)

// b. what comes in
const first = [R('AM100', 'GOMEZ, MARIA ELENA', 'Selena Le (NPN 20010001)', 'Lapsed'), R('AM101', 'Tom Reed', 'Selena Le', 'UW IN PROCESS', { AP: '900' }), R('AM102', 'Ann Fox', 'Ben Cole', 'EFF PAID'), R('AM103', 'Lee Day', 'Gus Gone', 'Payment missed'), R('AM104', 'Joy Hill', 'Pat Quinn', 'UW DECLINED'),
  R('AM105', 'Sam Oak', 'Jo Smith', 'UW IN PROCESS'), R('AM106', 'Zoe Elm', 'Zed Stranger', 'Lapsed'), R('AM107', 'Ed Ash', 'Ben Cole', 'Brand new word'), R('AM108', 'Old Lapse', 'Ben Cole', 'Lapsed', { 'STATUS DATE': back(200) })]
r = await send(first)
ok('b1 the first one waits', /waiting/.test(r.body.result) && r.body.changes === 8, r)
ok('b2 the word it doesn’t know is named', r.body.notes.some(x => /Brand new word/.test(x)), r.body.notes)
ok('b2b one whose agent isn’t on the page is said', r.body.notes.some(x => /1 policy left out/.test(x)), r.body.notes)
let run = (await state()).runs[0]
ok('b3 the admin sees a first name and a letter', run.items.some(i => i.words[0] === 'Maria G., Americo: Lapsed') && run.kind === 'policies', run)
ok('b4 no last name and no face amount anywhere', !/gomez|100,000|maria e/i.test(JSON.stringify(await sql('select * from door_runs'))), await sql('select items from door_runs'))
ok('b5 nothing saved yet', (await sql('select count(*)::int c from save_policies'))[0].c === 0)
ok('b6 the bell says policies', (await bells('eterna_door', U.admin))[0]?.title === 'Eterna is ready to update 8 policies', await bells('eterna_door', U.admin))
await okRun()
let m = await call(U.sel, 'save_mine')
ok('b7 the agent sees theirs, worst first', m.items.map(x => `${x.first} ${x.last1} ${x.cls}`).join('|') === 'Maria G lapsed|Tom R underwriting', m)
ok('b8 an underwriting one began when it was reported', m.items[1].since === back(10) && m.items[0].since === today, m.items)
ok('b9 only theirs', !/Ann|Lee|Joy/.test(JSON.stringify(m)) && (await call(U.other, 'save_mine')) === null)
ok('b10 fine ones, unknown words and a lapse from long ago aren’t on a list', (await call(U.ben, 'save_mine')).items.length === 0, (await call(U.ben, 'save_mine')).items)
let t = await call(U.nate, 'save_team')
ok('b11 the leader sees the team: count and AP', t.n === 4 && Number(t.ap) === 4500, [t.n, t.ap])
ok('b12 an agent who left, or has no portal: the leader picks today', t.items.filter(x => x.level === 2).map(x => x.agent).sort().join() === 'Gus Gone,Pat Quinn', t.items)
ok('b13 no phone and no last name for a leader', !/phone|gomez/i.test(JSON.stringify(t)))
await no('b14 an agent can’t open the team’s', call(U.sel, 'save_team'), /Leaders only/); await no('b15 nor another team’s leader pick', call(U.other, 'save_choose', (await pol('AM103')).id, 'gone', null), /done|only/i)
ok('b16 the same run twice changes nothing', /already/.test((await post({ type: 'policies', run: 'run-2', rows: first })).body.result))
for (const [what, x, code] of [['a birth date column', { 'Date of Birth': '1/1/1950' }, 422], ['a bank column', { 'Bank Account': '1' }, 422], ['a Social Security number', { PRODUCT: '123-45-6789' }, 422], ['one in the policy number', { 'POLICY #': '123-45-6789' }, 422], ['a card in the policy number', { 'POLICY #': '4111111111111111' }, 422]]) {
  r = await send([R('AM100', 'Maria Gomez', 'Selena Le', 'Lapsed', x)]); ok(`b17 ${what} is refused`, r.status === code && !/6789|4111|1950/.test(JSON.stringify(r)), r)
}

// c. the daily alert, the buttons, the ladder
await clear(); await sql('select save_daily()')
let b = await bells('save_mine', U.sel)
ok('c1 one bundled alert', b.length === 1 && b[0].title === '2 policies need saving' && b[0].detail === 'Maria G. lapsed, and 1 more.' && /saving=1/.test(b[0].link), b)
b = await bells('save_team', U.nate); ok('c2 the leader: two need a pick', b.length === 1 && /^2 policies need you to pick/.test(b[0].title) && /\$2,400 AP/.test(b[0].detail), b)
await sql('select save_daily()'); ok('c3 never twice in a day', (await bells('save_mine', U.sel)).length === 1 && (await bells('save_team', U.nate)).length === 1)
const am100 = (await pol('AM100')).id
await no('c4 someone else can’t press it', call(U.ben, 'save_act', am100, 'fixed'), /isn’t yours/); await no('c5 a made-up button', call(U.sel, 'save_act', am100, 'delete'), /buttons/)
await older('AM100', 3); await clear(); await sql('select save_daily()')
ok('c6 day 3: the leader hears', (await call(U.nate, 'save_team')).items.find(x => x.id === am100).level === 1 && /1 policy has waited 3 days/.test((await bells('save_team', U.nate))[0]?.title), await bells('save_team', U.nate))
m = await call(U.sel, 'save_act', am100, 'working')
ok('c7 working on it starts the days again', m.items[0].level === 0 && m.items[0].days === 0 && m.items[0].last.act === 'working', m.items[0])
await older('AM100', 6); ok('c8 day 6: the leader picks', (await call(U.nate, 'save_team')).items.find(x => x.id === am100).level === 2)
await call(U.nate, 'save_choose', am100, 'keep', null)
ok('c9 keep trying: back to the agent, who hears', (await call(U.sel, 'save_mine')).items[0].level === 0 && (await bells('save_mine', U.sel)).some(x => /Keep going on Maria G\./.test(x.title)), await bells('save_mine', U.sel))
await call(U.sel, 'save_act', am100, 'fixed'); await clear(); await sql(`delete from notifications`)
await sql(`update save_policies set moved_at = moved_at - interval '1 day', fixed_at = fixed_at - interval '1 day' where id = $1`, [am100]); await call(U.sel, 'save_act', (await pol('AM101')).id, 'called'); await sql('select save_daily()')
ok('c10 said fixed: no alert while Eterna catches up', (await bells('save_mine', U.sel)).length === 0, await bells('save_mine', U.sel))
const next = [...first]; next[0] = R('AM100', 'Maria Gomez', 'Selena Le', 'EFF PAID'); next[1] = R('AM101', 'Tom Reed', 'Selena Le', 'EFF PAID', { AP: '900' })
r = await send(next); await okRun()
m = await call(U.sel, 'save_mine')
ok('c11 Eterna agrees: off the list and counted; underwriting going through isn’t a save', m.items.length === 0 && m.saved.n === 1 && Number(m.saved.ap) === 1200 && (await pol('AM100')).closed_how === 'saved' && (await pol('AM101')).closed_how === 'through', m)
ok('c12 the leader’s count too', (await call(U.nate, 'save_team')).saved.n === 1)

// d. lapses twice, fixes itself, undo
next[0] = R('AM100', 'Maria Gomez', 'Selena Le', 'Lapsed'); await send(next); await okRun()
ok('d1 lapsed again: a fresh start, second time', (await call(U.sel, 'save_mine')).items[0].times === 2 && (await call(U.sel, 'save_mine')).items[0].last === null)
next[0] = R('AM100', 'Maria Gomez', 'Selena Le', 'EFF PAID'); r = await send(next)
ok('d2 after 3 OKs it saves by itself', r.body.result === 'saved', r)
ok('d3 fixed itself: nobody gets the credit', (await pol('AM100')).closed_how === 'itself' && (await call(U.sel, 'save_mine')).saved.n === 1)
let un = await call(U.admin, 'door_run_undo', (await state()).runs.find(x => x.undo).id)
ok('d4 undo puts it back', un.kept === 0 && (await pol('AM100')).cls === 'lapsed' && (await call(U.sel, 'save_mine')).items.length === 1, [un.kept, await pol('AM100')])
ok('d5 and they wait again', /waiting/.test((await send(next)).body.result)); await okRun(false)
await call(U.sel, 'save_act', am100, 'working'); next[0] = R('AM100', 'Maria Gomez', 'Selena Le', 'EFF PAID'); await send(next); await okRun(); const undoable = (await state()).runs.find(x => x.undo).id
ok('d6 worked on, then good: saved', (await call(U.sel, 'save_mine')).saved.n === 2); await call(U.admin, 'door_run_undo', undoable)
ok('d7 undo takes the credit back', (await call(U.sel, 'save_mine')).saved.n === 1 && (await call(U.sel, 'save_mine')).items.length === 1)

// e. a teammate: licensed, one at a time, by a leader's tap
let who = await call(U.nate, 'save_takers', am100, null)
ok('e1 only those licensed in Texas, not the one who has it', who.people.map(x => x.name).join() === 'Ben Cole', who)
await no('e2 not licensed there', call(U.nate, 'save_choose', am100, 'offer', U.cara), /license in TX/); await no('e3 someone who left', call(U.nate, 'save_choose', am100, 'offer', U.gone), /can’t take/)
await no('e4 an agent can’t offer it', call(U.sel, 'save_choose', am100, 'offer', U.ben), /Leaders only/)
await clear(); await call(U.nate, 'save_choose', am100, 'offer', U.ben)
b = await call(U.ben, 'save_mine'); ok('e5 it’s an offer, without a phone', b.offers.length === 1 && b.items.length === 0 && !('phone' in b.offers[0]) && (await bells('save_offer', U.ben)).length === 1, b)
await no('e6 one at a time', call(U.nate, 'save_choose', am100, 'offer', U.cara), /already offered/)
await no('e7 nobody else can take it', call(U.cara, 'save_offer_answer', am100, true), /took that one back/)
await clear(); await call(U.ben, 'save_offer_answer', am100, false)
ok('e8 passed: the leader hears and picks again', /Ben passed on Maria G\./.test((await bells('save_team', U.nate))[0]?.title) && (await call(U.nate, 'save_team')).items.find(x => x.id === am100).level === 2)
ok('e9 and isn’t asked twice', (await call(U.nate, 'save_takers', am100, null)).people.length === 0)
await sql(`update save_policies set passed = '{}' where id = $1`, [am100]); await call(U.nate, 'save_choose', am100, 'offer', U.ben); await call(U.ben, 'save_offer_answer', am100, true)
b = await call(U.ben, 'save_mine'); m = await call(U.sel, 'save_mine')
ok('e10 theirs now, from Selena', b.items.length === 1 && b.items[0].from === 'Selena Le', b)
ok('e11 the first agent sees who has it', m.items.length === 0 && m.away.length === 1 && m.away[0].with === 'Ben Cole', m); await no('e12 and can’t press its buttons', call(U.sel, 'save_act', am100, 'fixed'), /isn’t yours/)
await older('AM100', 6); ok('e13 the days count for them too', (await call(U.nate, 'save_team')).items.find(x => x.id === am100).level === 2)
await call(U.nate, 'save_choose', am100, 'back', null); ok('e14 given back', (await call(U.sel, 'save_mine')).items.length === 1 && (await call(U.ben, 'save_mine')).items.length === 0)
await sql(`update save_policies set st = null where num = 'AM104'`); who = await call(U.nate, 'save_takers', (await pol('AM104')).id, null)
ok('e15 no state: asked for first', who.st === null && who.people.length === 0); await no('e16 and can’t skip it', call(U.nate, 'save_choose', (await pol('AM104')).id, 'offer', U.ben), /state first/)
ok('e17 then a license they typed counts too', (await call(U.nate, 'save_takers', (await pol('AM104')).id, 'GA')).people.map(x => x.name).join() === 'Cara Lin')
await no('e18 keep trying means nothing when nobody can see it', call(U.nate, 'save_choose', (await pol('AM104')).id, 'keep', null), /pick someone else/)
await call(U.sel, 'save_act', am100, 'stop'); await no('e19 asked not to be called: never offered', call(U.nate, 'save_choose', am100, 'offer', U.ben), /done/); ok('e20 off every list', (await call(U.nate, 'save_team')).items.every(x => x.id !== am100))
await sql(`update save_policies set closed_on = null, closed_how = null where id = $1`, [am100]); ok('e21 nobody to offer it to, even if it opens again', (await call(U.nate, 'save_takers', am100, null)).people.length === 0); await no('e22', call(U.nate, 'save_choose', am100, 'offer', U.ben), /not to be called/)
await sql(`update save_policies set closed_on = current_date, closed_how = 'stop' where id = $1`, [am100])

// f. the same client in Ohvara: by number, by the rest, unsure, wrong
const client = async (agent, f, l, x = {}) => (await sql(`insert into policies (agent_id, client_first_name, client_last_name, client_phone, carrier_name, policy_number, monthly_premium, policy_sold_date, state) values ($1, $2, $3, $4, $5, $6, $7, $8, 'TX') returning id`, [agent, f, l, x.phone || '+15125550188', x.car || 'Americo', x.num || null, x.mo || 100, x.day || back(12)]))[0].id
const c1 = await client(U.ben, 'Dana', 'West', { num: 'am-200' }), c2 = await client(U.ben, 'Rob', 'Kerr'), c3 = await client(U.ben, 'Wrong', 'Person', { num: 'AM202' }), c4 = await client(U.sel, 'Nia', 'Cruz', { num: 'AM203', phone: '+15125550177' })
const more = [...next, R('AM200', 'Dana West', 'Ben Cole', 'Payment missed'), R('AM201', 'Rob Kerr', 'Ben Cole', 'Lapsed'), R('AM202', 'Una Bell', 'Ben Cole', 'Lapsed', { AP: '700' }), R('AM203', 'Nia Cruz', 'Ben Cole', 'Lapsed', { AP: '500' })]
await send(more); await okRun(); b = await call(U.ben, 'save_mine'); const it = k => b.items.find(x => x.num === k)
ok('f1 by policy number, dashes or not', it('AM200').client === c1 && it('AM200').phone === '+15125550188', b.items)
ok('f2 by agent, carrier, AP and date', it('AM201').client === c2)
ok('f3 the number fits but the name doesn’t: asked, no phone shown', it('AM202').client === null && it('AM202').maybe.name === 'Wrong Person' && !it('AM202').phone, it('AM202'))
ok('f4 another agent’s client is never matched', it('AM203').client === null && !it('AM203').maybe)
b = await call(U.ben, 'save_act', (await pol('AM202')).id, 'client_no'); ok('f5 no: never asked again', !it('AM202').maybe); await send(more.map(x => (x['POLICY #'] === 'AM202' ? { ...x, STATUS: 'Payment missed' } : x))); await okRun(); b = await call(U.ben, 'save_mine'); ok('f6 not even after Eterna moves', !it('AM202').maybe && it('AM202').cls === 'missed', it('AM202'))
b = await call(U.ben, 'save_act', (await pol('AM201')).id, 'client_off'); ok('f7 a wrong match can be taken off', it('AM201').client === null && !it('AM201').phone)
await sql(`insert into dnc_numbers (phone, internal, source) values ('+15125550188', true, 'do_not_call')`); b = await call(U.ben, 'save_mine')
ok('f8 opted out: no number, and never offered', it('AM200').stopped === true && !it('AM200').phone && (await call(U.nate, 'save_takers', (await pol('AM200')).id, null)).stopped === true); await no('f9', call(U.nate, 'save_choose', (await pol('AM200')).id, 'vas', null), /not to be called/)
await sql(`delete from dnc_numbers`)

// g. our VAs
const t200 = (await pol('AM200')).id; await no('g1 not without servicing', call(U.nate, 'save_choose', t200, 'vas', null), /plan/); await no('g2 not someone we don’t have', call(U.nate, 'save_choose', (await pol('AM203')).id, 'vas', null), /in Ohvara/)
await sql(`update profiles set has_servicing = true where id = $1`, [U.ben]); await no('g2b nor one who has it but hasn’t paid', call(U.nate, 'save_choose', t200, 'vas', null), /plan/); await sql(`update profiles set billing_exempt = true where id = $1`, [U.ben]); const tasks = async () => (await sql(`select count(*)::int c from servicing_tasks where policy_id = $1 and kind = 'lapse_save'`, [c1]))[0].c
await call(U.nate, 'save_choose', t200, 'vas', null); ok('g3 one save call opened', (await tasks()) === 1)
b = await call(U.ben, 'save_mine'); ok('g4 the agent is only told', it('AM200').vas === true && it('AM200').level === 0); await no('g5 no second call', call(U.nate, 'save_choose', t200, 'vas', null), /already calling/); await no('g6 nor a teammate at the same time', call(U.nate, 'save_choose', t200, 'offer', U.sel), /already calling/)
ok('g7 still one', (await tasks()) === 1); await older('AM200', 9); await clear(); await sql('select save_daily()'); ok('g8 quiet while they call', (await call(U.nate, 'save_team')).items.find(x => x.id === t200).level === 0)
await sql(`update servicing_tasks set status = 'cancelled' where policy_id = $1`, [c1]); await sql('select save_daily()'); b = await call(U.ben, 'save_mine'); ok('g9 they stopped: the agent’s again, from today', it('AM200').vas === false && it('AM200').days === 0, it('AM200'))
await sql(`insert into servicing_tasks (agent_id, policy_id, kind, status, due_at, requested_by) values ($1, $2, 'lapse_save', 'requested', now() + interval '1 day', 'agent')`, [U.sel, c4]); await sql(`update policies set fixing_reason = 'lapsed', fixing_since = current_date where id = $1`, [c4])
m = await call(U.sel, 'save_mine'); ok('g10 Ohvara’s own lapse: told, nothing to press', m.ours.length === 1 && m.ours[0].first === 'Nia' && m.ours[0].last1 === 'C' && !!m.ours[0].by, m.ours)

// h. two agents on one policy; no number yet; gone from the page; look-alikes
const two = [...more, R('AM300', 'Kit Bay', 'Ben Cole', 'Lapsed'), R('AM300', 'Kit Bay', 'Selena Le', 'Lapsed'), R('', 'Ivy Moss', 'Ben Cole', 'Pending', { AP: '640' })]
await send(two); await okRun(); m = await call(U.sel, 'save_mine')
ok('h1 one owner, the other sees who', (await sql(`select count(*)::int c from save_policies where num = 'AM300'`))[0].c === 1 && m.away.some(x => x.first === 'Kit' && x.with === 'Ben Cole') && !m.items.some(x => x.first === 'Kit'), m)
const three = [...two.slice(0, -1), R('AM301', 'Ivy Moss', 'Ben Cole', 'UW IN PROCESS', { AP: '640' })]; await send(three); await okRun()
ok('h2 its number came later: the same policy', (await sql(`select count(*)::int c from save_policies where first = 'Ivy'`))[0].c === 1 && (await pol('AM301')).cls === 'underwriting')
const less = three.filter(x => x['POLICY #'] !== 'AM300'); await send(less); if ((await state()).runs[0].status === 'waiting') await okRun(); b = await call(U.ben, 'save_mine'); ok('h3 off the page: said, not closed', it('AM300').gone === today, it('AM300'))
ok('h4 a look-alike name is asked, never guessed', (await call(U.nate, 'team_tracker')).door.asks.some(x => x.name === 'Jo Smith') && !(await pol('AM105')))
const zed = (await sql(`select * from team_people where name = 'Zed Stranger'`))[0]; ok('h5 P1289: a stranger comes in with their policy, quietly, and it’s on nobody’s list', zed?.out === 'eterna' && (await pol('AM106'))?.person_id === zed.id && (await state()).others.length === 0 && !JSON.stringify(await call(U.nate, 'save_team')).includes('Zed'), [zed, await pol('AM106')])
r = await send(less.slice(0, 3), { total: 40 }); ok('h6 not every page: held', /held/.test(r.body.result) && /40 policies and only 3/.test(r.body.result), r); await okRun(false)

// i. the days are settings
await no('i1 an agent can’t', call(U.sel, 'save_days_set', 0, 2, 4), /Leaders only/); await no('i2 the order holds', call(U.nate, 'save_days_set', 0, 5, 5), /more days/)
t = await call(U.nate, 'save_days_set', 20, 2, 4); ok('i3 pending ones wait their days', t.days.pending === 20 && !t.items.some(x => x.cls === 'underwriting'), t.days); await older('AM203', 2); ok('i4 two days now', (await call(U.nate, 'save_team')).items.find(x => x.num === 'AM203').level === 1); await call(U.nate, 'save_days_set', 0, 3, 6)

// k. with Servicing: Eterna's word goes to the VAs by itself, down Servicing's own road, once
{
  await sql(`update profiles set has_servicing = true, billing_exempt = true where id = $1`, [U.cara]); const open = async p => sql(`select id, status, note, cancel_reason from servicing_tasks where policy_id = $1 and kind = 'lapse_save' order by created_at`, [p]), miss = async p => sql('select * from payment_missed_events where policy_id = $1', [p]), pic = async p => (await sql('select fixing_reason from policies where id = $1', [p]))[0].fixing_reason
  const k1 = await client(U.cara, 'Uma', 'Fry', { num: 'KK1' }), k2 = await client(U.cara, 'Van', 'Gil', { num: 'KK2' }), k3 = await client(U.cara, 'Xia', 'Hon', { num: 'KK3' }), k4 = await client(U.cara, 'Yan', 'Ito', { num: 'KK4' })
  const base = [...less, R('KK1', 'Uma Fry', 'Cara Lin', 'EFF PAID'), R('KK2', 'Van Gil', 'Cara Lin', 'EFF PAID'), R('KK3', 'Someone Else', 'Cara Lin', 'Lapsed'), R('KK4', 'Yan Ito', 'Cara Lin', 'UW IN PROCESS')], w = (k, s) => { base.forEach(x => { if (x['POLICY #'] === k) x.STATUS = s }) }
  await send(base); await okRun(); ok('k1 fine or in underwriting: no call', (await open(k1)).length + (await open(k2)).length + (await open(k4)).length === 0)
  await clear(); w('KK1', 'Payment missed'); w('KK2', 'Lapsed'); await send(base); await okRun(); let c = await call(U.cara, 'save_mine')
  ok('k2 a miss: Servicing’s own missed payment, one call, the agent told once', (await miss(k1)).length === 1 && (await open(k1)).length === 1 && (await bells('client_payment_failed', U.cara)).length === 1, [(await miss(k1)).length, (await open(k1)).length, (await sql('select type, title, detail, profile_id from notifications'))])
  ok('k3 a lapse: one call and the client reads being fixed', (await open(k2)).length === 1 && /Eterna shows Lapsed/.test((await open(k2))[0].note) && (await pic(k2)) === 'lapsed', await open(k2))
  ok('k4 the agent is only told, shown once', c.items.filter(x => x.vas).length === 2 && c.ours.length === 0, c); await clear(); await sql('select save_daily()'); ok('k5 and not asked to call them', !(await bells('save_mine', U.cara)).some(x => /Uma|Van/.test(x.detail)), await bells('save_mine', U.cara))
  ok('k6 the wrong name on the number: nobody is called', (await open(k3)).length === 0); await call(U.cara, 'save_act', (await pol('KK3')).id, 'client_yes'); ok('k7 until the agent says it’s them', (await open(k3)).length === 1)
  await send(base); await okRun(); ok('k8 the same word again: still one call', (await open(k1)).length === 1 && (await miss(k1)).length === 1)
  w('KK1', 'EFF PAID'); await send(base); await okRun(); ok('k9 paid before anyone called: the call is let go, nobody gets credit', (await open(k1))[0].status === 'cancelled' && (await miss(k1))[0].resolution === 'paid' && (await pol('KK1')).closed_how === 'itself', [await open(k1), await pol('KK1')])
  await sql(`update servicing_tasks set status = 'in_progress' where policy_id = $1 and kind = 'lapse_save'`, [k2]); await sql(`update servicing_tasks set outcome = 'saved' where policy_id = $1 and kind = 'lapse_save'`, [k2]); await sql(`update servicing_tasks set status = 'done' where policy_id = $1 and kind = 'lapse_save'`, [k2]); await sql('select save_daily()')
  c = await call(U.cara, 'save_mine'); ok('k10 the VA saved it: waits for Eterna to show it', c.items.find(x => x.num === 'KK2').fixed === today && !c.items.find(x => x.num === 'KK2').vas && (await pic(k2)) === null, c.items); w('KK2', 'EFF PAID'); await send(base); await okRun(); ok('k11 then it counts', (await pol('KK2')).closed_how === 'saved')
  w('KK4', 'Lapsed'); for (let i = 0; i < 4 && (await send(base)).body.result !== 'saved'; i++) await okRun(); const k4open = (await open(k4)).length; const last = (await state()).runs.find(x => x.undo); await call(U.admin, 'door_run_undo', last.id)
  ok('k12 undo lets go of the call too', k4open === 1 && (await open(k4))[0].status === 'cancelled' && (await pic(k4)) === null && (await pol('KK4')).cls === 'underwriting', [k4open, await open(k4), (await pol('KK4')).cls]); less.push(...base.slice(less.length))
}

// l. P1271: Eterna's own words. No flood the first time, Action needed never waits, a lost one is said as lost and never called by our VAs
{
  const { eternaWord } = await import('../src/lib/doorPolicies1240.js'), base = [...less], add = (...x) => base.push(...x), w = (k, s, x) => base.forEach(y => { if (y['POLICY #'] === k) Object.assign(y, { STATUS: s }, x) }), go = async () => { await send(base); await okRun() }
  const T3 = ['', 'Action', 'Conservation', 'Chargeback', 'Action Chargeback', 'Action Conservation Chargeback'], odd = ['EFF CANCELLED Pending', 'EFF RCBX', 'UW ACTION', 'Zebra', '', 'Client cancelled', 'Lapsed']
  const words = [...['UW IN PROCESS', 'UW LAPSED', 'UW ACTION NEEDED', 'UW APPROVED', 'EFF PAID', 'EFF CANCELLED', 'EFF CANCELED', 'EFF RCB', 'eff rcb'].flatMap(a => T3.flatMap(t => [`${a} ${t}`.trim(), `${t} ${a}`.trim(), `${a}${t}`])), ...odd].map(x => x.slice(0, 40)), off = []
  for (const cls of ['lapsed', 'underwriting', 'ok']) for (const x of words) { const e = eternaWord(x), want = cls === 'lapsed' && e?.lost ? { cancelled: 'cancelled', chargeback: 'charged' }[e.lost] : cls === 'underwriting' && e?.act ? 'act' : null, [{ k }] = await sql('select save_kind($1, $2) k', [cls, x]); if (k !== want) off.push([cls, x, k, want]) }
  ok('l1 the database and the screens read every word the same way', !off.length, off)
  // the first time: old lapsed and lost ones aren't news, whatever else is still is
  add(R('LL1', 'Old One', 'Selena Le', 'UW LAPSED', { REPORTED: back(61) }), R('LL2', 'Old Two', 'Selena Le', 'EFF RCB', { REPORTED: back(200) }), R('LL3', 'New One', 'Selena Le', 'EFF CANCELLED', { REPORTED: back(60) }), R('LL4', 'Old Act', 'Selena Le', 'UW ACTION NEEDED', { REPORTED: back(90) }),
    R('LL5', 'Old Miss', 'Selena Le', 'Payment missed', { REPORTED: back(90) }), R('LL6', 'Old Dated', 'Selena Le', 'UW LAPSED', { REPORTED: back(90), 'STATUS DATE': back(5) }), R('LL7', 'No Date', 'Selena Le', 'UW LAPSED', { REPORTED: '' }))
  await go(); const list = async (u = U.sel) => (await call(u, 'save_mine')).items.map(x => x.num).filter(x => /^LL/.test(x)).sort().join()
  ok('l2 reported over 60 days ago and already lapsed or lost: not listed', (await list()) === 'LL3,LL4,LL5,LL6,LL7', await list()); await go(); ok('l3 nor the next morning', (await list()) === 'LL3,LL4,LL5,LL6,LL7')
  w('LL1', 'EFF RCB'); await go(); ok('l4 nor when it goes from lapsed to lost', (await pol('LL1')).open_on === null); w('LL1', 'EFF PAID'); await go(); w('LL1', 'UW LAPSED'); await go(); ok('l5 good again and then lapsed: that is news', /LL1/.test(await list()))
  // the alert
  const only = async (...k) => { await sql(`update save_policies set closed_on = door_today(), closed_how = 'gone' where person_id = $1 and not (num = any ($2))`, [P.sel, k]); await sql(`update save_policies set closed_on = null, closed_how = null, acted = false, moved_at = now() where num = any ($1)`, [k]); await clear(); await sql('select save_daily()'); const [x] = await bells('save_mine', U.sel); return x ? `${x.title} | ${x.detail}` : null }
  const says = async (what, k, want) => { const got = await only(...k); ok(`l6 the alert: ${what}`, got === want, got) }
  await says('lost', ['LL3'], '1 policy was lost | New O. was cancelled. There’s nothing to save, so take it off your list.'); w('LL2', 'EFF RCB')
  await sql(`update save_policies set open_on = door_today(), times = 1 where num = 'LL2'`); await says('two lost', ['LL2', 'LL3'], '2 policies were lost | Old T. was charged back, and 1 more. There’s nothing to save, so take them off your list.').catch(e => ok('l6', false, e.message))
  await says('action needed', ['LL4'], '1 policy needs saving | Old A. needs action in Eterna.'); await says('lapsed', ['LL6'], '1 policy needs saving | Old D. lapsed.')
  await says('all three: what can be saved first, lost last', ['LL3', 'LL4', 'LL6'], '2 policies need saving | Old D. lapsed, and 1 more. 1 other was lost.')
  // a leader isn't asked who tries next on a lost one
  await older('LL3', 9); await older('LL4', 9); await clear(); await sql('select save_daily()'); t = await call(U.nate, 'save_team'); const lv = k => t.items.find(x => x.num === k)?.level
  ok('l7 the leader hears about Action needed, not about a lost one', lv('LL3') === 0 && lv('LL4') === 2 && /^1 policy needs you to pick/.test((await bells('save_team', U.nate))[0]?.title), [lv('LL3'), lv('LL4'), await bells('save_team', U.nate)])
  // Action needed never waits
  add(R('LL8', 'Wait One', 'Selena Le', 'UW IN PROCESS', { REPORTED: back(4) })); await go(); await call(U.nate, 'save_days_set', 20, 3, 6); ok('l8 pending waits, Action needed is there', !/LL8/.test(await list()) && /LL4/.test(await list()), await list())
  await older('LL8', 8); w('LL8', 'UW ACTION NEEDED'); await go(); m = (await call(U.sel, 'save_mine')).items.find(x => x.num === 'LL8'); ok('l9 the day Eterna says so it joins, with fresh days: the agent’s turn first', m?.level === 0 && m.since === today && m.days === 0, m)
  await older('LL8', 3); ok('l10 its days count from there, not after the wait', (await call(U.nate, 'save_team')).items.find(x => x.num === 'LL8').level === 1)
  await call(U.sel, 'save_act', (await pol('LL8')).id, 'fixed'); w('LL8', 'UW IN PROCESS'); await go(); ok('l11 sent, and Eterna moved on: it waits like the others, not "said fixed"', !/LL8/.test(await list()) && (await pol('LL8')).fixed_at === null)
  for (let i = 0; i < 4 && (await send(base)).body.result !== 'saved'; i++) await okRun(); const before = await pol('LL8'); w('LL8', 'UW ACTION NEEDED'); await go(); await call(U.admin, 'door_run_undo', (await state()).runs.find(x => x.undo).id); const after = await pol('LL8')
  ok('l12 undo puts the word, the days and the date back', ['word', 'cls'].every(k => before[k] === after[k]) && +before.moved_at === +after.moved_at && +before.cls_on === +after.cls_on, [before, after]); w('LL8', 'UW IN PROCESS'); await call(U.nate, 'save_days_set', 0, 3, 6)
  // our VAs
  const open = async p => (await sql(`select count(*)::int c from servicing_tasks where policy_id = $1 and kind = 'lapse_save'`, [p]))[0].c, v1 = await client(U.cara, 'Abe', 'Lot', { num: 'LV1' }), v2 = await client(U.cara, 'Bea', 'Mix', { num: 'LV2' }), v3 = await client(U.cara, 'Cal', 'Nix', { num: 'LV3' })
  add(R('LV1', 'Abe Lot', 'Cara Lin', 'EFF CANCELLED'), R('LV2', 'Bea Mix', 'Cara Lin', 'EFF PAID'), R('LV3', 'Someone Else', 'Cara Lin', 'EFF RCB')); await go(); w('LV2', 'EFF RCB Chargeback'); await go(); await call(U.cara, 'save_act', (await pol('LV3')).id, 'client_yes')
  ok('l13 lost: no save call, new, changed, or after "that’s my client"', (await open(v1)) + (await open(v2)) + (await open(v3)) === 0 && (await pol('LV1')).policy_id === v1 && (await pol('LV2')).policy_id === v2 && (await pol('LV3')).policy_id === v3, [await open(v1), await open(v2), await open(v3)])
  ok('l14 and the client isn’t marked as being fixed', (await sql(`select count(*)::int c from policies where id = any ($1) and fixing_reason is not null`, [[v1, v2, v3]]))[0].c === 0)
  t = await call(U.nate, 'save_team'); ok('l15 a leader isn’t offered our team either', t.items.find(x => x.num === 'LV1').can_vas === false); await no('l16 nor by asking for it', call(U.nate, 'save_choose', (await pol('LV1')).id, 'vas', null), /nothing left to save/)
  w('LV1', 'UW LAPSED'); await go(); ok('l17 Eterna takes the cancel back: now they call, once', (await open(v1)) === 1); await go(); ok('l18 still once', (await open(v1)) === 1)
  ok('l19 a stranger and an agent can’t call the new pieces', (await sql(`select count(*)::int c from pg_proc where proname in ('save_kind', 'save_lost') and (has_function_privilege('anon', oid, 'execute') or has_function_privilege('authenticated', oid, 'execute'))`))[0].c === 0)
  less.length = 0; less.push(...base)
}

// j. 200 policies, joining two people, turning it off
const big = Array.from({ length: 200 }, (_, i) => R(`BG${1000 + i}`, `Client${'abcdefghij'[i % 10]} Last${'klmnopqrst'[i % 10]}`, 'Selena Le', i % 3 ? 'UW IN PROCESS' : 'Lapsed', { AP: `${500 + i}` }))
let at = Date.now(); r = await send([...less, ...big]); await okRun(); const took = Date.now() - at; at = Date.now(); m = await call(U.sel, 'save_mine'); const read = Date.now() - at; at = Date.now(); t = await call(U.nate, 'save_team'); const read2 = Date.now() - at
ok('j1 200 at once', m.items.length >= 200 && t.n >= 200, [m.items.length, t.n]); ok('j2 in good time', took < 8000 && read < 1500 && read2 < 1500, [took, read, read2]); console.log('200 policies: in', took, 'ms, agent reads', read, 'ms, leader reads', read2, 'ms')
await clear(); at = Date.now(); await sql('select save_daily()'); ok('j3 still one alert', (await bells('save_mine', U.sel)).length === 1, Date.now() - at)
await sql('select team_people_merge($1, $2)', [P.jon, P.pat]); ok('j4 joining two people keeps their policies', (await pol('AM104')).person_id === P.jon)
await call(U.admin, 'save_set', T, false); ok('j5 off: gone for everyone, kept underneath', (await call(U.sel, 'save_mine')) === null && (await call(U.nate, 'save_team')) === null && (await sql('select count(*)::int c from save_policies'))[0].c > 200); await no('j6 no button works', call(U.ben, 'save_act', (await pol('AM201')).id, 'fixed'), /isn’t yours/)
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
