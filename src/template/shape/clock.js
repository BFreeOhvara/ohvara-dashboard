// P1293 — one day for the whole sample. Leads, the calendar and clients were always written for Monday, Nov 2, 2:14 PM Central. Pay, deals and
// the team read the real clock, so "next Friday's pay" and "Friday's calls" were months apart. In the new version everybody's clock says Nov 2.
// Only the page open at /template?look=new; it runs on from there like any clock.
export const SAMPLE_AT = '2026-11-02T14:14:00-06:00'

export function shifted(Real, at = SAMPLE_AT) {
  const by = Real.parse(at) - Real.now()
  return new Proxy(Real, {
    construct: (T, args) => (args.length ? new T(...args) : new T(Real.now() + by)),
    apply: T => new T(Real.now() + by).toString(),
    get: (T, k) => (k === 'now' ? () => Real.now() + by : Reflect.get(T, k)),
  })
}
let set = false, by = 0
export function setClock() { if (set) return; set = true; by = Date.parse(SAMPLE_AT) - Date.now(); globalThis.Date = shifted(globalThis.Date) }
// People whose made-up days were worked out when the page loaded (the team's steps) move with it, in place. Run it before setClock().
export function moveToSampleDay(x, by = Date.parse(SAMPLE_AT) - Date.now()) {
  const days = Math.round((Date.parse(SAMPLE_AT.slice(0, 10)) - Date.parse(new Date().toLocaleDateString('en-CA'))) / 864e5)
  const move = v => {
    if (/^\d{4}-\d\d-\d\dT[\d:.]+Z$/.test(v)) return new Date(Date.parse(v) + by).toISOString()
    if (/^\d{4}-\d\d-\d\d(T\d\d:\d\d)?$/.test(v)) { const t = new Date(`${v.slice(0, 10)}T12:00:00Z`); t.setUTCDate(t.getUTCDate() + days); return t.toISOString().slice(0, 10) + v.slice(10) }
    return v
  }
  const seen = new Set(), walk = o => {
    if (!o || typeof o !== 'object' || seen.has(o) || Object.isFrozen(o)) return
    seen.add(o)
    for (const k of Object.keys(o)) { const v = o[k]; if (typeof v === 'string') { const m = move(v); if (m !== v) o[k] = m } else walk(v) }
  }
  walk(x); return x
}
// A copy with every date that's more than four weeks after the sample's day moved back onto it: the Dialer's week is worked out when the page
// loads, on the real day.
export function onSampleDays(x, now = Date.parse(SAMPLE_AT)) {
  const days = Math.round(-by / 864e5)
  const walk = v => {
    if (typeof v === 'string' && /^\d{4}-\d\d-\d\d(T[\d:.]+Z)?$/.test(v) && Date.parse(v) > now + 28 * 864e5) { const t = new Date(Date.parse(v) - days * 864e5).toISOString(); return v.length === 10 ? t.slice(0, 10) : t }
    if (Array.isArray(v)) return v.map(walk)
    return v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype ? Object.fromEntries(Object.entries(v).map(([k, y]) => [k, walk(y)])) : v
  }
  return days > 0 ? walk(x) : x
}
// Some made-up times were worked out before the clock was set ("4 minutes ago" from the real day). This puts them on the sample's day.
export const onSampleDay = iso => (iso && by && Date.parse(iso) > Date.now() + 60e3 ? new Date(Date.parse(iso) + by).toISOString() : iso)
