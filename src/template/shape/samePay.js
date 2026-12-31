import { SAMPLE_CLIENTS } from '../data'
import { sampleDeals } from '../dealsSample1282'
import { SAMPLE_PAY } from '../paySample1243.js'
import { LEVEL, RATES, bookOf, guess, payOf, rateOf, slipOf } from './book.js'
import { said, say } from './said'
import { READ_AT } from './agency.js'

// P1293 — in the new version the Pay page shows the same policies as Clients (book.js), so "what does it pay me" on a client and the day on
// Pay are one number. Today's sample had its own made-up names. Asking for one of today's pay samples in the address (?pay=new, ask, real…)
// still shows that one. Same answers as SAMPLE_PAY, in memory.
const Q = new URLSearchParams(globalThis.window?.location?.search || '')
const FIT = [['Harborline Life', 9, 99.6], ['Mutual of Omaha', 12, 100], ['Pinecrest Assurance', 7, 99.1], ['Americo', 5, 98.8], ['Northfield Mutual', 4, 99.4], ['Foresters', 6, 98.7]].map(([carrier, n, close]) => ({ carrier, ok: true, n, close, grid: true })).concat([{ carrier: 'Transamerica', ok: false, n: 0, grid: true }])
const TODAY = () => new Date().toLocaleDateString('en-CA'), wait = () => new Promise(r => setTimeout(r, 140)), r2 = n => Math.round(n * 100) / 100
const plus = (d, n) => { const x = new Date(`${d}T12:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10) }
const FROM = { level: LEVEL, program: 'Limitless' }
const start = () => ({ me: { set: true, levels: [{ from: '2000-01-01', ...FROM, by: 'eterna' }], how: 'advance', owe: 0, over: {} }, yes: true, looks: [] })
let S = start(), here = false
const BACK = { 'sample-client-12': '2026-10-14' }   // Frank Dale cancelled in September: 4 of the 9 months paid up front went back

function month(m) {
  const live = here && S.yes, today = TODAY(), now = S.me.levels[S.me.levels.length - 1] || null, lead = !!Q.get('agency') && !Q.get('teammember'), items = [], paid = [], answers = said()
  for (const r of bookOf({ clients: SAMPLE_CLIENTS, deals: sampleDeals().get().deals, said: answers }, today)) {
    if (r.mine || !r.ap) continue
    const x = answers[r.id] || {}, fit = FIT.find(f => f.carrier === r.carrier), pct = now && r.product ? rateOf(r.carrier, r.product, now.level) : null, draft = r.first || undefined, slip = draft && slipOf(draft), pay = draft && payOf(draft)
    const no = !fit ? 'carrier' : !now ? 'level' : !r.product ? 'product' : pct == null ? 'rate' : null, early = r.waiting && !draft, est = no || early ? null : { ...guess(r.ap, pct, S.me.how), level: now.level, checked: !!fit.ok, ...(fit.ok ? {} : { grid: true }) }
    const old = pay && pay < plus(today, -5), got = x.paid === null ? null : x.paid || (est && pay && !r.pays.late && (old || r.pays.paid) ? { amt: est.net, on: pay } : null), out = x.out || (r.ended && !got ? { word: r.ended, state: r.state || 'canceled', on: r.endedOn || r.first } : null)
    const self = r.direct && now ? { year: r2(r.ap * r.direct / 100), pct: r.direct, level: now.level } : null
    const base = { key: r.id, kind: 'own', first: r.who, last1: (r.name.split(' ').pop() || '')[0], carrier: r.carrier, product: r.product || undefined, ap: r.ap, sold: r.sold || undefined, draft, slip, pay }, how = got ? 'paid' : out ? 'out' : self ? 'self' : !pay || !est ? 'unsure' : pay < plus(today, -5) ? 'late' : 'expected'
    items.push({ ...base, state: out?.state || 'pending', on: out?.on, word: out?.word, how, ...(est ? { est, amt: est.net } : {}), ...(self ? { self } : no ? { no, ...(no === 'product' ? { said: 'life', choices: Object.keys(RATES[r.carrier] || {}).sort() } : {}) } : {}), ...(early ? { soon: true } : {}) })
    if (got) paid.push({ id: r.id, key: r.id, on: got.on, amt: got.amt, kind: 'own', entry: 'advance', carrier: r.carrier, product: r.product, ap: r.ap, first: base.first, last1: base.last1, said: est?.net, by: live && !x.paid ? 'eterna' : 'me', ...(live && !x.paid ? { slip: slipOf(draft), held: est?.hold || 0 } : {}) })
    if (live && BACK[r.id]) paid.push({ id: `${r.id}-back`, on: BACK[r.id], slip: BACK[r.id], amt: r2(-guess(r.ap, pct, 'advance').gross * 4 / 9), held: 0, kind: 'own', entry: 'chargeback', carrier: r.carrier, product: r.product, ap: r.ap, first: base.first, last1: base.last1, by: 'eterna' })
  }
  const inM = d => d && d.slice(0, 7) === m.slice(0, 7), near = d => d && d >= plus(m, -7) && d <= plus(m, 37), sum = (l, k) => r2(l.reduce((t, x) => t + Number(x[k]), 0)), due = items.filter(i => i.how === 'expected' && inM(i.pay))
  return { on: true, month: m, today, leader: lead, leads: lead, owner: false, any: items.length > 0, me: { ...S.me, now, eterna: FROM }, gens: lead ? [] : null, people: lead ? [] : null, real: { open: true, yes: S.yes, here: live, ...(live ? { at: new Date(`${READ_AT}:00-06:00`).toISOString(), balance: 186.4, reserve: 1240, debt: 0 } : {}) },
    items: items.filter(i => near(i.sold) || near(i.draft) || near(i.pay) || inM(i.on)), paid: paid.filter(p => near(p.on)), fit: FIT, timing: { days: 3, sure: true, limit: 2000 }, looks: S.looks,
    sums: { paid: sum(paid.filter(p => inM(p.on)), 'amt'), expected: sum(due, 'amt'), unchecked: sum(due.filter(i => i.est.grid), 'amt'), late: items.filter(i => i.how === 'late' && inM(i.pay)).length, unsure: items.filter(i => i.how === 'unsure' && !i.est && !i.soon && inM(i.pay || i.draft || i.sold)).length } }
}

export function samePay(house) {
  if (Q.get('pay') && Q.get('pay') !== 'on') return
  Object.assign(SAMPLE_CLIENTS.find(c => c.id === 'sample-client-19') || {}, { carrier_name: 'Ethos', product_name: 'Online Term' })   // the one whose carrier pays agents itself (book.js); Search reads it here
  here = !!house   // payments, reserve and balance come in by themselves for people on our team
  Object.assign(SAMPLE_PAY, {
    load: async m => month(m),
    set: async (p, m) => {
      await wait(); const me = { ...S.me }, put = (from, l) => { me.levels = [...me.levels.filter(x => x.from !== from), { from, ...l }].sort((a, b) => a.from.localeCompare(b.from)); me.set = true }
      if (p.level) put(p.from || TODAY(), { level: p.level, program: p.program }); if (p.follow === true) put(TODAY(), { ...FROM, by: 'eterna' }); if (p.how) me.how = p.how; if (p.owe != null) me.owe = Number(p.owe); if (p.over) me.over = p.over
      S = { ...S, me }; say('all', { level: me.levels[me.levels.length - 1]?.level, how: me.how }); return month(m)
    },
    mark: async (key, p, m) => {
      await wait()
      say(key, p.product ? { product: p.product } : p.draft ? { first: p.draft } : p.state === 'fine' ? { out: null } : p.state ? { out: { state: p.state, word: 'You said it fell through', on: TODAY() } } : p.paid != null ? { paid: { amt: Number(p.paid), on: p.on || TODAY() } } : { paid: null }); return month(m)
    },
    products: async c => { await wait(); return Object.keys(RATES[c] || {}).sort() },
    real: async (yes, m) => { await wait(); S = { ...S, yes }; return month(m) },
    erase: async m => { await wait(); S = { ...start(), me: { set: false, levels: [], how: 'advance', owe: 0, over: {} }, yes: false }; return month(m) },
  })
}
