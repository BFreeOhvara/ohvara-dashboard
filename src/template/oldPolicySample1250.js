// P1250 — made-up old policies for the sample portal. ?old=on (or 1, the bell's link) turns the seeds on; a sample call sheet marked
// "replacing: cancel" and Sold adds its own. Nothing is saved.
import { sampleSheets } from './callSheetSample1241'
const day = n => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA')
const wait = () => new Promise(r => setTimeout(r, 160))
export const oldOn = () => ['on', '1'].includes(new URLSearchParams(globalThis.location?.search || '').get('old'))
const LINE = { phone: '(800) 742-6787', tz: 'America/Chicago', hours: Object.fromEntries(['mon', 'tue', 'wed', 'thu', 'fri'].map(d => [d, { open: '07:30', close: '16:30' }])) }
const card = (id, first, last, x = {}) => ({ id, sheet: null, client: null, main: true, first, last, car: 'Americo', old_car: 'Globe Life', old_num: 'GL448120', state: 'wait', issued: null, paid: null, said: null, bad: null, bad_on: null, done: null, done_by: null, ours: false, couldnt: false, submit: false, booked: null, on_it: false, at: day(3), line: LINE, ...x })
let items = [
  card('o1', 'Rosa', 'Marin', { state: 'ok', issued: day(6), paid: day(2), said: 'eterna' }), card('o2', 'Gloria', 'Santos', { client: 'sample-client-1', old_num: 'GL771204', car: 'Harborline Life' }),
  card('o3', 'Tom', 'Bell', { state: 'bad', bad: 'declined', bad_on: day(1), old_car: 'Gerber Life', old_num: null, line: null }), card('o4', 'Denise', 'Walker', { client: 'sample-client-4', state: 'ok', ours: true, issued: day(5), paid: day(1), old_car: 'Colonial Penn', old_num: 'CP-20991', car: 'Harborline Life' }),
  card('o5', 'Luis', 'Ortega', { client: 'sample-client-2', state: 'done', issued: day(20), paid: day(14), done: day(9), done_by: 'vas' }), card('o6', 'Ann', 'Price', { issued: day(1) }), card('o7', 'Clara', 'Cole', { given: true, phone: '5125550142', issued: day(4) }),
]
const fromSheets = () => {
  for (const s of Object.values(sampleSheets().get().sheets || {})) {
    if (s.status !== 'sold' || s.info?.replacing !== 'yes' || s.info?.old_plan !== 'cancel' || items.some(x => x.sheet === s.id && x.main)) continue
    const [first, ...rest] = String(s.info.name || '').trim().split(/\s+/)
    items = [card(`s-${s.id}`, first, rest.join(' '), { sheet: s.id, car: s.sale?.carrier, old_car: s.info.old_carrier || null, old_num: s.info.old_number || null }), ...items]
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
    else if (act === 'add') { if (!p.carrier) stop('Pick the old carrier'); items = [{ ...x, id: `a-${Date.now()}`, main: false, old_car: p.carrier, old_num: p.number || null, done: null, done_by: null, state: back(x) }, ...items] }
    return all()
  },
}
