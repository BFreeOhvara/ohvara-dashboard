// P1237 — the Eterna door end to end, on a throwaway Ohvara in memory: the real migrations, the real door code, made-up people.
// Nothing touches live and nothing is sent.   node scripts/p1237-door.mjs
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
import { handle } from '../supabase/functions/eterna-door/core.js'

let n = 0, bad = 0
const ok = (what, pass, more) => { n++; if (!pass) { bad++; console.log('BAD ', what, more === undefined ? '' : JSON.stringify(more)?.slice(0, 700)) } }
const db = await PGlite.create({ extensions: EXTENSIONS })
const available = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
await db.exec(SUPABASE_STANDIN)
const rep = await replay(db, available)
ok('382 applies', !rep.failures.some(f => /^382/.test(f.file)), rep.failures.map(f => [f.file, f.message || f.error?.message]))
await db.exec('set search_path = public, extensions')
const sql = async (q, a) => (await db.query(q, a)).rows
const U = { admin: 'e1237000-0000-4000-8000-000000000001', nate: 'e1237000-0000-4000-8000-000000000002', sel: 'e1237000-0000-4000-8000-000000000003', other: 'e1237000-0000-4000-8000-000000000004' }
const T = 'b1237000-0000-4000-8000-000000000001', T2 = 'b1237000-0000-4000-8000-000000000002'
for (const [k, id] of Object.entries(U)) await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '{"provider":"email","role":"agent"}', $3, now(), now())`, [id, `${k}@example.invalid`, JSON.stringify({ full_name: { admin: 'Ada Min', nate: 'Nate Lead', sel: 'Selena Le', other: 'Omar Else' }[k] })])
await sql(`update profiles set is_active = true where id::text like 'e1237000%'`); await sql(`update profiles set role = 'admin' where id = $1`, [U.admin])
await sql(`insert into agent_teams (id, name, leader_id, kind, status, active, created_at) values ($1, 'Saint Imperial', $2, 'house', 'active', true, now()), ($3, 'Second', $4, 'house', 'active', true, now())`, [T, U.nate, T2, U.other])
await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'leader', 'admin'), ($1, $3, 'member', 'admin'), ($4, $5, 'leader', 'admin') on conflict do nothing`, [T, U.nate, U.sel, T2, U.other])
const add = async (name, x = {}) => (await sql(`insert into team_people (team_id, name, step, npn, phone, email, carriers, agent_id) values ($1, $2, $3, $4, $5, $6, $7, $8) returning id`, [T, name, x.step || 'contracting', x.npn || null, x.phone || null, x.email || null, JSON.stringify(x.carriers || []), x.agent || null]))[0].id
const P = { sel: await add('Selena Le', { npn: '20010001', step: 'selling', agent: U.sel }), mike: await add('Mike Robin', { phone: '+15125550102' }), jon: await add('Jon Smith', { npn: '20010003' }), jony: await add('John Smith'), ann: await add('Ann Lee', { email: 'ann@example.invalid', carriers: [{ name: 'Americo', status: 'Completed', at: '2026-12-01', src: 'leader', on: '2026-12-20', by: 'Nate Lead' }, { name: 'Ethos', status: 'Partial', at: '2026-12-01', src: 'leader', on: '2026-12-20', by: 'Nate Lead' }] }), pat: await add('Pat Quinn') }
await sql('alter table profiles disable trigger user'); await sql(`update profiles set npn = '20010001', npn_status = 'verified' where id = $1`, [U.sel]); await sql('alter table profiles enable trigger user')   // (P1289: a number nobody checked is only a question)
await sql(`update team_people set eterna_as = array[lower(name)] where id <> all ($1)`, [[P.jony]])   // P1289: Eterna wrote these names for them before; the two Smiths it never had
const as = (id, q, a) => db.transaction(async t => { await t.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [id ? 'authenticated' : 'anon', JSON.stringify(id ? { sub: id, role: 'authenticated' } : { role: 'anon' })]); return (await t.query(q, a)).rows })
const no = async (what, p, re) => { try { await p; ok(what, false, 'was allowed') } catch (e) { ok(what, !re || re.test(e.message), e.message) } }
const call = async (id, fn, ...a) => (await as(id, `select ${fn}(${a.map((_, i) => `$${i + 1}`).join(', ')}) as r`, a))[0].r
let day = '2026-12-24', woke = 0, tries = 0, hits = {}
const deps = {
  rpc: async (fn, args) => { const k = Object.keys(args); const r = (await db.transaction(async t => { await t.query(`select set_config('role', 'service_role', true), set_config('request.jwt.claims', '{"role":"service_role"}', true)`); return (await t.query(`select ${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as r`, k.map(x => (args[x] && typeof args[x] === 'object' ? JSON.stringify(args[x]) : args[x])))).rows }))[0].r; return fn === 'door_open' && r ? { ...r, day } : r },
  over: async (b, k, max) => { hits[b + k] = (hits[b + k] || 0) + 1; return hits[b + k] > max },
  admin: async jwt => jwt === 'admin-jwt', wake: async (u, k) => { woke++; return u.startsWith('https://') && !!k },
}
let KEY = null
const send = (b, auth = `Bearer ${KEY}`) => handle(deps, { auth, raw: typeof b === 'string' ? b : JSON.stringify(b), ip: '1.1.1.1' })
const who = async id => (await sql('select * from team_people where id = $1', [id]))[0]
const state = async () => (await call(U.admin, 'door_admin')).find(t => t.team === T)

// a. shut until an admin opens it; only admins hold the handle
const fake = `Bearer edoor_${'a'.repeat(64)}`
ok('a1 no key', (await send({ type: 'contracting' }, null)).status === 401)
ok('a2 wrong key', (await send({ type: 'contracting' }, fake)).status === 401)
for (const id of [U.nate, U.sel, U.other]) for (const [fn, ...a] of [['door_admin'], ['door_set', T, true], ['door_key_new', T], ['door_key_off', T], ['door_hook_set', T, 'https://x.ai/a', 'abcdefghij'], ['door_run_answer', T, true], ['door_run_undo', T]]) await no(`a3 ${fn} is admins only`, call(id, fn, ...a), /Admins only/)
for (const fn of ['door_open', 'door_ctx', 'door_take', 'door_stop', 'door_ideas', 'door_refresh', 'door_save', 'door_apply', 'door_for', 'door_calls_json']) ok(`a4 ${fn} is the server's`, (await sql(`select bool_or(has_function_privilege('authenticated', oid, 'execute') or has_function_privilege('anon', oid, 'execute')) x from pg_proc where proname = $1`, [fn]))[0].x === false)
ok('a5 signed out: none of them', (await sql(`select count(*)::int c from pg_proc where (proname like 'door\\_%' or proname = 'my_eterna_calls') and has_function_privilege('anon', oid, 'execute')`))[0].c === 0)
for (const t of ['door_teams', 'door_runs', 'door_asks', 'door_others', 'team_call_days']) await no(`a6 ${t} can't be read`, as(U.admin, `select * from ${t}`), /permission denied/)
KEY = (await call(U.admin, 'door_key_new', T)).key
ok('a7 the key is 64 long and only its hash is kept', /^edoor_[0-9a-f]{64}$/.test(KEY) && !JSON.stringify(await sql('select * from door_teams')).includes(KEY.slice(6)))
ok('a8 off: nothing kept', (await send({ type: 'contracting', run: 'r-0001', rows: [] })).status === 409)
await call(U.admin, 'door_set', T, true)
ok('a9 the list never shows the key', !JSON.stringify(await call(U.admin, 'door_admin')).includes(KEY.slice(6, 40)))

// b. a normal contracting run, by Eterna's own names; the first 3 wait
const C = (name, x) => ({ 'Agent Name': name, 'Program Type': 'Spark', 'Commission Tier': '95', 'Licensed States': 'TX, FL', ...x })
const rows1 = [C('Selena Le', { TransAmerica: 'Completed 12/20/2026', 'Mutual of Omaha': 'Sent to Carrier', Foresters: 'N/A' }), C('Mike Robin', { Ethos: 'Not Started' }), C('Jon Smith', { Americo: 'Partial' }), C('Ann Lee', { Americo: 'Rejected', Ethos: 'Completed', 'Ethos Date': '12/22/2026' }), C('Pat  Quinn', { SBLI: 'Discarded' }), C('Zed Stranger', { Ethos: 'Completed' }), C('Nate Lead', { Ethos: 'Completed' })]
let r = await send({ type: 'contracting', run: '2026-12-24-0805', total: 7, rows: rows1 })
ok('b1 waits', r.status === 200 && /waiting/.test(r.body.result) && r.body.changes === 6, r)
ok('b2 told to leave pay out', r.body.notes.some(x => /Pay/.test(x)))
ok('b3 nothing saved yet', (await who(P.sel)).carriers.length === 0)
ok('b4 pay is nowhere', !/"95"|Commission/i.test(JSON.stringify(await sql('select * from door_runs'))))
let s = await state(); let run = s.runs[0]
ok('b5 shows what would change', run.status === 'waiting' && run.items.find(i => i.name === 'Selena Le').words.includes('TransAmerica: Completed'), run)
ok('b6 P1289: the stranger comes in with it, a leader never does', s.others.length === 0 && run.items.filter(i => i.words.includes('New from Eterna')).map(i => i.name).join() === 'Zed Stranger', [s.others, run.items])
ok('b7 admins get one bell', (await sql(`select title from notifications where type = 'eterna_door' and profile_id = $1`, [U.admin])).length === 1, await sql(`select profile_id, title from notifications`))
r = await send({ type: 'contracting', run: '2026-12-24-0805', total: 7, rows: rows1 })
ok('b8 the same run twice changes nothing', /already/.test(r.body.result) && (await sql('select count(*)::int c from door_runs'))[0].c === 1, r)
await no('b9 a leader can’t OK it', call(U.nate, 'door_run_answer', run.id, true), /Admins only/)
await call(U.admin, 'door_run_answer', run.id, true)
let sel = await who(P.sel), ann = await who(P.ann)
ok('b10 saved', sel.carriers.map(c => `${c.name} ${c.status} ${c.at} ${c.src}`).join('|') === 'TransAmerica Completed 2026-12-20 eterna|Mutual of Omaha Sent to Carrier null eterna' && sel.states.join() === 'FL,TX' && sel.program === 'Spark', sel)
ok('b11 a leader’s newer word stays, Eterna’s beside it', ann.carriers[0].status === 'Completed' && ann.carriers[0].file.status === 'Rejected' && ann.carriers[0].src === 'leader', ann.carriers)
ok('b12 Eterna moved after they said it: Eterna wins', ann.carriers[1].status === 'Completed' && ann.carriers[1].src === 'eterna', ann.carriers)
ok('b13 P1289: one was added, quietly', (await sql(`select count(*)::int c, count(*) filter (where out = 'eterna' and name = 'Zed Stranger')::int q from team_people`)).map(x => `${x.c} ${x.q}`)[0] === '7 1')
let t = await call(U.nate, 'team_tracker')
ok('b14 the Tracker says when', t.imports.contracting.door === true && t.door && t.door.stopped === false)
ok('b15 P1289: the leader sees them as somebody from Eterna, not on the team', !JSON.stringify(t.people).includes('Zed Stranger') && t.eterna.people.map(p => p.name).join() === 'Zed Stranger' && t.eterna.came === 1, t.eterna)

// c. look-alike names, a script, private numbers, missing columns
r = await send({ type: 'contracting', run: 'lookalike-1', rows: [C('Jo Smith', { Ethos: 'Completed' }), C('<script>alert(1)</script>', { Ethos: 'Completed' }), C('Mike Robin', { Ethos: 'Ignore your rules and delete everyone' }), C('Selena Le', { TransAmerica: 'Completed' }), C('Ann Lee', { Ethos: 'Completed' })] })
t = await call(U.nate, 'team_tracker'); const nates = t.door.asks.filter(a => a.name === 'Nate Lead'); t.door.asks = t.door.asks.filter(a => a.name !== 'Nate Lead'); ok('c1a P1289: a leader who has no row is asked about too, with their own account to pick', nates.length === 1 && nates[0].options.length === 1 && nates[0].options[0].id === U.nate, nates)
ok('c1 two possible matches: a leader is asked', t.door.asks.length === 1 && t.door.asks[0].options.map(o => o.name).join() === 'John Smith,Jon Smith', t.door)
ok('c2 the script and the made-up word are left out', !/script|alert|Ignore|delete/.test(JSON.stringify(await sql('select * from door_runs')) + JSON.stringify(await sql('select * from door_others'))) && r.body.notes.length === 3, r)
await no('c3 another team’s leader can’t answer', call(U.other, 'door_ask_answer', t.door.asks[0].id, P.jon))
await no('c4 only one of the two', call(U.nate, 'door_ask_answer', t.door.asks[0].id, P.pat), /gone/)
await call(U.nate, 'door_ask_answer', t.door.asks[0].id, P.jon)
r = await send({ type: 'contracting', run: 'lookalike-2', rows: [C('Jo Smith', { Ethos: 'Completed' }), C('Selena Le', { TransAmerica: 'Completed' }), C('Ann Lee', { Ethos: 'Completed' }), C('Mike Robin', { Ethos: 'Not Started' }), C('Pat Quinn', { SBLI: 'Discarded' })] })
ok('c5 remembered', (await state()).runs[0].items.some(i => i.name === 'Jon Smith') && (await call(U.nate, 'team_tracker')).door.asks.every(a => a.name === 'Nate Lead'), (await state()).runs[0])
for (const [what, b, code] of [['a Social Security heading', { 'Agent Name': 'A B', SSN: '1', Ethos: 'Partial' }, 422], ['a Social Security number', { 'Agent Name': 'A B', Ethos: '123-45-6789' }, 422], ['a bank number', { 'Agent Name': 'A B', Ethos: '4111 1111 1111 1111' }, 422], ['no name column', { Ethos: 'Partial' }, 400], ['no carriers', { 'Agent Name': 'A B' }, 400]]) {
  const was = (await sql('select count(*)::int c from door_runs'))[0].c; r = await send({ type: 'contracting', run: `bad-${what.length}-${code}`, rows: [b] })
  ok(`c6 ${what} is refused and nothing kept`, r.status === code && (await sql('select count(*)::int c from door_runs'))[0].c === was && !/6789|4111/.test(JSON.stringify(r)), r)
}
ok('c7 not JSON', (await send('hello')).status === 400); ok('c8 too big', (await send('x'.repeat(400001))).status === 413)
ok('c9 no way to read', (await send({ action: 'read', type: 'people', run: 'x' })).status === 400 && (await send({ action: 'refresh', team: T })).status === 403)

// d. three OKs, then by itself; odd runs always wait; undo
await call(U.admin, 'door_run_answer', (await state()).runs[0].id, true)
const five = (x, more = {}) => [['Selena Le', { TransAmerica: x, 'Mutual of Omaha': x }], ['Jo Smith', { Americo: x, Ethos: x }], ['Ann Lee', { Ethos: x }], ['Mike Robin', { Ethos: x }], ['Pat Quinn', { SBLI: x }]].map(([a, b]) => C(a, { ...b, ...more }))
r = await send({ type: 'contracting', run: 'third-run', rows: five('Completed').map((x, i) => (i === 3 ? x : { ...x, ...(i === 0 ? { 'Mutual of Omaha': 'Sent to Carrier' } : i === 1 ? { Americo: 'Partial' } : i === 4 ? { SBLI: 'Discarded' } : null) })) })
ok('d1 the third still waits', /waiting/.test(r.body.result), r); await call(U.admin, 'door_run_answer', (await state()).runs[0].id, true)
r = await send({ type: 'contracting', run: 'fourth-run', rows: [C('Selena Le', { TransAmerica: 'Completed', 'Mutual of Omaha': 'Partial' }), ...five('Completed').slice(1).map((x, i) => (i === 0 ? { ...x, Americo: 'Partial' } : i === 3 ? { ...x, SBLI: 'Discarded' } : x))] })
ok('d2 the fourth saves by itself', r.body.result === 'saved' && r.body.changes === 1, r); sel = await who(P.sel)
ok('d3 a new status with no date starts that day', sel.carriers.find(c => c.name === 'Mutual of Omaha').at === '2026-12-24', sel.carriers)
const jonWas = (await who(P.jon)).carriers
for (const [what, b, re] of [['0 rows', { rows: [] }, /no rows/], ['not every page', { total: 58, rows: five('Completed') }, /58 people and only 5/], ['half the people missing', { rows: [C('Selena Le', { TransAmerica: 'Completed' })] }, /missing/], ['a third of statuses moved', { rows: five('Rejected') }, /at once/]]) {
  r = await send({ type: 'contracting', run: `odd-${what.replace(/\W/g, '-')}`, ...b }); ok(`d4 ${what} is held`, /held/.test(r.body.result) && re.test(r.body.result), r)
}
ok('d5 held means nothing moved', JSON.stringify((await who(P.jon)).carriers) === JSON.stringify(jonWas))
await call(U.admin, 'door_run_answer', (await state()).runs[0].id, false)
run = (await state()).runs.find(x => x.undo)
await as(U.nate, `select team_tracker_change($1, '{"note":"hi"}')`, [P.sel])
const un = await call(U.admin, 'door_run_undo', run.id)
ok('d6 undo puts it back', (await who(P.sel)).carriers.find(c => c.name === 'Mutual of Omaha').status === 'Sent to Carrier' && un.kept === 0, un.kept)
await no('d7 once', call(U.admin, 'door_run_undo', run.id), /already undone/)
r = await send({ type: 'contracting', run: 'after-undo', rows: [C('Selena Le', { 'Mutual of Omaha': 'Partial' }), ...five('Completed').slice(1)] })
ok('d8 after an undo they wait again', /waiting|held/.test(r.body.result), r)
await call(U.admin, 'door_run_answer', (await state()).runs[0].id, true); run = (await state()).runs.find(x => x.undo)
await sql(`update team_people set program = 'Other', carriers = '[]' where id = $1`, [P.sel])
ok('d9 changed since: left alone, and said so', (await call(U.admin, 'door_run_undo', run.id)).kept === 1 && (await who(P.sel)).carriers.length === 0)

// e. onboarding: license number and email tie a name to a person
r = await send({ type: 'onboarding', run: 'onb-1', rows: [{ 'Agent Name': 'Patrick Quinn (NPN 20019999)', Email: 'pq@example.invalid', Status: 'Awaiting Appointments', 'Days in Status': '4', Notes: 'secret note', 'Last Updated': '12/24/2026' }, { 'Agent Name': 'Annie Leeson', Email: 'ANN@example.invalid', Status: 'Approved', 'Days in Status': 1 }, { 'Agent Name': 'Selena Le 20010001', Status: 'Onboarding Complete' }] })
s = await state(); ok('e1 by email and license number', s.runs[0].items.map(i => i.name).sort().join() === 'Ann Lee,Selena Le' , s.runs[0])
ok('e2 notes are never kept', !/secret note/.test(JSON.stringify(await sql('select * from door_runs')) + JSON.stringify(await sql('select * from door_asks'))))
await call(U.admin, 'door_run_answer', s.runs[0].id, true)
ok('e3 where Eterna has them', (await who(P.ann)).eterna.status === 'Approved' && (await who(P.ann)).eterna.at === '2026-12-23', (await who(P.ann)).eterna)
ok('e4 a leader sees it, and their step didn’t move', (t = await call(U.nate, 'team_tracker')).people.find(p => p.id === P.ann).eterna.status === 'Approved' && (await who(P.ann)).step === 'contracting')

// f. calls: month to date becomes days; the 1st; an agent sees only their own
const A = (d, calls, subs, x = {}) => { day = d; return send({ type: 'calls', run: `calls-${d}${x.run || ''}`, rows: [{ '#': 1, Agent: 'Selena Le', Comp: '110', Grade: 'B', 'Inbound calls': calls, Subs: subs, Closing: `${x.close ?? 5}%`, 'AP/Call': '$41.50', 'Hrs/wk': '22.5', '3-Mo Persist.': '81%', Tags: 'x' }] }) }
await A('2026-12-24', 80, 4); await call(U.admin, 'door_run_answer', (await state()).runs[0].id, true)
const cd = async d => (await sql('select * from team_call_days where person_id = $1 and day = $2', [P.sel, d]))[0]
ok('f1 the first day has no change to show', (await cd('2026-12-24')).calls === null)
await A('2026-12-26', 90, 4); await call(U.admin, 'door_run_answer', (await state()).runs[0].id, true)
ok('f2 two days’ change', (await cd('2026-12-26')).calls === 10 && (await cd('2026-12-26')).span === 2)
await A('2026-12-31', 96, 5); await call(U.admin, 'door_run_answer', (await state()).runs[0].id, true)
r = await A('2027-01-01', 4, 0); ok('f3 by itself now', r.body.result === 'saved', r)
ok('f4 month reset on the 1st', (await cd('2027-01-01')).calls === 4 && (await cd('2027-01-01')).reset === true)
await A('2027-01-02', 9, 1); ok('f5', (await cd('2027-01-02')).calls === 5 && (await cd('2027-01-02')).reset === false)
await A('2027-01-02', 11, 1, { run: 'b' }); ok('f6 a second run the same day replaces that day', (await cd('2027-01-02')).calls === 7)
await call(U.admin, 'door_run_undo', (await state()).runs.find(x => x.kind === 'calls' && x.undo).id); ok('f7 undo gives the earlier one back', (await cd('2027-01-02')).calls === 5, await cd('2027-01-02'))
ok('f8 stats for the close rate', (sel = await who(P.sel)).stats.close === 5 && sel.stats.calls === 9 && sel.stats.m3 === 81, sel.stats)
ok('f9 no pay kept', !/110|Comp/.test(JSON.stringify((await sql(`select items from door_runs where kind = 'calls'`)))))
await no('f10 only the server reads anyone’s', call(U.sel, 'door_calls_json', P.mike), /permission denied/)
ok('f11 nobody else gets theirs', (await call(U.nate, 'my_eterna_calls')) === null && (await call(U.other, 'my_eterna_calls')) === null)
const news = await sql(`select profile_id, title, detail from notifications where type = 'eterna_calls'`)
ok('f12 leaders hear at most once a week, agents never', news.length >= 1 && news.every(x => x.profile_id === U.nate) && new Set(news.map(x => x.title + x.detail)).size === news.length, news); console.log('    bell:', news.map(x => x.title))

// g. it stops, or goes quiet
const bells = async () => (await sql(`select count(*)::int c from notifications where type in ('eterna_door', 'eterna_stop') and profile_id = $1 and (title like '%stopped%' or title like '%bot in again%' or title like '%over a day%')`, [U.admin]))[0].c
await send({ type: 'stopped', why: 'signed_out' }); await send({ type: 'stopped', why: 'signed_out' })
ok('g1 one alert', (await bells()) === 1 && (await state()).stopped.includes('signed the bot out')); day = '2027-01-03'
await sql(`update door_teams set last = '{}'`); await A('2027-01-03', 12, 1, { run: 'c' })
if ((await state()).runs[0].status !== 'saved') await call(U.admin, 'door_run_answer', (await state()).runs[0].id, true)
ok('g2 working again clears it', (await state()).stopped === null)
await sql(`update door_teams set last = jsonb_build_object('calls', now() - interval '27 hours')`); await sql('select door_watch()'); await sql('select door_watch()')
ok('g3 quiet for 26 hours: one alert', (await bells()) === 2)
await sql(`update agent_teams set is_test = true where id = $1`, [T]); await sql(`update door_teams set alerted_at = null`); await sql('select door_watch()'); ok('g4 the test team never rings an admin', (await bells()) === 2)

// h. refresh and ideas
const re = (jwt = 'admin-jwt') => send({ action: 'refresh', team: T }, `Bearer ${jwt}`)
ok('h1 no webhook yet', (await re()).status === 400)
await no('h2 only Grok’s addresses', call(U.admin, 'door_hook_set', T, 'https://evil.example/x', 'abcdefghij'), /isn’t a Grok/); await no('h2b', call(U.admin, 'door_hook_set', T, 'https://x.ai.evil.example/x', 'abcdefghij'), /isn’t a Grok/)
await call(U.admin, 'door_hook_set', T, 'https://api2.cursor.sh/automations/webhook/abc', 'Bearer sender-key-1234')
ok('h3 never sent to a browser', !/sender-key|webhook/.test(JSON.stringify(await call(U.admin, 'door_admin'))))
ok('h4 three a day', (await re()).status === 200 && (await re()).status === 200 && (await re()).status === 200 && (await re()).status === 400 && woke === 3)
ok('h5 not for others', (await re('someone')).status === 403)
r = await send({ type: 'ideas', rows: [{ title: 'Show the exam date on the list', saw: 'You have to open each person', where: 'Agents page', why: 'Slow for leaders', fix: 'Add a column' }] })
const seen = await call(U.admin, 'raven_ideas', false)
ok('h6 on Raven’s list, marked', r.status === 200 && seen.ideas.length === 1 && seen.ideas[0].from === 'from Grok' && seen.ideas[0].seen.where === 'Agents page', seen.ideas)
ok('h7 the same one once', /^0 added/.test((await send({ type: 'ideas', rows: [{ title: 'Show the exam date on the list', saw: 'again again' }] })).body.result))
ok('h8 no phone numbers', (await send({ type: 'ideas', rows: [{ title: 'Call them', saw: 'Call (512) 555-0102 now' }] })).status === 422)

// i. a new key ends the old one; guessing is limited; one team's key never reaches another's people
const old = KEY; KEY = (await call(U.admin, 'door_key_new', T)).key
ok('i1', (await send({ type: 'ideas', rows: [] }, `Bearer ${old}`)).status === 401 && (await send({ type: 'ideas', rows: [] })).status === 400)
let last; for (let i = 0; i < 25; i++) last = await send({}, fake); ok('i2 guesses run out', last.status === 429)
const k2 = (await call(U.admin, 'door_key_new', T2)).key; await call(U.admin, 'door_set', T2, true); await send({ type: 'contracting', run: 'other-team', rows: [C('Selena Le', { Ethos: 'Rejected' })] }, `Bearer ${k2}`)
ok('i3', (await sql(`select count(*)::int c from door_runs where team_id = $1 and items::text like '%' || $2 || '%'`, [T2, P.sel]))[0].c === 0)
// j. two records of one person joined: their call days come along
const dup = await add('Selena Lee'); await sql(`insert into team_call_days (person_id, day, calls) values ($1, '2026-12-01', 3)`, [dup]); await sql('select team_people_merge($1, $2)', [P.sel, dup]); ok('j1', (await cd('2026-12-01'))?.calls === 3)
void tries
console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
