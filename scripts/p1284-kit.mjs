// P1284 — a throwaway Ohvara in memory for the Pay tests: the real migrations, the real door code, made-up people and a made-up grid.
// Nothing touches live and nothing is sent. Used by p1284-pay.mjs and p1284-who.mjs; every run gets its own.
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
import { handle } from '../supabase/functions/eterna-door/core.js'

let n = 0, bad = 0
export const score = () => { console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0) }
export const ok = (what, pass, more) => { n++; if (!pass) { bad++; console.log('BAD ', what, more === undefined ? '' : JSON.stringify(more)?.slice(0, 1100)) } }
export const db = await PGlite.create({ extensions: EXTENSIONS })
const available = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
await db.exec(SUPABASE_STANDIN)
const rep = await replay(db, available)
const mine = rep.failures.filter(f => /p1284|p1243/.test(f.file)); ok('the migration applies', !mine.length, mine.map(f => f.message || f.error?.message))
await db.exec('set search_path = public, extensions')
export const sql = async (q, a) => (await db.query(q, a)).rows
export const id = k => `e1284000-0000-4000-8000-0000000000${String(k).padStart(2, '0')}`
export const U = { bo: id(1), hal: id(2), nate: id(3), lia: id(4), ana: id(5), ben: id(6), cy: id(7), dot: id(8), off: id(9), eve: id(10), sam: id(11), sam2: id(12) }
export const NAME = { bo: 'Bo Owner', hal: 'Hal Helper', nate: 'Nate Lead', lia: 'Lia Lead', ana: 'Ana Agent', ben: 'Ben Mate', cy: 'Cy Hand', dot: 'Dot Twin', off: 'Otto Off', eve: 'Eve New', sam: 'Sam Same', sam2: 'Sam Same' }
export const mail = k => `p1284_${k}@example.invalid`
export const NPN = { bo: '30000001', lia: '30000004', ana: '20000005', ben: '20000006', cy: '20000007', dot: '20000008' }
export const T = 'b1284000-0000-4000-8000-000000000001', T2 = 'b1284000-0000-4000-8000-000000000002'
for (const [k, u] of Object.entries(U)) await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, email_confirmed_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '{"provider":"email","role":"agent"}', $3, now(), now(), now())`, [u, mail(k), JSON.stringify({ full_name: NAME[k] })])
await sql(`update profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id::text like 'e1284000%'`); await sql(`update profiles set role = 'admin' where id = any ($1)`, [[U.bo, U.hal]])
await sql(`alter table profiles disable trigger user`); await sql(`update profiles set is_owner = false where is_owner`); await sql(`update profiles set is_owner = true, also_writes_business = true where id = $1`, [U.bo]); for (const [k, v] of Object.entries(NPN)) await sql('update profiles set npn = $2 where id = $1', [U[k], v]); await sql(`alter table profiles enable trigger user`)
await sql(`insert into agent_team_settings (id) values (true) on conflict do nothing`)
await sql(`insert into agent_teams (id, name, leader_id, kind, status, active, created_at) values ($1, 'Saint Imperial', $2, 'house', 'active', true, now() - interval '1 year'), ($3, 'Second', $4, 'house', 'active', true, now())`, [T, U.nate, T2, U.off])
for (const [k, r] of [['nate', 'leader'], ['lia', 'leader'], ['ana', 'member'], ['ben', 'member'], ['cy', 'member'], ['dot', 'member'], ['eve', 'member'], ['sam', 'member'], ['sam2', 'member']]) await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, $3, 'admin') on conflict do nothing`, [T, U[k], r])
await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'leader', 'admin')`, [T2, U.off]); await sql(`delete from team_people where team_id = $1`, [T])
export const add = async (k, x = {}) => (await sql(`insert into team_people (team_id, name, step, npn, agent_id, out, eterna_as) values ($1, $2, 'selling', $3, $4, $5, array[lower($2)]) returning id`, [T, x.name || NAME[k], NPN[k] || null, U[k] || null, x.out || null]))[0].id
export const P = { nate: await add('nate', { out: 'left' }), ana: await add('ana'), ben: await add('ben'), cy: await add('cy'), dot: await add('dot'), eve: await add('eve'), gus: await add('gus', { name: 'Gus Noaccount' }) }
await sql(`insert into save_teams (team_id, is_on) values ($1, true) on conflict (team_id) do update set is_on = true`, [T])
// Every switch Saint Imperial has on (Athena, the bell about steps, portals, "How's it going?", deals, news, ideas, handbook, retention, Pay with real payments), so a test reads what live would do
export const likeLive = async t => { for (const [table, set] of Object.entries({ team_ai: { is_on: true, cfg: '{"tracker_notes": true}' }, team_tracker_settings: { paths_on: true, own_updates: true }, athena_teams: { is_on: true }, deal_teams: { form_on: true, form_at: new Date() }, team_news_settings: { is_on: true }, idea_teams: { is_on: true },
  handbook_teams: { is_on: true, agency: 'Eterna' }, retention_teams: { is_on: true }, save_teams: { is_on: true }, pay_teams: { is_on: true, real_on: true } })) {
  const k = Object.keys(set); await sql(`insert into ${table} (team_id, ${k.join(', ')}) values ($1, ${k.map((_, i) => `$${i + 2}`).join(', ')}) on conflict (team_id) do update set ${k.map(x => `${x} = excluded.${x}`).join(', ')}`, [t, ...Object.values(set)]) } }
export const as = (u, q, a, role = 'authenticated') => db.transaction(async t => { await t.query(`select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)`, [u ? role : u === null ? 'anon' : 'service_role', JSON.stringify(u ? { sub: u, role } : { role: u === null ? 'anon' : 'service_role' })]); return (await t.query(q, a)).rows })
export const call = async (u, fn, ...a) => (await as(u, `select ${fn}(${a.map((_, i) => `$${i + 1}`).join(', ')}) as r`, a.map(x => (x && typeof x === 'object' ? JSON.stringify(x) : x))))[0].r
export const no = async (what, p, re) => { try { await p; ok(what, false, 'was allowed') } catch (e) { ok(what, !re || re.test(e.message), e.message) } }
export const today = (await sql('select door_today()::text d'))[0].d, day = k => new Date(Date.parse(`${today}T12:00:00Z`) + k * 86400000).toISOString().slice(0, 10), us = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}/${d.slice(0, 4)}`, mo = d => `${d.slice(0, 7)}-01`

// the made-up grid: every level, so a level picks the rate
await sql(`insert into pay_carriers (name, also, need, self) values ('Acorn Life', '{ACN}', 3, false), ('Birch Mutual', '{}', 3, false), ('Cedar', '{}', 3, false), ('Elm Direct', '{}', 3, true), ('Fir Life', '{}', 3, false), ('Overrides', '{}', 2, false)`)
export const GRID = [['Acorn Life', 'Shelter Level', 'FEWL', 1], ['Acorn Life', 'Shelter Graded', 'FEWL', 0.8], ['Acorn Life', 'Term 20', 'TL', 0.9], ['Birch Mutual', 'Whole Oak', 'WL', 1], ['Cedar', 'Cedar IUL Plus', 'IUL', 0.95], ['Elm Direct', 'Direct Term', 'TL', 1.1]]
for (const [c, p, ty, f] of GRID) await sql(`insert into pay_rates (carrier, product, type, level, pct, from_day, source) select $1, $2, $3, l, round(l * $4::numeric, 2), '2020-01-01', 'made up' from generate_series(50, 145, 5) l`, [c, p, ty, f])
await sql(`insert into pay_rules (carrier, product, kind, val, from_day, source) values ('*', null, 'advance', 50, '2020-01-01', 'made up'), ('*', null, 'reserve', 10, '2020-01-01', 'made up'), ('*', null, 'limit', 1000, '2020-01-01', 'made up'), ('*', null, 'lag', 2, '2020-01-01', 'made up'), ('*', null, 'bank', 1, '2020-01-01', 'made up'), ('*', 'SparkX', 'override', 8, '2020-01-01', 'made up')`)
export const proof = (car, prod, ap, gross) => sql(`insert into pay_proof (who, day, carrier, product, kind, entry, level, ap, gross, counts) values ('Me', '2025-05-05', $1, $2, 'own', 'advance', 100, $3, $4, true)`, [car, prod, ap, gross])
for (const [ap, g] of [[1000, 500], [800, 400], [1200, 600]]) await proof('Acorn Life', 'Shelter Level', ap, g)
for (const [ap, g] of [[1000, 330], [800, 270], [1200, 390]]) await proof('Birch Mutual', 'Whole Oak', ap, g)
export const fit = async () => Object.fromEntries((await sql('select * from pay_fit')).map(f => [f.carrier, f]))

// the door, the way the bot uses it
export const deps = { rpc: async (fn, args) => { const k = Object.keys(args); return (await as(undefined, `select ${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as r`, k.map(x => (args[x] && typeof args[x] === 'object' ? JSON.stringify(args[x]) : args[x]))))[0].r }, over: async () => false, admin: async () => false, wake: async () => false }
let KEY, runs = 0
export const post = b => handle(deps, { auth: `Bearer ${KEY}`, raw: JSON.stringify(b), ip: '1.1.1.1' })
export const send = (type, rows, x) => post({ type, run: `run-${++runs}`, total: rows.length, rows, ...x })
export const lastRun = async () => (await sql('select * from door_runs where team_id = $1 order by at desc, id limit 1', [T]))[0]
export const okRun = async (save = true) => { const x = (await sql(`select id from door_runs where team_id = $1 and status in ('waiting', 'odd') order by at desc limit 1`, [T]))[0]; return x ? call(U.hal, 'door_run_answer', x.id, save) : null }
export const C = (k, tier, x = {}) => ({ 'Agent Name': NAME[k] || k, 'Agent NPN': NPN[k] || '', 'Program Type': 'Limitless', 'Commission Tier': tier, Americo: 'Completed', ...x })
// the onboarding page: the one place where Eterna shows an email
export const O = (k, x = {}) => ({ 'Agent Name': NAME[k] || k, NPN: NPN[k] || '', Email: mail(k), Status: 'Awaiting Appointments', 'Days in Status': 4, 'Last Updated': us(today), ...x })
export const tie = async k => (await sql(`select * from pay_ties where agent_id = $1 order by status = 'yes' desc, at limit 1`, [U[k]]))[0], who = async (u = U.hal) => (await call(u, 'pay_admin')).teams.find(t => t.team === T).who
export const rung = async () => sql(`select title, detail, link from notifications where profile_id = $1 and title ~ 'match with Eterna|same person'`, [U.hal])
await call(U.hal, 'door_set', T, true); KEY = (await call(U.hal, 'door_key_new', T)).key
// everything a leader, an admin or Discord could read: every table but Pay's own. Ids and times are left out: those hold any number
export const outside = async re => { const hits = []; for (const { t } of await sql(`select relname t from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and relname !~ '^pay_' and relname not in ('carriers', 'commission_schedule', 'notification_types', 'carrier_playbook')`)) if ((await sql(`select count(*)::int c from ${JSON.stringify(t)} x where regexp_replace(x::text, '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|[0-9]{4}-[0-9]{2}-[0-9]{2}[ T][0-9:.+-]+', '', 'g') ~ $1`, [re]))[0].c) hits.push(t); return hits }
export const items = async (u, m = null) => (await call(u, 'my_pay', m)), ap = (d, v) => d.items.find(x => x.ap === v)
// one line of Eterna’s Policies page, and one of somebody’s Transactions page
export const R = (num, k, car, prod, a, x = {}) => ({ STATUS: 'UW IN PROCESS', 'POLICY #': num, 'CLIENT NAME': 'Maria Gomez', AGENT: NAME[k] || k, CARRIER: car, ...(prod ? { PRODUCT: prod } : {}), ST: 'TX', AP: `$${a}`, REPORTED: us(day(-3)), 'Draft Date': us(day(-1)), ...x })
export const L = (k, num, car, prod, a, gross, x = {}) => ({ 'Processed At': `${us(x.day || day(-6))} 4:10 PM`, 'Entry Type': x.entry || 'Advance', 'Submission Date': us(day(-20)), 'Policy #': num, 'Writing Agent': NAME[k] || k, Carrier: car, Product: prod, 'Payment Type': 'Advance', 'Commission Type': x.kind || 'Own', 'Annual Premium': `$${a}`, 'Split %': '100%', 'Product %': x.rate || '135%', 'Gross Amount': `$${gross}`, 'Commission Change': x.paid || `$${(gross * 0.9).toFixed(2)}`, 'Reserve Change': x.held || `$${(gross * 0.1).toFixed(2)}` })
