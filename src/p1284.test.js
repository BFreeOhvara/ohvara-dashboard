// P1284 — Pay from Eterna: a number for every carrier in the comp grid and what it's worth, the level, product and payments that come in by
// themselves, the owner's own page, and Submit a deal's product list. Every name and number here is made up.
// The database side: scripts/p1284-pay.mjs. The door and the bot's text: src/p1243.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { asksOf, coverOf, daysOf, GRID_WORD, noOf, SEES, SEES_LEVEL, SEES_WHAT, selfOf, selfWord, standOf, standWord, topWord, unsureOf, whenOf, whoOf } from './lib/pay1243.js'
import { pay } from '../supabase/functions/athena/figures.js'
import { runTool } from '../supabase/functions/athena/tools.js'
import { helpFor } from './template/helpFaq.js'
import { ADM, admPageOf, admRoutes, admTitleOf } from './adminshell/paths.js'
import { admRouteOf, ADM_SUBS } from './adminshell/m/admModel.js'
import { adminIndex } from './adminshell/findAdmin.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8').replaceAll('\r', '')
const est = (net, x = {}) => ({ pct: 80, adv: 75, how: 'advance', hold_pct: 10, gross: net + 60, hold: 60, net, checked: true, level: 80, ...x })
const grid = (net, x = {}) => est(net, { checked: false, grid: true, ...x })
const deal = (key, x) => ({ key, kind: 'own', state: 'pending', carrier: 'Acorn Life', product: 'Level', ap: 1000, sold: '2026-12-10', draft: '2026-12-14', slip: '2026-12-16', pay: '2026-12-17', how: 'expected', est: est(540), amt: 540, first: 'Al', ...x })
const FIT = [{ carrier: 'Acorn Life', ok: true, n: 9, close: 99.6, grid: true }, { carrier: 'Birch', ok: false, n: 4, close: 61, fails: 'less', grid: true }, { carrier: 'Cedar', ok: false, n: 2, close: 97, grid: true }, { carrier: 'Dogwood', ok: false, n: 0, self: true, grid: true }, { carrier: 'Elm', ok: false, n: 0 }]
const D = (items, x = {}) => ({ on: true, month: '2026-12-01', today: '2026-12-15', any: true, me: { set: true, now: { level: 80, program: 'Limitless', by: 'eterna' } }, real: { open: true, yes: true, here: false }, timing: { days: 3, sure: true, limit: 2000 }, fit: FIT, looks: [], paid: [], sums: { paid: 0, expected: 1080, unchecked: 540, late: 0, unsure: 0 }, items, ...x })
const self = deal('s', { carrier: 'Dogwood', how: 'self', est: undefined, amt: undefined, self: { year: 900, pct: 90, level: 80 } })

test('a number straight from the grid counts, and a day with nothing checked in it says so', () => {
  const d = D([deal('a'), deal('b', { carrier: 'Cedar', est: grid(540) }), deal('c', { carrier: 'Cedar', est: grid(200), amt: 200, pay: '2026-12-21' })]), t = daysOf(d, 'pay')
  assert.equal(t['2026-12-17'].n, 1080); assert.equal(t['2026-12-17'].grid, false); assert.equal(t['2026-12-21'].n, 200); assert.equal(t['2026-12-21'].grid, true); assert.equal(GRID_WORD, 'From Eterna’s comp grid, not checked yet'); assert.deepEqual(coverOf(d), { have: ['Acorn Life'] })
})
test('the most Eterna pays on one policy: said with “Up to”, and only on the one that hits it', () => {
  assert.equal(topWord(deal('a', { est: grid(1800, { gross: 2000, top: true }) })), 'Eterna pays $2,000 at most up front on one policy.'); assert.equal(topWord(deal('a')), null); assert.match(read('./template/Pay1243.jsx'), /est\??\.top[^\n]*Up to/)
})
test('a carrier that pays its agents itself: the year, never a day, a total or a question', () => {
  const d = D([self]); assert.equal(selfWord(self), 'About $900 for the year. Dogwood pays you itself, so we don’t know when.'); assert.match(selfWord(self, true), /pays them itself/); assert.deepEqual(daysOf(d, 'pay'), {}); assert.equal(asksOf(d).length + unsureOf(d).length, 0); assert.deepEqual(selfOf(d).map(i => i.key), ['s']); assert.equal(whenOf(self, d), 'First draft Dec 14.'); assert.equal(whenOf({ ...self, draft: undefined }, d), null)
})
test('no number, and why, in the prompt’s words', () => {
  const no = (n, x) => noOf(deal('x', { how: 'unsure', est: undefined, amt: undefined, no: n, ...x }))
  assert.deepEqual(no('less'), ['No number on this one', 'Eterna has paid less than its own grid on these, so we don’t guess.']); assert.match(no('carrier', { carrier: 'Oak' })[1], /^Oak isn’t in Eterna’s comp grid/); assert.match(no('rate')[1], /at your level/)
  const two = no('product', { product: undefined, said: 'Family', said_by: 'eterna', choices: ['Family A', 'Family B'] }); assert.equal(two[0], 'Which product is it?'); assert.match(two[1], /^Eterna calls it “Family”, and that fits more than one/); assert.match(no('product', { product: undefined, said: 'fam', choices: ['a', 'b'] })[1], /^You called it/)
  assert.deepEqual(unsureOf(D(['less', 'more', 'carrier', 'rate', 'ap', 'nocar', 'product', 'level'].map((n, i) => deal(`k${i}`, { how: 'unsure', no: n })))).map(i => i.no), ['less', 'more', 'carrier', 'rate', 'ap', 'nocar'])
})
test('how each carrier stands', () => {
  assert.deepEqual(FIT.map(standOf), ['checked', 'fails', 'grid', 'self', 'none']); assert.match(standWord(FIT[0]), /^Checked\. 99\.6% close on 9 real payments/); assert.match(standWord(FIT[1]), /paid less than its own grid/); assert.match(standWord(FIT[2]), /not checked yet\. 97% close on 2 real payments so far/)
})
test('who can see it, said the same on the page, at the comp level question, in Help and by Athena', () => {
  assert.equal(SEES.member, 'You and your Team Leaders can see this page. They don’t see your balance or reserve.'); assert.match(SEES_LEVEL.member, /^You and your Team Leaders/); assert.deepEqual([{ owner: true, leader: true }, { leader: true }, {}].map(whoOf), ['owner', 'leader', 'member'])
  for (const w of [SEES, SEES_LEVEL, SEES_WHAT]) { assert.doesNotMatch(w.member, /nobody/i); assert.doesNotMatch(w.leader + w.owner, /Team Leaders can/) }
  const who = c => helpFor({ known: true, pay: true, ...c }).find(h => h.id === 'paywho').a; assert.ok(who({ member: true }).startsWith(SEES_WHAT.member)); assert.ok(who({ leader: true, member: true }).startsWith(SEES_WHAT.leader))
  assert.match(pay(D([])).who_sees_this, /^Them and their Team Leaders/); assert.match(pay(D([], { leader: true })).who_sees_this, /^Only them\. Nobody on their team/)
  for (const f of ['./template/Pay1243.jsx', './template/PayAdmin1243.jsx', './template/helpFaq.js']) assert.doesNotMatch(read(f), /Not your Team Leader and not your team/)
})
test('the page has the prompt’s own lines', () => {
  const s = read('./template/Pay1243.jsx'); for (const w of ['of this isn’t checked yet', 'from Eterna', 'Your payments come from Eterna.', 'Turn off', 'Eterna shows a different comp level now. Use it?', 'Your deals show up here when you submit one']) assert.ok(s.includes(w), w)
})
test('Athena says what a number is worth, and never works one out', () => {
  const r = pay(D([deal('a', { est: grid(1800, { gross: 2000, top: true }), amt: 1800, carrier: 'Cedar' }), deal('b'), self, deal('c', { how: 'unsure', no: 'less', carrier: 'Birch', est: undefined, amt: undefined })]))
  assert.match(r.this_month, /\$1,080 more expected \(an estimate\)\. \$540 of that isn’t checked/); assert.match(r.coming[0], /from Eterna’s comp grid, not checked yet; Eterna pays \$2,000 at most up front/); assert.doesNotMatch(r.coming[1], /not checked/)
  assert.deepEqual(r.paid_by_the_carrier_itself, ['Al, Dogwood: About $900 for the year. Dogwood pays them itself, so we don’t know when.']); assert.match(r.no_number[0], /less than its own grid/); assert.equal(r.comp_level, '80, Limitless, from Eterna'); assert.match(r.payments_from_eterna, /^on, but nothing/)
  assert.match(pay(D([], { me: { now: { level: 80, program: 'Spark' }, ask: true, eterna: { level: 95 } } })).comp_level, /^80, Spark, they picked it\. Eterna shows 95 now/); assert.match(pay(D([], { real: { open: true, yes: false, here: false } })).payments_from_eterna, /^off/); assert.equal(pay(D([], { real: { open: false } })).payments_from_eterna, undefined)
  const here = pay(D([], { real: { open: true, yes: true, here: true, balance: -12.4, reserve: 80, debt: 5 } })); assert.match(here.eterna_balance, /reserve \$80, they owe carriers \$5/); assert.match(pay(D([])).eterna_balance, /^not here/)
})
test('Athena fills in a product only when that carrier has it', async () => {
  const names = ['Family Choice Plan', 'Family Term'], blank = { first: '', last: '', phone: '', ap: '', carrier: '', product: '', approved: '', draft: '' }
  const fill = async (f, x, list = names) => { const calls = [], desk = { f: { deals: true, ...f }, goes: new Set(), cards: [], did: new Set(), db: { rpc: async (n, a) => { calls.push([n, a]); if (list instanceof Error) throw list; return list } }, text: 'x' }; const r = await runTool(desk, 'submit_deal', { ...blank, first: 'Bo', ...x }); return { r, calls, got: JSON.parse([...desk.goes][0].slice(5)) } }
  let x = await fill({ pay: true }, { carrier: 'Acorn', product: 'family choice plan' }); assert.equal(x.got.product, 'Family Choice Plan'); assert.deepEqual(x.calls, [['my_pay_products', { p_carrier: 'Acorn' }]])
  x = await fill({ pay: true }, { carrier: 'Acorn', product: 'family' }); assert.equal(x.got.product, undefined); assert.ok(!x.r.filled_in.includes('product')); x = await fill({ pay: true }, { carrier: 'Acorn', product: 'Whole life' }); assert.equal(x.got.product, undefined, 'an everyday word isn’t one of theirs')
  x = await fill({ pay: true }, { carrier: 'Oak', product: 'whole life' }, []); assert.equal(x.got.product, 'Whole life', 'a carrier outside the grid keeps the everyday list'); x = await fill({ pay: true }, { carrier: 'Oak', product: 'IUL' }, new Error('no')); assert.equal(x.got.product, 'IUL'); x = await fill({}, { carrier: 'Acorn', product: 'iul' }); assert.equal(x.got.product, 'IUL'); assert.equal(x.calls.length, 0, 'without Pay nothing is asked')
})
test('the owner’s own page: its own address on both sizes, in search only when it’s on, and never a tab', () => {
  assert.equal(ADM.pay, '/admin/pay'); assert.equal(admPageOf('/admin/pay'), 'pay'); assert.equal(admPageOf('/admin/pay/x'), null); assert.equal(admTitleOf('pay'), 'Pay'); assert.ok(admRoutes(false).some(([k, p]) => k === 'pay' && p === '/admin/pay')); assert.ok(ADM_SUBS.includes('pay')); assert.deepEqual((r => [r.tab, r.sub])(admRouteOf('/admin/pay')), ['you', 'pay'])
  const has = pay => adminIndex({ owner: true, pay }).some(e => e.to === '/admin/pay'); assert.ok(has(true)); assert.ok(!has(false)); assert.ok(!has(undefined))
  assert.match(read('./adminshell/useMyPay1284.js'), /usePay\(thisMonth\(\), owner, src\)/, 'another admin is never asked')
})
