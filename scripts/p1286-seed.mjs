// P1286 — a made-up team for trying Team on the Pay page on the TEST COPY: two leaders, five agents with an account, a few people Eterna shows without one, 60 more
// agents with 300 policies, and a made-up comp grid. Levels, products and payments come in through the real door (eterna-door), like the bot sends them.
//   node scripts/p1286-seed.mjs            makes it        node scripts/p1286-seed.mjs clean      takes it away again
// Every name, client, rate, level and amount is made up. The team is the oldest one on the copy while this runs, so it's "our team" there.
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { change, keys, onlyOnCopy } from './copy/db.mjs'
import { signIn } from './copy/load.mjs'

export const k = await keys(); onlyOnCopy('This made-up team', k.url, k.service)
export const id = x => `e1286099-0000-4000-8000-0000000000${x}`, T = id('99'), T2 = id('98')
export const U = { boss: id('01'), nora: id('02'), wil: id('03'), ana: id('04'), ben: id('05'), cy: id('06'), dee: id('07'), help: id('08'), off: id('09'), out: id('10'), gus: id('11') }
export const NAME = { boss: 'Bo Owner', nora: 'Nora Lead', wil: 'Wilmer Colead', ana: 'Ana Agent', ben: 'Ben Mate', cy: 'Cy Nolevel', dee: 'Dee Nodeals', help: 'Hal Helper', off: 'Otto Offlead', out: 'Ossie Other', gus: 'Gus Noaccount' }
export const NPN = { boss: '40000001', nora: '40000002', wil: '40000003', ana: '40000004', ben: '40000005', cy: '40000006', dee: '40000007', gus: '40000011', zed: '40000012', ola: '40000013', lou: '40000014', gia: '40000015' }
export const mail = w => `p1286-99-${w}@example.com`, FIRST = Object.keys(U).filter(w => w !== 'gus')   // Gus signs up later
const CARS = `('Acorn Life', 'Birch Mutual', 'Cedar', 'Elm Direct')`
export const CLEAN = `alter table profiles disable trigger user; update profiles set is_owner = false where id = '${U.boss}'; alter table profiles enable trigger user;
  delete from agent_teams where id in ('${T}', '${T2}'); delete from auth.users where email like 'p1286-99-%'; delete from pay_proof where day = '2025-06-06'; delete from pay_rates where source = 'p1286'; delete from pay_rules where source = 'p1286'; delete from pay_carriers where name in ${CARS}; select 1 as done`

export const [{ today }] = await change('select door_today()::text today')
export const day = x => new Date(Date.parse(`${today}T12:00:00Z`) + x * 86400000).toISOString().slice(0, 10), us = d => `${+d.slice(5, 7)}/${+d.slice(8, 10)}/${d.slice(0, 4)}`, mo = d => `${d.slice(0, 7)}-01`
export const MONTHS = [...new Set([-35, 0, 20].map(x => mo(day(x))))]

// what the bot reads
export const C = (name, npn, tier, x = {}) => ({ 'Agent Name': name, 'Agent NPN': npn, 'Program Type': 'Limitless', 'Commission Tier': tier, Americo: 'Completed', ...x })
export const O = (w, email = mail(w)) => ({ 'Agent Name': NAME[w], NPN: NPN[w], Email: email, Status: 'Awaiting Appointments', 'Days in Status': 4, 'Last Updated': us(today) })
export const R = (num, who, car, prod, ap, x = {}) => ({ STATUS: 'UW IN PROCESS', 'POLICY #': num, 'CLIENT NAME': `Clientina ${num.replace(/\W/g, '')}`, AGENT: NAME[who] || who, CARRIER: car, ...(prod ? { PRODUCT: prod } : {}), ST: 'TX', AP: `$${ap}`, REPORTED: us(day(x.sold ?? -3)), 'Draft Date': us(day(x.draft ?? -1)), ...(x.st ? { STATUS: x.st } : {}) })
export const L = (who, num, car, prod, ap, gross, x = {}) => ({ 'Processed At': `${us(x.day || day(-6))} 4:10 PM`, 'Entry Type': x.entry || 'Advance', 'Submission Date': us(day(-20)), 'Policy #': num, 'Writing Agent': NAME[who] || who, Carrier: car, Product: prod, 'Payment Type': 'Advance', 'Commission Type': x.kind || 'Own', 'Annual Premium': `$${ap}`, 'Split %': '100%', 'Product %': x.rate || '100%', 'Gross Amount': `$${gross}`, 'Commission Change': x.paid || `$${(gross * 0.9).toFixed(2)}`, 'Reserve Change': x.held || `$${(gross * 0.1).toFixed(2)}` })

// 60 more, five policies each
const F = 'Abel Bea Dov Eli Fay Gale Hollis Ira Juno Kip Lou Mabel Nell Opal Pip Quill Rae Sol Tess Uma Vera Wes Yves Zane Alma Bram Cleo'.split(' '), S = 'Ashdown Birchby Cloverly Dunmore Elmcote Fernhill Goldwick Hazelby Ivydale Jadeford Kestrel Larkspur Mossley Nettleby Oakhurst Pinewell Quartzby Rosewick Sandelby Thistleton Umberly Violetby Willowby Yarrowby Amberton Brookmere Cedarby'.split(' ')
export const SIXTY = Array.from({ length: 60 }, (_, i) => ({ name: `${F[i % 27]} ${S[(i * 4 + Math.floor(i / 27) * 9) % 27]}`, npn: String(41000001 + i), level: 60 + (i % 13) * 5 }))
if (new Set(SIXTY.map(p => p.name)).size !== 60) throw new Error('Two of the sixty have one name')
const PROD = [['Acorn Life', 'Shelter Level'], ['Acorn Life', 'Term 20'], ['Birch Mutual', 'Whole Oak'], ['Cedar', 'Cedar IUL Plus'], ['Elm Direct', 'Direct Term']]
export const contracting = ({ gia = true, gus = '70' } = {}) => [C(NAME.boss, NPN.boss, '125', { 'Program Type': 'Spark', You: 'yes' }), C(NAME.nora, NPN.nora, '130'), C(NAME.wil, NPN.wil, '120'), C(NAME.ana, NPN.ana, '110'), C(NAME.ben, NPN.ben, '80'), C(NAME.cy, NPN.cy, ''), C(NAME.dee, NPN.dee, '75'), C(NAME.gus, NPN.gus, gus), C('Zed Longago', NPN.zed, '95'), C('Ola Quiet', NPN.ola, '85'), C('Lou Takenoff', NPN.lou, '90'), ...(gia ? [C('Gia Gonenow', NPN.gia, '65')] : []), ...SIXTY.map(p => C(p.name, p.npn, String(p.level)))]
export const policies = () => [
  R('AN-1', 'ana', 'Acorn Life', 'Shelter Level', 1200), R('AN-2', 'ana', 'Acorn Life', 'Shelter Level', 9000, { sold: -2, draft: 1 }), R('AN-3', 'ana', 'Birch Mutual', 'Whole Oak', 900, { sold: -5, draft: 3 }), R('AN-4', 'ana', 'Cedar', 'Cedar IUL Plus', 700, { sold: -4, draft: 0 }), R('AN-5', 'ana', 'Elm Direct', 'Direct Term', 800, { sold: -6, draft: -2 }),
  R('AN-6', 'ana', 'Acorn Life', 'Something New', 640, { sold: -3, draft: 2 }), R('AN-7', 'ana', 'Acorn Life', 'Shelter Level', 1000, { st: 'DECLINED' }), R('AN-8', 'ana', 'Acorn Life', 'Term 20', 1500, { sold: -38, draft: -34 }), R('AN-9', 'ana', 'Birch Mutual', 'Whole Oak', 1100, { sold: -1, draft: 20 }), R('AN-P', 'ana', 'Acorn Life', 'Shelter Level', 1040, { sold: -20, draft: -12 }),
  R('BE-1', 'ben', 'Acorn Life', 'Term 20', 850), R('BE-2', 'ben', 'Birch Mutual', 'Whole Oak', 950, { sold: -8, draft: -4 }), R('BE-3', 'ben', 'Acorn Life', 'Shelter Level', 1300, { sold: -30, draft: 4 }), R('CY-1', 'cy', 'Acorn Life', 'Shelter Level', 1010), R('CY-2', 'cy', 'Birch Mutual', 'Whole Oak', 620, { sold: -9, draft: 2 }),
  R('GU-1', 'gus', 'Acorn Life', 'Shelter Level', 1000), R('GU-2', 'gus', 'Birch Mutual', 'Whole Oak', 600, { sold: -7, draft: 5 }), R('GU-P', 'gus', 'Acorn Life', 'Term 20', 1060, { sold: -22, draft: -13 }), R('ZE-1', 'Zed Longago', 'Acorn Life', 'Shelter Level', 500, { sold: -120, draft: -118 }), R('LO-1', 'Lou Takenoff', 'Acorn Life', 'Term 20', 730), R('GI-1', 'Gia Gonenow', 'Acorn Life', 'Term 20', 740),
  R('NO-1', 'nora', 'Acorn Life', 'Term 20', 7770), R('WI-1', 'wil', 'Acorn Life', 'Term 20', 8880), R('OW-1', 'boss', 'Acorn Life', 'Term 20', 9990),
  ...SIXTY.flatMap((p, i) => PROD.map(([car, prod], j) => R(`SP-${i}-${j}`, p.name, car, prod, 500 + i * 7 + j * 40, { sold: -((i * 3 + j * 11) % 55), draft: 4 - ((i * 3 + j * 11) % 55) })))]
export const slips = { ana: [L('ana', 'AN-P', 'Acorn Life', 'Shelter Level', 1040, 858, { rate: '110%' }), L('ana', 'OLD-8', 'Acorn Life', 'Term 20', 900, 400, { entry: 'Chargeback', paid: '-$60.00', held: '$0.00', day: day(-7) }), L('ana', '', '', '', 0, 44.44, { kind: 'Debt transfer', entry: 'Adjustment' })],
  gus: [L('gus', 'GU-P', 'Acorn Life', 'Term 20', 1060, 500.85, { rate: '63%' }), L('gus', '', '', '', 0, 55.55, { kind: 'Debt transfer', entry: 'Adjustment' })], nora: [L('nora', 'NO-8', 'Acorn Life', 'Term 20', 1777, 1559.32)], wil: [L('wil', 'WI-8', 'Acorn Life', 'Term 20', 1888, 1529.28)] }

const row = (w, x = {}) => `('${T}', ${x.none ? 'null' : `'${U[w]}'`}, '${x.name || NAME[w]}', 'selling', '${NPN[w]}', ${x.left ? `'left', now() - interval '20 days'` : 'null, null'})`
const MAKE = `${FIRST.map(w => `select copy.person('${U[w]}', '${mail(w)}', '${NAME[w]}', '${['boss', 'help'].includes(w) ? 'admin' : 'agent'}')`).join('; ')};
  alter table profiles disable trigger user; update profiles set is_owner = true, also_writes_business = true where id = '${U.boss}'; ${Object.entries(NPN).filter(([w]) => U[w] && w !== 'gus').map(([w, v]) => `update profiles set npn = '${v}', npn_status = 'verified' where id = '${U[w]}'`).join('; ')}; alter table profiles enable trigger user;
  insert into agent_teams (id, name, leader_id, kind, status, active, created_at) values ('${T}', 'Saint Imperial', '${U.nora}', 'house', 'active', true, '2020-01-01'), ('${T2}', 'Other Team', '${U.off}', 'house', 'active', true, now());
  insert into agent_team_members (team_id, agent_id, role, how) values ('${T}', '${U.nora}', 'leader', 'admin'), ('${T}', '${U.wil}', 'leader', 'admin'), ${['ana', 'ben', 'cy', 'dee'].map(w => `('${T}', '${U[w]}', 'member', 'admin')`).join(', ')}, ('${T2}', '${U.off}', 'leader', 'admin'), ('${T2}', '${U.out}', 'member', 'admin') on conflict do nothing;
  delete from team_people where team_id = '${T}'; insert into team_people (team_id, agent_id, name, step, npn, out, out_at) values ${['nora', 'wil', 'ana', 'ben', 'cy', 'dee'].map(w => row(w)).join(', ')}, ${row('lou', { none: true, name: 'Lou Takenoff', left: true })};
  insert into door_teams (team_id, is_on, oks) values ('${T}', true, '{"contracting":3,"onboarding":3,"calls":3,"policies":3}') on conflict (team_id) do update set is_on = true, oks = excluded.oks; insert into save_teams (team_id, is_on) values ('${T}', true) on conflict (team_id) do update set is_on = true;
  insert into deal_teams (team_id, form_on, form_at) values ('${T}', true, now()) on conflict (team_id) do update set form_on = true, form_at = coalesce(deal_teams.form_at, now()); insert into athena_teams (team_id, is_on) values ('${T}', true) on conflict (team_id) do update set is_on = true;
  insert into pay_carriers (name, also, need, self) values ('Acorn Life', '{ACN}', 3, false), ('Birch Mutual', '{}', 3, false), ('Cedar', '{}', 3, false), ('Elm Direct', '{}', 3, true);
  ${PROD.map(([c, p], i) => `insert into pay_rates (carrier, product, level, pct, from_day, source) select '${c}', '${p}', l, round(l * ${[1, 0.9, 0.95, 0.95, 1.1][i]}, 2), '2020-01-01', 'p1286' from generate_series(50, 145, 5) l`).join('; ')};
  insert into pay_rules (carrier, product, kind, val, from_day, source) values ${[['advance', 75], ['reserve', 10], ['limit', 2000], ['lag', 2], ['bank', 1]].map(([a, v]) => `('*', null, '${a}', ${v}, '2020-01-01', 'p1286')`).join(', ')};
  insert into pay_proof (who, day, carrier, product, kind, entry, level, ap, gross) values ${[['Acorn Life', 'Shelter Level', 1000, 750], ['Acorn Life', 'Shelter Level', 800, 600], ['Acorn Life', 'Shelter Level', 1200, 900], ['Cedar', 'Cedar IUL Plus', 1000, 350], ['Cedar', 'Cedar IUL Plus', 800, 280], ['Cedar', 'Cedar IUL Plus', 1200, 420]].map(([c, p, a, g]) => `('Me', '2025-06-06', '${c}', '${p}', 'own', 'advance', 100, ${a}, ${g})`).join(', ')};
  insert into athena_people (agent_id, is_on, team_id) values ${['nora', 'wil', 'ana'].map(w => `('${U[w]}', true, '${T}')`).join(', ')} on conflict (agent_id) do update set is_on = true; select 1 as done`

// signed in once per 45 minutes, kept outside the repo: the copy lets through about 30 sign-ins in 5 minutes
const KEPT = join(tmpdir(), 'p1286-copy-signed-in.json'), kept = existsSync(KEPT) ? JSON.parse(readFileSync(KEPT, 'utf8')) : {}
export const SESS = {}
export const sign = async (who, fresh = false) => { for (const w of who) { if (!fresh && kept[w]?.expires_at > Date.now() / 1000 + 900) { SESS[w] = kept[w]; continue } SESS[w] = kept[w] = await signIn(w === 'look' ? 'looks@ohvara.internal' : w === 'va' ? 'va@ohvara.internal' : mail(w)); writeFileSync(KEPT, JSON.stringify(kept)) } }
export const rpc = async (w, fn, a = {}, more = 3) => { const r = await fetch(`${k.url}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { apikey: k.anon, ...(w ? { Authorization: `Bearer ${SESS[w].access_token}` } : {}), 'Content-Type': 'application/json' }, body: JSON.stringify(a) }), x = await r.json().catch(() => null); if (x?.code === '57014' && more) { await new Promise(z => setTimeout(z, 3000)); return rpc(w, fn, a, more - 1) } if (!r.ok) throw Object.assign(new Error(x?.message || `${r.status}`), { code: x?.code, hint: x?.hint }); return x }
let runs = 0
export const door = key => ({ get: async () => { const r = await fetch(`${k.url}/functions/v1/eterna-door`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'payments' }) }); return (await r.json()).read || [] },
  send: async (type, rows, x) => { const r = await fetch(`${k.url}/functions/v1/eterna-door`, { method: 'POST', headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ type, run: `lead-${Date.now().toString(36)}-${++runs}`, total: rows.length, rows, ...x }) }); return { status: r.status, body: await r.json().catch(() => null) } } })

// the team that's still there from last time (KEEP=1), with a new key for the door
export async function again() { await sign(['help', 'boss', 'nora', 'ana', 'ben']); return door((await rpc('help', 'door_key_new', { p_team: T })).key) }
export async function make(ok = () => {}) {
  await change(CLEAN); await change(MAKE); await sign(['help', 'boss', 'nora', 'ana', 'ben'], true)
  await rpc('boss', 'pay_set', { p_team: T, p_on: true }); await rpc('boss', 'pay_set', { p_team: T2, p_on: true }); await rpc('boss', 'pay_real_set', { p_team: T, p_on: true })
  const D = door((await rpc('help', 'door_key_new', { p_team: T })).key), took = async (what, r) => ok(`${what} comes in`, r.status === 200 && r.body?.ok !== false && !/waiting|held/.test(r.body?.result), r)
  await took('Contracting', await D.send('contracting', contracting())); await took('Onboarding', await D.send('onboarding', [...['nora', 'wil', 'ana', 'cy', 'dee', 'gus'].map(w => O(w)), O('ben', 'another.ben@example.com')])); await took('Policies', await D.send('policies', policies())); await took('Contracting, a day later, without Gia', await D.send('contracting', contracting({ gia: false })))
  await rpc('ben', 'my_pay_set', { p: { level: 95, program: 'Spark' } })
  return D
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv[2] === 'clean') { await change(CLEAN); console.log('Taken away again.') }
  else { let bad = 0; await make((w, p, m) => { if (!p) { bad++; console.log('BAD ', w, JSON.stringify(m)?.slice(0, 700)) } }); console.log((await change(`select (select count(*) from team_people where team_id = '${T}')::int people, (select count(*) from save_policies where team_id = '${T}')::int policies, (select count(*) from pay_persons x join team_people q on q.id = x.person_id where q.team_id = '${T}')::int levels, (select agent_team_ours() = '${T}') ours`))[0], bad ? `${bad} bad` : 'all in') }
}
