// P1232 — sample data for Join our team (/template and sample mode; nothing leaves the browser).
// ?join= none (default) · pick · booked · review · offer · no · owner · full (no open times)
import { useSyncExternalStore } from 'react'

const KINDS = ['none', 'pick', 'booked', 'review', 'offer', 'no', 'owner', 'full', 'bare']
const START = (() => { try { const v = new URLSearchParams(window.location.search).get('join'); return KINDS.includes(v) ? v : 'none' } catch { return 'none' } })()
const H = 3600000
// 15-minute times, 9 AM–7 PM Central-ish, Mon–Sat, from tomorrow, a few taken.
function slots() {
  const out = []
  const d0 = new Date(); d0.setHours(0, 0, 0, 0)
  for (let d = 1; d <= 14; d++) {
    const day = new Date(d0.getTime() + d * 24 * H)
    if (day.getDay() === 0) continue
    for (let q = 0; q < 40; q++) if ((d * 7 + q * 5) % 9 > 2) out.push(new Date(day.getTime() + 9 * H + q * 15 * 60000).toISOString())
  }
  return out
}
const ME = { first: 'Dana', last: 'Whitfield', email: 'dana.whitfield@example.com', phone: '(214) 555-0100', states: ['TX', 'FL', 'GA'], npn: '19283746' }
const app = (o = {}) => ({ id: 's-app', status: 'pending', stage: 'new', at: new Date(Date.now() - 2 * H).toISOString(), call: null, offered: false, again_on: null, ...o })
function build(k) {
  const s = slots()
  const base = { ok: true, team: 'Saint Imperial', me: k === 'bare' ? { ...ME, phone: '', states: [], npn: '' } : ME, app: null, owner: null, other: null, slots: k === 'full' ? [] : s }
  const at = s.find(x => { const d = new Date(x); return d.getDay() === 4 && d.getHours() === 14 && d.getMinutes() === 30 }) || s[60]
  if (k === 'pick' || k === 'full') return { ...base, app: app() }
  if (k === 'booked') return { ...base, app: app({ stage: 'booked', call: { at, minutes: 15 } }) }
  if (k === 'review') return { ...base, app: app({ stage: 'interview', call: { at: new Date(Date.now() - 20 * H).toISOString(), minutes: 15 } }) }
  if (k === 'offer') return { ...base, app: app({ stage: 'contracting', offered: true }) }
  if (k === 'no') return { ...base, app: app({ status: 'declined', stage: 'not_fit', again_on: new Date(Date.now() + 21 * 24 * H).toISOString().slice(0, 10) }) }
  if (k === 'owner') return { ...base, owner: { name: 'Summit Life Group' } }
  return base
}
let state = null
const subs = new Set()
const get = () => (state ||= build(START))
const set = v => { state = v; subs.forEach(f => f()) }
export const useSampleJoin = () => useSyncExternalStore(f => { subs.add(f); return () => subs.delete(f) }, get)

const wait = () => new Promise(r => setTimeout(r, 300))
export const SAMPLE_JOIN = {
  async apply() { await wait(); set({ ...get(), app: app() }) },
  async book(at) { await wait(); set({ ...get(), app: { ...get().app, stage: 'booked', call: { at, minutes: 15 } } }) },
  async cancel() { await wait(); set({ ...get(), app: { ...get().app, stage: 'new', call: null } }) },
  async withdraw() { await wait(); set({ ...get(), app: null }) },
  async accept() { await wait(); set({ ...get(), app: null }) },
}
