import { sampleEternaApi } from '../eternaSample1289.js'
import { SAMPLE_TRACKER, putPerson, sampleTracker } from '../trackerSample1223.js'

// Today's sample makes the buttons for people Eterna brought in (Put on the list, Take off the list) only when the address already said eterna=on
// while the page loaded. look.js adds it a moment later, so both versions get the same buttons from here. Run once, by TemplateApp. Somebody
// they put on it also has a number of calls, so their panel doesn't say "undefined calls".
export function withTheirs() {
  const now = () => new Date().toISOString(), me = () => sampleTracker().leaders[0].name
  SAMPLE_TRACKER.eterna = sampleEternaApi({
    changed: () => { const p = sampleTracker().people[0]; putPerson(p.id, p) },
    out: id => putPerson(id, null),
    join: p => putPerson(p.id, {
      id: p.id, name: p.name, npn: p.npn, email: p.email, program: p.program, states: p.st, step: p.step, step_at: now(), step_dates: {}, dates: {}, done: {}, training: [], carriers: p.carriers, stats: p.stats && { calls: 44, ...p.stats },
      sales: p.sold ? { week: { ap: 0, deals: 0 }, month: { ap: 0, deals: 0 }, last: p.sold, from: 'eterna' } : null, handler: null, handler_name: null, confirmed_at: now(), confirmed_by: me(), out: null,
      log: [{ at: now(), by: me(), kind: 'note', text: 'Follows them now' }],
    }),
  })
}
