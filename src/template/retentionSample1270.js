// P1270 — made-up retention numbers for the sample portal. ?retention=on (or stale, empty, one, big, unread: on but policies never saved, unread-admin) turns them on; nothing is saved.
import { stepMonth } from '../lib/retention1270.js'
const day = n => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA')
const now = () => day(0).slice(0, 7)
// The sample admin's Our team has it on by itself (P1285); on the other sample pages it's the address that says so.
export const retentionSample = () => { const l = globalThis.location, v = new URLSearchParams(l?.search || '').get('retention'); return ['on', 'stale', 'empty', 'one', 'big', 'unread', 'unread-admin'].includes(v) ? v : /^\/preview\/admin/.test(l?.pathname || '') ? 'on' : '' }
const K = (n, x = {}) => ({ n, n30: Math.max(0, n - 4), n3: Math.max(0, n - 12), all: n + 5, wait: 3, wait_ap: 2700, old: 0, old_ap: 0, ...x })
const P = (id, name, d30, m3, rcb, k, saved = [0, 0], x = {}) => ({ id, name, agent: null, gone: false, d30, m3, rcb, k, saved: { n: saved[0], ap: saved[1] }, ...x })
const NAMES = ['Alma Reyes', 'Bo Whitaker', 'Cy Okafor', 'Dina Marsh', 'Eli Santos', 'Fern Doyle', 'Gil Navarro', 'Hana Brooks', 'Ivo Lang', 'Jade Pruitt', 'Kai Mercer', 'Lola Finch']
const eternaOn = () => new URLSearchParams(globalThis.location?.search || '').get('eterna') === 'on'
const people = () => [
  P('a2', 'Ben Cole', 86.4, 71, 12.5, K(38), [2, 1910], { agent: 's-ben' }), P('a4', 'Dev Shah', 95.2, 88, 3.1, K(64), [4, 5220], { agent: 's-dev' }), P('a3', 'Cara Lin', 97, 100, 0, K(7), [0, 0], { agent: 's-cara' }),
  P('a0', 'Marcus Webb', 91, 82, 6, K(29), [1, 730], { agent: 's-own' }), P('a7', 'Gus Hale', 78, 64, 15, K(22), [0, 0], { gone: true }), P('a9', 'Ana Ruiz', null, null, null, K(0, { all: 0, wait: 0, wait_ap: 0 }), [0, 0], { agent: 's-ana' }), P('a8', 'Imani Cross', null, null, null, K(0, { all: 0, wait: 0, wait_ap: 0 })),
  ...(eternaOn() ? [P('et3', 'Dara Pryor', 84, 70, 11, K(16), [0, 0], { quiet: true })] : [])] // P1289: somebody who came in from Eterna
const I = (id, person, first, last1, carrier, cls, ago, ap, state, paid, x = {}) => ({ id, person, first, last1, carrier, st: 'TX', ap, cls, word: cls, since: day(ago), draft: null, times: 1, gone: null, state, off_on: day(ago), paid, closed: null, ...x })
const items = () => [
  I('t2', 'a7', 'Lee', 'D', 'Ethos', 'missed', 3, 820, 'risk', true), I('t3', 'a2', 'Kim', 'S', 'TransAmerica', 'missed', 4, 1100, 'risk', true), I('r9', 'a4', 'Pat', 'B', 'Americo', 'underwriting', 2, 640, 'risk', false, { word: 'UW ACTION NEEDED' }),
  I('t1', 'a2', 'Rosa', 'M', 'Americo', 'lapsed', 7, 1900, 'off', true), I('t5', 'a4', 'Sam', 'O', 'Americo', 'lapsed', 2, 480, 'off', true), I('r1', 'a2', 'Theo', 'K', 'Americo', 'lapsed', 9, 1320, 'off', true, { word: 'EFF RCB' }),
  I('r2', 'a3', 'Uma', 'J', 'Mutual of Omaha', 'declined', 5, 900, 'off', false), I('r3', 'a7', 'Vic', 'N', 'Ethos', 'lapsed', 11, 610, 'off', null, { closed: 'gone' }),
  ...(eternaOn() ? [I('e1', 'et3', 'Jo', 'P', 'Foresters', 'missed', 6, 940, 'risk', true)] : [])]
let goals = { d30: 90, m3: 80, rcb: 10 }
function make(month, mine) {
  const kind = retentionSample(); if (!kind) return null
  const m = month && month < now() ? month : now(), read = at => ({ policies: at, calls: at, list: true }), at = new Date(Date.now() - (kind === 'stale' ? 3.2 * 86400000 : 5 * 3600000)).toISOString()
  const d = { on: true, month: m, from: stepMonth(now(), -2), today: day(0), one: false, me: 's-own', goals, read: read(at), held: false, left: '2 policies left out: the agent isn’t on the Agents page', people: people(), items: m === now() ? items() : items().filter(x => x.state === 'risk' || x.ap > 800) }
  if (kind === 'empty') return { ...d, people: [], items: [], left: '', read: read(null) }
  if (kind.startsWith('unread')) { const z = K(0, { all: 0, wait: 0, wait_ap: 0 }); return { ...d, items: [], left: '', held: true, read: { policies: null, calls: at, list: true }, people: d.people.map(p => ({ ...p, d30: null, m3: null, rcb: null, k: z, saved: { n: 0, ap: 0 } })), ...(kind === 'unread-admin' ? { next: { stopped: true, chat: null, wait: 2 } } : null), ...(mine ? { one: true, people: [] } : null) } }
  if (kind === 'one') return { ...d, left: '', people: [P('a3', 'Cara Lin', 100, null, 0, K(1, { n30: 1, n3: 0, all: 1, wait: 0, wait_ap: 0 }), [0, 0], { agent: 's-cara' })], items: [] }
  if (kind === 'big') d.people = [...d.people, ...Array.from({ length: 53 }, (_, i) => P(`b${i}`, `${NAMES[i % 12].split(' ')[0]} ${NAMES[(i * 5 + 3) % 12].split(' ')[1]}`, 80 + (i % 20), 68 + (i % 30), i % 16, K(4 + i), [i % 4, (i % 4) * 700]))]
  return mine ? { ...d, one: true, left: '', people: d.people.filter(p => p.id === 'a2'), items: d.items.filter(x => x.person === 'a2') } : d
}
const wait = () => new Promise(r => setTimeout(r, 180))
export const SAMPLE_RETENTION = {
  on: async () => (!retentionSample() ? null : /teammember=/.test(globalThis.location?.search || '') ? 'own' : 'team'),
  team: async m => make(m, false),
  mine: async m => make(m, true),
  goals: async g => { await wait(); goals = { ...g }; return make(null, false) },
}
