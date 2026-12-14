// P1011 (Brayden, Dec 14) — Servicing stays "Coming soon" until Brayden opens it (no VAs yet). Same pattern as Fresh
// leads (P1161, lib/freshLeads1161.js): one switch, app_settings.servicing_open (migration 333), read by anyone through
// servicing_open(); admins flip it in Admin › Ads next to the Fresh leads switch. While it's off every place that
// starts Servicing shows Coming soon with no way to buy (Billing › Start something / Add a product, the Servicing
// drawer and ?add=servicing, Clients and Submit's Start Servicing cards, the Leads "Add Servicing" line, sign-up,
// search, a Team Leader paying for Servicing), and the server refuses a new Servicing purchase or team sponsorship
// anyway. Agents who already have Servicing keep it. Sample portals: closed too, flipped from the same admin switch.

export const SERVICING_SOON = 'Coming soon'
export const SERVICING_SOON_TITLE = 'Servicing · Coming soon'
export const SERVICING_SOON_LINE = 'Our team will keep your clients’ policies on the books. Opening soon.'

// The server answer → open or not. Anything unexpected (function not there yet, an error) reads as closed.
export const servicingOpenOf = (data, error) => !error && data === true

let sampleOpen = false
const subs = new Set()
export const sampleServicing = {
  get: () => sampleOpen,
  set: on => { sampleOpen = !!on; subs.forEach(f => f()) },
  subscribe: f => { subs.add(f); return () => subs.delete(f) },
}

// One read per page load, shared by every caller; admin's flip refreshes it.
let cache = null
export function loadServicingOpen(db, { fresh = false } = {}) {
  if (!cache || fresh) {
    cache = Promise.resolve().then(() => db.rpc('servicing_open'))
      .then(({ data, error }) => servicingOpenOf(data, error))
      .catch(() => false)
  }
  return cache
}
export async function setServicingOpen(db, on) {
  const { data, error } = await db.rpc('admin_servicing_open', { p_on: !!on })
  if (error) throw new Error(error.message || 'Couldn’t change it.')
  cache = Promise.resolve(data === true)
  return data === true
}

// A Billing "Start something" row for Servicing: what it says and whether it can be started. The desktop row's words
// are `line`, the phone's `sub`; closed swaps them for the Coming soon line and drops the way to start it.
export function servicingAddRow(open, row) {
  if (open) return row
  const { act, q, to, ...rest } = row // eslint-disable-line no-unused-vars
  return { ...rest, ...('sub' in row ? { sub: SERVICING_SOON_LINE } : { line: SERVICING_SOON_LINE }), soon: true }
}

// What a Team Leader / agency owner may turn on paying for: no Servicing while it's closed (one already on stays).
export const sponsorable = (products, open) => (open ? products : products.filter(p => p.key !== 'servicing'))
