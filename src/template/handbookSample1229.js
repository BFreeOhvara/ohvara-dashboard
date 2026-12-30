// P1229 — a made-up handbook for the sample portal. ?handbook=on (or 1, the bell's link) turns it on; nothing is saved. Harborline is
// no real agency: a real one's words are only ever in the database.
export const bookOn = () => ['on', '1'].includes(new URLSearchParams(globalThis.location?.search || '').get('handbook'))
const wait = () => new Promise(r => setTimeout(r, 150))
const s = (id, topic, title, body, leaders = false) => ({ id, topic, title, body, leaders, source: `${topic} guide`, link: null, dated: '2026-10-01', checked: '2026-12-20', by: null, at: '2026-12-20T15:00:00Z' })
let teams = [{ team: 'si', name: 'Saint Imperial', test: false, set: false, on: false, agency: null, ask_who: null, waiting: [], sections: [], questions: [], live: [], docs: { n: 0, read: 0, open: 0, last: null } },
  { team: 'tt', name: 'CC Test Agency', test: true, set: true, on: true, agency: 'Harborline', ask_who: 'Dana', bot: true, hook: true, stopped: false, academy: null,
    docs: { n: 41, read: 39, open: 2, last: new Date(Date.now() - 36e5).toISOString() }, live: [{ id: 'l1', question: 'Does an agent need a new background check to add Florida?', status: 'sent', at: new Date(Date.now() - 24e4).toISOString(), people: 2 }],
    grid: { read: '2026-12-29', products: 12, last: { id: 'g1', day: '2026-12-29', n: 2 }, waiting: null },
    waiting: [{ id: 'c1', doc: 'State guide', updated: 'Dec 20', title: 'How many states', was: 'You need 10 states to start.', body: 'You need 12 states to start.', leaders: false, why: 'Two pages disagree: the training guide still says 10.' }, { id: 'c2', doc: 'Pay guide', updated: 'Dec 21', title: 'When pay arrives', was: null, body: 'Pay goes out on Tuesdays and Fridays.', leaders: true }],
    sections: [s('s1', 'Office', 'Opening a paid office', 'You need 8 agents and a signed lease.\nHarborline pays half of the rent.', true), s('s2', 'States', 'How many states', 'You need 10 states to start.'), { ...s('s3', 'States', 'Sending proof of your states', 'Upload the receipt on the states form.'), undo: { id: 'w1', how: 'document', at: '2026-12-28T14:00:00Z', was: 'Email the receipt to your leader.' } }, s('s4', 'Training', 'New agent class', 'Four days, Monday to Thursday, 3 PM to 6 PM Eastern.')],
    questions: [{ id: 'q1', question: 'How long does a release take?', times: 4, thumbs: 0, people: ['Casey Rivers', 'Test Agent'], last: '2026-12-24T15:00:00Z' }, { id: 'q2', question: 'is there a dress code at the office', times: 1, thumbs: 1, people: ['Test Agent'], last: '2026-12-23T15:00:00Z' }] }]
const put = (f, g) => { teams = teams.map(t => (f(t) ? { ...t, ...g(t) } : t)); return teams }
const settle = id => put(t => t.waiting.some(c => c.id === id), t => ({ waiting: t.waiting.filter(c => c.id !== id) }))
export const SAMPLE_BOOK = {
  home: async () => { await wait(); return teams },
  set: async (team, on) => { await wait(); return put(t => t.team === team, t => ({ on, set: true, agency: t.agency || 'Harborline' })) },
  save: async (team, p) => { await wait(); return put(t => t.team === team, t => ({ questions: t.questions.filter(q => q.id !== p.question), sections: [...t.sections.filter(x => x.id !== p.id), { ...s(p.id || `n${t.sections.length}`, p.topic, p.title, p.body, p.leaders), by: 'You' }] })) },
  drop: async id => { await wait(); return put(t => t.questions.some(q => q.id === id), t => ({ questions: t.questions.filter(q => q.id !== id) })) },
  answer: async id => { await wait(); return { waiting: settle(id).find(t => t.on)?.waiting || [] } },
  undo: async id => { await wait(); return put(t => t.sections.some(x => x.undo?.id === id), t => ({ sections: t.sections.map(x => (x.undo?.id === id ? { ...x, body: x.undo.was, undo: null } : x)) })) },
  grid: async () => { await wait(); return put(t => t.grid, t => ({ grid: { ...t.grid, waiting: null } })) },
  gridUndo: async () => { await wait(); return put(t => t.grid, t => ({ grid: { ...t.grid, last: null } })) },
  mine: async () => { await wait(); return bookOn() ? teams.find(t => t.on)?.waiting || [] : null },
}
