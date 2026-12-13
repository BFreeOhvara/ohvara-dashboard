// P1161 (Brayden, Dec 12) — soft launch: Fresh leads (our own Meta ads) stay "Coming soon" until Brayden opens them
// after the $5 Meta test (P1144). One switch, app_settings.fresh_leads_open (migration 325), read by anyone through
// fresh_leads_open(); admins flip it in Admin › Ads. While it's off every place that sells Fresh leads shows Coming
// soon with no way to buy (Billing › Start something, the Add Leads drawer, the Leads page, sign-up), and the server
// refuses a new Fresh leads charge anyway (fresh_leads_guard). Agents who already have Fresh leads keep them.
// Sample portals: closed too (it's the launch truth), flipped from the same admin switch.

export const FRESH_SOON = 'Coming soon'
export const FRESH_SOON_LINE = 'New people who asked about coverage, opening soon. Start with your own leads and the Dialer today.'

// The server answer → open or not. Anything unexpected (function not there yet, an error) reads as closed.
export const freshOpenOf = (data, error) => !error && data === true

let sampleOpen = false
const subs = new Set()
export const sampleFresh = {
  get: () => sampleOpen,
  set: on => { sampleOpen = !!on; subs.forEach(f => f()) },
  subscribe: f => { subs.add(f); return () => subs.delete(f) },
}

// One read per page load, shared by every caller; admin's flip refreshes it.
let cache = null
export function loadFreshOpen(db, { fresh = false } = {}) {
  if (!cache || fresh) {
    cache = Promise.resolve(db.rpc('fresh_leads_open'))
      .then(({ data, error }) => freshOpenOf(data, error))
      .catch(() => false)
  }
  return cache
}
export async function setFreshOpen(db, on) {
  const { data, error } = await db.rpc('admin_fresh_leads_open', { p_on: !!on })
  if (error) throw new Error(error.message || 'Couldn’t change it.')
  cache = Promise.resolve(data === true)
  return data === true
}

// A Billing "Start something" row for Fresh leads: what it says and whether it can be started.
export const freshAddRow = (open, row) => (open ? row : { ...row, line: FRESH_SOON_LINE, soon: true })
