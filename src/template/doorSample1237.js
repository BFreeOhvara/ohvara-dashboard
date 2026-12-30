// P1237 — made-up Eterna updates for the sample portal. ?eterna=on (or 1, the bell's link) turns them on; nothing is saved.
const ago = h => new Date(Date.now() - h * 3600000).toISOString()
const day = n => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA')
export const doorOn = () => ['on', '1'].includes(new URLSearchParams(globalThis.location?.search || '').get('eterna'))
const wait = () => new Promise(r => setTimeout(r, 200))
const callsOf = (seed, close, ap) => {
  const days = Array.from({ length: 14 }, (_, i) => { const calls = (seed * (i + 3)) % 7; return { day: day(13 - i), calls, subs: calls > 4 ? 1 : 0, reset: false } })
  const sum = (a, k) => a.reduce((t, d) => t + d[k], 0), w = days.slice(7), b = days.slice(0, 7)
  return { day: day(0), month: { calls: 40 + seed * 6, subs: 4 + seed }, close, ap_call: ap, hours: 18 + seed, m3: 80, now: { calls: days[13].calls, subs: 0, span: 1, reset: false },
    week: { calls: sum(w, 'calls'), subs: sum(w, 'subs'), days: 7 }, before: { calls: sum(b, 'calls'), subs: sum(b, 'subs'), days: 7 }, days }
}
export const sampleDoorFor = (id, step, x) => ({ ...(step === 'selling' && x.stats ? { calls: callsOf([...id].reduce((t, c) => t + c.charCodeAt(0), 0) % 5 + 2, x.stats.close, 38 + (x.stats.close || 0)) } : null), ...(step === 'contracting' ? { eterna: { status: 'Awaiting Appointments', at: day(4), on: day(0) } } : null) })
export const sampleMyCalls = async () => (doorOn() ? { ...callsOf(4, 12, 41.5), goal: 15, at: ago(2) } : null)
const it = (name, ...words) => ({ name, words })
let teams = [
  { team: 'si', name: 'Saint Imperial', test: false, on: false, key: null, hook: false, oks: {}, last: {}, stopped: null, left: 3, runs: [], others: [] },
  { team: 'tt', name: 'CC Test Agency', test: true, on: true, saving: true, pay: { on: true, real: true }, key: { ends: '7f3a', at: ago(50) }, hook: true, oks: { contracting: 2, onboarding: 3 }, last: { contracting: ago(2), onboarding: ago(2), calls: ago(2) }, stopped: null, left: 2, runs: [
    { id: 'r1', kind: 'contracting', at: ago(2), status: 'waiting', got: 58, odd: null, notes: ['Pay, client and policy columns were left out'], n: 6, undo: false, items: [it('Renee Castillo', 'TransAmerica: Completed (was Sent to Carrier)', '16 states'), it('Vanessa Park', 'Ethos: Partial'), it('Caleb Turner', 'Americo: Eterna says Rejected, a leader said Completed. We’ll ask'), it('Derek Lawson', 'Corebridge: Completed (was Sent to Producer)'), it('Ben Cole', 'SBLI: Not Started'), it('Cara Lin', 'Foresters: Completed')] },
    { id: 'r2', kind: 'calls', at: ago(2), status: 'odd', got: 3, odd: 'Eterna shows 8 people and only 3 came in.', notes: [], n: 3, undo: false, items: [it('Ben Cole', '96 calls this month, closes 17%'), it('Cara Lin', '61 calls this month, closes 19%'), it('Dev Shah', '188 calls this month, closes 24%')] },
    { id: 'r3', kind: 'onboarding', at: ago(2), status: 'saved', got: 75, odd: null, notes: [], n: 2, undo: true, items: [] }, { id: 'r4', kind: 'contracting', at: ago(26), status: 'saved', got: 58, odd: null, notes: [], n: 4, undo: false, items: [] }],
  others: [{ name: 'Harper Quill', npn: '20017744', status: 'Approved', at: ago(2) }, { name: 'Tomas Reyes', npn: null, status: null, at: ago(2) }] },
]
const set = (f, g) => { teams = teams.map(t => (f(t) ? { ...t, ...g(t) } : t)); return teams }
const run = (id, status) => set(t => t.runs.some(r => r.id === id), t => ({ runs: t.runs.map(r => (r.id === id ? { ...r, status, undo: status === 'saved' } : r)) }))
export const SAMPLE_DOOR = {
  home: async () => { await wait(); return teams },
  saving: async (team, on) => { await wait(); return set(t => t.team === team, () => ({ saving: on })) },
  set: async (team, on) => { await wait(); return set(t => t.team === team, () => ({ on })) },
  keyNew: async team => { await wait(); set(t => t.team === team, () => ({ key: { ends: '0000', at: ago(0) } })); return { key: `edoor_sample_${'0'.repeat(56)}` } },
  hook: async team => { await wait(); return set(t => t.team === team, () => ({ hook: true })) },
  answer: async (id, save) => { await wait(); return run(id, save ? 'saved' : 'skipped') },
  undo: async id => { await wait(); return { kept: 0, teams: run(id, 'undone') } },
  refresh: async team => { await wait(); set(t => t.team === team, t => ({ left: t.left - 1 })); return { ok: true } },
}
