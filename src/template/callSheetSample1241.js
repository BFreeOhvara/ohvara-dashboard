// P1241 — made-up call sheets for the sample portal: the same answers the server gives (hooks/callSheetReal1241.js), in memory.
import { digits, endLabel, oldNumberWhy, privateNumber, sameCaller } from '../lib/callSheet1241.js'
import { createSheets } from '../lib/callSheetStore1241.js'

const ago = (d, h = 0) => new Date(Date.now() - (d * 24 + h) * 36e5).toISOString()
const row = (id, o) => [id, { id, status: 'open', came: 'new', lead_id: null, policy_id: null, with_sheet: null, calls: [o.at], reason: null, next_at: null, sale: null, discord: null, created_at: o.at, updated_at: o.at, health: {}, mine: true, log: [], ...o }]
const SEED = () => Object.fromEntries([
  row('cs-1', { at: ago(0, 1), ref: 'BKTRD', info: { name: 'Lorraine Tate', phone: '3125550190', state: 'IL', lead_type: 'final_expense', source: 'bought', dob: '1957-08-14', birth_place: 'Ohio' }, health: { why: 'Wants her funeral covered so her kids don’t pay for it', height: '5 ft 4', conditions: 'Diabetes, no insulin' } }),
  row('cs-2', { at: ago(1), ref: 'QMTBD', status: 'sold', done_at: ago(1), discord: 'waiting', info: { name: 'Marcus Webb', phone: '2145550168', state: 'TX', lead_type: 'mortgage_protection', source: 'referral' }, sale: { ap: 1176, carrier: 'Transamerica', product: 'Whole life', approved: false } }),
  row('cs-3', { at: ago(3), ref: 'HNPLR', status: 'not_sold', done_at: ago(3), reason: 'Wants to talk it over', next_at: ago(-1), info: { name: 'Elena Ruiz', phone: '5125550177', state: 'TX', lead_type: 'final_expense', source: 'mail', job: 'Teacher', call_for: 'new_quote' }, log: [{ at: ago(3), for: 'new_quote', end: 'Wants to talk it over' }] }),
])
const ROWS = [
  { lead_type: 'final_expense', source: 'bought', call_for: 'new_quote', talked: 31, sales: 5, ap: 4620 }, { lead_type: 'final_expense', source: 'mail', call_for: 'cash_out', talked: 12, sales: 4, ap: 3890 },
  { lead_type: 'mortgage_protection', source: 'ohvara', call_for: 'new_quote', talked: 18, sales: 5, ap: 6840 }, { lead_type: 'mortgage_protection', source: 'referral', call_for: 'surrender', talked: 6, sales: 3, ap: 3528 },
  { lead_type: 'iul', source: 'own', call_for: null, talked: 9, sales: 1, ap: 2400 },
]
const WORDS = { think: 'Wants to think about it', spouse: 'Wants to talk it over', price: 'Price', compare: 'Comparing other offers', covered: 'Already covered', call_dropped: 'The call dropped', busy: 'Bad time to talk', no_fit: 'No plan fit', no: 'Not interested', helped: 'Got their answer', other: 'Another reason' }

function sampleApi() {
  const db = SEED()
  const api = { sample: true, leads: [], slow: 160 }
  const wait = async () => { await new Promise(r => setTimeout(r, api.slow)); if (typeof navigator !== 'undefined' && navigator.onLine === false) throw Object.assign(new Error('No connection'), { offline: true }) }
  const out = (s, health = false) => { const { health: h, ...x } = structuredClone(s); return health ? { ...x, health: h } : x }
  const known = s => { const d = digits(s.info.phone); const l = d.length === 10 && !s.lead_id && !s.with_sheet && api.leads.find(x => digits(x.rawPhone || x.phone) === d); return l ? { kind: 'lead', id: l.id, name: `${l.first_name} ${l.last_name}`.trim(), state: l.state, city: l.city, email: l.email, lead_type: 'mortgage_protection' } : null }
  const stop = (m, hint) => { throw Object.assign(new Error(m), { code: '22023', hint }) }
  const need = s => { if (!s.info.name) stop('Add their name first', 'name'); if (digits(s.info.phone).length !== 10) stop('Add their 10-digit phone number first', 'phone') }
  return Object.assign(api, {
    list: async () => ({ on: true, servicing: false, sheets: Object.values(db).map(s => out(s)) }),
    get: async ({ id, lead }) => { const s = id ? db[id] : Object.values(db).find(x => x.lead_id === lead && !x.with_sheet); return s ? { ...out(s, true), known: known(s) } : null },
    save: async (id, p) => {
      await wait()
      const at = new Date().toISOString(); const old = p.end && !db[id] ? sameCaller(db, p.info) : null; const joined = !!old
      if (old) { id = old.id; p = { ...p, info: old.status === 'sold' ? {} : { ...p.info, name: old.info.name || p.info.name || '' }, was: p.info.call_for } }
      const s = db[id] ||= { id, status: 'open', came: p.came || 'new', lead_id: null, policy_id: null, with_sheet: p.with_sheet || null, info: {}, health: {}, calls: [], ref: Array.from({ length: 5 }, () => 'BCDFGHJKLMNPQRSTVWXZ'[Math.floor(Math.random() * 20)]).join(''), sale: null, reason: null, next_at: null, discord: null, created_at: at, mine: true, log: [] }
      const refused = {}
      for (const g of ['info', 'health']) for (const [k, v] of Object.entries(p[g] || {})) { const why = k === 'phone' ? null : k === 'old_number' ? oldNumberWhy(v) : privateNumber(v); if (why) refused[k] = why; else if (v === '') delete s[g][k]; else s[g][k] = v }
      if (p.lead_id) s.lead_id = p.lead_id
      if (p.call && !s.calls.length) s.calls.push(p.call)
      s.updated_at = at
      if (p.end) {
        s.log = [...(s.log || []), { at, for: p.was || s.info.call_for, end: WORDS[p.end.reason] || endLabel(p.end.reason) }]
        if (s.status === 'sold') return { ...out(s), refused, joined, said: p.end.back ? 'This one is already marked Sold, so no call back was set' : null }
        Object.assign(s, { status: 'not_sold', reason: WORDS[p.end.reason], next_at: p.end.back || null, done_at: at })
        return { ...out(s), refused, joined }
      }
      return { ...out(s), refused, known: known(s) }
    },
    sold: async (id, sale) => { await wait(); const s = db[id]; need(s); if (sale.approved && !sale.draft) stop('Add the draft date', 'draft'); Object.assign(s, { status: 'sold', sale, discord: sale.approved ? 'on' : 'waiting', done_at: new Date().toISOString(), policy_id: `sample-${id}` }); return out(s, true) },
    approved: async (id, draft) => { await wait(); const s = db[id]; Object.assign(s, { sale: { ...s.sale, approved: true, draft }, discord: 'on' }); return out(s, true) },
    notSold: async (id, reason, at) => { await wait(); const s = db[id]; if (at) need(s); Object.assign(s, { status: 'not_sold', reason: WORDS[reason], next_at: at, done_at: new Date().toISOString(), log: [...(s.log || []), { at: new Date().toISOString(), for: s.info.call_for, end: WORDS[reason] }] }); delete s.info.ended; delete s.info.back; return out(s, true) },
    wrong: async id => { await wait(); delete db[id]; return { ok: true } },
    deleteHealth: async id => { await wait(); if (db[id]) db[id].health = {}; return { ok: true } },
    stats: async days => ({ days, rows: ROWS }),
  })
}
let made = null
export function sampleSheets() {
  if (made) return made
  const api = sampleApi(); made = createSheets({ api, online: () => typeof navigator === 'undefined' || navigator.onLine !== false }); made.sampleLeads = l => { api.leads = l || [] }; made.load()
  return made
}
