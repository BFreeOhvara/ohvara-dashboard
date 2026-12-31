// P1286 — Team Leaders see their agents' pay. What the page and Athena say, and what they never say. Every name and number is made up.
// What the database sends, to whom, and what it leaves out: scripts/p1286-lead.mjs and supabase/tests/p1286_lead.sql.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { asksOf, LEAD_NOTE, leadFoot, levelLine, nameOf, noOf, realLine, SEES_LEAD, SEES_THEM, SEES_WHAT, whyOf } from './lib/pay1243.js'
import { levelOf, notIn, paidOf, pickList, rowWord, splitTeam } from './lib/payTeam1286.js'
import { helpFor } from './template/helpFaq.js'
import { agentIndex } from './template/findIndex.js'
import { agentPay, teamPay } from '../supabase/functions/athena/figures.js'
import { LOOKS, runTool, toolsFor } from '../supabase/functions/athena/tools.js'
import { systemText } from '../supabase/functions/athena/core.js'
import { entryOf, moved, readPay } from './lib/payDoor1243.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8').replaceAll('\r', '')
const est = x => ({ pct: 110, adv: 75, how: 'advance', hold_pct: 10, gross: 990, net: 891, level: 100, checked: true, ...x })
const deal = (key, x) => ({ key, kind: 'own', state: 'fine', carrier: 'Acorn Life', product: 'Level Term', ap: 1200, sold: '2026-12-10', draft: '2026-12-14', slip: '2026-12-16', pay: '2026-12-17', how: 'expected', est: est(), amt: 891, ...x })
const page = (x = {}) => ({ on: true, month: '2026-12-01', today: '2026-12-15', any: true, id: 'p1', name: 'Gus Hale', account: true, me: { set: true, now: { level: 100, program: 'Spark', by: 'eterna' }, how: 'advance' }, real: { open: true, here: true, day: '2026-12-14' }, items: [deal('d1')], paid: [], sums: { paid: 0, expected: 891, unchecked: 0, late: 0, unsure: 0, sold: 1200, deals: 1 }, fit: [], timing: { sure: true }, ...x })
const row = (name, x = {}) => ({ id: name.toLowerCase().replace(' ', '-'), name, account: true, level: 90, program: 'Spark', by: 'eterna', sold: 0, deals: 0, expected: 0, unchecked: 0, paid: 0, late: 0, unsure: 0, real: true, ...x })
const TEAM = [row('Gus Hale', { sold: 9000, deals: 4, expected: 4000, paid: 1200 }), row('Ivy Long', { sold: 2000, deals: 1, unsure: 1, real: false, level: undefined, account: false }), row('Zed Moss'), row('Amy Rowe', { account: false })]

test('the math in one line, word for word the way Brayden asked for it', () => {
  assert.equal(whyOf(deal('a')), '$1,200 a year x 110% for this product x 75% up front, less 10% held = $891')
  assert.equal(whyOf(deal('a', { ap: 9000, est: est({ gross: 2000, net: 1800, top: true }) })), '$9,000 a year x 110% for this product x 75% up front, $2,000 at most on one policy, less 10% held = $1,800')
  assert.equal(whyOf(deal('a', { est: undefined })), null); assert.equal(whyOf(deal('a', { kind: 'override', ap: 1500, est: { of: 'ap', pct: 8, hold_pct: 5, net: 114 } })), '$1,500 AP x 8%, less 5% held = $114')
})
test('a leader reads about them, never to them, and isn’t told that somebody owes', () => {
  const words = [levelLine({ level: 90, program: 'Spark', by: 'eterna' }, true), levelLine({ level: 90, program: 'Not sure' }, true), levelLine(null, true), realLine(page()), realLine(page({ real: { open: true, here: false } })), LEAD_NOTE, leadFoot(page()), leadFoot(page({ account: false })), ...['nocar', 'ap', 'level', 'product', 'less', 'more', 'shared', 'carrier', 'rate', 'override'].flatMap(no => [true, 'none'].map(t => noOf(deal('x', { how: 'unsure', no, said: 'fam', choices: true }), t).join(' ')))]
  for (const w of words) assert.doesNotMatch(w, /\byour\b|\byou\b(?! can see it)|\bAdd\b|\b[Pp]ick\b/, w)
  assert.match(LEAD_NOTE, /may owe/); assert.match(levelLine({ level: 90, program: 'Not sure' }, true), /^Comp level 90, picked by them\.$/); assert.match(SEES_LEAD(page()), /You don’t see what they owe, their balance or reserve, their clients’ names or policy numbers\. Their own page says you can see this\.$/); assert.match(SEES_LEAD(page({ account: false })), /^Only their Team Leaders and Ohvara’s owner\..* They don’t have an Ohvara account\.$/)
  // somebody without an account can't have done anything here, so nothing says they didn't
  for (const no of ['level', 'product']) assert.doesNotMatch(noOf(deal('x', { how: 'unsure', no }), 'none').join(' '), /They haven’t/)
  // said on every page: a line that only shows when it's so would give it away
  assert.match(read('./template/Pay1243.jsx'), /<p data-pay-lead-note>\{LEAD_NOTE\}<\/p>/)
})
test('no client’s name on a leader’s copy: the deal is its carrier', () => { assert.equal(nameOf(deal('d1'), true), 'Acorn Life'); assert.equal(nameOf({ kind: 'override' }, true), 'Override') })
test('what’s still open on it is a list to read, not a question', () => {
  const d = page({ items: [deal('d1', { how: 'late' }), deal('d2', { how: 'unsure', no: 'product', est: undefined })] }); assert.deepEqual(asksOf(d).map(x => x.ask), ['late', 'product'])
  const s = read('./template/Pay1243.jsx'); assert.match(s, /Still open \(/)
})

test('Everyone: with something this month first, the rest A to Z, and what isn’t known isn’t $0', () => {
  const { on, rest } = splitTeam(TEAM); assert.deepEqual(on.map(p => p.name), ['Gus Hale', 'Ivy Long']); assert.deepEqual(rest.map(p => p.name), ['Amy Rowe', 'Zed Moss'])
  assert.equal(paidOf(TEAM[0]), '$1,200'); assert.equal(paidOf(TEAM[1]), null); assert.equal(paidOf(TEAM[2]), '$0'); assert.equal(paidOf(row('x', { paid: -80, real: false })), '-$80'); assert.equal(notIn(TEAM[1]), '1 not counted'); assert.equal(notIn(TEAM[0]), null)
  assert.deepEqual(levelOf(TEAM[0]), { n: 90, on: 'Spark' }); assert.equal(levelOf(TEAM[1]), null); assert.equal(levelOf(row('x', { program: 'Not sure' })).on, null)
  assert.equal(rowWord(TEAM[1]), 'Ivy Long. No comp level yet. $2,000 submitted on 1 policy, $0 expected with 1 not counted, what Eterna paid isn’t in.')
})
test('the picker: Everyone, then A to Z, and two with one name are told apart', () => {
  const l = pickList([...TEAM, row('gus hale', { id: 'g2', account: false, level: 80 })]); assert.deepEqual(l[0], { value: 'team', label: 'Everyone' }); assert.equal(l[1].label, 'Amy Rowe'); assert.equal(l[1].sub, 'Comp level 90')
  assert.deepEqual(l.filter(x => /gus/i.test(x.label)).map(x => x.sub).sort(), ['Comp level 80, no Ohvara account', 'Comp level 90, has an Ohvara account'])
})

// ── Athena ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const LEADS = { pay: true, tz: 'America/Chicago', team: { name: 'Sample Team' }, products: {}, name: 'Dana' }
const deskWith = (answer, text, more = {}) => { const calls = []; return { calls, f: LEADS, now: new Date('2026-12-15T18:00Z'), text, history: [], cards: [], people: [], did: new Set(), goes: new Set(), db: { rpc: async (fn, a) => { calls.push([fn, a]); const r = answer(fn, a); if (r?.code) throw Object.assign(new Error('x'), r); return r } }, ...more } }
const good = (fn, a) => (fn === 'pay_team' ? { month: a.p_month, today: '2026-12-15', real: true, people: TEAM } : fn === 'pay_agent' ? { ...page({ name: TEAM.find(p => p.id === a.p_who)?.name }), month: a.p_month } : null)
const ask = (d, name, said, month = '') => runTool(d, 'team_pay', { name, said, month })

test('Athena: only somebody who leads, with Pay on, has the tool; an agent still only has their own', () => {
  const has = f => toolsFor(f).some(t => t.name === 'team_pay'); assert.ok(has(LEADS)); assert.ok(has({ ...LEADS, ghost: true }), 'the look-only account sees what a leader sees'); assert.ok(LOOKS.includes('team_pay')); for (const f of [{}, { pay: true }, { pay: true, on_team: true }, { team: { name: 'T' } }]) assert.ok(!has(f), JSON.stringify(f))
  const lead = systemText(LEADS), agent = systemText({ ...LEADS, team: null, on_team: true }); assert.match(lead, /team_pay, every time/); assert.match(lead, /Never say or guess that somebody owes money/); assert.doesNotMatch(lead, /I can only see your own pay/); assert.match(agent, /also when it stands earlier in this chat: “I can only see your own pay\.”/); assert.doesNotMatch(agent, /team_pay/)
  assert.doesNotMatch(systemText({ ...LEADS, pay: false }), /team_pay|Their pay:/); const book = { agency: 'Acorn', leads: true, topics: [] }; assert.match(systemText({ ...LEADS, handbook: book }), /Whose level it is comes from team_pay/); assert.match(systemText({ ...LEADS, pay: false, handbook: book }), /never whose it is/)
})
test('Athena: everybody, or one agent with every deal, straight from what the page gets', async () => {
  const d = deskWith(good, 'who submitted most'); const all = await ask(d, '', ''); assert.deepEqual(d.calls, [['pay_team', { p_month: '2026-12-01' }]]); assert.equal(all.together, '$11,000 AP submitted by 2 agents'); assert.match(all.agents[0], /^Gus Hale: level 90 on Spark, \$9,000 AP submitted on 4 policies, about \$4,000 more expected \(an estimate\), \$1,200 paid$/); assert.match(all.agents[1], /no comp level yet.*what was paid isn’t known here yet\. 1 deal not counted in expected$/); assert.deepEqual(all.nothing_this_month, ['Zed Moss (level 90 on Spark)', 'Amy Rowe (level 90 on Spark)'])
  const e = deskWith(good, 'what does gus make this month'), r = await ask(e, 'Gus Hale', 'gus'); assert.deepEqual(e.calls.map(c => c[0]), ['pay_team', 'pay_agent', 'pay_agent']); assert.deepEqual(e.calls[1][1], { p_who: 'gus-hale', p_month: '2026-12-01' }); assert.equal(e.calls[2][1].p_month, '2027-01-01')
  assert.equal(r.agent, 'Gus Hale'); assert.match(r.this_month, /^December: \$0 paid so far, and about \$891 more expected \(an estimate\)$/); assert.deepEqual(r.coming, ['Acorn Life, Level Term, $1,200 AP: about $891 around Thu, Dec 17 ($1,200 a year x 110% for this product x 75% up front, less 10% held = $891)'], 'the same deal in both months is said once'); assert.equal(r.submitted, '$1,200 AP on 1 policy in December'); assert.equal(r.about_the_total, LEAD_NOTE)
  const m = deskWith(good, 'gus in october'); await ask(m, 'Gus Hale', 'gus', '2026-10'); assert.deepEqual(m.calls.map(c => c[1].p_month), ['2026-10-01', '2026-10-01'], 'another month is only that month')
})
test('Athena: two that fit are put on the screen, and a name nobody has isn’t explained', async () => {
  const two = [...TEAM, row('Gus Hardy', { id: 'gus-hardy' })], d = deskWith((fn, a) => (fn === 'pay_team' ? { month: a.p_month, real: true, people: two } : good(fn, a)), 'what does gus make'); assert.match((await ask(d, 'Gus Hale', 'gus')).error, /More than one person fits/); assert.deepEqual(d.cards[0].rows.map(r => r.ref), ['team:gus-hale', 'team:gus-hardy']); assert.ok(!d.calls.some(c => c[0] === 'pay_agent'), 'nobody is opened before it’s clear who')
  const tapped = deskWith((fn, a) => (fn === 'pay_team' ? { month: a.p_month, real: true, people: two } : good(fn, a)), 'Gus Hardy', { pick: 'team:gus-hardy' }); await ask(tapped, 'Gus Hardy', 'gus'); assert.equal(tapped.calls[1][1].p_who, 'gus-hardy')
  const o = deskWith(good, 'what does nadia make'), no = (await ask(o, 'Nadia Cole', 'nadia')).error; assert.match(no, /^Nobody whose pay they can see is called that\./); assert.match(no, /Another Team Leader, Ohvara’s owner or somebody who left: “I can’t see that one\.”/); assert.doesNotMatch(no, /Nadia/, 'and she isn’t told that it is one')
})
test('Athena: the database says no at that moment, and so does she', async () => {
  for (const code of ['42501', 'off']) assert.match((await ask(deskWith(() => ({ code }), 'what does gus make'), 'Gus Hale', 'gus')).error, /I can only see your own pay/)
  assert.match((await ask(deskWith((fn, a) => (fn === 'pay_agent' ? { code: 'who' } : good(fn, a)), 'what does gus make'), 'Gus Hale', 'gus')).error, /I can’t see that one/); assert.match((await ask(deskWith(() => ({ code: '22023' }), 'gus in 2019'), 'Gus Hale', 'gus', '2019-01')).error, /too far away/); assert.match((await ask(deskWith(() => ({ code: 'XX000' }), 'gus'), 'Gus Hale', 'gus')).error, /didn’t work/)
  assert.match((await runTool({ ...deskWith(good, 'what does gus make'), f: { ...LEADS, team: null } }, 'team_pay', { name: 'Gus Hale', said: 'gus', month: '' })).error, /no such tool/)
})
test('Athena: nothing in her facts a leader doesn’t see, even if it were sent', () => {
  const sent = page({ items: [deal('d1', { first: 'Rosa', last1: 'M', num: 'QX-7731', owed: 45, held: 99 })], paid: [{ id: 'p1', on: '2026-12-11', slip: '2026-12-10', amt: 77, kind: 'own', entry: 'advance', carrier: 'Acorn Life', product: 'Level Term', ap: 500, first: 'Theo', held: 8.55 }, { id: 'p2', on: '2026-12-12', amt: -60, kind: 'own', entry: 'chargeback', carrier: 'Acorn Life' }], real: { open: true, here: true, balance: -321, reserve: 654, debt: 987 }, looks: [{ by: 'Helper', why: 'asked' }] })
  const t = JSON.stringify(agentPay(sent, null)); assert.doesNotMatch(t, /Rosa|Theo|QX-7731|\$45\b|\$99\b|8\.55|321|654|987|Helper/); assert.match(t, /\$60 taken back/); assert.match(JSON.stringify(teamPay({ month: '2026-12-01', real: false, people: TEAM })), /isn’t shown to anybody on the team yet/)
})

// ── every line that promised the opposite ─────────────────────────────────────────────────────────────────────────────────────────
test('Help, search and the admin’s switch say it the way it is now', () => {
  const h = (id, c) => helpFor({ known: true, pay: true, ...c }).find(x => x.id === id)?.a; assert.ok(h('paywho', { member: true }).startsWith(SEES_WHAT.member)); assert.match(h('payteam', { leader: true, house: true }), /tap Team.*without an Ohvara account.*don’t see another Team Leader’s pay, or anybody’s balance, reserve or what they owe\.$/); for (const c of [{ member: true }, { leader: true }, {}]) assert.equal(h('payteam', c), undefined, JSON.stringify(c))
  const f = c => agentIndex(c).find(e => e.id === 'p-pay-team'); assert.equal(f({ pay: true, payTeam: true }).to.split('?')[1], 'who=team'); assert.ok(!f({ pay: true }) && !f({ payTeam: true }))
  assert.match(SEES_THEM.member, /^They, their Team Leaders and Ohvara’s owner\. Only the agent sees the balance and reserve\.$/); const admin = read('./template/PayAdmin1243.jsx'); assert.doesNotMatch(admin, /see their overrides there too/); assert.match(admin, /Team Leaders open every agent’s there too, without balances, reserves or clients’ names, and never another leader’s/)
})
test('a leader’s page is only ever asked for as a leader’s copy, with no reason, and an admin’s whole page only with one', () => {
  const hook = read('./hooks/payReal1243.js'), see = read('./template/SeePay1286.jsx'), all = hook + see + read('./template/PayTeam1286.jsx') + read('./lib/payTeam1286.js'); assert.match(hook, /'pay_team'/); assert.match(hook, /'pay_agent'/); assert.doesNotMatch(see + read('./template/PayTeam1286.jsx'), /pay_look|\.look\(/); assert.doesNotMatch(all, /\bbalance\b.*=|\.owed|\.held|\.reserve|\.last1/)
})
test('Eterna’s door: money that only moves between a balance, a reserve and a debt isn’t a deal being paid, so a leader’s copy can leave it out', () => {
  const line = x => ({ 'Processed At': '12/16/2026', 'Entry Type': 'Advance', 'Policy #': 'AM1234567', 'Writing Agent': 'Ana Agent', 'Commission Type': 'Personal', Carrier: 'Acorn', Product: 'Level Term', 'Annual Premium': '$1,200.00', 'Gross Amount': '$720.00', 'Commission Change': '$648.00', 'Reserve Change': '$72.00', ...x })
  const one = x => readPay({ type: 'slips', run: '2026-12-25-0800', agent: 'Ana Agent', range: 'Last 60 days', total: 1, rows: [line(x)] }, '2026-12-25', [{ id: 'u1', name: 'Ana Agent', aliases: [], npn: '1055001' }]).slips[0], short = x => { const s = one(x); return [s.kind, s.entry, s.gross ?? null, s.paid] }
  assert.deepEqual(short({}), ['own', 'advance', 720, 648]); assert.deepEqual(short({ 'Entry Type': 'Chargeback', 'Gross Amount': '-$720.00', 'Commission Change': '$0.00', 'Reserve Change': '-$720.00' }), ['own', 'chargeback', -720, 0], 'taken back out of the reserve is still a deal that was taken back')
  for (const w of ['Debt Transfer', 'Debt Payment', 'Reserve', 'Reserve Release', 'Balance Transfer', 'Rolled up debt', 'Roll-over', 'Repayment', 'Amount owed']) { assert.deepEqual(short({ 'Entry Type': w }), ['own', 'other', null, 648], w); assert.deepEqual(short({ 'Commission Type': `Override ${w}` }).slice(0, 2), ['override', 'other'], w) }
  for (const w of ['Advance', 'Personal', 'As Earned', 'Renewal', 'Trail Bonus', 'Power Life', 'Follow up', 'Tower Shield']) assert.equal(moved(entryOf(w), w), false, w)
  // the same line read before this rule stays the same line: Eterna’s own amount is in what tells them apart
  assert.match(one({ 'Entry Type': 'Debt Transfer' }).same, /\|720\|648\|72$/)
})
test('no colours of its own', () => assert.doesNotMatch(read('./template/payTeam1286.css'), /#[0-9a-f]{3,8}\b|rgba?\(/i))
