// P1243 — a made-up month for the sample portal. ?pay=on turns it on, ?pay=new is somebody who hasn't set it up, ?pay=lead a Team Leader
// with overrides, ?pay=few most deals with carriers we have no numbers for (P1283), ?pay=none somebody with no deal yet, ?pay=real one with Eterna's real numbers. Every name, amount and rate is made up: this page and this repo are public. Nothing is saved.
const Q = () => new URLSearchParams(globalThis.location?.search || '').get('pay')
let kept = null
export const payOn = () => { const q = Q(); if (q) kept = q; return kept || 'off' }
const iso = d => d.toISOString().slice(0, 10), TODAY = () => new Date().toLocaleDateString('en-CA'), plus = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return iso(x) }
const work = (d, n) => { let x = d, k = 0; const off = y => [0, 6].includes(new Date(`${y}T12:00:00Z`).getUTCDay()); while (off(x)) x = plus(x, 1); while (k < n) { x = plus(x, 1); if (!off(x)) k++ } return x }
const day = n => plus(TODAY(), n), wait = () => new Promise(r => setTimeout(r, 160)), r2 = n => Math.round(n * 100) / 100
const GRID = { 'Mutual of Omaha': { 'Living Plan Level': 90, 'Living Plan Graded': 60, 'Express IUL': 85 }, Foresters: { 'Plain Whole Life': 80, 'Term 20': 75 }, 'American Amicable': { 'Family Choice': 70, 'Term Made Simple': 65 } }
const FIT = [{ carrier: 'Mutual of Omaha', ok: true, n: 12, close: 100 }, { carrier: 'Foresters', ok: true, n: 6, close: 98.7 }, { carrier: 'American Amicable', ok: true, n: 4, close: 99.8 }, { carrier: 'Fidelity Life', ok: false, n: 4, close: 71.2, note: 'Our math doesn’t match enough of their real payments yet.' }, { carrier: 'Ethos', ok: false, n: 0, note: 'We haven’t seen a real payment from them yet.' }]
const seed = () => [
  { key: 'd1', first: 'Rosa', last1: 'M', carrier: 'Mutual of Omaha', product: 'Living Plan Level', ap: 1176, sold: day(-12), draft: day(-8), paidOn: day(-3), paid: 714.42 },
  { key: 'd2', first: 'Al', last1: 'B', carrier: 'American Amicable', product: 'Family Choice', ap: 1620, sold: day(-9), draft: day(-5) },
  { key: 'd3', first: 'Bea', last1: 'B', carrier: 'American Amicable', ap: 1620, sold: day(-9), draft: day(-5) },
  { key: 'd4', first: 'Tom', last1: 'R', carrier: 'Foresters', product: 'Term 20', ap: 962, sold: day(-4), draft: day(2) },
  { key: 'd5', first: 'Joy', last1: 'H', carrier: 'Mutual of Omaha', product: 'Express IUL', ap: 2400, sold: day(-2), draft: day(5) },
  { key: 'd6', first: 'Lee', last1: 'D', carrier: 'Ethos', ap: 1078, sold: day(-2), draft: day(1) },
  { key: 'd7', carrier: 'Fidelity Life', ap: 719, sold: day(-1), draft: day(3) },
  { key: 'd8', first: 'Maria', last1: 'G', carrier: 'Foresters', product: 'Plain Whole Life', ap: 1340, sold: day(-10), draft: day(-2), state: 'declined', on: day(-1), word: 'UW DECLINED', eterna: true },
  { key: 'd9', first: 'Kay', last1: 'D', carrier: 'Mutual of Omaha', product: 'Living Plan Graded', ap: 810, sold: day(-22), draft: day(-19) },
  { key: 'd10', first: 'Sam', last1: 'O', carrier: 'Foresters', product: 'Plain Whole Life', ap: 640, sold: TODAY() },
]
const few = () => seed().map((x, i) => (i % 5 === 3 ? x : { ...x, carrier: ['Ethos', 'Fidelity Life', 'Americo'][i % 3], product: undefined, paidOn: undefined, paid: undefined }))
const team = [{ id: 't1', name: 'Ben Cole', deals: [{ key: 'o1', who: 'Ben C.', carrier: 'Ethos', ap: 1500, sold: day(-3), draft: day(1) }] }, { id: 't2', name: 'Cara Lin', deals: [{ key: 'o2', who: 'Cara L.', carrier: 'Mutual of Omaha', ap: 980, sold: day(-6), draft: day(-1) }] }, { id: 't3', name: 'Dev Shah', deals: [] }]
let S = null
const start = () => { const m = payOn(), set = !['new', 'none'].includes(m), lead = m === 'lead'; return { mode: m, deals: m === 'none' ? [] : m === 'few' ? few() : seed(), looks: [], me: { set, levels: set ? [{ from: '2000-01-01', level: 80, program: lead ? 'SparkX' : 'Limitless' }] : [], how: 'advance', owe: 0, over: lead ? { t1: 1, t2: 2 } : {} }, yes: m === 'real' } }
const state = () => { if (!S || S.mode !== payOn()) S = start(); return S }
const guess = (pct, ap, how, ofAp) => { const adv = how === 'monthly' ? 100 / 12 : 75, gross = r2(ofAp ? ap * pct / 100 : ap * pct / 100 * adv / 100), hold = r2(gross * 0.1); return { pct, adv: r2(adv), hold_pct: 10, gross, hold, net: r2(gross - hold), ...(ofAp ? { of: 'ap' } : { how, level: 0, checked: true }) } }
function month(m) {
  const s = state(), today = TODAY(), now = s.me.levels[s.me.levels.length - 1], late = plus(today, -5), items = [], paid = []; let owe = s.me.owe
  const push = (x, kind, gen) => {
    const slip = x.draft && work(x.draft, 3), pay = slip && work(slip, 1); if (x.state === 'twice') { items.push({ key: x.key, kind, state: 'twice', carrier: x.carrier, product: x.product, ap: x.ap, sold: x.sold, draft: x.draft, pay, first: x.first, last1: x.last1 }); return }
    const f = FIT.find(y => y.carrier === x.carrier), bad = ['declined', 'canceled', 'lapsed'].includes(x.state)
    const no = kind === 'override' ? (now?.program === 'SparkX' ? null : 'override') : !f?.ok ? 'carrier' : !now ? 'level' : !x.product ? 'product' : null, est = no ? null : kind === 'override' ? guess(gen === 2 ? 4 : 8, x.ap, null, true) : guess(Math.max(20, GRID[x.carrier][x.product] - (80 - now.level)), x.ap, s.me.how)
    const how = x.paid != null ? 'paid' : bad ? 'out' : !pay || !est ? 'unsure' : pay < late ? 'late' : 'expected', i = { kind, state: 'pending', ...x, slip, pay, how, ...(est ? { est, amt: est.net } : {}), ...(no ? { no } : {}) }; delete i.paid; delete i.paidOn
    if (how === 'expected' && owe > 0) { const t = Math.min(owe, est.net); owe -= t; i.owed = t; i.amt = r2(est.net - t) }
    items.push(i)
    if (x.paid != null) paid.push({ id: x.key, key: x.key, on: x.paidOn, amt: x.paid, kind, entry: 'advance', carrier: x.carrier, product: x.product, ap: x.ap, first: x.first, last1: x.last1, said: est?.net, by: s.yes ? 'eterna' : 'me', ...(s.yes ? { slip: plus(x.paidOn, -1), held: 79.38 } : {}) })
  }
  for (const x of [...s.deals].sort((a, b) => String(a.draft).localeCompare(String(b.draft)))) push(x, 'own')
  if (s.mode === 'lead') for (const t of team) if (s.me.over[t.id]) for (const x of t.deals) push(x, 'override', s.me.over[t.id])
  if (s.yes) paid.push({ id: 'x1', on: day(-2), slip: day(-3), amt: -420.5, kind: 'own', entry: 'chargeback', carrier: 'American Amicable', product: 'Family Choice', ap: 1500, by: 'eterna' }, { id: 'x2', on: day(-1), slip: day(-2), amt: 54.27, kind: 'override', entry: 'advance', carrier: 'Mutual of Omaha', by: 'eterna' })
  const inM = d => d && d.slice(0, 7) === m.slice(0, 7), near = d => d && d >= plus(m, -7) && d <= plus(m, 37), sum = (l, k) => r2(l.reduce((t, x) => t + Number(x[k]), 0))
  return { on: true, month: m, today, leader: s.mode === 'lead', me: { ...s.me, now }, gens: s.mode === 'lead' ? (now?.program === 'SparkX' ? [{ gen: 1, pct: 8 }, { gen: 2, pct: 4 }, { gen: 3, pct: 2 }] : []) : null, people: s.mode === 'lead' ? team.map(t => ({ id: t.id, name: t.name })) : null, real: { open: s.mode === 'real', yes: s.yes, ...(s.yes ? { at: new Date(Date.now() - 3 * 3600000).toISOString(), balance: 0, reserve: 412.50, debt: 0 } : {}) },
    items: items.filter(i => near(i.sold) || near(i.draft) || near(i.pay) || inM(i.on)), paid: paid.filter(p => near(p.on)), fit: FIT, timing: { days: 3, sure: true }, looks: s.looks,
    sums: { paid: sum(paid.filter(p => inM(p.on)), 'amt'), expected: sum(items.filter(i => i.how === 'expected' && inM(i.pay)), 'amt'), late: items.filter(i => i.how === 'late' && inM(i.pay)).length, unsure: items.filter(i => i.how === 'unsure' && !i.est && inM(i.pay || i.draft || i.sold)).length } }
}
const edit = (key, f) => { S = { ...state(), deals: state().deals.map(x => (x.key === key ? f(x) : x)) } }
// The admin's side of it (PayAdmin1243.jsx).
let A = { owner: true, teams: [{ team: 'si', name: 'Saint Imperial', test: false, on: false, real: false, key: null, last: null, stopped: null, set: 0, yes: [], members: [], runs: [] },
  { team: 'tt', name: 'CC Test Agency', test: true, on: true, real: false, key: null, last: null, stopped: null, set: 2, yes: [], members: [{ id: 'm1', name: 'Dana Whitfield' }, { id: 'm2', name: 'Ben Cole' }], runs: [] }],
  fit: FIT.map(f => ({ ...f, need: 3, most: f.ok ? 2400 : null, rates: Object.keys(GRID[f.carrier] || {}).length, products: [] })), grids: [{ from: '2026-01-01', source: 'Made up for the sample', products: 7 }],
  rules: [{ carrier: '*', product: null, kind: 'advance', val: 75, from: '2026-01-01', source: 'Made up for the sample' }, { carrier: '*', product: null, kind: 'reserve', val: 10, from: '2026-01-01', source: 'Made up for the sample' }, { carrier: '*', product: 'SparkX', kind: 'override', val: 8, from: '2026-01-01', source: 'Made up for the sample' }] }
const team1 = (id, f) => { A = { ...A, teams: A.teams.map(t => (t.team === id ? { ...t, ...f(t) } : t)) }; return A }
export const SAMPLE_PAY_ADMIN = {
  home: async () => { await wait(); return A }, set: async (id, on) => { await wait(); return team1(id, () => ({ on })) },
  real: async (id, on) => { await wait(); return team1(id, t => ({ real: on, key: on ? t.key : null, yes: on ? ['Dana Whitfield'] : [] })) },
  keyNew: async id => { await wait(); team1(id, () => ({ key: { ends: '0000', at: new Date().toISOString() } })); return { key: `epay_sample_${'0'.repeat(57)}` } },
  look: async (id, why, m) => { await wait(); const s = state(); if (!s.looks.some(l => l.why === why)) S = { ...s, looks: [{ by: 'You', why, at: new Date().toISOString() }, ...s.looks] }; return { ...month(m || `${TODAY().slice(0, 7)}-01`), look: 'Dana Whitfield' } },
}
export const SAMPLE_PAY = {
  load: async m => (payOn() === 'off' ? null : month(m)),
  set: async (p, m) => {
    await wait(); const s = state(), me = { ...s.me }
    if (p.level) { me.levels = [...me.levels.filter(l => l.from !== (p.from || '2000-01-01')), { from: p.from || (me.set ? TODAY() : '2000-01-01'), level: p.level, program: p.program }].sort((a, b) => a.from.localeCompare(b.from)); me.set = true }
    if (p.how) me.how = p.how; if (p.owe != null) { me.owe = Number(p.owe); me.owe_on = TODAY() } if (p.over) me.over = p.over
    S = { ...s, me }; return month(m)
  },
  mark: async (key, p, m) => {
    await wait()
    edit(key, x => (p.product ? { ...x, product: p.product } : p.draft ? { ...x, draft: p.draft } : p.state === 'fine' ? { ...x, state: undefined, on: undefined } : p.state ? { ...x, state: p.state, on: TODAY() } : p.paid != null ? { ...x, paid: Number(p.paid), paidOn: p.on || TODAY() } : { ...x, paid: undefined, paidOn: undefined }))
    return month(m)
  },
  products: async c => { await wait(); return Object.keys(GRID[c] || {}) },
  real: async (yes, m) => { await wait(); S = { ...state(), yes }; return month(m) },
  erase: async m => { await wait(); S = { ...start(), me: { set: false, levels: [], how: 'advance', owe: 0, over: {} } }; return month(m) },
}
