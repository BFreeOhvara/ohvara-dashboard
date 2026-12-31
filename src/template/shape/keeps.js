import { retentionSample, SAMPLE_RETENTION } from '../retentionSample1270.js'
import { stepMonth } from '../../lib/retention1270.js'
import { KEEPS, READ_AT } from './agency.js'

// P1293 — who keeps their policies is on for the sample's own team, so its place in the new shape can be clicked. A leader sees the same people as on
// Team; an agent sees their own, which match their Clients. Asking for one of today's in the address (?retention=…) still shows that one.
const K = (n, x = {}) => ({ n, n30: Math.max(0, n - 4), n3: Math.max(0, n - 12), all: n + 5, wait: 3, wait_ap: 2700, old: 0, old_ap: 0, ...x })
const P = (id, name, agent, d30, m3, rcb, k, saved = [0, 0]) => ({ id, name, agent, gone: false, d30, m3, rcb, k, saved: { n: saved[0], ap: saved[1] } })
const ME = P('k0', 'Dana Whitfield', 's-own', KEEPS.d30, KEEPS.m3, KEEPS.rcb, K(22, { all: 25, wait: 3, wait_ap: 3414 }), KEEPS.saved)
const TEAM = [ME, P('k1', 'Ben Cole', 's-ben', 84.2, 72, 12.4, K(31), [1, 910]), P('k2', 'Dev Shah', 's-dev', 95.1, 88, 3.2, K(58), [3, 3870]), P('k3', 'Cara Lin', 's-cara', 92.3, 85, 5.8, K(17)), P('k4', 'Ana Ruiz', 's-ana', 94, 87, 4.1, K(49), [2, 2140])]
const I = (id, person, first, last1, carrier, cls, since, ap, state) => ({ id, person, first, last1, carrier, st: 'TX', ap, cls, word: cls, since, draft: null, times: 1, gone: null, state, off_on: since, paid: true, closed: null })
const ITEMS = [I('ki1', 'k0', 'Ann', 'L', 'Harborline Life', 'missed', '2026-10-28', 769.2, 'risk'), I('ki2', 'k1', 'Kim', 'S', 'Transamerica', 'missed', '2026-10-29', 1100, 'risk'), I('ki3', 'k1', 'Rosa', 'M', 'Americo', 'lapsed', '2026-11-01', 1320, 'off')]
const at = new Date(`${READ_AT}:00-06:00`).toISOString(), NOW = '2026-11', TODAY = '2026-11-02'
let goals = { d30: 90, m3: 80, rcb: 10 }
const make = (month, mine) => {
  const m = month && month < NOW ? month : NOW, who = x => (mine ? x.person === 'k0' : true)
  return { on: true, month: m, from: stepMonth(NOW, -2), today: TODAY, one: mine, me: 's-own', goals, read: { policies: at, calls: at, list: true }, held: false, left: '', people: mine ? [ME] : TEAM, items: ITEMS.filter(who).filter(x => m === NOW || x.state === 'risk') }
}
export function keeps(house) {
  if (!house || retentionSample()) return
  Object.assign(SAMPLE_RETENTION, {
    on: async () => (/teammember=/.test(globalThis.location?.search || '') ? 'own' : 'team'),
    team: async m => make(m, false), mine: async m => make(m, true), goals: async g => { goals = { ...g }; return make(null, false) },
  })
}
