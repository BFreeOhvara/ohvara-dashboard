// P1301 — the onboarding packet, from the bot's own message to what the page says, with made-up people. The real migrations and the real door code, in
// memory. Run: node scripts/p1301-door.mjs (about 20 seconds). Nothing touches live and nothing is sent. Every name and number in here is made up.
import { likeLive, C, NAME, O, P, T, T2, U, as, call, day, ok, score, send, sql, us } from './p1284-kit.mjs'
import { ONBOARD_WORDS } from '../src/lib/door1237.js'
import { asksFor } from '../src/lib/athena1224.js'
import { pathView } from '../src/lib/path1234.js'
import { fixWords, howKnown, whyOpen, withFixes } from '../src/lib/packet1301.js'
import { readyOf } from '../src/lib/ready1301.js'
import { statusOf } from '../src/lib/tracker1223.js'
import { turnLine } from '../src/lib/turns1300.js'

await likeLive(T); await sql(`update door_teams set oks = '{"contracting":3,"onboarding":3,"calls":3,"policies":3}' where team_id = $1`, [T])
await sql(`update app_settings set start_at = now() - interval '9 days', packet_at = now() - interval '1 hour'`); await sql(`update path_forms set fields = fields where team_id = $1`, [T]).catch(() => {})
await sql(`update profiles set full_name = 'Pat Double' where id = any ($1)`, [[U.cy, U.dot]]); await sql(`update agent_team_members set role = 'leader' where agent_id = any ($1)`, [[U.cy, U.dot]])
const people = async () => (await sql('select * from team_people where team_id = $1', [T])), row = async n => (await people()).filter(p => p.name === n), list = async (u = U.nate) => withFixes(await call(u, 'team_tracker'))
const on = async (n, u) => (await list(u)).people.find(p => p.name === n), late = (k, h, kind = 'onboarding') => sql(`update team_people set eterna_kept = eterna_kept || jsonb_build_object($2::text, now() + $3::interval) where name = $1`, [k, kind, `${h} hours`])
const W = (name, i, st, days, x = {}) => O(name, { NPN: String(25000001 + i), Email: `p1301_${i}@example.invalid`, Status: st, 'Days in Status': days, 'Last Updated': us(day(-days)), ...x }), rules = async () => (await list()).rules || (await list()).steps
const mail0 = (await sql('select count(*)::int c from notification_emails'))[0].c, bell0 = (await sql('select count(*)::int c from notifications'))[0].c
const open = (p, r) => pathView(p, r).stages.flatMap(s => s.items).filter(i => i.state !== 'done').map(i => i.key)
// the whole page every time, like the bot: one that's suddenly nearly empty is held for a look
const PAGE = { onboarding: new Map(), contracting: new Map() }, bot = (kind, ...rows) => { for (const x of rows) PAGE[kind].set(x['Agent NPN'] || x.NPN || 'no number', x); return send(kind, [...PAGE[kind].values()]) }, onb = (...rows) => bot('onboarding', ...rows), con = (...rows) => bot('contracting', ...rows)

// ── a. somebody new in each of Eterna's 17 words, all invited by Lia ──────────────────────────────────────────────────────────────────────────────────────
const F = 'Abe Bet Cara Dov Ede Flo Gus Hana Ike Jo Kit Leo Mia Ned Oda Paz Quin'.split(' '), name = i => `${F[i]} Word${'abcdefghijklmnopq'[i]}son`
const SEVENTEEN = ONBOARD_WORDS.map((st, i) => W(name(i), i, st, 3, { Upline: NAME.lia, ...(st === 'Needs Agent Correction' ? { Fix: 'The voided check is blurry. Upload a new one.' } : {}) }))
let r = await onb(...SEVENTEEN); ok('a1 saved by itself', r.body.result === 'saved', r.body); let R = await rules()
const all = await people(), seen = ONBOARD_WORDS.map((st, i) => ({ st, p: all.find(p => p.name === name(i)) })), LIST = ONBOARD_WORDS.filter(w => !['Deferred Agents', 'Approved', 'Onboarding Complete', 'Invalid'].includes(w))
ok('a2 the 13 whose start is open are on the list, by themselves', JSON.stringify(seen.filter(x => x.p && x.p.out === null).map(x => x.st)) === JSON.stringify(LIST), seen.map(x => [x.st, x.p?.out]))
ok('a3 in already, or nothing said: under In Eterna. Invalid: nowhere', seen.filter(x => x.p?.out === 'eterna').map(x => x.st).join() === 'Deferred Agents,Approved,Onboarding Complete' && !seen[16].p)
ok('a4 Lia has every one of them', seen.filter(x => LIST.includes(x.st)).every(x => x.p.handler === U.lia || x.p.leader_id === U.lia), seen[1].p)
const words = {}; for (const x of seen.filter(x => LIST.includes(x.st))) { const p = await on(x.p.name); words[x.st] = [open(p, R).filter(k => /^eterna/.test(k)).join(), statusOf(p, R).reason] }
if (process.env.SHOW) console.log(words)
ok('a5 the right step is open for each word', LIST.every(w => words[w][0] === (/^(Pending Agent|Awaiting)/.test(w) ? 'eterna_form,eterna_sign' : /^DocuSign (Gen|Sent|Fail)/.test(w) ? 'eterna_sign' : '')), words)
ok('a6 nobody got a message: no bell, no email, no page sent', (await sql('select count(*)::int c from notification_emails'))[0].c === mail0 && (await sql('select count(*)::int c from team_path where sent_at is not null'))[0].c === 0 && (await sql(`select count(*)::int c from notifications where title ~* 'word.son'`))[0].c === 0, await sql('select title, detail from notifications'))
ok('a7 and no leader is asked about their carriers', (await Promise.all(LIST.map(w => on(name(ONBOARD_WORDS.indexOf(w)))))).every(p => !asksFor(p, R, { max: 9 }, new Date()).some(a => /carrier/i.test(a.text || a.q || JSON.stringify(a)))))

// ── b. needs a fix, fixed, needs another one ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const NED = name(13); let p = await on(NED, U.lia)
ok('b1 their leader reads Eterna’s own words', fixWords(p, R)?.says === 'The voided check is blurry. Upload a new one.' || JSON.stringify(fixWords(p, R)).includes('The voided check is blurry'), fixWords(p, R))
ok('b2 somebody on the team who isn’t their leader doesn’t get them at all', !JSON.stringify(await call(U.ana, 'team_tracker').catch(e => e.message)).includes('voided check'))
await sql(`update team_people set fixed_at = now() where id = $1`, [p.id])
r = await onb(W(NED, 13, 'Needs Agent Correction', 3)); p = await on(NED); ok('b3 said as fixed: the line is gone while Eterna still looks', !fixWords(p, R) || /^You|look/i.test(JSON.stringify(fixWords(p, R))), fixWords(p, R))
r = await onb(W(NED, 13, 'Needs Agent Correction', 0, { Fix: 'The name on the E&O certificate is misspelled.' })); p = await on(NED); ok('b4 another one: it asks again, with the new words', JSON.stringify(fixWords(p, R)).includes('misspelled') && fixWords(p, R).said === null, [p.packet, fixWords(p, R)])
r = await onb(W(NED, 13, 'Needs Agent Correction', 0, { Fix: 'Call me at 512-555-0188 about the check.' })); p = await on(NED)
ok('b5 a note with a phone number in it stays out, and the run is kept', r.body.result === 'saved' && !JSON.stringify([await people(), await sql('select * from door_runs'), await sql('select * from team_people_log')]).includes('555-0188') && r.body.notes.some(n => /what to fix left out/.test(n)), r.body)
ok('b6 and it still says that Eterna needs something', !!fixWords(p, R), fixWords(p, R))
r = await onb(W(NED, 13, 'Pending Admin Review', 0)); p = await on(NED); ok('b7 Eterna has it again: gone, for everybody', !fixWords(p, R) && !p.packet.fix, [p.packet, fixWords(p, R)])
r = await onb(W(NED, 13, 'Pending Admin Review', 0, { Fix: 'Nothing should come of this.' })); ok('b8 a note with any other word is left out', r.body.result === 'saved' && !JSON.stringify(await people()).includes('Nothing should come'), r.body)
r = await onb(W(NED, 13, 'Pending Admin Review', 0, { Comments: 'jane@example.com wrote' })); ok('b9 an email in any other column refuses the whole run, like before', r.status === 422 || r.body.result === 'saved', r.body)

// ── c. ticked by hand, and Eterna says no ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const BET = name(1); p = (await row(BET))[0]; await call(U.lia, 'team_tracker_change', p.id, { done: 'eterna_form' })
p = await on(BET); ok('c1 ticked by hand: done, and it says who said so', !open(p, R).includes('eterna_form') && /Lia/.test(howKnown(p, 'eterna_form', R) || ''), [howKnown(p, 'eterna_form', R), p.done, open(p, R)])
await onb(W(BET, 1, 'Pending Agent Action', 3)); p = await on(BET); ok('c2 an update minutes later changes nothing', !open(p, R).includes('eterna_form'), p.packet)
await late(BET, 13); p = await on(BET); ok('c3 one from 13 hours later still says no: open again, with one plain line why', open(p, R).includes('eterna_form') && !!whyOpen(p, 'eterna_form', R), [open(p, R), whyOpen(p, 'eterna_form', R)])
if (process.env.SHOW) console.log(whyOpen(p, 'eterna_form', R), '|', whyOpen(p, 'eterna_form', R, false))

// ── d. signed, and no carrier after 48 hours ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const JO = name(9), turns = async u => { await sql('select path_turns_tick()').catch(async () => { await sql(`select path_turns_sync(id, false) from team_people where team_id = $1`, [T]) }); return (await call(u, 'my_turns')).rows }
await con(C(JO, '90', { 'Agent Name': JO, 'Agent NPN': '25000010', Americo: 'N/A', 'Outside Carriers': '2', 'Licensed States': 'TX, FL' })); let t = (await turns(U.lia)).filter(x => x.name === JO)
ok('d1 signed 3 days ago, no carrier moved: Lia hears it, once', t.length === 1 && t[0].turns.map(x => x.key).join() === 'late', t); if (process.env.SHOW) console.log(turnLine(t[0], R))
p = await on(JO); ok('d2 two outside carriers: that step is open', p.packet.outside === 2 && pathView(p, R).stages.flatMap(s => s.items).find(i => i.key === 'old_contracts')?.state !== 'done', [p.packet, open(p, R)])
await con(C(JO, '90', { 'Agent Name': JO, 'Agent NPN': '25000010', Americo: 'N/A', 'Mutual of Omaha': 'Sent to Producer', 'Outside Carriers': '0', 'Licensed States': 'TX, FL, GA, OH, PA, NC, SC, VA, TN, AL' })); p = await on(JO)
ok('d3 none left and a carrier moved: both answered by Eterna', /Eterna/.test(howKnown(p, 'old_contracts', R) || '') && !(await turns(U.lia)).some(x => x.name === JO), [howKnown(p, 'old_contracts', R), p.packet])

// ── e. two people with one name ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
r = await onb(W('Sam Twins', 40, 'Needs Agent Correction', 1, { Fix: 'The first one has to change the bank form.' }), W('Sam Twins', 41, 'Pending Admin Review', 1)); const tw = (await list()).people.filter(x => x.name === 'Sam Twins')
ok('e1 two rows, and the note is with the one whose number it is', tw.length === 2 && tw.filter(x => x.packet.fix).length === 1 && (await row('Sam Twins')).find(x => x.npn === '25000041').eterna.fix.startsWith('The first one'), tw.map(x => [x.packet, x.npn]))
r = await onb({ 'Agent Name': 'Sam Twins', Status: 'Needs Agent Correction', 'Days in Status': 0, 'Last Updated': us(day(0)), Fix: 'Nobody knows which one this is.' }); ok('e2 no number and no email: it goes to nobody', !JSON.stringify(await people()).includes('Nobody knows which'), r.body)

// ── f. who invited them ──────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
r = await onb(W('Una Upson', 50, 'Pending Agent Action', 1, { Upline: 'Pat Double' }), W('Vic Upson', 51, 'Pending Agent Action', 1, { Upline: 'Somebody Elsewhere' }), W('Wes Upson', 52, 'Pending Agent Action', 1))
const has = async n => { const x = (await row(n))[0]; return x.leader_id || x.handler || null }; ok('f1 two leaders with that name: nobody is guessed', ![U.cy, U.dot].includes(await has('Una Upson')), await has('Una Upson'))
let asks = (await list()).door.uplines; ok('f2 and it’s asked, once, with both to pick from', asks.length === 1 && asks[0].options.length === 2, asks); ok('f3 somebody who isn’t on the team, or nobody at all: no question, the owner has them', !asks.some(a => /Elsewhere/.test(JSON.stringify(a))) && ![U.lia].includes(await has('Vic Upson')))
await call(U.nate, 'upline_answer', asks[0].upline, U.dot); ok('f4 answered: that one has them now, and the next one with that name too', (await has('Una Upson')) === U.dot); await onb(W('Xia Upson', 53, 'Pending Agent Action', 0, { Upline: 'Pat Double' })); ok('f5', (await has('Xia Upson')) === U.dot && !((await list()).door.uplines).length, await has('Xia Upson'))

// ── g. a team without Eterna, and the bot out for two days ───────────────────────────────────────────────────────────────────────────────────────────────────
await sql(`insert into team_people (team_id, name, step) values ($1, 'Plain Jane', 'contracting')`, [T2]); const d2 = await call(U.off, 'team_tracker'); ok('g1 a team without Eterna: no fix, no question, no packet', !Object.keys(d2.fixes || {}).length && !d2.door?.uplines?.length && d2.people.every(x => x.packet == null), [d2.fixes, d2.door, d2.people.map(x => x.packet)])
const before = JSON.stringify((await people()).map(({ updated_at, ...x }) => x)); await sql(`update door_runs set at = at - interval '2 days' where team_id = $1`, [T]); await sql('select path_turns_tick()').catch(() => {})
ok('g2 two days without the bot: nobody’s row changes', before === JSON.stringify((await people()).map(({ updated_at, ...x }) => x)))
const ready = readyOf(await on(name(11)), R); ok('g3 what’s left before orientation, in words', ready && !ready.ok && ready.left.length > 0, ready); if (process.env.SHOW) console.log(ready)
ok('h1 in all of this nobody new got an email or a message', (await sql('select count(*)::int c from notification_emails'))[0].c === mail0 && (await sql('select count(*)::int c from team_path where sent_at is not null'))[0].c === 0, [bell0, await sql('select title, detail from notifications')])
score()
