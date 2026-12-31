// P1243, P1284 — a made-up month for the sample portal. ?pay=on turns it on: the comp level comes from Eterna, some carriers are checked and
// some aren't, one pays you itself, one stops at the most Eterna pays on a policy. ?pay=new hasn't got a level yet, ?pay=lead a Team Leader with
// overrides who picked his own level, ?pay=ask Eterna shows another level than the one they picked, ?pay=few nothing is checked yet, ?pay=none no deal
// yet, ?pay=real their payments came in, ?pay=owe the balance is below zero, ?pay=early they just signed up and aren't matched to Eterna yet, ?pay=owner the owner's own page (Admin). A leader and the owner also have Team
// (P1286). Every name, amount and rate is made up: this page and this repo are public. Nothing is saved.
const Q = () => new URLSearchParams(globalThis.location?.search || '').get('pay')
let kept = Q()                                    // from the first page on: the phone changes its address before anything here asks
export const payOn = () => { const q = Q(); if (q) kept = q; return kept || 'off' }
const iso = d => d.toISOString().slice(0, 10), TODAY = () => new Date().toLocaleDateString('en-CA'), plus = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return iso(x) }
const work = (d, n) => { let x = d, k = 0; const off = y => [0, 6].includes(new Date(`${y}T12:00:00Z`).getUTCDay()); while (off(x)) x = plus(x, 1); while (k < n) { x = plus(x, 1); if (!off(x)) k++ } return x }
const day = n => plus(TODAY(), n), wait = () => new Promise(r => setTimeout(r, 160)), r2 = n => Math.round(n * 100) / 100
const LIMIT = 2000, ETERNA = { level: 90, program: 'Limitless' }
const GRID = { 'Mutual of Omaha': { 'Living Plan Level': 90, 'Living Plan Graded': 60, 'Express IUL': 85 }, Foresters: { 'Plain Whole Life': 80, 'Term 20': 75 }, 'American Amicable': { 'Family Choice': 70, 'Family Term': 55, 'Term Made Simple': 65 },
  Corebridge: { 'Easy Whole Life': 74, 'Select Term 20': 62 }, Transamerica: { 'Builder IUL': 86, 'Final Care': 72 }, 'Fidelity Life': { 'Quick Term': 66 }, Ethos: { 'Online Term': 84, 'Online Whole Life': 59 } }
const FIT = [{ carrier: 'Mutual of Omaha', ok: true, n: 12, close: 100, grid: true }, { carrier: 'Foresters', ok: true, n: 6, close: 98.7, grid: true }, { carrier: 'American Amicable', ok: true, n: 4, close: 99.8, grid: true }, { carrier: 'Fidelity Life', ok: false, n: 4, close: 71.2, fails: 'less', grid: true },
  { carrier: 'Corebridge', ok: false, n: 2, close: 97.4, grid: true }, { carrier: 'Ethos', ok: false, n: 0, self: true, grid: true }, { carrier: 'Transamerica', ok: false, n: 0, grid: true }]
const seed = () => [
  { key: 'd1', first: 'Rosa', last1: 'M', carrier: 'Mutual of Omaha', product: 'Living Plan Level', ap: 1176, sold: day(-12), draft: day(-8), paidOn: day(-3), paid: 714.42 },
  { key: 'd2', first: 'Al', last1: 'B', carrier: 'American Amicable', product: 'Family Choice', ap: 1620, sold: day(-9), draft: day(-5) },
  { key: 'd3', first: 'Bea', last1: 'B', carrier: 'American Amicable', said: 'Family', said_by: 'eterna', choices: ['Family Choice', 'Family Term'], ap: 1620, sold: day(-9), draft: day(-5) },
  { key: 'd4', first: 'Tom', last1: 'R', carrier: 'Foresters', product: 'Term 20', ap: 962, sold: day(-4), draft: day(2) },
  { key: 'd5', first: 'Joy', last1: 'H', carrier: 'Mutual of Omaha', product: 'Express IUL', ap: 2400, sold: day(-2), draft: day(5) },
  { key: 'd6', first: 'Lee', last1: 'D', carrier: 'Ethos', product: 'Online Term', ap: 1078, sold: day(-2), draft: day(1) },
  { key: 'd7', carrier: 'Fidelity Life', product: 'Quick Term', ap: 719, sold: day(-1), draft: day(3) },
  { key: 'd8', first: 'Maria', last1: 'G', carrier: 'Foresters', product: 'Plain Whole Life', ap: 1340, sold: day(-10), draft: day(-2), state: 'declined', on: day(-1), word: 'UW DECLINED', eterna: true },
  { key: 'd9', first: 'Kay', last1: 'D', carrier: 'Mutual of Omaha', product: 'Living Plan Graded', ap: 810, sold: day(-22), draft: day(-19) },
  { key: 'd10', first: 'Sam', last1: 'O', carrier: 'Foresters', product: 'Plain Whole Life', ap: 640, sold: TODAY() },
  { key: 'd11', first: 'Gus', last1: 'P', carrier: 'Corebridge', product: 'Easy Whole Life', ap: 1290, sold: day(-8), draft: day(-6) },
  { key: 'd12', first: 'Ines', last1: 'K', carrier: 'Transamerica', product: 'Builder IUL', ap: 9600, sold: day(-9), draft: day(-7) },
  { key: 'd13', first: 'Walt', last1: 'N', carrier: 'Banner Life', ap: 880, sold: day(-6), draft: day(-4) },
]
// Somebody whose carriers have no real payments behind them yet: every number comes straight from the grid.
const few = () => seed().filter(x => !x.paid && !x.choices).map((x, i) => (['Ethos', 'Banner Life', 'Fidelity Life'].includes(x.carrier) ? x : { ...x, ...(i % 2 ? { carrier: 'Corebridge', product: 'Select Term 20' } : { carrier: 'Transamerica', product: 'Final Care' }) }))
const team = [{ id: 't1', name: 'Ben Cole', deals: [{ key: 'o1', who: 'Ben C.', carrier: 'Ethos', ap: 1500, sold: day(-3), draft: day(1) }] }, { id: 't2', name: 'Cara Lin', deals: [{ key: 'o2', who: 'Cara L.', carrier: 'Mutual of Omaha', ap: 980, sold: day(-6), draft: day(-1) }] }, { id: 't3', name: 'Dev Shah', deals: [] }]
let S = null
const start = () => {
  const m = payOn(), set = m !== 'new', lead = m === 'lead', here = ['real', 'owe'].includes(m), byHand = lead || m === 'ask'
  return { mode: m, deals: m === 'none' ? [] : m === 'few' ? few() : seed(), looks: [], yes: true, here, no: null, eterna: m === 'new' || lead ? null : { ...ETERNA, level: m === 'ask' ? 95 : 90 },
    me: { set, levels: set ? [{ from: '2000-01-01', level: byHand ? 80 : 90, program: lead ? 'SparkX' : 'Limitless', ...(byHand ? {} : { by: 'eterna' }) }] : [], how: 'advance', owe: 0, over: lead ? { t1: 1, t2: 2 } : {} } }
}
const state = () => { if (!S || S.mode !== payOn()) S = start(); return S }
const guess = (pct, ap, how, ofAp) => {
  const adv = how === 'monthly' ? 100 / 12 : 75, full = r2(ofAp ? ap * pct / 100 : ap * pct / 100 * adv / 100), top = !ofAp && how !== 'monthly' && full > LIMIT, gross = top ? LIMIT : full, hold = r2(gross * 0.1)
  return { pct, adv: r2(adv), hold_pct: 10, gross, hold, net: r2(gross - hold), ...(top ? { top } : {}), ...(ofAp ? { of: 'ap' } : { how }) }
}
const rateOf = (c, p, level) => (GRID[c]?.[p] ? Math.max(20, GRID[c][p] - (90 - level)) : null)
const month = m => monthOf(state(), m)
function monthOf(s, m) {
  const today = TODAY(), now = s.me.levels[s.me.levels.length - 1], late = plus(today, -5), items = [], paid = [], bal = s.here ? { balance: s.mode === 'owe' ? -236.4 : 0, reserve: 412.50, ...(s.mode === 'owe' ? { debt: 58.2 } : {}) } : null; let owe = bal ? Math.max(0, -bal.balance) : s.me.owe
  const push = (x, kind, gen) => {
    const f = FIT.find(y => y.carrier === x.carrier), self = kind === 'own' && f?.self, slip = !self && x.draft ? work(x.draft, 3) : undefined, pay = slip && work(slip, 1), base = { key: x.key, kind, who: x.who, first: x.first, last1: x.last1, carrier: x.carrier, product: x.product, ap: x.ap, sold: x.sold, draft: x.draft, slip, pay }
    if (x.state === 'twice') { items.push({ ...base, state: 'twice' }); return }
    const bad = ['declined', 'canceled', 'lapsed'].includes(x.state), pct = now && x.product ? rateOf(x.carrier, x.product, now.level) : null
    const no = kind === 'override' ? (now?.program === 'SparkX' ? null : 'override') : !f?.grid ? 'carrier' : f.fails && !self ? f.fails : !now ? 'level' : !x.product ? 'product' : pct == null ? 'rate' : null
    const est = no || self ? null : kind === 'override' ? guess(gen === 2 ? 4 : 8, x.ap, null, true) : { ...guess(pct, x.ap, s.me.how), level: now.level, checked: !!f.ok, ...(f.ok ? {} : { grid: true }) }, year = !no && self ? { year: r2(x.ap * pct / 100), pct, level: now.level } : null
    const how = x.paid != null ? 'paid' : bad ? 'out' : year ? 'self' : !pay || !est ? 'unsure' : pay < late ? 'late' : 'expected'
    const i = { ...base, state: x.state || 'pending', on: x.on, word: x.word, eterna: x.eterna, how, ...(x.product ? {} : { said: x.said, said_by: x.said_by, choices: x.choices }), ...(est ? { est, amt: est.net } : {}), ...(year ? { self: year } : {}), ...(no ? { no } : {}) }
    if (how === 'expected' && owe > 0) { const t = Math.min(owe, est.net); owe = r2(owe - t); i.owed = t; i.amt = r2(est.net - t) }
    items.push(i)
    if (x.paid != null) paid.push({ id: x.key, key: x.key, on: x.paidOn, amt: x.paid, kind, entry: 'advance', carrier: x.carrier, product: x.product, ap: x.ap, first: x.first, last1: x.last1, said: est?.net, by: s.here ? 'eterna' : 'me', ...(s.here ? { slip: plus(x.paidOn, -1), held: 79.38 } : {}) })
  }
  for (const x of [...s.deals].sort((a, b) => String(a.draft).localeCompare(String(b.draft)))) push(x, 'own')
  if (s.mode === 'lead') for (const t of team) if (s.me.over[t.id]) for (const x of t.deals) push(x, 'override', s.me.over[t.id])
  if (s.here || s.mode === 'owner') paid.push({ id: 'x2', on: day(-1), slip: day(-2), amt: 54.27, held: 0, kind: 'override', entry: 'advance', carrier: 'Mutual of Omaha', by: 'eterna' })
  if (s.here) paid.push({ id: 'x1', on: day(-2), slip: day(-3), amt: -420.5, held: 0, kind: 'own', entry: 'chargeback', carrier: 'American Amicable', product: 'Family Choice', ap: 1500, by: 'eterna' })
  const inM = d => d && d.slice(0, 7) === m.slice(0, 7), near = d => d && d >= plus(m, -7) && d <= plus(m, 37), sum = (l, k) => r2(l.reduce((t, x) => t + Number(x[k]), 0)), lead = s.mode === 'lead', due = items.filter(i => i.how === 'expected' && inM(i.pay))
  const ask = !!s.eterna && !!now && now.by !== 'eterna' && s.eterna.level !== now.level && s.no !== s.eterna.level
  return { on: true, month: m, today, leader: lead, owner: s.mode === 'owner', leads: lead || s.mode === 'owner', any: items.length > 0 || paid.length > 0, me: { ...s.me, now, ...(s.eterna ? { eterna: s.eterna } : {}), ...(ask ? { ask } : {}) }, gens: lead ? (now?.program === 'SparkX' ? [{ gen: 1, pct: 8 }, { gen: 2, pct: 4 }, { gen: 3, pct: 2 }] : []) : null, people: lead ? team.map(t => ({ id: t.id, name: t.name })) : null,
    real: { open: s.mode !== 'new', yes: s.yes, here: s.here, ...(s.mode === 'early' && s.yes ? { team: true } : {}), ...(s.here ? { at: new Date(Date.now() - 3 * 3600000).toISOString(), ...bal } : {}) }, items: items.filter(i => near(i.sold) || near(i.draft) || near(i.pay) || inM(i.on)), paid: paid.filter(p => near(p.on)), fit: FIT, timing: { days: 3, sure: true, limit: LIMIT }, looks: s.looks,
    sums: { paid: sum(paid.filter(p => inM(p.on)), 'amt'), expected: sum(due, 'amt'), unchecked: sum(due.filter(i => i.est.grid), 'amt'), late: items.filter(i => i.how === 'late' && inM(i.pay)).length, unsure: items.filter(i => i.how === 'unsure' && !i.est && inM(i.pay || i.draft || i.sold)).length } }
}
const edit = (key, f) => { S = { ...state(), deals: state().deals.map(x => (x.key === key ? f(x) : x)) } }
// The admin's side of it (PayAdmin1243.jsx).
const T = { test: false, on: false, real: false, seen: false, last: null, set: 0, auto: 0, off: 0, yes: [], sums: { people: 0, ok: 0, lines: 0 }, members: [], runs: [], who: [] }
let A = { owner: true, teams: [{ ...T, team: 'si', name: 'Saint Imperial', on: true, real: true, last: new Date(Date.now() - 3 * 3600000).toISOString(), set: 4, auto: 3, off: 1, yes: ['Ben Cole', 'Dana Whitfield'], sums: { people: 2, ok: 2, lines: 41 }, members: [{ id: 'm1', name: 'Dana Whitfield' }, { id: 'm2', name: 'Ben Cole' }], runs: [{ at: new Date(Date.now() - 3 * 3600000).toISOString(), people: 2, rows: 41, fresh: 41, left_out: 0 }],
    who: [{ id: 'w1', status: 'ask', agent: 'Cara Lin', email: 'cara@sample.invalid', name: 'Caroline Lin', last4: '4471' }, { id: 'w2', status: 'ask', agent: 'Dev Shah', email: 'dev@sample.invalid', name: 'Dev Shah', last4: '1802', same: true, twin: true }, { id: 'w3', status: 'yes', agent: 'Ben Cole', email: 'ben@sample.invalid', name: 'Ben Cole', last4: '2208', how: 'email' }, { id: 'w4', status: 'yes', agent: 'Dana Whitfield', email: 'dana@sample.invalid', name: 'Dana R Whitfield', last4: '9030', how: 'admin' }] },
  { ...T, team: 'tt', name: 'CC Test Agency', test: true, on: true, set: 2, members: [{ id: 'm1', name: 'Dana Whitfield' }, { id: 'm2', name: 'Ben Cole' }] }],
  fit: FIT.map(f => ({ ...f, fails: f.fails || null, self: !!f.self, need: 3, most: f.ok ? 2400 : null, rates: Object.keys(GRID[f.carrier] || {}).length, products: [] })), grids: [{ from: '2026-01-01', source: 'Made up for the sample', products: 15 }],
  rules: [{ carrier: '*', product: null, kind: 'advance', val: 75, from: '2026-01-01', source: 'Made up for the sample' }, { carrier: '*', product: null, kind: 'limit', val: LIMIT, from: '2026-01-01', source: 'Made up for the sample' }, { carrier: '*', product: null, kind: 'reserve', val: 10, from: '2026-01-01', source: 'Made up for the sample' }, { carrier: '*', product: 'SparkX', kind: 'override', val: 8, from: '2026-01-01', source: 'Made up for the sample' }] }
const team1 = (id, f) => { A = { ...A, teams: A.teams.map(t => (t.team === id ? { ...t, ...f(t) } : t)) }; return A }
export const SAMPLE_PAY_ADMIN = {
  home: async () => { await wait(); return A }, set: async (id, on) => { await wait(); return team1(id, () => ({ on })) },
  real: async (id, on) => { await wait(); return team1(id, () => ({ real: on, seen: false, last: null, yes: [], runs: [], sums: T.sums })) },
  who: async (id, yes) => { await wait(); const t = A.teams.find(x => x.who.some(w => w.id === id)); return team1(t.team, () => ({ who: yes ? t.who.map(w => (w.id === id ? { ...w, status: 'yes', how: 'admin' } : w)) : t.who.filter(w => w.id !== id) })) },
  realOk: async id => { await wait(); return team1(id, () => ({ seen: true })) },
  look: async (id, why, m) => { await wait(); const s = state(); if (!s.looks.some(l => l.why === why)) S = { ...s, looks: [{ by: 'You', why, at: new Date().toISOString() }, ...s.looks] }; return { ...month(m || `${TODAY().slice(0, 7)}-01`), look: 'Dana Whitfield' } },
}
export const SAMPLE_PAY = {
  load: async m => (payOn() === 'off' ? null : month(m)),
  set: async (p, m) => {
    await wait(); const s = state(), me = { ...s.me }; let no = s.no
    const put = (from, l) => { me.levels = [...me.levels.filter(x => x.from !== from), { from, ...l }].sort((a, b) => a.from.localeCompare(b.from)); me.set = true }
    if (p.level) { put(p.from || (me.set ? TODAY() : '2000-01-01'), { level: p.level, program: p.program }); no = s.eterna?.level ?? no }
    if (p.follow === true) put(TODAY(), { level: s.eterna.level, program: s.eterna.program, by: 'eterna' }); if (p.follow === false) no = s.eterna.level
    if (p.how) me.how = p.how; if (p.owe != null) { me.owe = Number(p.owe); me.owe_on = TODAY() } if (p.over) me.over = p.over
    S = { ...s, me, no }; return month(m)
  },
  mark: async (key, p, m) => {
    await wait()
    edit(key, x => (p.product ? { ...x, product: p.product } : p.draft ? { ...x, draft: p.draft } : p.state === 'fine' ? { ...x, state: undefined, on: undefined } : p.state ? { ...x, state: p.state, on: TODAY() } : p.paid != null ? { ...x, paid: Number(p.paid), paidOn: p.on || TODAY() } : { ...x, paid: undefined, paidOn: undefined }))
    return month(m)
  },
  products: async c => { await wait(); return Object.keys(GRID[c] || {}).sort() },
  real: async (yes, m) => { await wait(); S = { ...state(), yes, here: false }; return month(m) },
  erase: async m => { await wait(); const s = start(); S = { ...s, yes: false, here: false, me: { set: false, levels: [], how: 'advance', owe: 0, over: {} } }; return month(m) },
}
// P1286 — Team, the way pay_team and pay_agent send it (417): put together from the same fields, so never a client, a policy number, a balance or what
// somebody owes. The ids are the sample team's (trackerSample1223.js) and the people from Eterna's (eternaSample1289.js, ?eterna=on).
const P = (id, name, level, program, take, x, more = {}) => ({ id, name, level, program, by: 'eterna', take, x, here: true, ...more })
const TEAM = [
  P('a2', 'Ben Cole', 90, 'Limitless', [0, 1, 3, 4, 7, 9], 1, { account: true }), P('a3', 'Cara Lin', 80, 'Spark', [0, 2, 5, 8], 0.9, { account: true, by: undefined, here: false }), P('a4', 'Dev Shah', null, null, [1, 3, 10], 1.2, { account: true, here: false }),
  P('t15', 'Vanessa Park', 105, 'Spark+', [0, 1, 4, 8, 10, 11], 1.4), P('w1', 'Patrick Page', 95, 'Spark', [3, 6, 9], 0.8), P('t16', 'Caleb Turner', 85, 'Not sure', [2, 12], 1.1, { here: false }), P('et0', 'Abel Ashby', 100, 'SparkX', [0, 9, 10], 0.7), P('et1', 'Bree Fairbanks', 75, 'Spark', [7], 1),
  P('a6', 'Fay Moss', 80, 'Limitless', [], 1, { account: true, here: false }), P('t7', 'Imani Brooks', 80, 'Limitless', [], 1, { here: false }), P('t13', 'Grace Kim', 70, 'Spark', [], 1, { here: false }), P('et2', 'Cody Kell', 75, 'Spark', [], 1), P('et24', 'Abel Bennett-Alexandropoulos', null, null, [], 1, { here: false }),
]
const pageOf = (p, m) => monthOf({ mode: 'team', deals: seed().filter((_, i) => p.take.includes(i)).map(x => ({ ...x, ap: Math.round(x.ap * p.x), ...(x.paid ? { paid: r2(x.paid * p.x) } : {}), ...(p.account ? {} : { eterna: true }) })), looks: [], yes: true, here: p.here && p.take.includes(0), no: null, eterna: null,
  me: { set: !!p.level, levels: p.level ? [{ from: '2000-01-01', level: p.level, program: p.program, by: p.by }] : [], how: 'advance', owe: 0, over: {} } }, m)
const only = (x, keys) => Object.fromEntries(keys.filter(k => x?.[k] !== undefined).map(k => [k, x[k]]))
const forLead = (d, p) => ({ on: true, month: d.month, today: d.today, any: d.any, id: p.id, name: p.name, account: !!p.account, me: { set: d.me.set, now: d.me.now && only(d.me.now, ['level', 'program', 'by']), how: d.me.how }, real: { open: true, here: p.here, ...(p.here ? { day: day(-2) } : {}) },
  items: d.items.filter(i => i.state !== 'twice').map((i, n) => ({ ...only(i, ['kind', 'carrier', 'product', 'said', 'said_by', 'ap', 'sold', 'draft', 'slip', 'pay', 'state', 'on', 'word', 'eterna', 'how', 'no', 'amt', 'self']), key: `d${n + 1}`, ...(i.choices ? { choices: true } : {}), ...(i.est ? { est: only(i.est, ['pct', 'adv', 'hold_pct', 'gross', 'net', 'top', 'level', 'how', 'checked', 'grid']) } : {}) })),
  paid: d.paid.map((x, n) => ({ ...only(x, ['on', 'slip', 'amt', 'kind', 'entry', 'carrier', 'product', 'ap', 'by', 'said']), id: `p${n + 1}` })), sums: { ...d.sums, ...addUp(soldIn(d, d.month)) }, fit: d.fit, timing: d.timing })
const soldIn = (d, m) => d.items.filter(i => i.state !== 'twice' && i.sold?.slice(0, 7) === m.slice(0, 7)), addUp = l => ({ sold: l.reduce((t, i) => t + i.ap, 0), deals: l.length })
export const SAMPLE_PAY_TEAM = {
  load: async m => {
    if (!month(m).leads || payOn() === 'off') return { no: true }
    const people = TEAM.map(p => { const d = pageOf(p, m); return { ...only(p, ['id', 'name', 'by']), ...(p.level ? { level: p.level, program: p.program } : {}), account: !!p.account, ...addUp(soldIn(d, m)), ...only(d.sums, ['expected', 'unchecked', 'paid', 'late', 'unsure']), real: p.here } })
    return { month: m, today: TODAY(), real: true, people: people.sort((a, b) => b.sold - a.sold || b.expected - a.expected || b.paid - a.paid || a.name.localeCompare(b.name)) }
  },
  agent: async (id, _why, m) => { await wait(); const p = TEAM.find(x => x.id === id); if (!p) throw Object.assign(new Error('You can’t open that one'), { code: 'P0001', hint: 'who' }); return forLead(pageOf(p, m), p) },
}
