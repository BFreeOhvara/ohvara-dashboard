// P1300 — the sample's turns (made-up people of trackerSample1223.js): somebody who's stuck, steps that are the leader's, and a question. In memory.
// The extra person of ?marcus= and ?newagent= has what's the leader's on their own steps.
import { forLeader } from '../lib/path1234.js'
import { SAMPLE_TRACKER, sampleTracker } from './trackerSample1223.js'
import { doorOn } from './doorSample1237.js'

const at = (d, h = 9) => { const x = new Date(Date.now() - d * 86400000); x.setHours(h, 0, 0, 0); return x.toISOString() }
let rows = null
const extra = () => { const d = sampleTracker(), p = d.people.find(x => x.id === 'm1'); if (!p?.path_link) return []
  const turns = forLeader({ ...p, leader: p.handler_name }, d.rules).map(i => ({ key: i.key, since: at(3) })); return turns.length ? [{ person_id: p.id, name: p.name, phone: p.phone, who: d.leaders[0].name, mine: true, turns }] : [] }
// P1301: with Eterna on, what it shows about Nina and Hugo is theirs to help with
const eterna = () => (doorOn() ? sampleTracker().people.filter(p => ['p1', 'p2'].includes(p.id)).map(p => ({ person_id: p.id, name: p.name, phone: p.phone, who: sampleTracker().leaders[0].name, mine: true, turns: [p.id === 'p1' ? { key: 'fix', since: at(1) } : { key: 'relink', since: at(2) }], ...(p.packet.fix ? { fix: p.packet.fix } : null) })) : [])
const get = () => (rows ||= [...eterna(),
  { person_id: 't9', name: 'Jasmine Whitmore', phone: '+15125553808', who: 'Dana Whitfield', mine: true, turns: [{ key: 'stuck', since: at(0, 8), note: 'Chapter 4 of the course' }] },
  { person_id: 't2', name: 'Malik Osborne', phone: '+15125553101', who: 'Dana Whitfield', mine: true, turns: [{ key: 'vtr', since: at(3) }, { key: 'no:North American', since: at(1), note: 'They want a release from your last agency' }] },
  { person_id: 't14', name: 'Victor Andrade', phone: '+15125554313', who: 'Dana Whitfield', mine: true, turns: [{ key: 'need:practice', since: at(2), asked_at: at(0) }] },
])
const wait = () => new Promise(r => setTimeout(r, 200))
const home = () => ({ on: true, eterna: true, rows: [...get(), ...extra()] })
const drop = async (id, key) => { await wait(); rows = get().map(r => (r.person_id === id ? { ...r, turns: r.turns.filter(t => t.key !== key) } : r)).filter(r => r.turns.length); return home() }
export const SAMPLE_TURNS = {
  async home() { return home() }, seen: drop, answer: drop, who: id => drop(id, 'who'),
  async done(id, key) { await SAMPLE_TRACKER.change(id, { done: key }); return drop(id, key) },
  async undo(id, key) { await SAMPLE_TRACKER.change(id, { undo: key }); return home() },
}
