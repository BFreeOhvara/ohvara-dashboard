// P1250 — made-up old policies for the sample portal. ?old=on (or 1, the bell's link) turns the seeds on; a sample call sheet marked
// "replacing: cancel" and Sold adds its own. Nothing is saved.
import { sampleSheets } from './callSheetSample1241.js'
import { instantOf, zoneOf } from '../lib/callSlots.js'
import { AFTER, cancelSlot, workDays } from '../lib/oldCall1281.js'
const day = n => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA')
const wait = () => new Promise(r => setTimeout(r, 160))
export const oldOn = () => ['on', '1'].includes(new URLSearchParams(globalThis.location?.search || '').get('old'))
const LINE = { phone: '(800) 742-6787', tz: 'America/Chicago', hours: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map(d => [d, { open: '07:30', close: '16:30' }])) }
const card = (id, first, last, x = {}) => ({ id, sheet: null, client: null, main: true, first, last, car: 'Americo', old_car: 'Globe Life', old_num: 'GL448120', state: 'wait', issued: null, paid: null, said: null, bad: null, bad_on: null, done: null, done_by: null, ours: false, couldnt: false, submit: false, booked: null, on_it: false, at: day(3), line: LINE, ...x })
// P1281: the call that cancels it. on(n working days from today, clock); their clock is Eastern, the agent's Central.
const CT = 'America/Chicago', ET = 'America/New_York'
const on = (n, clock, o = {}) => ({ id: `k-${n}-${clock}`, at: instantOf(workDays(day(0), n), clock, ET), moved: false, near: n <= 1, today: n <= 0, ...o })
const booked = (call, o = {}) => ({ want: true, best: 'afternoon', tz: ET, mine: CT, tel: '6145550142', moves: 0, misses: 0, told: false, told_other: false, told_day: false, ask: false, pick: null, with_: false, call, ...o })
let items = [
  card('o8', 'Harold', 'Beck', booked(on(1, '2:00 PM'), { ask: true, told: true, pay_on: day(3), old_car: 'Globe Life' })), card('o9', 'Yvonne', 'Pratt', booked(null, { pick: 'full', pay_on: day(-2), old_car: 'Mutual of Omaha' })),
  card('o1', 'Rosa', 'Marin', { ...booked(on(0, '3:00 PM'), { told: true, told_day: true, pay_on: day(6) }), state: 'ok', issued: day(6), paid: day(2), said: 'eterna' }), card('o2', 'Gloria', 'Santos', { ...booked(on(5, '10:00 AM'), { pay_on: day(-2) }), client: 'sample-client-1', old_num: 'GL771204', car: 'Harborline Life' }),
  card('o3', 'Tom', 'Bell', { state: 'bad', bad: 'declined', bad_on: day(1), old_car: 'Gerber Life', old_num: null, line: null }), card('o4', 'Denise', 'Walker', { client: 'sample-client-4', state: 'ok', ours: true, issued: day(5), paid: day(1), old_car: 'Colonial Penn', old_num: 'CP-20991', car: 'Harborline Life' }),
  card('o5', 'Luis', 'Ortega', { client: 'sample-client-2', state: 'done', issued: day(20), paid: day(14), done: day(9), done_by: 'vas' }), card('o6', 'Ann', 'Price', { issued: day(1) }), card('o7', 'Clara', 'Cole', { given: true, phone: '5125550142', issued: day(4) }),
]
const fromSheets = () => {
  for (const s of Object.values(sampleSheets().get().sheets || {})) {
    if (s.status !== 'sold' || s.info?.replacing !== 'yes' || s.info?.old_plan !== 'cancel' || items.some(x => x.sheet === s.id && x.main)) continue
    const [first, ...rest] = String(s.info.name || '').trim().split(/\s+/)
    const o = s.sale?.old, pay = s.sale?.approved && s.sale.draft ? s.sale.draft : null, at = o?.yes && pay ? o.at || cancelSlot({ day: workDays(pay, AFTER), now: new Date().toISOString(), best: o.best, tz: o.tz, agentTz: CT, week: null, appts: [] }) : null   // P1281
    items = [card(`s-${s.id}`, first, rest.join(' '), { ...(o?.yes ? booked(at ? { id: `k-${s.id}`, at, moved: false, near: false, today: false } : null, { best: o.best, tz: o.tz || null, tel: s.info.phone, pay_on: pay }) : {}), sheet: s.id, car: s.sale?.carrier, old_car: s.info.old_carrier || null, old_num: s.info.old_number || null }), ...items]
  }
}
const seed = x => /^o\d/.test(x.id)
const all = () => { fromSheets(); const shown = items.filter(x => oldOn() || !seed(x)); return { today: day(0), items: shown } }
const stop = m => { throw new Error(m) }
export const SAMPLE_OLD = {
  mine: async () => all(),
  act: async (id, act, p = {}) => {
    await wait()
    const x = items.find(i => i.id === id), kin = i => i.id === id || (x.sheet && i.sheet === x.sheet) || (x.client && i.client === x.client)
    const set = (f, o) => { items = items.map(i => (f(i) ? { ...i, ...(typeof o === 'function' ? o(i) : o) } : i)) }
    const back = i => (i.issued && i.paid && !i.bad ? 'ok' : i.bad ? 'bad' : 'wait')
    if (act === 'dates') { if (p.paid && !p.issued) stop('Add the day it was issued'); if (p.paid < p.issued) stop('The first payment can’t clear before it’s issued'); set(i => kin(i) && !i.done, i => ({ issued: p.issued || null, paid: p.paid || null, said: 'agent', bad: null, bad_on: null, state: i.state === 'kept' ? 'kept' : p.issued && p.paid ? 'ok' : 'wait' })) }
    else if (act === 'bad') set(i => kin(i) && !i.done, { bad: p.why, bad_on: day(0), paid: null, issued: p.why === 'missed' ? x.issued : null, state: 'bad' })
    else if (act === 'done') set(i => i.id === id, { state: 'done', done: p.on, done_by: 'agent' })
    else if (act === 'undone') set(i => i.id === id, i => ({ done: null, done_by: null, state: back(i) }))
    else if (act === 'keep') set(i => i.id === id, { state: 'kept' })
    else if (act === 'cancel') set(i => i.id === id, i => ({ state: back(i) }))
    else if (['not_yet', 'no_answer'].includes(act)) {
      const k = act === 'not_yet' ? 'moves' : 'misses', out = x[k] >= 3, c = x.call
      set(i => i.id === id, out ? { call: null, ask: false, pick: act === 'not_yet' ? 'unpaid' : 'noanswer' } : { [k]: x[k] + 1, ask: false, told: false, told_other: x.told || x.told_other, call: { ...c, at: instantOf(workDays(day(0), act === 'not_yet' ? 4 : 1), '2:00 PM', x.tz || CT), moved: true, near: act !== 'not_yet', today: false } })
    } else if (act === 'pick') set(i => i.id === id, { want: true, pick: null, ask: false, moves: 0, misses: 0, told: false, told_other: x.told || x.told_other, call: { id: `k-${Date.now()}`, at: p.at, moved: !!x.call, near: false, today: false } })
    else if (act === 'told') set(i => i.id === id, { told: true, ...(p.kind === 'day' ? { told_day: true } : {}) })
    else if (act === 'off') set(i => i.id === id, { want: false, can: true, call: null, ask: false, pick: null })
    else if (act === 'add') { if (!p.carrier) stop('Pick the old carrier'); items = [{ ...x, id: `a-${Date.now()}`, main: false, old_car: p.carrier, old_num: p.number || null, done: null, done_by: null, state: back(x) }, ...items] }
    return all()
  },
  // When the call would be: the same pick the server makes, from the sample's own calendar.
  preview: async (p, ctx) => {
    await wait(); if (globalThis.navigator?.onLine === false) stop('Failed to fetch')
    const s = ctx?.settings, mine = s?.timeZone || CT, from = p.draft ? workDays(p.draft, AFTER) : null, tz = p.tz || zoneOf(p.state) || null
    const at = from && cancelSlot({ day: from, now: new Date().toISOString(), best: p.best, tz, agentTz: mine, week: s?.week || null, appts: [...(ctx?.events || []), ...items.filter(i => i.call).map(i => ({ id: i.id, iso: i.call.at }))] })
    return { on: true, at: at || null, tz, mine, best: null, from, full: !!from && !at, already: false }
  },
  answer: async p => { await sampleOldFrom({ ...p, first: 'Client' }, p.old); return all() },
}
// A sample deal or lead that said Yes: its own card, with the call on it.
export async function sampleOldFrom(d, old, ctx = {}) {
  if (!old?.yes) return null
  const id = `d-${d.id || Date.now()}`, had = items.find(i => i.id === id), draft = d.draft && d.status !== 'waiting' ? d.draft : null
  const at = draft ? old.at || cancelSlot({ day: workDays(draft, AFTER), now: new Date().toISOString(), best: old.best, tz: old.tz, agentTz: CT, week: ctx.week || null, appts: [] }) : null
  const x = card(id, d.first, d.last || '', { ...booked(at ? { id: `k-${id}`, at, moved: false, near: false, today: false } : null, { best: old.best, tz: old.tz || null, tel: d.phone, pay_on: draft }), car: d.carrier, old_car: old.carrier, old_num: null, line: null })
  items = had ? items.map(i => (i.id === id ? x : i)) : [x, ...items]
  return x
}
