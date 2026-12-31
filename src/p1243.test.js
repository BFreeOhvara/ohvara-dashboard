// P1243 — the Pay page: its words and calendar, the pay door, Athena's own-pay-only answers, and what must never be in this repo.
// The database side is scripts/p1243-pay.mjs (every permission, the math, who sees what), the screens scripts/p1243-walk.mjs.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, globSync, readFileSync, readdirSync } from 'node:fs'
import { asksOf, daysOf, dayWord, farMonth, fitWord, money, monthWord, nameOf, noOf, outsOf, paidWord, shiftMonth, tile, totalOf, unsureOf, whenOf, whyOf } from './lib/pay1243.js'
import { amount, entryOf, readPay, whose } from './lib/payDoor1243.js'
import { botText } from './lib/doorText1237.js'
import { handle, sha256 } from '../supabase/functions/eterna-door/core.js'
import { pay } from '../supabase/functions/athena/figures.js'
import { toolsFor, runTool } from '../supabase/functions/athena/tools.js'
import { systemText } from '../supabase/functions/athena/core.js'
import { agentIndex } from './template/findIndex.js'
import { helpFor } from './template/helpFaq.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8').replaceAll('\r', '')
const est = (net, x = {}) => ({ pct: 80, adv: 75, how: 'advance', hold_pct: 10, gross: net + 60, hold: 60, net, checked: true, ...x })
const deal = (key, x) => ({ key, kind: 'own', state: 'pending', carrier: 'Acorn Life', product: 'Level', ap: 1000, sold: '2026-12-10', draft: '2026-12-14', slip: '2026-12-16', pay: '2026-12-17', how: 'expected', est: est(540), amt: 540, ...x })
const D = {
  on: true, month: '2026-12-01', today: '2026-12-15', me: { set: true, now: { level: 80, program: 'Limitless' } }, timing: { days: 2, sure: true }, fit: [{ carrier: 'Acorn Life', ok: true, n: 9, close: 99.6 }, { carrier: 'Birch', ok: false, n: 4, close: 61, fails: 'less', grid: true }], looks: [],
  sums: { paid: 300, expected: 1080, late: 1, unsure: 1 },
  items: [deal('a', { first: 'Rosa', last1: 'M' }), deal('b', { first: 'Al', last1: 'B' }), deal('c', { how: 'late', pay: '2026-12-03', first: 'Kay' }), deal('d', { how: 'out', state: 'declined', on: '2026-12-12', word: 'UW DECLINED', eterna: true }), deal('e', { how: 'unsure', no: 'product', product: undefined, est: undefined, amt: undefined, said: 'whole life thing' }),
    deal('f', { how: 'unsure', no: 'less', carrier: 'Birch', est: undefined, amt: undefined }), deal('g', { state: 'twice' }), deal('o', { kind: 'override', who: 'Ben C.', est: { pct: 8, of: 'ap', hold_pct: 5, gross: 80, hold: 4, net: 76 }, amt: 76, pay: '2026-12-21', product: undefined }), deal('h', { how: 'paid', first: 'Tom' })],
  paid: [{ id: 'h', key: 'h', on: '2026-12-08', amt: 700, kind: 'own', entry: 'advance', carrier: 'Acorn Life', ap: 1000, first: 'Tom', by: 'me', said: 540 }, { id: 'x', on: '2026-12-08', slip: '2026-12-07', amt: -400, kind: 'own', entry: 'chargeback', carrier: 'Acorn Life', by: 'eterna' }],
}

test('one number a day in each view', () => {
  assert.equal(daysOf(D, 'pay')['2026-12-17'].n, 1080); assert.equal(daysOf(D, 'pay')['2026-12-17'].rows.length, 4) // two with a number, two without
  assert.equal(daysOf(D, 'paid')['2026-12-08'].n, 300); assert.equal(daysOf(D, 'pay')['2026-12-21'].n, 76)
  assert.equal(daysOf(D, 'sold')['2026-12-10'].n, 7000, 'overrides and deals counted twice aren’t AP they submitted'); assert.equal(daysOf(D, 'draft')['2026-12-14'].n, 6000, 'a declined one doesn’t draft')
  assert.equal(totalOf(D, 'paid', '2026-12-01').n, 300); assert.equal(totalOf(D, 'paid', '2026-11-01').count, 0); assert.ok(daysOf({ items: [deal('z', { how: 'unsure', no: 'carrier', est: undefined })] }, 'pay')['2026-12-17'].soft)
})
test('what fell through is out of the estimate and says why', () => {
  assert.ok(!daysOf(D, 'pay')['2026-12-17'].rows.some(i => i.key === 'd')); assert.deepEqual(outsOf(D).map(i => i.key), ['d'])
})
test('the reason under every number', () => {
  assert.equal(whyOf(D.items[0]), '$1,000 a year x 80% for this product x 75% up front, less 10% held = $540'); assert.equal(whyOf(deal('q', { est: est(580, { adv: 72.5, hold_pct: 0 }) })), '$1,000 a year x 80% for this product x 72.5% up front = $580'); assert.equal(whyOf(deal('q', { ap: 1234.56, est: est(74.07, { how: 'monthly', adv: 8.33 }) })), '$1,234.56 a year x 80% for this product, paid over 12 months, less 10% held = $74.07 a month')
  assert.match(whyOf(D.items[7]), /^\$[\d,.]+ AP x 8%, less 5% held = \$76$/); assert.equal(nameOf(D.items[7]), 'Your override on Ben C.')
  assert.match(whenOf(D.items[0], D), /First draft Dec 14\. It should land about Dec 17, the next working day after Eterna’s slip\.$/); assert.match(whenOf(D.items[0], { ...D, timing: { sure: false } }), /best guess/)
})
test('no number: the words the prompt asked for, with the reason', () => {
  assert.deepEqual(noOf(D.items[5]), ['No number on this one', 'Eterna has paid less than its own grid on these, so we don’t guess.']); assert.match(noOf(D.items[4])[1], /whole life thing/); assert.equal(noOf(D.items[0]), null)
})
test('asks only what changes something, late ones first', () => { assert.deepEqual(asksOf(D).map(a => [a.i.key, a.ask]), [['c', 'late'], ['e', 'product']]) })
test('small words', () => {
  assert.equal(tile(1600.5), '$1,601'); assert.equal(tile(12340), '$12.3k'); assert.equal(tile(-420.5), '-$421'); assert.equal(tile(125000), '$125k'); assert.equal(money(-0.5), '-$0.50'); assert.equal(monthWord('2026-12-01'), 'December 2026'); assert.equal(shiftMonth('2026-12-01', 1), '2027-01-01'); assert.equal(shiftMonth('2026-01-01', -1), '2025-12-01')
  assert.equal(dayWord('2027-01-04', '2026-12-25'), 'Jan 4, 2027'); assert.equal(fitWord(D.fit[0]), '99.6% close on 9 real payments'); assert.equal(paidWord(D.paid[1], D.today), 'Eterna took this back · Eterna’s slip Dec 7'); assert.match(paidWord(D.paid[0], D.today), /You said it paid · we’d said \$540\.00/)
})

// ── what Eterna paid, through the Eterna door (P1284: one door, one key) ────────────────────────────────────────────────────────────────────────────────────────────────────────────
const PPL = [{ id: 'u1', name: 'Ana Agent', aliases: ['Ana Maria Agent'], npn: '1055001' }], TODAY = '2026-12-25'
const row = (x = {}) => ({ 'Processed At': '12/16/2026 4:10 PM', 'Entry Type': 'Advance', 'Policy #': 'AM1234567', 'Writing Agent': 'Ana Agent', 'Commission Type': 'Personal', Carrier: 'Acorn', Product: 'Level (50-80)', Client: 'Rosa Marin', 'Annual Premium': '$1,200.00', 'Gross Amount': '$720.00', 'Commission Change': '$648.00', 'Reserve Change': '$72.00', ...x })
const drop = (rows, x = {}) => readPay({ type: 'slips', run: '2026-12-25-0800', agent: 'Ana Agent', range: 'Last 60 days', total: rows.length, rows, ...x }, TODAY, PPL)
test('money the way Eterna writes it', () => { assert.equal(amount('$1,240.15'), 1240.15); assert.equal(amount('(318.45)'), -318.45); assert.equal(amount('-$318.45'), -318.45); assert.equal(amount('$0.00'), 0); assert.equal(amount('n/a'), null); assert.equal(amount('12/16'), null); assert.equal(entryOf('RCB'), 'chargeback'); assert.equal(entryOf('As Earned'), 'monthly'); assert.equal(entryOf('Bank payout'), 'payout'); assert.equal(entryOf('Advance'), 'advance'); for (const w of ['Renewal', 'Trail', 'Bonus', 'Adjustment']) assert.equal(entryOf(w), 'other', w); assert.equal(entryOf('Initial'), 'advance'); assert.equal(amount('450.00-'), -450); assert.equal(amount('−450.00'), -450); assert.equal(amount('–'), null) })
test('one line: kept, and never the client', () => {
  const r = drop([row()]); assert.equal(r.agent, 'u1'); assert.equal(r.sure, true); assert.deepEqual({ ...r.slips[0], same: 0 }, { same: 0, day: '2026-12-16', kind: 'own', entry: 'advance', car: 'Acorn', paid: 648, reserve: 72, num: 'AM1234567', prod: 'Level (50-80)', ap: 1200, gross: 720, rate: null, split: null }); assert.doesNotMatch(JSON.stringify(r), /Rosa|Marin/)
  const s = drop([row({ 'Product %': '90%', 'Split %': '50.00 %' })]).slips[0]; assert.deepEqual([s.prod, s.rate, s.split], ['Level (50-80)', 90, 50], '“Product” and “Product %” are two columns')
})
test('an override keeps the carrier and the amount, nothing that gives away somebody’s level', () => {
  for (const x of [{ 'Writing Agent': 'Ben Mate', 'Commission Type': 'Override Gen 1' }, { 'Commission Type': 'Override 15 pts' }]) { const r = drop([row(x)]), s = r.slips[0]; assert.equal(s.kind, 'override'); assert.equal(r.sure, false, 'and it doesn’t say whose page it is'); assert.deepEqual(Object.keys(s).sort(), ['car', 'day', 'entry', 'kind', 'paid', 'reserve', 'same']) }
})
test('somebody who isn’t on Ohvara’s list: nothing is looked at', () => { const r = drop([row()], { agent: 'Ben Mate' }); assert.equal(r.slips.length, 0); assert.match(r.note, /isn’t on the list/); assert.equal(whose('Ana Maria Agent', PPL).id, 'u1'); for (const n of ['Ana', 'Ana Marsh', '', null]) assert.equal(whose(n, PPL), null, String(n)) })
test('private numbers refuse the whole message', () => { assert.equal(drop([row({ SSN: '1' })]).status, 422); assert.equal(drop([row(), row({ Product: '123-45-6789' })]).status, 422); assert.equal(drop([row({ 'Bank Account': '1' })]).status, 422) })
test('two equal lines have one mark: they’re counted where they’re saved, so a line that came in twice shows', () => { const r = drop([row(), row()]); assert.equal(r.slips.length, 2); assert.equal(r.slips[0].same, r.slips[1].same) })
test('lines it can’t read are counted, not guessed', () => { assert.equal(drop([row(), row({ 'Commission Change': 'soon' })]).left_out, 1); assert.equal(drop([row({ 'Processed At': 'x' })]).status, 400); assert.equal(drop('x').status, 400); assert.equal(readPay({ type: 'contracting', run: 'abcd', rows: [] }, TODAY, PPL).status, 400) })
test('balances: only the people on the list', () => { const r = readPay({ type: 'balances', run: '2026-12-25-0800', rows: [{ Agent: 'Ana Agent', 'Commission Balance': '($50.00)', Reserve: '$412.50', 'Carrier Debt': '$0.00' }, { Agent: 'Ben Mate', 'Commission Balance': '$9.00' }] }, TODAY, PPL); assert.deepEqual(r.balances, [{ agent: 'u1', balance: -50, reserve: 412.50, debt: 0 }]); assert.equal(r.left_out, 1)
  const two = readPay({ type: 'balances', run: '2026-12-25-0801', rows: [{ Agent: 'Ana Agent', 'Commission Balance': '$1.00' }, { Agent: 'Agent, Ana', 'Commission Balance': '$2.00' }] }, TODAY, PPL); assert.deepEqual([two.balances.length, two.left_out], [0, 2], 'on the list twice: it could be either of the two') })
const KEY = `edoor_${'a'.repeat(64)}`
const door = async (who = { on: true, people: [{ id: 'u1', name: 'Ana Agent', all: false, read: true }] }) => {
  const h = await sha256(KEY), calls = [], over = [], deps = { over: async (...a) => { over.push(a); return false }, rpc: async (fn, a) => { calls.push([fn, a]); return fn === 'door_open' ? (a.p_hash === h ? { team: 't', on: true, day: TODAY } : null) : fn === 'pay_ask' ? who : { ok: true, result: 'saved' } } }
  return { calls, over, send: (body, auth = `Bearer ${KEY}`) => handle(deps, { auth, raw: JSON.stringify(body), ip: '1' }) }
}
test('the bot’s one key, the switch, and only a hash of the line is kept', async () => {
  const d = await door(); assert.equal((await d.send({ type: 'payments' }, 'Bearer nope')).status, 401); assert.equal((await d.send({ type: 'payments' }, `Bearer epay_${'a'.repeat(64)}`)).status, 401)
  assert.deepEqual((await d.send({ type: 'payments' })).body.read, [{ agent: 'Ana Agent', range: 'Last 60 days' }]); assert.equal(d.over.at(-1)[0], 'eterna-door-pay', 'a page a person: its own count, so payments never use up the Agents page’s')
  await d.send({ type: 'slips', run: 'run-1', agent: 'Ana Agent', range: 'Last 60 days', total: 1, rows: [row()] }); const t = d.calls.at(-1); assert.equal(t[0], 'pay_take'); assert.match(t[1].p_run, /^run-1:u1:1:[0-9a-f]{8}$/); assert.match(t[1].p.slips[0].same, /^[0-9a-f]{40}$/); assert.doesNotMatch(JSON.stringify(t), /Rosa/); assert.deepEqual([t[1].p.agent, t[1].p.range, t[1].p.total, t[1].p.run], ['u1', 'last', 1, 'run-1'])
  const off = await door({ on: false, people: [] }); for (const type of ['payments', 'slips', 'balances']) assert.equal((await off.send({ type, run: 'run-2', agent: 'Ana Agent', rows: [row()] })).status, 409, type); assert.ok(!off.calls.some(c => c[0] === 'pay_take'))
})
test('whose to read: only today’s, the owner’s own page is said, and two of one name are neither', async () => {
  const d = await door({ on: true, people: [{ id: '1', name: 'Bo Owner', owner: true, all: true, read: true }, { id: '2', name: 'Sam Same', read: true }, { id: '3', name: 'sam  same', read: true }, { id: '4', name: 'Done Today', read: false }, { id: '5', name: '', read: true }] })
  assert.deepEqual((await d.send({ type: 'payments' })).body.read, [{ agent: 'Bo Owner', range: 'All time', page: 'yours' }]); const r = await d.send({ type: 'slips', run: 'run-1', agent: 'Sam Same', range: 'All time', total: 1, rows: [row({ 'Writing Agent': 'Sam Same' })] }); assert.match(r.body.result, /isn’t on the list/); assert.ok(!d.calls.some(c => c[0] === 'pay_take'))
  assert.equal((await d.send({ type: 'slips', run: 'run-1', agent: 'Bo Owner', range: 'Last 60 days', total: 0, rows: [] })).status, 400, 'the first time it has to be all time')
})
test('a page that isn’t theirs is refused whole; a middle name is still them', () => {
  const r = drop([row(), row({ 'Writing Agent': 'Ben Mate', 'Commission Type': 'Own' })]); assert.equal(r.status, 422); assert.match(r.error, /somebody else/); assert.equal(r.slips, undefined)
  for (const t of ['Personal', '']) assert.equal(drop([row({ 'Writing Agent': 'Ben Mate', 'Commission Type': t })]).status, 422, t || 'no type')
  for (const w of ['Ana Q. Agent', 'Agent, Ana', 'ANA  AGENT', 'Ana Agent Jr.', 'Ána Agent']) { const r = drop([row({ 'Writing Agent': w })]); assert.equal(r.slips?.[0].kind, 'own', w); assert.equal(r.sure, true, w) }
  assert.equal(drop([row({ 'Writing Agent': 'Ben Mate', 'Commission Type': 'Override' })]).slips[0].kind, 'override'); assert.equal(drop([row({ 'Commission Type': 'General' })]).slips[0].kind, 'own')
  for (const k of ['Writing Agent', 'Commission Type']) { const x = row(); delete x[k]; const r = drop([x]); assert.equal(r.status, 400, k); assert.match(r.error, /nobody can tell whose page/) }
})
test('one line is one, however the day, the time and the number are written', () => {
  const same = o => drop([row(o)]).slips[0].same, a = same(); for (const o of [{ 'Processed At': row()['Processed At'].replace(/ .*/, '') }, { 'Policy #': row()['Policy #'].toLowerCase() }, { 'Policy #': `${row()['Policy #'].slice(0, 2)}-${row()['Policy #'].slice(2)}` }]) assert.equal(same(o), a, JSON.stringify(o)); assert.notEqual(same({ 'Commission Change': '$1.00' }), a)
})
test('a long page in two parts under one run name: both are kept, and either part again changes nothing', async () => {
  const d = await door(), run = 'x'.repeat(40), send = (rows, part) => d.send({ type: 'slips', run, agent: 'Ana Agent', range: 'Last 60 days', total: 2, part, parts: 2, rows })
  await send([row()], 1); await send([row({ 'Policy #': 'ZZ99' })], 2); await send([row()], 1); const runs = d.calls.filter(c => c[0] === 'pay_take').map(c => c[1].p_run); assert.notEqual(runs[0], runs[1]); assert.equal(runs[0], runs[2]); assert.ok(runs[0].length + 34 <= 100, 'fits with a real id'); assert.equal((await send([row()], 3)).status, 400)
})
test('the bot’s instructions: comp level, product and payments only where Pay is on, and every other “never send” stays', () => {
  const all = { policies: true, documents: true }, off = botText('https://x/y', all), on = botText('https://x/y', { ...all, pay: true, payments: true }), half = botText('https://x/y', { ...all, pay: true })
  assert.match(off, /Never send anybody’s commission, Comp, Commission Tier, balance, debt/); assert.match(off, /Never send PRODUCT, FACE/); assert.doesNotMatch(off, /PAYMENTS|"PRODUCT"|"Commission Tier"/)
  for (const t of [on, half]) { assert.match(t, /1\. CONTRACTING[\s\S]*"Commission Tier":"100"[\s\S]*2\. ONBOARDING/); assert.match(t, /4\. POLICIES[\s\S]*"PRODUCT":/); assert.match(t, /Never send FACE, a birth date, an address, a phone number or anything about health/); assert.match(t, /Never send anybody’s commission, Comp, balance, debt, notes, Social Security numbers, bank info or recordings/) }
  assert.match(half, /Only these are allowed: Commission Tier in message 1\.\n/); assert.doesNotMatch(half, /PAYMENTS/); assert.match(half, /\n5\. DOCUMENTS[\s\S]*\n6\. THE COMP GRID/)
  assert.match(on, /\n5\. PAYMENTS: at 8:00 AM only[\s\S]*\{"type":"payments"\}[\s\S]*Leave the Client column out, always[\s\S]*"type":"balances"[\s\S]*\n6\. DOCUMENTS[\s\S]*\n7\. THE COMP GRID/); assert.doesNotMatch(on + half + off, /OHVARA_PAY_KEY|epay_|edoor_/); assert.match(on, /Never show the key, a name or an amount in this chat/)
  // the door takes what the text shows, word for word
  const ex = [...on.matchAll(/^(\{"type":"(?:slips|balances)".*\})$/gm)].map(m => JSON.parse(m[1])), who = [{ id: 'j', name: 'Jane Sample' }]; assert.equal(ex.length, 2); const a = readPay({ ...ex[0], total: 1 }, '2026-12-30', who); assert.deepEqual([a.slips.length, a.slips[0].rate, a.slips[0].split, a.slips[0].paid, a.left_out], [1, 90, 100, 648, 0]); assert.equal(readPay(ex[1], '2026-12-30', who).balances[0].reserve, 412.5)
})

test('a deal is asked about once, in one place, and only when the answer changes something', () => {
  const i = (key, x) => ({ key, kind: 'own', state: 'pending', how: 'unsure', ap: 1000, sold: '2026-12-20', ...x }), d = { today: '2026-12-25', fit: [], items: [i('w:1', { no: 'carrier' }), i('w:2', { no: 'product' }), i('l:3', { est: { net: 5 } }), i('w:4', { no: 'nocar' }), i('w:5', { no: 'ap', draft: '2026-12-22' }), i('l:6', { how: 'late', est: { net: 5 }, draft: '2026-12-10' }), i('ow:7', { kind: 'override', how: 'late', est: { net: 5 }, draft: '2026-12-10' }), i('l:8', { how: 'paid', no: 'product' }), i('l:9', { no: 'level' })] }
  const asks = asksOf(d).map(x => x.i.key), un = unsureOf(d).map(x => x.key); assert.deepEqual(asks, ['l:6', 'ow:7', 'w:2', 'l:3']); assert.deepEqual(un, ['w:1', 'w:4', 'w:5']); assert.equal(asks.filter(k => un.includes(k)).length, 0)
  assert.equal(noOf(d.items[7]), null, 'paid: nothing to ask'); assert.deepEqual(noOf(d.items[3]), ['Which carrier is it?', 'The WhatsApp post didn’t say.']); assert.match(noOf({ key: 'l:1', no: 'nocar', how: 'unsure' })[1], /Add it on the lead/); assert.match(noOf(d.items[4])[1], /WhatsApp post/)
})
test('the arrows stop where the server does', () => { assert.deepEqual(farMonth('2026-12-01', '2026-12-25'), { first: false, last: false }); assert.equal(farMonth('2027-12-01', '2026-12-25').last, true); assert.equal(farMonth('2027-11-01', '2026-12-25').last, false); assert.equal(farMonth('2024-12-01', '2026-12-25').first, true) })
test('a narrow tile never says more than five characters; the day has the exact number', () => { for (const n of [0, 7, 328.05, 999.49, 999.5, 1920, 9949, 9950, 12345.67, 99999, 250000, -328, -1920, -9000]) assert.ok(tile(n, true).length <= 5, `${n} → ${tile(n, true)}`); assert.equal(tile(1920, true), '$1.9k'); assert.equal(tile(1920), '$1,920'); assert.equal(tile(999.5, true), '$1k') })

test('a payment on a deal that fell through later says some may be taken back; Eterna taking it back doesn’t say it twice', () => {
  assert.equal(paidWord({ by: 'me', amt: 594, entry: 'advance', fell: { state: 'lapsed', on: '2026-12-24' } }, '2026-12-25'), 'You said it paid · Lapsed Dec 24, so Eterna may take some of it back'); assert.match(paidWord({ slip: '2026-12-20', amt: 594, entry: 'advance', fell: { state: 'back' } }, '2026-12-25'), /Charged back, so Eterna may/); assert.equal(paidWord({ entry: 'chargeback', amt: -300, fell: { state: 'back' } }, '2026-12-25'), 'Eterna took this back')
})

// ── Athena ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('Athena: only somebody with the page has the word pay', () => {
  const about = f => toolsFor(f).find(t => t.name === 'numbers').input_schema.properties.about.enum, pages = f => toolsFor(f).find(t => t.name === 'open_page').input_schema.properties.page.enum
  assert.ok(!about({}).includes('pay') && !pages({}).includes('p-pay')); assert.ok(about({ pay: true }).includes('pay') && pages({ pay: true }).includes('p-pay')); assert.ok(!about({}).includes('pay'), 'the shared list isn’t changed')
  const f = { name: 'Ana', products: {} }; assert.doesNotMatch(systemText(f), /Their pay:/); assert.match(systemText({ ...f, pay: true }), /You only have their own\.[\s\S]*I can only see your own pay/); assert.ok(!toolsFor({ pay: true }).some(t => t.name === 'team_pay'), 'nobody else’s for an agent (P1286)')
})
test('Athena: reads my_pay as the person, says estimate, and why a deal has no number', async () => {
  const calls = [], desk = { f: { pay: true, tz: 'America/Chicago' }, db: { rpc: async (fn, a) => { calls.push([fn, a]); return { ...D, month: a?.p_month || D.month } } }, history: [], text: 'when do i get paid' }
  const r = await runTool(desk, 'numbers', { about: 'pay' }); assert.deepEqual(calls.map(c => c[0]), ['my_pay', 'my_pay']); assert.equal(calls[1][1].p_month, '2027-01-01')
  assert.match(r.this_month, /\$300 paid so far, and about \$1,080 more expected \(an estimate\)/); assert.match(r.coming[0], /Rosa M\., Acorn Life: about \$540 around .*x 80% for this product x 75% up front, less 10% held = \$540/); assert.match(r.no_number.join(), /paid less than its own grid/); assert.match(r.dropped_out[0], /Declined Dec 12/); assert.match(r.remember, /estimate/)
  assert.match((await runTool({ ...desk, f: { tz: 'x' } }, 'numbers', { about: 'pay' })).error || '', /one of/); assert.match(pay(null).pay_page, /Not on/); assert.match(r.who_sees_this, /^Them, their Team Leaders and Ohvara’s owner\. They see their comp level, .* not their balance or reserve\. If somebody at Ohvara/); assert.match(r.eterna_balance, /^not here/)
})

// ── plugged in, and only for them ──────────────────────────────────────────────────────────────────────────────────────────────
test('search and Help know it only when it’s on', () => {
  const has = pay => agentIndex({ pay }).some(e => e.id === 'p-pay'); assert.ok(has(true) && !has(false)); const h = c => helpFor({ known: true, ...c }).filter(x => /^pay/.test(x.id)).length; assert.equal(h({ pay: true }), 3); assert.equal(h({}), 0)
})
test('it never reads as money Ohvara owes, and everything not paid says estimate', () => {
  const s = read('./template/Pay1243.jsx'); assert.match(s, /Eterna and the carriers pay \{readOnly \? 'them' : 'you'\}, not Ohvara/); assert.doesNotMatch(s + read('./lib/pay1243.js'), /Ohvara (will|owes|pays) /i); assert.match(s, /Expected <em>estimate<\/em>/)
})
test('no colours of its own', () => assert.doesNotMatch(read('./template/pay1243.css'), /#[0-9a-f]{3,8}\b|rgba?\(/i))
// Eterna's grid, rules and payments go straight into the database. This repo is public.
test('nothing of Eterna’s is in this repo', () => {
  for (const f of readdirSync(new URL('../supabase/migrations/', import.meta.url)).filter(f => Number(f.slice(0, 3)) >= 394)) assert.doesNotMatch(read(`../supabase/migrations/${f}`), /insert into (public\.)?pay_(rates|rules|proof|carriers)\b[^;]*\bvalues\b/i, f)   // P1229: a function may save rates the door was given; a file never carries one
})

// Not even as an example: on Dec 25 four real amounts were in the samples and tests. Checked on a PC that has the private notes.
const NOTES = new URL('../../obsidian-mind/brain/ohvara/saint-imperial/', import.meta.url)
const cents = t => (t.replace(/(\d),(?=\d{3})/g, '$1').match(/(?<![\d.])\d{2,6}\.\d{2}(?!\d)/g) || []).filter(n => !n.endsWith('.00'))
// (the bot’s instructions in there are our own text: the amounts in their examples are made up)
test('no amount somebody was really paid is in the pay files', { skip: !existsSync(NOTES) && 'the private notes aren’t on this computer' }, () => {
  const real = new Set(['', 'eterna-pay/'].flatMap(d => readdirSync(new URL(d, NOTES)).filter(f => /\.(md|csv)$/.test(f) && !/Instructions/.test(f)).flatMap(f => cents(readFileSync(new URL(d + f, NOTES), 'utf8'))))); assert.ok(real.size > 20)
  const files = globSync(['{src,scripts,supabase}/**/*{1243,1284}*', 'supabase/functions/eterna-door/*', 'src/lib/doorText1237.js', 'supabase/functions/athena/*.js']); assert.ok(files.length > 15, String(files.length))
  for (const f of files) assert.deepEqual(cents(readFileSync(f, 'utf8')).filter(n => real.has(n)), [], f)
})
