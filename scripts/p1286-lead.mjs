// P1286 — a Team Leader opens an agent's pay, end to end on a throwaway Ohvara in memory (p1284-kit.mjs): made-up people, a made-up grid, the real door code.
//   node scripts/p1286-lead.mjs
import { C, L, NAME, NPN, O, P, R, T, T2, U, as, call, day, fit, items, lastRun, mo, no, ok, okRun, outside, post, rung, score, send, sql, today, us } from './p1284-kit.mjs'

const GUS = '20000099', ZED = '20000077', OLA = '20000088'
const team = (u, m = null) => call(u, 'pay_team', m), one = (u, who, m = null) => call(u, 'pay_agent', who, m), row = (t, name) => t.people.find(p => p.name === name)
const all = async (k, f) => { await sql('alter table profiles disable trigger user'); const r = await f(); await sql('alter table profiles enable trigger user'); return r }
const idOf = async name => (await sql('select id from team_people where team_id = $1 and name = $2 order by created_at limit 1', [T, name]))[0]?.id
const NOT = /You can’t open that one/
// every key anywhere in an answer
const keys = v => (Array.isArray(v) ? v.flatMap(keys) : v && typeof v === 'object' ? Object.entries(v).flatMap(([k, x]) => [k, ...keys(x)]) : [])
const MAY = new Set(('on month today any me real items paid sums fit timing id name account ' + 'set now how level program by open here day ' + 'key kind carrier product said said_by choices ap sold draft slip pay state word eterna no amt self est ' + 'year pct adv hold_pct gross net top checked grid entry fell expected unchecked late unsure deals ok n close note fails days sure limit').split(' '))

await sql(`insert into pay_teams (team_id, is_on) values ($1, true) on conflict (team_id) do update set is_on = true`, [T])
const con = (x = {}) => [C('ana', x.ana || '110'), C('ben', x.ben || '80'), C('cy', '100'), C('dot', '90'), C('eve', '75'), C('lia', '120'), C('nate', '130', { 'Agent NPN': '20000003' }), C('bo', '125', { You: 'yes' }), C('Gus Noaccount', x.gus || '70', { 'Agent NPN': GUS, 'Program Type': x.gusp || 'Limitless' }), C('Zed Stranger', '95', { 'Agent NPN': ZED }), C('Ola Quiet', '85', { 'Agent NPN': OLA })]
const read = async (rows, kind = 'contracting') => { const r = await send(kind, rows); if (/waiting|held/.test(r.body.result)) await okRun(); return r }
const book = [R('AN-1', 'ana', 'Acorn Life', 'Shelter Level', 1200), R('AN-2', 'ana', 'Birch Mutual', 'Whole Oak', 900), R('AN-3', 'ana', 'Cedar', 'Cedar IUL Plus', 700), R('AN-4', 'ana', 'Acorn Life', 'Something New', 640), R('AN-5', 'ana', 'Acorn Life', 'Shelter Level', 1000, { STATUS: 'DECLINED' }), R('BE-1', 'ben', 'Acorn Life', 'Term 20', 800),
  R('GU-1', 'Gus Noaccount', 'Acorn Life', 'Shelter Level', 1000), R('GU-2', 'Gus Noaccount', 'Cedar', 'Cedar IUL Plus', 600), R('ZE-1', 'Zed Stranger', 'Acorn Life', 'Shelter Level', 500, { REPORTED: us(day(-120)), 'Draft Date': us(day(-118)) }), R('LI-1', 'lia', 'Acorn Life', 'Term 20', 777), R('NA-1', 'nate', 'Acorn Life', 'Term 20', 888), R('BO-1', 'bo', 'Acorn Life', 'Term 20', 999)]

// ── a. a level for everybody Eterna shows, without an account ─────────────────────────────────────────────────────────────────
let r = await read(con()); await read(['ana', 'ben', 'cy', 'dot', 'eve', 'lia', 'nate'].map(k => O(k)), 'onboarding'); await read(book, 'policies')
const G = P.gus, Z = await idOf('Zed Stranger'), Q = await idOf('Ola Quiet')
let t = await team(U.nate)
ok('a1 a leader sees the level of somebody without an account', row(t, 'Gus Noaccount')?.level === 70 && row(t, 'Gus Noaccount').account === false && row(t, 'Zed Stranger')?.level === 95 && row(t, 'Ola Quiet')?.level === 85, t.people)
ok('a2 and of the ones with one', row(t, NAME.ana)?.level === 110 && row(t, NAME.ana).account === true && row(t, NAME.ben)?.level === 80, t.people)
let where = await outside('"tier"|commissiontier|"levels"'); ok('a3 no level anywhere outside Pay', where.length === 0, where)
ok('a4 not a leader, not the owner', !t.people.some(p => [NAME.nate, NAME.lia, NAME.bo].includes(p.name)), t.people.map(p => p.name))
ok('a5 sorted by what they submitted', t.people.every((p, i) => !i || t.people[i - 1].sold >= p.sold) && t.people[0].name === NAME.ana, t.people.map(p => [p.name, p.sold]))
let a = await one(U.nate, P.ana), own = await items(U.ana)
const mon = [...new Set([mo(today), mo(day(-3)), mo(day(2)), mo(day(8)), mo(day(-120))])]
ok('a6 a leader who isn’t tied, and the owner’s: the level is kept for later and shown to nobody', (await sql(`select count(*)::int c from pay_persons x join team_people q on q.id = x.person_id where q.name = $1`, [NAME.bo]))[0].c === 0)

// ── b. the same numbers as the agent's own page ──────────────────────────────────────────────────────────────────────────────
const same = async (what, k, person, who = U.nate, cut = {}) => {
  for (const m of mon) {
    const mine = await items(U[k], m), lead = await one(who, person, m), pick = i => JSON.stringify([i.kind, i.carrier, i.product, i.said_by && i.said, i.ap, i.sold, i.draft, i.slip, i.pay, i.state, i.on, i.how, i.no, i.amt, i.self && [i.self.year, i.self.pct, i.self.level], i.est && [i.est.pct, i.est.adv, i.est.hold_pct, i.est.gross, i.est.net, i.est.top, i.est.level, i.est.checked, i.est.grid]])
    const s = mine.items.filter(i => i.state !== 'twice' && i.kind === 'own').map(pick).sort(), l = lead.items.map(pick).sort()
    ok(`${what} ${m}: every deal, the same`, JSON.stringify(s) === JSON.stringify(l), [s.filter(x => !l.includes(x)), l.filter(x => !s.includes(x))])
    for (const f of ['paid', 'expected', 'unchecked', 'late', 'unsure']) if (!cut[f]) ok(`${what} ${m}: ${f}`, Number(mine.sums[f]) === Number(lead.sums[f]), [mine.sums, lead.sums])
    const sold = mine.items.filter(i => i.kind === 'own' && i.state !== 'twice' && mo(i.sold) === m).reduce((x, i) => x + i.ap, 0), listed = (await team(who, m)).people.find(p => p.id === person)
    ok(`${what} ${m}: submitted, and the list says the same as the page`, Number(lead.sums.sold) === sold && listed && ['sold', 'expected', 'unchecked', 'paid', 'late', 'unsure', 'deals'].every(f => Number(listed[f]) === Number(lead.sums[f])), [lead.sums, sold, listed])
  }
}
await same('b1', 'ana', P.ana); await same('b2', 'ben', P.ben)
ok('b2b and there was something to compare: every kind of deal', (l => l.some(i => i.est?.checked && !i.est.grid) && l.some(i => i.est?.grid) && l.some(i => i.no === 'product') && l.some(i => i.no && !i.est && i.no !== 'product') && l.some(i => i.how === 'out'))((await Promise.all(mon.map(m => one(U.nate, P.ana, m)))).flatMap(d => d.items)), (await one(U.nate, P.ana)).items.map(i => [i.ap, i.how, i.no, i.est?.grid]))
const month = async (k, num, who = U[k]) => { for (const m of mon) { const i = (await items(who, m)).items.find(x => x.ap === num); if (i) return i } }
ok('b3 what she fixed counts: another product', (await call(U.ana, 'my_pay_mark', (await month('ana', 640)).key, { product: 'Shelter Graded' })) && (await one(U.nate, P.ana)).items.find(i => i.ap === 640)?.product === 'Shelter Graded')
await call(U.ana, 'my_pay_mark', (await month('ana', 900)).key, { state: 'declined' }); ok('b4 and a deal that’s off', (await one(U.lia, P.ana)).items.find(i => i.ap === 900)?.how === 'out'); await call(U.ana, 'my_pay_mark', (await month('ana', 700)).key, { draft: day(4) }).catch(() => null); await same('b5 after her fixes', 'ana', P.ana)
await call(U.ana, 'my_pay_set', { how: 'monthly' }); await same('b6 paid monthly', 'ana', P.ana); await call(U.ana, 'my_pay_set', { how: 'advance' })
await call(U.ben, 'my_pay_set', { level: 95, program: 'Spark' }); ok('b7 the level he picked himself', (await one(U.nate, P.ben)).me.now.level === 95 && row(await team(U.nate), NAME.ben).level === 95); await same('b8 his own level', 'ben', P.ben)

// ── c. what they owe is nobody's ───────────────────────────────────────────────────────────────────────────────────────────
const before = JSON.stringify(await one(U.nate, P.ana)); await call(U.ana, 'my_pay_set', { owe: 250 })
ok('c1 what she owes changes nothing on the leader’s copy', JSON.stringify(await one(U.nate, P.ana)) === before)
const mineNow = await Promise.all(mon.map(m => items(U.ana, m))), leadNow = await Promise.all(mon.map(m => one(U.nate, P.ana, m))), sum = l => l.reduce((x, d) => x + Number(d.sums.expected), 0)
ok('c2 her own total is lower by it, the leader’s isn’t', Math.abs(sum(leadNow) - sum(mineNow) - 250) < 0.02, [sum(mineNow), sum(leadNow)])
ok('c3 no owed, no owing, anywhere', !/owe/.test(JSON.stringify(leadNow)))
await call(U.ana, 'my_pay_set', { owe: 0 })

// ── d. only the fields on the list ─────────────────────────────────────────────────────────────────────────────────────────
const everything = async who => { const out = []; for (const p of (await team(who)).people) for (const m of mon) out.push(await one(who, p.id, m)); return out }
let full = await everything(U.nate); let extra = [...new Set(keys(full))].filter(k => !MAY.has(k)); ok('d1 no field that isn’t on the list', extra.length === 0, extra)
ok('d2 no client, no policy number, not in what the server sends either', !/Maria|Gomez|\b(AN|GU|BE|ZE|LI|NA|BO)-\d/.test(JSON.stringify([full, await team(U.nate)])))
ok('d3 a deal is only a row number', full.flatMap(d => d.items).every(i => /^d\d+$/.test(i.key)) && full.flatMap(d => d.paid).every(i => /^p\d+$/.test(i.id)))
await call(U.bo, 'pay_look', U.ana, 'checking a payment for her'); ok('d4 who opened her page before, and why, stays off', !/checking a payment|Bo Owner|looks/.test(JSON.stringify(await one(U.nate, P.ana))) && /checking a payment/.test(JSON.stringify(await items(U.ana))))

// ── e. who may, and who not ────────────────────────────────────────────────────────────────────────────────────────────────
for (const [w, id] of [['another leader, by account', U.lia], ['another leader, by row', await idOf(NAME.lia)], ['himself', U.nate], ['the owner', U.bo], ['somebody on another team', U.off], ['nobody at all', 'e1284000-0000-4000-8000-00000000dead'], ['nothing', null]]) if (id !== undefined) await no(`e1 ${w}: the same answer as for somebody who isn’t there`, one(U.nate, id), NOT)
for (const [w, u] of [['an agent', U.ana], ['an admin who helps', U.hal]]) { await no(`e2 ${w} can’t open Team`, team(u), /Team Leaders only|not allowed|Only/i); await no(`e3 ${w} can’t open anybody`, one(u, P.ben), /Team Leaders only|not allowed|Only/i) }
await no('e4 an agent can’t open their own that way', one(U.ana, U.ana), /./); await no('e5 not signed in', as(null, 'select pay_team()'), /permission denied/); await no('e6 the leader of a team without Pay', team(U.off), /isn’t on for this team/)
await sql(`insert into pay_teams (team_id, is_on) values ($1, true) on conflict (team_id) do update set is_on = true`, [T2]); ok('e7 the leader of another team sees that team, and nobody of ours', (await team(U.off)).people.length === 0); await no('e8 nor by asking for them', one(U.off, P.ana), NOT); await sql('delete from pay_teams where team_id = $1', [T2])
t = await team(U.bo); ok('e9 the owner sees the same list, without giving a reason', t.people.length === (await team(U.nate)).people.length && JSON.stringify(await one(U.bo, P.ana)) === JSON.stringify(await one(U.nate, P.ana)) && (await sql('select count(*)::int c from pay_looks'))[0].c === 1)
for (const f of ['pay_lead_team()', `pay_lead_people('${T}')`, `pay_page('${T}', '${U.ana}', '${P.ana}', null, false)`, `pay_of('${U.ana}', null)`, 'pay_tell_agents()', `pay_to_read('${T}')`, `pay_read_list('${T}')`, `pay_person_in('${T}', '{}')`]) for (const u of [U.nate, undefined]) await no(`e10 ${f} can’t be called from outside`, as(u, `select ${f}`), /permission denied/)
await no('e11 the table can’t be read', as(U.nate, 'select * from pay_persons'), /permission denied/); await no('e12 not by the server’s own key either', as(undefined, 'select * from pay_persons'), /permission denied/)
await no('e13 a month nobody has', team(U.nate, '2001-01-01'), /closer to now/)
// the page shows Team only to who the server says: a leader of ours and the owner
const leads = async u => (await call(u, 'my_pay')).leads
ok('e14 Team is on the page of a leader and of the owner, not of an agent', await leads(U.nate) === true && await leads(U.bo) === true && await leads(U.ana) === false && await leads(U.cy) === false)
await sql(`insert into pay_teams (team_id, is_on) values ($1, true) on conflict (team_id) do update set is_on = true`, [T2]); await sql(`update agent_teams set kind = 'agency' where id = $1`, [T2]); { const d = await call(U.off, 'my_pay'); ok('e15 the leader of somebody else’s agency has a page of their own, and no Team on it', d.on === true && d.leads === false, [d.on, d.leads]) } await sql(`update agent_teams set kind = 'house' where id = $1`, [T2]); await sql('delete from pay_teams where team_id = $1', [T2])

// ── f. taken off the team, gone from Eterna, back again ────────────────────────────────────────────────────────────────────
await sql(`update team_people set out = 'left' where id = $1`, [G]); ok('f1 taken off the team: nothing', !row(await team(U.nate), 'Gus Noaccount')); await no('f2 nor by asking', one(U.nate, G), NOT); await sql('update team_people set out = null where id = $1', [G]); ok('f3 back: there again', row(await team(U.nate), 'Gus Noaccount')?.level === 70)
await sql(`update team_people set eterna_gone = door_today() where id = $1`, [G]); ok('f4 not in Eterna any more: nothing', !row(await team(U.nate), 'Gus Noaccount')); await no('f5 nor by asking', one(U.nate, G), NOT); await sql('update team_people set eterna_gone = null where id = $1', [G])
await sql(`insert into team_people (team_id, name, step, eterna_as, eterna_seen, npn) values ($1, 'Lia Lead', 'selling', '{lia lead}', '{"contracting": "2026-01-01"}', null)`, [T]); ok('f6 a second row with a leader’s name isn’t opened', !(await team(U.nate)).people.some(p => p.name === 'Lia Lead'), (await team(U.nate)).people.map(p => p.name))
await sql(`insert into team_people (team_id, name, step, eterna_as, eterna_seen, npn) values ($1, 'L. Leadson', 'selling', '{l leadson}', '{"contracting": "2026-01-01", "npn": "2026-01-01"}', $2)`, [T, NPN.lia]); ok('f7 nor one with a leader’s license number', !(await team(U.nate)).people.some(p => p.name === 'L. Leadson'))
await sql(`delete from team_people where team_id = $1 and agent_id is null and name in ('Lia Lead', 'L. Leadson')`, [T])

// ── g. who leads changes ──────────────────────────────────────────────────────────────────────────────────────────────────
await sql(`update agent_team_members set role = 'leader' where agent_id = $1`, [U.cy]); ok('g1 becomes a leader: opens Team right away, and is off everybody’s list', await leads(U.cy) === true && (await team(U.cy)).people.length > 0 && !row(await team(U.nate), NAME.cy)); await no('g2 and nobody opens theirs', one(U.nate, P.cy), NOT)
await sql(`update agent_team_members set role = 'member' where agent_id = $1`, [U.cy]); await no('g3 stops leading: shut at once', team(U.cy), /Team Leaders only/); ok('g3b and Team is gone from the page', await leads(U.cy) === false); await no('g4 also one that was open', one(U.cy, P.ana), /Team Leaders only/); ok('g5 and theirs can be opened again, with their level', row(await team(U.nate), NAME.cy)?.level === 100)
await as(U.eve, 'select team_leave()').catch(() => sql('delete from agent_team_members where agent_id = $1', [U.eve])); ok('g6 left the team in Ohvara: nothing, also when nobody touched the Agents page', !row(await team(U.nate), NAME.eve)); await no('g7 nor by account', one(U.nate, U.eve), NOT)

// ── h. levels move with Eterna ────────────────────────────────────────────────────────────────────────────────────────────
r = await read(con({ gus: '85' })); a = await one(U.nate, G); ok('h1 a new level counts from today, and the deals before keep theirs', a.me.now.level === 85 && a.items.filter(i => i.est).every(i => i.est.level === 70), [a.me, a.items.map(i => [i.ap, i.est?.level])])
await call(U.hal, 'door_run_undo', (await lastRun()).id); ok('h2 that read undone: the old one', (await one(U.nate, G)).me.now.level === 70); await read(con({ gus: '85' })); ok('h3 and read again', (await one(U.nate, G)).me.now.level === 85); await read(con({ gus: '70' }))
await read(con({ gus: '70', gusp: 'Spark' })); ok('h4 another program', (await one(U.nate, G)).me.now.program === 'Spark'); await read(con())
ok('h5 a tier that isn’t one of Pay’s: nothing changes', (await read(con({ gus: '83' })), (await one(U.nate, G)).me.now.level) === 70)

// ── i. the products and the math of somebody without an account ───────────────────────────────────────────────────────────────
a = await one(U.nate, G, mo(day(-3))); let g1 = a.items.find(i => i.ap === 1000), g2 = a.items.find(i => i.ap === 600)
ok('i1 the product Eterna shows, and the math at their level', g1?.product === 'Shelter Level' && g1.est.level === 70 && g1.est.pct === 70 && g1.est.gross === 350 && g1.est.net === 315 && g1.est.checked === true, g1); ok('i2 a carrier nobody checked says so', g2?.est?.grid === true, g2)
ok('i3 no level: everything but the number', await (async () => { await sql(`update pay_persons set levels = '[]' where person_id = $1`, [G]); const x = await one(U.nate, G, mo(day(-3))), l = row(await team(U.nate, mo(day(-3))), 'Gus Noaccount'); await sql(`update pay_persons set levels = '[{"from": "2000-01-01", "level": 70, "program": "Limitless", "by": "eterna"}]' where person_id = $1`, [G]); return x.me.set === false && !x.me.now && x.items.every(i => !i.est) && l.level == null && l.sold === 1600 })())
ok('i4 no deals: only the level', await (async () => { const x = await one(U.nate, Q); return x.any === false && x.items.length === 0 && x.me.now.level === 85 && Number(x.sums.sold) === 0 })())

// ── j. what Eterna really paid them ───────────────────────────────────────────────────────────────────────────────────────
const page = (k, rows, x = {}) => send('slips', rows, { agent: NAME[k] || k, range: 'All time', ...x }), reads = async () => ((await post({ type: 'payments' })).body.read || [])
await call(U.bo, 'pay_real_set', T, true); let list = await reads()
ok('j1 once a week: Gus, who sold lately; not Zed (long ago) and not Ola (never)', list.some(x => x.agent === 'Gus Noaccount' && x.range === 'All time') && !list.some(x => /Zed|Ola/.test(x.agent)), list)
ok('j2 nobody twice, and the accounts as before', new Set(list.map(x => x.agent)).size === list.length && [NAME.ana, NAME.ben, NAME.lia].every(n => list.some(x => x.agent === n)), list)
// before what the page of that month still shows (it goes back 7 days), and within the last 60 days: on any day of the month
const early = new Date(Date.parse(`${mo(day(-6)).slice(0, 7)}-01T12:00:00Z`) - 12 * 86400000).toISOString().slice(0, 10)
const gusL = [L('Gus Noaccount', 'GU-1', 'Acorn Life', 'Shelter Level', 1000, 350, { rate: '70%' }), L('Gus Noaccount', 'GU-9', 'Cedar', 'Cedar IUL Plus', 900, 299.25, { rate: '66.5%', day: early }), L('Gus Noaccount', '', '', '', 0, 44, { kind: 'Debt transfer', entry: 'Adjustment' })]
const fits = async () => JSON.stringify(Object.values(await fit()).map(f => [f.carrier, f.ok, f.n, f.close]).sort()), fitB = await fits(); r = await page('Gus Noaccount', gusL); ok('j3 his whole page: saved', r.status === 200 && r.body.result === 'saved', r); ok('j4 on his row, not on an account', (await sql('select count(*)::int c, count(agent_id)::int a, count(person_id)::int p from pay_slips where who = $1', [G]))[0].p === 3)
ok('j5 nobody sees it before the owner showed the team theirs: not a leader, not the owner', !(await one(U.nate, G)).real.here && !(await one(U.bo, G)).real.here && !(await one(U.nate, G)).real.open && (await one(U.nate, G, mo(day(-6)))).paid.length === 0)
await call(U.bo, 'pay_real_ok', T); a = await one(U.nate, G, mo(day(-6))); const paid1 = a.paid.find(x => x.ap === 1000)
ok('j6 after that: what he was paid, next to what we expected', a.real.here === true && a.real.day === today && paid1?.amt > 0 && paid1.kind === 'own' && paid1.product === 'Shelter Level' && !('held' in paid1), a.paid); ok('j7 a line that isn’t about a deal stays off: that’s his balance', a.paid.length === 1 && Number(a.sums.paid) === 315, a.paid)
ok('j8 read this week: not on the list again', !(await reads()).some(x => x.agent === 'Gus Noaccount')); await sql(`update pay_persons set read_on = read_on - 7 where person_id = $1`, [G]); list = await reads(); ok('j9 a week later: the last 60 days', list.find(x => x.agent === 'Gus Noaccount')?.range === 'Last 60 days', list)
r = await send('balances', [{ Agent: 'Gus Noaccount', 'Commission Balance': '-$77.70', 'Reserve Balance': '$12.00' }, { Agent: NAME.ana, 'Commission Balance': '$5.00' }]); ok('j10 his balance is never kept', r.status === 200 && (await sql('select count(*)::int c from pay_balances'))[0].c === 1, await sql('select agent_id from pay_balances'))
ok('j11 his lines don’t count in the check of the math: only accounts do', (await fits()) === fitB, [await fits(), fitB]); r = await page('Zed Stranger', [L('Zed Stranger', 'ZE-1', 'Acorn Life', 'Shelter Level', 500, 200)]); ok('j12 somebody who isn’t on the list isn’t read', /isn’t on the list/.test(r.body.result) && (await sql('select count(*)::int c from pay_slips where person_id = $1', [Z]))[0].c === 0, r)
await sql(`update team_people set out = 'left' where id = $1`, [G]); await read(con()); ok('j13 taken off the team: with the next read what was paid is erased, and he isn’t read', (await sql('select count(*)::int c from pay_slips where person_id = $1', [G]))[0].c === 0 && !(await reads()).some(x => x.agent === 'Gus Noaccount')); await sql(`update team_people set out = null where id = $1`, [G]); await read(con())
ok('j14 back: read again, all of it', (await reads()).find(x => x.agent === 'Gus Noaccount')?.range === 'All time')
await call(U.ana, 'my_pay_real', false); ok('j15 an agent who turned hers off: her leader has no payments either', (await one(U.nate, P.ana)).real.here === false && !(await reads()).some(x => x.agent === NAME.ana))
await read([...con(), C('Gus Noaccount', '60', { 'Agent NPN': '20000055' })]); ok('j16 somebody else in Eterna with his name: neither is read by name', !(await reads()).some(x => x.agent === 'Gus Noaccount')); await sql(`delete from team_people where team_id = $1 and npn = '20000055'`, [T]); await read(con())

// ── k. without an account, and then they sign up ──────────────────────────────────────────────────────────────────────────────
r = await page('Gus Noaccount', gusL); ok('k1 read', r.body.result === 'saved', r); U.gus = 'e1284000-0000-4000-8000-000000000040'; NAME.gus = 'Gus Noaccount'
await sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at, email_confirmed_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', 'gus_personal@example.invalid', '{"provider":"email","role":"agent"}', '{"full_name":"Gus Noaccount"}', now(), now(), now())`, [U.gus])
await sql(`update profiles set role = 'agent', is_active = true, is_demo = false, timezone = 'America/Chicago' where id = $1`, [U.gus]); await sql(`insert into agent_team_members (team_id, agent_id, role, how) values ($1, $2, 'member', 'link')`, [T, U.gus]); await sql('update team_people set agent_id = $2 where id = $1', [G, U.gus]); await sql('select team_people_sync($1)', [T])
t = await team(U.nate, mo(day(-3))); ok('k2 one row for him, now with an account, and the same level', t.people.filter(p => p.name === 'Gus Noaccount').length === 1 && row(t, 'Gus Noaccount').account === true && row(t, 'Gus Noaccount').level === 70, t.people.filter(p => /Gus/.test(p.name)))
a = await one(U.nate, U.gus, mo(day(-6))); ok('k3 his leader still has everything, also by his account', a.id === G && a.real.here === true && a.paid.length > 0 && a.items.some(i => i.est?.level === 70), [a.real, a.paid.length])
let g = await items(U.gus, mo(day(-6))); ok('k4 his own page doesn’t guess who he is: no level, no payments, but it says they’re in and has the switch', g.me.set === false && g.paid.length === 0 && g.real.here === false && g.real.open === true && g.real.team === true && g.real.yes === true, [g.me, g.real, g.paid.length])
await call(U.gus, 'my_pay_real', false); ok('k5 he turns it off: his leader has none either, and nothing is kept', (await sql('select count(*)::int c from pay_slips where who = any ($1)', [[G, U.gus]]))[0].c === 0 && (await one(U.nate, G)).real.here === false && !(await reads()).some(x => x.agent === 'Gus Noaccount'))
await call(U.gus, 'my_pay_real', true); ok('k6 on again: read again', (await reads()).some(x => x.agent === 'Gus Noaccount')); await page('gus', gusL)
await sql(`insert into pay_ties (team_id, agent_id, key, name, names, npn, twin, status, how) values ($1, $2, $3, 'Gus Noaccount', '{Gus Noaccount}', $3, false, 'yes', 'admin')`, [T, U.gus, GUS]); await read(con()); g = await items(U.gus); ok('k7 settled who he is: his own page has the level', g.me.now?.level === 70 && g.me.now.by === 'eterna', g.me)
list = await reads(); ok('k8 from now on his account is read, every day, and not twice', list.filter(x => x.agent === 'Gus Noaccount').length === 1 && list.find(x => x.agent === 'Gus Noaccount').range === 'All time', list); await page('gus', gusL); g = await items(U.gus, mo(day(-6)))
ok('k9 the lines are his now, once, and his leader reads the same ones', g.real.here === true && (await sql('select count(*)::int c from pay_slips where person_id = $1', [G]))[0].c === 0 && (await sql('select count(*)::int c from pay_slips where agent_id = $1', [U.gus]))[0].c === 3 && Number((await one(U.nate, G, mo(day(-6)))).sums.paid) === g.paid.filter(x => x.carrier && mo(x.on) === mo(day(-6))).reduce((x, y) => x + y.amt, 0), [g.real, g.paid])

// ── l. two rows that are one person; an account that's deleted ───────────────────────────────────────────────────────────────────
const D = (await sql(`insert into team_people (team_id, name, step, eterna_seen, eterna_as, npn) values ($1, 'Gustav Double', 'selling', '{"contracting": "2026-01-01", "npn": "2026-01-01"}', '{gustav double}', '20000044') returning id`, [T]))[0].id
await sql(`insert into pay_persons (person_id, name, npn, twin, levels, eterna) values ($1, 'Gustav Double', '20000044', false, '[{"from": "2000-01-01", "level": 145, "program": "Limitless", "by": "eterna"}]', '{"level": 145, "on": "2020-01-01"}')`, [D])
await sql('select pay_person_joined($1, $2)', [Z, D]); ok('l1 two rows become one: the level Eterna was read for last', (await one(U.nate, Z)).me.now.level === 95 && (await sql('select count(*)::int c from pay_persons where person_id = $1', [D]))[0].c === 0); await sql('delete from team_people where id = $1', [D])
await sql(`delete from auth.users where id = $1`, [U.gus]).catch(e => ok('l2 deleting an account works', false, e.message)); ok('l3 an account that’s gone takes its payments along', (await sql('select count(*)::int c from pay_slips where who = $1', [U.gus]))[0].c === 0)

// ── m. they know ─────────────────────────────────────────────────────────────────────────────────────────────────────────────
const bells = async () => sql(`select profile_id, title, detail, link from notifications where type = 'pay_seen'`); const n1 = (await sql('select pay_tell_agents() n'))[0].n, b1 = await bells(); const n2 = (await sql('select pay_tell_agents() n'))[0].n
ok('m1 one bell for everybody with Pay, once', n1 === b1.length && n1 >= 3 && n2 === 0 && (await bells()).length === n1, [n1, n2]); ok('m2 not for a leader or the owner', !b1.some(b => [U.nate, U.lia, U.bo, U.hal].includes(b.profile_id)), b1.map(b => b.profile_id)); ok('m3 in the words of the page', b1.every(b => /You and your Team Leaders can see your Pay page/.test(b.title) && /not your balance or reserve/.test(b.detail) && b.link === '/agent/pay?open=how'), b1[0])

// ── n. how fast ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
full = await everything(U.lia); extra = [...new Set(keys(full))].filter(k => !MAY.has(k)); ok('n1 with payments in it: still no field that isn’t on the list', extra.length === 0, extra); ok('n2 nor a client or a policy number', !/Maria|Gomez|\b(AN|GU|BE|ZE|LI|NA|BO)-\d/.test(JSON.stringify(full)))
where = await outside('Shelter Level.*70%|"rate"|77\\.7'); ok('n3 nothing of it anywhere else', !where.some(x => !/door_runs|save_policies/.test(x)), where)
score()
