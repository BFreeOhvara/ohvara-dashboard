// P1282 — made-up submitted deals for the sample portal: the same answers the server gives (hooks/dealsReal1282.js), in memory.
import { createDeals, today, waText } from '../lib/deals1282.js'
import { sampleOldFrom } from './oldPolicySample1250.js'

const ago = (d, h = 0) => new Date(Date.now() - (d * 24 + h) * 36e5).toISOString()
const day = n => today(new Date(Date.now() + n * 864e5))
const NAME = 'Dana Whitfield'
const seed = () => [
  { id: 'sd-1', status: 'waiting', first: 'Harold', last: 'Beck', phone: '6145550142', ap: 1320, carrier: 'Mutual of Omaha', product: null, policy_number: null, draft: null, at: null, created_at: ago(1, 3), discord: 'waiting', whatsapp: 'waiting' },
  { id: 'sd-2', status: 'approved', first: 'Yvonne', last: 'Pratt', phone: null, ap: 864, carrier: 'Transamerica', product: 'Final expense', policy_number: null, draft: day(4), at: ago(2), created_at: ago(2), discord: 'posted', whatsapp: 'posted' },
]
function sampleApi() {
  const q = new URLSearchParams(globalThis.window?.location?.search || '')
  let rows = q.get('deals') === 'none' ? [] : seed()
  const alone = q.get('deals') === 'alone'                                 // ?deals=alone (P1288): an agent with no team
  const wa = !alone && q.get('wa') !== 'off'                                        // ?wa=off: a team the bot doesn't post for sees its exact message
  const wait = async () => { await new Promise(r => setTimeout(r, 220)); if (globalThis.navigator?.onLine === false) throw Object.assign(new Error('No connection'), { offline: true }) }
  const out = d => ({ lead_id: null, policy_id: null, to_service: false, ...structuredClone(d), whatsapp_text: d.draft && !alone ? waText(d, NAME) : null })
  const posting = d => ({ ...d, status: 'approved', at: new Date().toISOString(), discord: alone ? 'off' : 'posting', whatsapp: wa ? 'posting' : 'off', till: Date.now() + 5000 })
  // Both posts land a few seconds later, like the bot does it.
  const now = d => { if (d.till && Date.now() > d.till) Object.assign(d, { discord: alone ? 'off' : 'posted', whatsapp: wa ? 'posted' : 'off', till: 0 }); return d }
  const one = id => { const d = rows.find(x => x.id === id); if (!d) throw Object.assign(new Error('That deal isn’t there any more'), { code: 'P0002' }); return now(d) }
  const withOld = async (d, said) => put({ ...d, said, old: said ? (said.yes ? 'yes' : 'no') : null, old_card: await sampleOldFrom(d, said) })   // P1281
  const put = d => { rows = [d, ...rows.filter(x => x.id !== d.id)]; return out(d) }
  return {
    list: async () => ({ on: q.get('deals') !== 'off' && ['deals', 'teammember', 'agency'].some(k => q.has(k)),   // like the real one: only on a team it's on for
      name: NAME, team: !alone, servicing: false, old_on: q.get('oldask') !== 'off', discord: !alone, whatsapp: wa, deals: rows.map(d => out(now(d))), sheets: [] }),
    get: async id => out(one(id)),
    submit: async (id, p) => { await wait(); const had = rows.find(x => x.id === id); if (had) return { ...out(had), again: true }; const d = { ...p, id, created_at: new Date().toISOString() }; return withOld(p.approved ? posting(d) : { ...d, status: 'waiting', at: null, discord: 'waiting', whatsapp: wa ? 'waiting' : 'off' }, p.old) },
    approved: async (id, draft) => { await wait(); const d = one(id); return withOld(posting({ ...d, draft }), d.said) },
    change: async (id, p) => { await wait(); const d = one(id); return withOld({ ...d, ...p, old: d.old, status: d.status }, p.old || d.said) },
    takeBack: async id => { await wait(); const d = one(id); rows = rows.filter(x => x.id !== id); return { ...out(d), status: 'taken_back' } },
    sheetApproved: async () => ({}),
  }
}
let made = null
export function sampleDeals() {
  if (!made) { made = createDeals({ api: sampleApi(), online: () => globalThis.navigator?.onLine !== false }); made.load() }
  return made
}
