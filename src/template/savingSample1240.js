// P1240 — made-up policies for the sample portal. ?saving=on (or 1, the bell's link) turns them on; nothing is saved.
const day = n => new Date(Date.now() - n * 86400000).toLocaleDateString('en-CA')
const wait = () => new Promise(r => setTimeout(r, 180))
export const savingOn = () => ['on', '1'].includes(new URLSearchParams(globalThis.location?.search || '').get('saving'))
const p = (id, first, last1, carrier, cls, ago, ap, x = {}) => ({ id, first, last1, carrier, st: 'TX', ap, cls, word: cls, since: day(ago), draft: null, num: `AM${id}`, times: 1, gone: null, level: 0, days: 0, fixed: null, vas: false, stopped: false, last: null, also: null, ...x })
let me = {
  on: true, leader_days: 3, saved: { n: 4, ap: 3120 },
  items: [p('m1', 'Maria', 'G', 'Americo', 'lapsed', 2, 1240, { client: 'c-1', phone: '(512) 555-0188', days: 2 }), p('m2', 'Tom', 'R', 'Mutual of Omaha', 'missed', 4, 960, { times: 2, days: 1, maybe: { name: 'Thomas Reed', carrier: 'Mutual of Omaha' } }),
    p('m3', 'Joy', 'H', 'TransAmerica', 'underwriting', 9, 780, { last: { act: 'working', day: day(1), by: 'You' }, days: 1 }), p('m4', 'Ed', 'A', 'Ethos', 'lapsed', 6, 540, { fixed: day(1), days: 1, last: { act: 'fixed', day: day(1), by: 'You' } })],
  offers: [{ id: 'o1', first: 'Ana', last1: 'P', carrier: 'Corebridge', st: 'TX', ap: 1500, cls: 'missed', since: day(7), draft: null, from: 'Ben Cole' }],
  away: [{ id: 'w1', first: 'Lee', last1: 'D', carrier: 'Americo', cls: 'lapsed', since: day(9), with: 'Cara Lin', day: day(2) }],
  ours: [{ id: 'v1', first: 'Nia', last1: 'C', carrier: 'Foresters', ap: 610, cls: 'missed', since: day(1), by: new Date(Date.now() + 86400000).toISOString() }],
}
let team = {
  on: true, n: 5, ap: 5080, saved: { n: 11, ap: 9860 }, days: { pending: 0, leader: 3, decide: 6 },
  items: [p('t1', 'Rosa', 'M', 'Americo', 'lapsed', 7, 1900, { level: 2, days: 7, person: 'a2', agent: 'Ben Cole', seen: true, can_vas: true }), p('t2', 'Lee', 'D', 'Ethos', 'missed', 3, 820, { level: 2, person: 'a7', agent: 'Gus Hale', seen: false, left: true, st: null }),
    p('t3', 'Kim', 'S', 'TransAmerica', 'missed', 4, 1100, { level: 1, days: 3, person: 'a2', agent: 'Ben Cole', seen: true, last: { act: 'no_reach', day: day(3), by: 'Ben' } }), p('t4', 'Joy', 'H', 'Mutual of Omaha', 'underwriting', 9, 780, { person: 'a4', agent: 'Dev Shah', seen: true, last: { act: 'working', day: day(1), by: 'Dev' } }),
    p('t5', 'Sam', 'O', 'Americo', 'lapsed', 2, 480, { person: 'a4', agent: 'Dev Shah', seen: true, vas: true })],
}
const count = () => { team = { ...team, n: team.items.length, ap: team.items.reduce((t, x) => t + x.ap, 0) } }
export const SAMPLE_SAVING = {
  mine: async () => (savingOn() ? me : null),
  act: async (id, act) => {
    await wait()
    const done = ['gone', 'stop'].includes(act)
    me = { ...me, items: me.items.filter(x => !(done && x.id === id)).map(x => (x.id !== id ? x : act === 'client_yes' ? { ...x, maybe: null, client: 'c-2', phone: '(512) 555-0131' } : act.startsWith('client_') ? { ...x, maybe: null, client: null, phone: null } : { ...x, days: 0, fixed: act === 'fixed' ? day(0) : null, last: { act, day: day(0), by: 'You' } })) }
    return me
  },
  answer: async (id, take) => {
    await wait()
    const o = me.offers.find(x => x.id === id)
    me = { ...me, offers: me.offers.filter(x => x.id !== id), items: take ? [p(o.id, o.first, o.last1, o.carrier, o.cls, 7, o.ap, { from: o.from, phone: '(512) 555-0142' }), ...me.items] : me.items }
    return me
  },
  team: async () => (savingOn() ? team : null),
  takers: async (id, st) => { await wait(); const x = team.items.find(i => i.id === id); if (st) x.st = st; return { st: x.st, stopped: false, people: x.st ? [{ id: 's-ana', name: 'Ana Ruiz' }, { id: 's-cara', name: 'Cara Lin' }] : [] } },
  choose: async (id, what, to) => {
    await wait()
    team = { ...team, items: team.items.filter(x => !(what === 'gone' && x.id === id)).map(x => (x.id !== id ? x : { ...x, level: 0, days: 0, vas: what === 'vas', offer: what === 'offer' ? { to: to === 's-ana' ? 'Ana Ruiz' : 'Cara Lin', day: day(0) } : null, last: { act: what, day: day(0), by: 'You' } })) }
    count(); return team
  },
  days: async (pending, leader, decide) => { await wait(); team = { ...team, days: { pending, leader, decide } }; return team },
}
