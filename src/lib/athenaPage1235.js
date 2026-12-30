// P1235 — what page they're on, as the server knows it (supabase/functions/athena/tools.js PAGES), and the way to a page she
// names. No React here, so node --test runs it.
import { paths } from '../template/paths.js'
export function pageNow(pathname, search = '') {
  const p = `/${String(pathname).replace(/^\/(template|preview)(?=\/|$)/, '').replace(/^\/agent(?=\/|$)/, '').replace(/^\/+|\/+$/g, '')}`; const q = new URLSearchParams(search)
  const [, seg, id] = p.split('/'); const page = seg === 'inbounds' ? 'leads' : seg
  if (page === 'leads' && id) return { key: 'lead', id }
  if (page === 'clients' && id) return { key: 'client', id }
  if (page === 'leads') return { key: q.get('tab') === 'hot' ? 'p-leads-hot' : q.get('tab') === 'outreach' ? (q.get('show') === 'texts' ? 'p-texts' : 'p-dialer') : 'p-leads' }
  if (page === 'settings') return { key: ['profile', 'alerts', 'calls', 'look'].includes(q.get('tab')) ? `p-set-${q.get('tab')}` : 'p-settings' }
  if (page === 'team') return { key: { board: 'p-team-board', retention: 'p-team-retention' }[q.get('tab')] || 'p-team' }
  if (page === 'submit') return { key: 'a-submit' }
  return { key: ['clients', 'calendar', 'activity', 'billing', 'messages', 'pay'].includes(page) ? `p-${page}` : 'p-overview' }
}
// A page she names → an action this shell runs, or an address. The phone has no tabs for some of them: the closest page.
const NEAR = { 'p-leads-hot': () => `${paths.leads()}?tab=hot`, 'p-texts': () => paths.outreach('texts'), 'p-dialer': () => paths.dialer(), 'p-clients-needs_attention': () => paths.clients('needs_attention'), 'p-leads': () => paths.leads(), 'p-clients': () => paths.clients() }
export function wayTo(key, index, acts = {}) {
  const [kind, id] = String(key).split(/:(.*)/)
  if (kind === 'sheet') return { act: () => acts.openSheet?.(id) }   // P1241: the call sheet she filled in
  if (kind === 'deal') { let fill = {}; try { fill = JSON.parse(id) } catch { /* an empty form */ } return acts.openDeal ? { act: () => acts.openDeal(fill) } : { to: paths.home() } }   // P1282: the deal she heard, filled in
  if (kind === 'lead') return { to: paths.lead(id) }
  if (kind === 'client') return { to: paths.client(id) }
  if (kind === 'path') return { to: /^\/agent(?=[/?]|$)/.test(id) ? id : paths.home() }   // P1238: "Your idea is live" opens it
  const e = index.find(x => x.id === key)
  const act = e && (acts[e.phoneAct] || acts[e.act])
  return act ? { act } : { to: e?.to || NEAR[key]?.() || paths.home() }
}
