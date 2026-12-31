// P1284 — Pay from Eterna: a number for every carrier in the comp grid and what it's worth, the level, product and payments that come in by
// themselves, the owner's own page, and Submit a deal's product list. Every name and number here is made up.
// The database side: scripts/p1284-pay.mjs. The door and the bot's text: src/p1243.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { asksOf, coverOf, daysOf, GRID_WORD, mathWord, nameOf, noOf, paidWord, sameCarrier, SEES, SEES_LEVEL, SEES_WHAT, selfOf, SEES_THEM, selfWord, standOf, standWord, unsureOf, whenOf, whoOf, whyOf } from './lib/pay1243.js'
import { accountOn, fits, isOwner, isTheirs, near, whoIn } from './lib/payWho1284.js'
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
  assert.match(whyOf(deal('a', { ap: 9000, est: grid(1800, { gross: 2000, top: true }) })), /, \$2,000 at most on one policy/); assert.doesNotMatch(whyOf(deal('a')), /at most/); assert.match(read('./template/Pay1243.jsx'), /est\??\.top[^\n]*Up to/)
})
test('a carrier that pays its agents itself: the year, never a day, a total or a question', () => {
  const d = D([self]); assert.equal(selfWord(self), 'About $900 for the year. Dogwood pays you itself, so we don’t know when.'); assert.match(selfWord(self, true), /pays them itself/); assert.deepEqual(daysOf(d, 'pay'), {}); assert.equal(asksOf(d).length + unsureOf(d).length, 0); assert.deepEqual(selfOf(d).map(i => i.key), ['s']); assert.equal(whenOf(self, d), 'First draft Dec 14.'); assert.equal(whenOf({ ...self, draft: undefined }, d), null)
})
test('no number, and why, in the prompt’s words', () => {
  const no = (n, x) => noOf(deal('x', { how: 'unsure', est: undefined, amt: undefined, no: n, ...x }))
  assert.deepEqual(no('less'), ['No number on this one', 'Eterna has paid less than its own grid on these, so we don’t guess.']); assert.match(no('carrier', { carrier: 'Oak' })[1], /^Oak isn’t in Eterna’s comp grid/); assert.match(no('rate')[1], /at your level/)
  const two = no('product', { product: undefined, said: 'Family', said_by: 'eterna', choices: ['Family A', 'Family B'] }); assert.equal(two[0], 'Which product is it?'); assert.match(two[1], /^Eterna calls it “Family”, and that fits more than one/); assert.match(no('product', { product: undefined, said: 'fam', choices: ['a', 'b'] })[1], /^You called it/)
  assert.deepEqual(unsureOf(D(['less', 'more', 'carrier', 'rate', 'ap', 'nocar', 'shared', 'product', 'level'].map((n, i) => deal(`k${i}`, { how: 'unsure', no: n })))).map(i => i.no), ['less', 'more', 'carrier', 'rate', 'ap', 'nocar', 'shared']); assert.match(no('shared')[1], /don’t know your part/)
})
test('how each carrier stands', () => {
  assert.deepEqual(FIT.map(standOf), ['checked', 'fails', 'grid', 'self', 'none']); assert.match(standWord(FIT[0]), /^Checked\. 99\.6% close on 9 real payments/); assert.match(standWord(FIT[1]), /paid less than its own grid/); assert.match(standWord(FIT[2]), /not checked yet\. 97% close on 2 real payments so far/)
})
test('who can see it, said the same on the page, at the comp level question, in Help and by Athena', () => {
  assert.equal(SEES.member, 'You and your Team Leaders can see this page. They don’t see your balance or reserve.'); assert.match(SEES_LEVEL.member, /^You and your Team Leaders/); assert.deepEqual([{ owner: true, leader: true }, { leader: true }, {}].map(whoOf), ['owner', 'leader', 'member'])
  for (const w of [SEES, SEES_LEVEL, SEES_WHAT]) { assert.doesNotMatch(w.member, /nobody/i); assert.doesNotMatch(w.leader + w.owner, /Team Leaders can/) }
  const who = c => helpFor({ known: true, pay: true, ...c }).find(h => h.id === 'paywho').a; assert.ok(who({ member: true }).startsWith(SEES_WHAT.member)); assert.ok(who({ leader: true, member: true }).startsWith(SEES_WHAT.leader))
  assert.match(pay(D([])).who_sees_this, /^Them, their Team Leaders and Ohvara’s owner/); assert.match(pay(D([], { leader: true })).who_sees_this, /^Only them\. Nobody on their team/)
  for (const f of ['./template/Pay1243.jsx', './template/PayAdmin1243.jsx', './template/helpFaq.js']) assert.doesNotMatch(read(f), /Not your Team Leader and not your team/)
})
test('the page has the prompt’s own lines', () => {
  const s = read('./template/Pay1243.jsx'); for (const w of ['of this isn’t checked yet', 'from Eterna', 'Your payments come from Eterna.', 'Turn off', 'Eterna shows a different comp level now. Use it?', 'Your deals show up here when you submit one']) assert.ok(s.includes(w), w)
})
test('Athena says what a number is worth, and never works one out', () => {
  const r = pay(D([deal('a', { est: grid(1800, { gross: 2000, top: true }), amt: 1800, carrier: 'Cedar' }), deal('b'), self, deal('c', { how: 'unsure', no: 'less', carrier: 'Birch', est: undefined, amt: undefined })]))
  assert.match(r.this_month, /\$1,080 more expected \(an estimate\)\. \$540 of that isn’t checked/); assert.match(r.coming[0], /\$2,000 at most on one policy, less 10% held = \$1,800; from Eterna’s comp grid, not checked yet/); assert.doesNotMatch(r.coming[1], /not checked/)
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
test('whatever is missing on a deal, the page has words for it', () => {
  let n = 0; for (const how of ['expected', 'late', 'unsure', 'out', 'self', 'paid']) for (const draft of [undefined, '2026-12-01', '2026-12-20']) for (const pay of [undefined, '2026-12-03', '2026-12-24']) for (const no of [undefined, 'level', 'product', 'ap', 'rate', 'nocar', 'less', 'shared', 'override']) for (const e of [undefined, est(5)]) for (const them of [false, true]) {
    const i = deal('m', { how, draft, pay, no, est: e, product: undefined, self: undefined }), d = D([i]), w = [whenOf(i, d, them), ...(noOf(i, them) || []), nameOf(i, them)].filter(x => x != null); n++; for (const x of w) assert.doesNotMatch(x, /undefined|NaN|null/, JSON.stringify(i))
  }
  assert.equal(n, 1944)
})
test('an admin who helps reads about them, not to them', () => {
  const t = k => noOf(deal('x', { how: 'unsure', no: k, said: 'fam', choices: ['a', 'b'] }), true).join(' '); for (const k of ['nocar', 'ap', 'level', 'product', 'less', 'more', 'shared', 'carrier', 'rate', 'override']) assert.doesNotMatch(t(k), /\byou(r|rs)?\b|\bAdd\b|\b[Pp]ick\b/i, k)
  const m = d => mathWord(D([], d), true); for (const w of [whenOf(deal('x', { draft: undefined }), D([]), true), paidWord({ by: 'me', held: 5, on: '2026-12-01', amt: 1 }, '2026-12-15', true), nameOf(deal('o', { kind: 'override', who: 'Ben C.' }), true), standWord(FIT[3], true), SEES_THEM.member, SEES_THEM.leader, m({})]) assert.doesNotMatch(w, /\byou\b|\byour\b/i, w)
})
test('the math: paid month by month, nothing is said about up front', () => {
  assert.match(mathWord(D([])), /the part of the year Eterna pays up front \(\$2,000 at most on one policy\)/); const m = mathWord(D([], { me: { how: 'monthly' } })); assert.match(m, /one month at a time/); assert.doesNotMatch(m, /up front|\$/)
})
test('one carrier, written longer or shorter', () => {
  assert.ok(sameCarrier('Fidelity Life', 'Fidelity Life Association')); assert.ok(sameCarrier('F&G', 'f & g')); assert.ok(!sameCarrier('Foresters', 'Fidelity Life')); assert.ok(!sameCarrier('', 'Foresters')); assert.ok(!sameCarrier(null, undefined))
})

// ── who somebody is in Eterna: never by a name, or a number that's typed in Ohvara ─────────────────────────────────────────────────────────────
test('one name, written another way; and two people who only look like one', () => {
  for (const [a, b] of [['Cy Hand', 'Hand, Cy'], ['Cy Hand', 'CY  HAND'], ['Cy Hand', 'Cy M Hand'], ['Cy M Hand', 'Cy Marcus Hand'], ['Cy Hand', 'Cy Hand Jr.'], ['Ána Luz', 'Ana Luz']]) { assert.ok(fits(a, b), `${a} = ${b}`); assert.ok(fits(b, a), `${b} = ${a}`) }
  for (const [a, b] of [['Cy A Hand', 'Cy B Hand'], ['Cy Hand Jr', 'Cy Hand Sr'], ['Cy Hand', 'Cynthia Hand'], ['Cy Hand', 'Cy Handler'], ['Cy', 'Cy Hand'], ['', ''], ['-', 'Cy Hand']]) assert.ok(!fits(a, b), `${a} ≠ ${b}`)
  assert.ok(near('Ann Lee', 'Annabel Marsh')); assert.ok(near('Ann Lee', 'Bo Lee')); assert.ok(!near('Ann Lee', 'Bo Marsh'))
})
const acc = (id, name, x = {}) => ({ id, name, npn: null, mail: `${id}@x.invalid`, person: null, tie: null, ...x }), tie = (npn, names, clear = true) => ({ id: `t-${npn || names[0]}`, npn, names, clear }), line = (name, npn, x = {}) => ({ name, npn, also: [], ...x })
const ctx = (people, others = []) => ({ answers: [], pay: { on: true, people, others } }), on = (type, rows, c) => whoIn({ type, rows }, rows.map(row => ({ row, id: row.id })), c)
test('settled only by the email on Eterna’s own row; everything else is a question', () => {
  const ann = acc('ann', 'Ann Lee', { npn: '10000001' })
  let r = on('contracting', [line('Ann Lee', '10000001', { tier: 95, program: 'Spark' })], ctx([ann])); assert.equal(r.length, 1); assert.equal(r[0].how, undefined, 'her name and the number she typed: asked'); assert.equal(r[0].level, 95)
  r = on('onboarding', [line('Ann Lee', '10000001', { email: 'ann@x.invalid' })], ctx([ann])); assert.equal(r[0].how, 'email'); r = on('onboarding', [line('Ann Lee', '10000001', { email: 'other@x.invalid' })], ctx([ann])); assert.deepEqual(r, [], 'another email says nothing')
  r = on('onboarding', [line('Olga Recruit', '10000009', { email: 'ann@x.invalid' })], ctx([acc('ann', 'Ann Lee')])); assert.equal(r[0].how, undefined, 'a leader’s own email on a recruit’s row: asked')
  r = on('onboarding', [line('Ann Lee', '10000001', { email: 'ann@x.invalid' }), line('Ann Marsh', '10000002', { email: 'ann@x.invalid' })], ctx([ann])); assert.ok(r.every(x => !x.how), 'one email on two rows settles nothing')
})
test('once it’s settled: by number, or by name when nobody else in Eterna has it', () => {
  const ann = acc('ann', 'Zed Renamed', { tie: tie('10000001', ['Ann Lee']) }); assert.ok(isTheirs(ann, line('Ann Lee', '10000001'))); assert.ok(isTheirs(ann, line('Lee, Ann'))); assert.ok(!isTheirs(ann, line('Zed Renamed'), 'the name in Ohvara counts for nothing')); assert.ok(!isTheirs(ann, line('Ann Lee', '10000002'))); assert.ok(!isTheirs({ ...ann, tie: tie('10000001', ['Ann Lee'], false) }, line('Ann Lee')))
  assert.ok(!isTheirs(acc('x', 'Ann Lee'), line('Ann Lee')), 'no answer yet, so nobody'); assert.equal(accountOn(line('Ann Lee'), ctx([ann]))?.id, 'ann')
  let r = on('contracting', [line('Ann Lee', '10000001'), line('Ann Lee', '10000002')], ctx([ann])); assert.equal(r.find(x => x.a === 'ann').twin, true, 'two numbers under her name'); r = on('contracting', [line('Ann Lee', '10000001')], ctx([ann])); assert.equal(r[0].twin, false); assert.equal(on('contracting', [line('Ann Lee', '10000001')], ctx([ann], [['ann lee', '10000003']]))[0].twin, true)
  assert.equal(on('onboarding', [line('Ann Lee', '10000001', { email: 'ann@x.invalid' })], ctx([ann]))[0].twin, null, 'only a whole contracting page can say there’s nobody else')
})
test('the owner is nobody’s teammate, and is known as the one the bot is signed in as', () => {
  const bo = acc('bo', 'Bo Owner', { owner: true, npn: '10000005' }), rows = [line('Bo Owner', '10000005', { you: true, tier: 125 }), line('Ann Lee', '10000001')]; assert.ok(isOwner(bo, rows[0])); assert.ok(!isOwner(bo, rows[1])); const r = on('contracting', rows, ctx([bo, acc('ann', 'Ann Lee')])); assert.equal(r.find(x => x.a === 'bo').how, 'you'); assert.equal(accountOn(rows[0], ctx([{ ...bo, tie: tie('10000005', ['Bo Owner']) }])), null)
})
test('a question that erases is asked first, in both places, and nothing on it works while it saves', () => {
  const s = read('./template/Pay1243.jsx'), a = read('./template/PayAdmin1243.jsx'); assert.match(s, /api\.real\(true, m\)[^\n]*: setOff\(true\)/); assert.equal((s.match(/api\.real\(false/g) || []).length, 1); for (const [f, n] of [[s, 2], [a, 2]]) { const keep = [...f.matchAll(/>Keep it( on)?<\/button>/g)].map(m => f.slice(f.lastIndexOf('<button', m.index), m.index)); assert.ok(keep.length >= n); for (const b of keep) assert.match(b, /disabled=\{busy\}/) }
})
test('an answer that didn’t come says so in plain words', () => { for (const f of ['./template/Pay1243.jsx', './template/PayAdmin1243.jsx']) { assert.match(read(f), /note\.bad\(whyNot\(e\)\)/); assert.doesNotMatch(read(f), /note\.bad\(e\.message\)/) } })
