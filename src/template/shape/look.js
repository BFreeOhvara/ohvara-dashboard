// P1293 — the sample portal has two versions. /template is today's, with nothing added. /template?look=new is the new shape, and
// /template?look=old is today's with the Old / New line on top, so one click goes to the same page in the other version. Nobody's real
// portal reads any of this: only TemplateApp.jsx (the sample) imports this folder (p1293.test.js checks it).
//
// No imports on purpose: it's the first thing TemplateApp loads, because who the sample person is has to be in the address before a page asks.
const win = globalThis.window
const read = s => new URLSearchParams(s || '')
const asked = read(win?.location?.search).get('look')

export const LOOK = asked === 'new' || asked === 'old' ? asked : null
// P1299 — the new version looks like the portal itself. The line on top (Strip.jsx) is there only with bar=1 in the address: for the robots and us.
export const BAR = LOOK === 'old' || (LOOK === 'new' && read(win?.location?.search).has('bar'))

// What stays on every link: the version, who the sample person is (products= is somebody on no team), what Eterna has about their team
// (eterna=on, P1289), the Servicing switch (switches.js), and the line on top (bar=1, P1299).
export const KEEP = ['look', 'teammember', 'agency', 'eterna', 'servicing', 'products', 'bar']
const WHO = ['teammember', 'agency']
export const PEOPLE = [
  { key: 'agent', label: 'Agent', at: 'teammember=house' },
  { key: 'new', label: 'New agent', at: 'teammember=house&products=none' },
  { key: 'leader', label: 'Team Leader', at: 'agency=house' },
  { key: 'recruit', label: 'Recruit', at: 'teammember=house' },
]

// A link's address with the kept parts of the current one added, unless the link names them itself. A link that names a person (a
// recruit's way back to their Team Leader) keeps the person it names.
export function carry(search = '', from = win?.location?.search || '') {
  const rest = String(search || '').replace(/^\?/, ''), to = read(rest), now = read(from), named = WHO.some(k => to.has(k))
  const add = KEEP.filter(k => now.has(k) && !to.has(k) && !(named && WHO.includes(k)))
  const all = [...add.map(k => `${k}=${encodeURIComponent(now.get(k))}`), rest].filter(Boolean).join('&')
  return all ? `?${all}` : ''
}
// Somebody else's portal, or the other version: the page has to load again, because the sample reads both once.
export function changes(search = '', from = win?.location?.search || '') {
  const to = read(search), now = read(from)
  return ['look', 'products', ...WHO].some(k => to.get(k) !== now.get(k))
}

const STAGE = { needs: 'needs_attention', waiting: 'working', force: 'protected', closed: 'closed' } // Clients' tabs, by today's names
// The same page in the other version. Nearly every address is the same on purpose, so old links, alerts and emails keep working. The few
// that only one version has go to the page that holds the same thing.
export function swap(path, search, to) {
  const q = read(search); let p = path || '/'
  q.set('look', to); if (to === 'new') q.set('bar', '1'); q.delete('find')                                       // what What's where was looking for
  if (to === 'old') {
    if (/^\/clients\/sd-/.test(p) || p === '/carriers') p = '/'             // a deal they submitted and their carriers have no page of their own today
    if (p === '/calls') p = '/leads'                                       // the call log is on Leads today
    if (p === '/outreach') { p = '/leads'; const calls = q.get('show') === 'calls'; q.delete('show'); q.set('tab', 'outreach'); q.set('show', calls ? 'calls' : 'all'); q.delete('list') }
    if (p === '/leads') q.delete('live')
    if (p === '/leads' && q.get('tab') === 'list') q.delete('tab')
    if (p === '/leads' && ['booked', 'follow', 'no_show', 'sold', 'not_interested'].includes(q.get('tab'))) q.delete('tab')
    if (p === '/clients' && STAGE[q.get('show')]) { q.set('stage', STAGE[q.get('show')]); q.delete('show') }
    if (p === '/leads' && q.has('list')) { q.delete('list'); q.set('tab', 'outreach'); q.set('show', 'all') }
  }
  if (to === 'new' && p === '/more') p = '/'                                // the menu under your picture has it all
  return `/template${p === '/' ? '' : p}?${q}`
}
// The same version as somebody else.
export function asPerson(key, path, search, look = LOOK) {
  const who = PEOPLE.find(x => x.key === key) || PEOPLE[0], q = read(search)
  if (key === 'recruit') return `/template/recruit/day5/today?look=${look}&${who.at}${q.has('bar') ? '&bar=1' : ''}`
  const p = path.startsWith('/recruit/') ? '/' : path
  for (const k of [...WHO, 'products', 'person', 'recruit', 'marcus', 'as', 'look']) q.delete(k)
  return `/template${p === '/' ? '' : p}?look=${look}&${who.at}${String(q) ? `&${q}` : ''}`
}
export const personAt = (path, search) => (path.startsWith('/recruit/') ? 'recruit' : read(search).get('teammember') && read(search).get('products') === 'none' ? 'new' : read(search).get('teammember') || !read(search).get('agency') ? 'agent' : 'leader')

const at = q => `${win.location.pathname}?${q}${win.location.hash}`
if (LOOK) {
  // The same person in both versions: an agent on our team.
  const q = read(win.location.search)
  if (!WHO.some(k => q.has(k)) && !q.has('products')) q.set('teammember', 'house')
  if (WHO.some(k => q.get(k) === 'house') && !q.has('eterna')) q.set('eterna', 'on')
  win.history.replaceState(win.history.state, '', at(q))
  win.document.documentElement.dataset.look = LOOK
}
// Their team has Pay and Athena, so the sample does in both versions. The sample asks the address for those once and remembers, so the
// address says it only while it's being asked.
export function seed(...ask) {
  if (!LOOK) return
  const was = win.location.href, q = read(win.location.search)
  // In the new one a Team Leader has Mine and Team on Pay, as in the real portal since P1286. The old one stays as it was.
  for (const [k, v] of [['pay', LOOK === 'new' && q.get('agency') && !q.get('teammember') ? 'lead' : 'on'], ['a1235', 'closed'], ...(LOOK === 'new' && q.get('products') === 'none' ? [['deals', 'none']] : [])]) if (!q.has(k)) q.set(k, v)
  win.history.replaceState(win.history.state, '', at(q))
  ask.forEach(f => f())
  win.history.replaceState(win.history.state, '', was)
}
