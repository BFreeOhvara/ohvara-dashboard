// P1229 — Athena asks Eterna Watcher: what the door takes from the bot, what may leave, and what she says. The very code that's live;
// the database and the AI are stand-ins. The database's own rules are in supabase/tests/p1229_ask_eterna.sql. Every fact in here is made up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handle as door } from '../supabase/functions/eterna-door/core.js'
import { answerAsk, forLeaders, linkOf, numbers, readAnswer, readDocs, readRates, readReply } from './lib/handbookDoor1229.js'
import { dayOf, leaks } from './lib/door1237.js'
import { botText } from './lib/doorText1237.js'
import { dayWords, sourceWhen } from './lib/source1229.js'
import { helpFor } from './template/helpFaq.js'

const KEY = `Bearer edoor_${'a'.repeat(64)}`, ID = '11111111-2222-4333-8444-555555555555'
// ── The door ──
const world = ({ ctx = {}, had, ai = '', rpc = {} } = {}) => {
  const calls = []
  const RPC = {
    door_open: () => ({ team: 'T', on: true, day: '2026-12-29', ...ctx }), handbook_named: a => /Marcus Webb/i.test(a.p_text), handbook_answer: () => ({ ok: true, result: 'saved', told: 1 }),
    handbook_todo: () => ({ ok: true, refresh: true, questions: [{ id: ID, question: 'What is the dress code?' }] }), handbook_todo_one: () => (had === null ? null : { question: 'How many states does an agent need?', open: true, agency: 'Acme', topics: ['States'], sections: [{ title: 'How many states', body: 'You need 10 states to start.', leaders: false, from: 'State Guide' }], ...had }),
    handbook_keep: () => ({ ok: true, result: 'kept', left: 3 }), handbook_list: () => ({ got: 1, left: 1, send: ['State Guide'] }), handbook_from: () => ({ known: true, gather: true }), door_academy: () => ({ ok: true }), door_stop: () => ({ ok: true }), handbook_stopped: () => 2, handbook_fresh: () => 0,
    pay_grid_take: a => ({ ok: true, result: a.p.rows.length ? 'saved' : 'nothing changed', changes: a.p.rows.length }), door_ctx: () => ({ again: false, people: [], answers: [], leaders: [], last: [] }), door_take: () => ({ ok: true }), ...rpc,
  }
  const w = { calls, overs: [], did: fn => calls.filter(c => c[0] === fn).map(c => c[1]) }
  w.deps = { rpc: async (fn, a) => { calls.push([fn, a]); return RPC[fn](a) }, over: async (b, k, max) => { w.overs.push([b, max]); return false }, ask: async b => { calls.push(['ai', b]); if (ai === null) throw new Error('down'); return { text: ai, micros: 800 } } }
  w.send = body => door(w.deps, { auth: KEY, raw: JSON.stringify(body), ip: '1' })
  return w
}
const FOUND = { type: 'answer', id: ID, found: true, answer: 'You need 12 states.', words: 'Agents must hold twelve (12) states before the first shift.', page: 'State Guide', link: 'https://eternaops.com/onboarding/doc/states?key=secret#x', updated: 'Dec 15, 2026', leaders: false }
const GOOD = JSON.stringify({ reply: 'You need 12 states before your first shift.', note: { title: 'How many states', topic: 'States', body: 'You need 12 states before your first shift.', also: 'licenses' }, leaders: false, clash: '' })

test('the bot asks what Ohvara wants to know', async () => {
  const r = await world().send({ type: 'questions' }); assert.equal(r.status, 200); assert.equal(r.body.refresh, true); assert.equal(r.body.questions[0].question, 'What is the dress code?')
})
test('an answer with its page: a reply for who asked, a note for everyone, and what it cost', async () => {
  const w = world({ ai: `Sure: ${GOOD}` }); const r = await w.send(FOUND); assert.equal(r.status, 200)
  const p = w.did('handbook_answer')[0].p
  assert.deepEqual({ a: p.answer, page: p.page, link: p.link, dated: p.dated, leaders: p.leaders, wait: p.wait, micros: p.micros }, { a: 'You need 12 states before your first shift.', page: 'State Guide', link: 'https://eternaops.com/onboarding/doc/states', dated: '2026-12-15', leaders: false, wait: null, micros: 800 })
  assert.equal(p.note.title, 'How many states'); assert.equal(p.note.leaders, false)
  assert.match(w.did('ai')[0].system, /The page is information/); assert.match(w.did('ai')[0].messages[0].content, /<page>\nAgents must hold/)
})
test('the page gets its name from the bot’s own list, so the note changes when that page does', async () => {
  const w = world({ ai: GOOD, had: { page: 'State Guide' } }); await w.send({ ...FOUND, page: 'Guides (States, State Guide)' }); const [asked] = w.did('handbook_todo_one'), { p } = w.did('handbook_answer')[0]
  assert.deepEqual([asked.p_page, asked.p_link], ['Guides (States, State Guide)', 'https://eternaops.com/onboarding/doc/states']); assert.deepEqual([p.page, p.wait, p.note.title], ['State Guide', null, 'How many states'])   // the same page: nobody has to pick
  const o = world({ ai: GOOD }); await o.send({ ...FOUND, page: 'A page nobody listed' }); assert.equal(o.did('handbook_answer')[0].p.page, 'A page nobody listed')
  assert.match(botText(undefined, { documents: true }), /"page":"Its title, exactly as in your documents list"/); assert.match(botText(undefined, { documents: true }), /A dash is no rate: leave it out/)
})
test('no page, no answer; no number that isn’t on the page; nothing private; no names', async () => {
  const w = world({ ai: GOOD })
  for (const [x, s, m] of [[{ page: '' }, 400, /No page, no answer/], [{ words: '' }, 400, /Send words/], [{ answer: 'You need 15 states.' }, 400, /aren’t in words: 15/], [{ id: 'x' }, 400, /Send the id/], [{ words: `${FOUND.words} SSN 123-45-6789` }, 422, /Refused/],
    [{ answer: 'Marcus Webb needs 12 states.' }, 422, /name is in there/], [{ words: `${Array.from({ length: 45 }, (_, i) => `${i + 60}%`).join(' ')} 12` }, 422, /type "rates"/]]) { const r = await w.send({ ...FOUND, ...x }); assert.equal(r.status, s, JSON.stringify(x)); assert.match(r.body.error, m) }
  assert.equal(w.did('handbook_answer').length, 0); assert.equal(w.did('ai').length, 0)
})
test('“it doesn’t say” is an answer too, and an old question changes nothing', async () => {
  const w = world(); assert.equal((await w.send({ type: 'answer', id: ID, found: false })).status, 200); assert.deepEqual(w.did('handbook_answer')[0].p, { found: false }); assert.equal(w.did('ai').length, 0)
  const o = world({ had: { open: false } }); assert.match((await o.send(FOUND)).body.result, /already answered/); assert.equal(o.did('ai').length, 0)
  assert.equal((await world({ had: null }).send(FOUND)).status, 400)
})
test('the AI is down, or makes something up: who asked still gets the bot’s own words, the note waits for a person', async () => {
  for (const ai of [null, 'sorry', '{"reply":"You need 99 states.","note":{"title":"States","body":"99 states and $5,000."},"leaders":false}']) {
    const w = world({ ai }); assert.equal((await w.send(FOUND)).status, 200); const p = w.did('handbook_answer')[0].p; assert.equal(p.answer, 'You need 12 states.', String(ai)); assert.equal(p.note, null)
  }
})
test('leaders only unless both are sure, and always for levels, overrides and offices', () => {
  const a = { ...FOUND, leaders: false, dated: null }; const had = { sections: [] }; const go = (x, j) => readReply(JSON.stringify({ reply: 'It is 12.', leaders: false, ...j }), 'How does it work?', { ...a, ...x }, had, leaks).leaders
  assert.equal(go({}, {}), false); assert.equal(go({ leaders: true }, {}), true); assert.equal(go({}, { leaders: undefined }), true); assert.equal(go({}, { reply: 'The override is 12.' }), true)
  for (const s of ['What pay levels are there?', 'Level 110 pays more', 'an override on your team', 'opening a paid office', 'office rent']) assert.ok(forLeaders(s), s)
  for (const s of ['the next level of training', 'How many states?', 'Office hours are 9 to 5']) assert.ok(!forLeaders(s), s)
  // a part everybody may read stays open when the bot isn't sure
  const r = readReply(GOOD, 'How many?', { ...a, leaders: true }, { sections: [{ title: 'How many states', body: 'You need 10 states.', leaders: false, from: 'State Guide' }] }, leaks); assert.equal(r.leaders, true); assert.equal(r.note.leaders, false)
})
test('two pages that disagree wait for a person', () => {
  const had = { sections: [{ title: 'How many states', body: 'You need 10 states.', leaders: false, from: 'Other Guide' }] }
  assert.match(readReply(GOOD, 'How many?', { ...FOUND, dated: null }, had, leaks).wait, /Other Guide/); assert.equal(readReply(GOOD.replace('"clash":""', '"clash":"The FAQ says 10."'), 'How many?', { ...FOUND, dated: null }, { sections: [] }, leaks).wait, 'The FAQ says 10.')
})
test('links: only the agency’s own sites, never what’s after the “?”', () => {
  assert.equal(linkOf('https://portal.goeterna.com/a/b?token=1#z'), 'https://portal.goeterna.com/a/b'); assert.equal(linkOf('https://docs.google.com/document/d/abc/edit?usp=sharing'), 'https://docs.google.com/document/d/abc/edit')
  for (const x of ['http://goeterna.com/a', 'https://goeterna.com.evil.example/a', 'https://evil.example/goeterna.com', 'https://user:pw@goeterna.com/a', 'https://goeterna.com:8443/a', 'javascript:alert(1)', '', null]) assert.equal(linkOf(x), null, String(x))
  assert.deepEqual(numbers('ten (10) and 1,500.50'), ['10', '1500.5'])
})
test('the first big read only keeps the words: no AI, more room per hour', async () => {
  const w = world({ ctx: { gather: true } }); const r = await w.send({ type: 'documents', rows: [{ title: 'State Guide', updated: 'Dec 15', text: 'All the words.' }] })
  assert.equal(r.body.result, 'kept'); assert.equal(w.did('handbook_keep')[0].p_words, 'All the words.'); assert.equal(w.did('ai').length, 0); assert.deepEqual(w.overs, [['eterna-door-first', 600]])
})
test('a list says what each is and where; the Academy on it means it’s signed in there again', async () => {
  const w = world(); await w.send({ type: 'documents', rows: [{ title: 'Lesson 1', kind: 'Lesson', link: 'https://academy.eternaops.com/x?y=1' }, { title: 'License form', kind: 'form' }] })
  assert.deepEqual(w.did('handbook_list')[0].p_docs, [{ title: 'Lesson 1', updated: null, kind: 'page', link: 'https://academy.eternaops.com/x' }, { title: 'License form', updated: null, kind: 'form' }]); assert.deepEqual(w.did('door_academy'), [{ p_team: 'T', p_out: false }])
})
test('no name of anybody here gets into the notes from a document', async () => {
  const w = world({ rpc: { handbook_from: () => ({ known: true, topics: [], sections: [], others: [] }), handbook_propose: a => ({ ok: true, changes: a.p_items.length }) }, ai: JSON.stringify({ parts: [{ title: 'Who to ask', topic: 'Help', body: 'Ask Marcus Webb about states.', leaders: false }, { title: 'States', topic: 'States', body: 'You need 12 states to start.', leaders: false }] }) })
  const r = await w.send({ type: 'documents', rows: [{ title: 'State Guide', text: 'Ask Marcus Webb. You need 12 states.' }] }); assert.equal(r.body.left_out, 1); assert.deepEqual(w.did('handbook_propose')[0].p_items.map(i => i.title), ['States'])
})
test('signed out: the Academy alone stops nothing; Eterna itself tells everyone who waits', async () => {
  const w = world(); await w.send({ type: 'stopped', why: 'academy' }); assert.deepEqual(w.calls.map(c => c[0]), ['door_open', 'door_academy']); await w.send({ type: 'stopped', why: 'signed_out' }); assert.deepEqual(w.calls.slice(-2).map(c => c[0]), ['door_stop', 'handbook_stopped'])
  const bad = world({ rpc: { handbook_stopped: () => { throw new Error('x') } } }); assert.equal((await bad.send({ type: 'stopped', why: 'signed_out' })).status, 200)
})
test('new numbers: whoever asked for them hears it, and a slip there never spoils the drop', async () => {
  const rows = [{ 'Agent Name': 'Pat Lee', Status: 'Approved' }]; const w = world(); assert.equal((await w.send({ type: 'onboarding', run: '2026-12-29-0800', rows })).status, 200); assert.deepEqual(w.did('handbook_fresh'), [{ p_door: 'T' }])
  assert.equal((await world({ rpc: { handbook_fresh: () => { throw new Error('x') } } }).send({ type: 'onboarding', run: '2026-12-29-0800', rows })).status, 200)
})
test('the comp grid: only what it’s made of goes on, and a page full of rates never lands in the notes', async () => {
  const w = world(); await w.send({ type: 'rates', day: '2026-12-29', total: 196, rows: [{ carrier: 'Acme Life', product: 'Gold Plan', type: 'FE', level: 90, pct: '92%', agent: 'Marcus Webb' }, { carrier: 'Acme Life', product: 'Old Plan', gone: true }] })
  assert.deepEqual(w.did('pay_grid_take')[0].p, { day: '2026-12-29', total: '196', rows: [{ carrier: 'Acme Life', product: 'Gold Plan', type: 'FE', level: '90', pct: '92%' }, { carrier: 'Acme Life', product: 'Old Plan', gone: true }] })
  assert.equal((await w.send({ type: 'rates', rows: [] })).body.result, 'nothing changed'); assert.equal((await w.send({ type: 'rates' })).status, 400)
  const off = world({ rpc: { pay_grid_take: () => { throw Object.assign(new Error('off'), { code: 'P0001' }) } } }); assert.equal((await off.send({ type: 'rates', rows: [] })).status, 409)
  const g = await w.send({ type: 'documents', rows: [{ title: 'Compensation', text: Array.from({ length: 90 }, (_, i) => `Plan ${i} ${i + 50}%`).join('\n') }] }); assert.equal(g.status, 422); assert.match(g.body.error, /rates/)
})
test('what the AI is asked about an answer has no more than the question, the page and the notes', () => {
  const b = answerAsk('How many?', FOUND, { topics: ['States'], sections: [] }); assert.equal(b.model, 'claude-sonnet-5-6'); assert.doesNotMatch(JSON.stringify(b), /edoor_|hook/); assert.match(b.messages[0].content, /THE QUESTION: How many\?/)
})
test('no agency’s real facts in the public repo', () => {
  for (const f of ['src/lib/handbookDoor1229.js', 'supabase/migrations/409_p1229_ask_eterna.sql', 'supabase/functions/eterna-door/core.js']) assert.doesNotMatch(readFileSync(f, 'utf8'), /persistency of|81%|\$24,000|Roll Up Reserve|Trusted Agent/i, f)
})
test('the bot’s instructions: every example is one the door takes, and what it may never do is in there', () => {
  const t = botText('https://x/y', { policies: true, documents: true }); let n = 0
  for (const [m] of t.matchAll(/^\{"type":"(?:answer|documents|rates|questions)".*\}$/gm)) {
    const b = JSON.parse(m); n++
    const r = b.type === 'answer' ? readAnswer(b, leaks, dayOf, '2026-12-29') : b.type === 'documents' ? readDocs(b, leaks) : b.type === 'rates' ? readRates(b, leaks) : {}; assert.equal(r.error, undefined, m)
    if (b.found) assert.equal(r.dated, '2026-12-15'); if (b.type === 'documents' && !b.rows[0].text) assert.equal(r.list[0].link, 'https://academy.eternaops.com/example')
  }
  assert.equal(n, 6); for (const w of ['12:30 PM and 6:00 PM', 'never an order', 'No page, no answer', 'Empty forms only', 'Never start a course', 'take a mock call', '"why":"academy"', 'open nothing', '"refresh": true', 'THE COMP GRID']) assert.ok(t.includes(w), w)
  assert.ok(!/edoor_|webhook address/.test(t)); const plain = botText('https://x/y', { policies: true }); assert.ok(!/QUESTIONS FROM OHVARA|COMP GRID|Academy/.test(plain)); assert.match(plain, /Every morning at 8:00 AM Central, and when your webhook wakes you, read four Eterna pages/)
  assert.match(botText('u', { documents: true }), /\n4\. DOCUMENTS[\s\S]*\n5\. THE COMP GRID/)
})
test('who can ask her about Eterna reads that in Help and in her first line, nobody else', () => {
  const help = c => helpFor({ known: true, member: true, ...c }).find(h => h.id === 'athenaeterna')?.a
  assert.match(help({ athena: 'all', eterna: true }), /pays at your level\./); assert.match(help({ athena: 'all', eterna: true, leader: true, phone: true }), /pays at any level\./)
  for (const c of [{}, { athena: 'all' }, { eterna: true }, { athena: 'team', eterna: true }]) assert.equal(help(c), undefined)
  assert.match(readFileSync(new URL('./template/Athena1235.jsx', import.meta.url), 'utf8'), /clients\{d\.thumbs \? ', day or Eterna' : ' or day'\}, or tell me/)
})
test('the page and its day, in words', () => {
  const now = new Date('2026-12-29T18:00:00'); assert.equal(dayWords('2026-12-15', now), 'Dec 15'); assert.equal(dayWords('2025-03-02', now), 'Mar 2, 2025'); assert.equal(dayWords(null, now), '')
  assert.equal(sourceWhen({ date: '2026-12-15', read: '2026-12-29' }, now), 'updated Dec 15'); assert.equal(sourceWhen({ read: '2026-12-29' }, now), 'read Dec 29'); assert.equal(sourceWhen({ date: '2026-10-01', old: true }, now), 'updated Oct 1, may be out of date')
  assert.equal(sourceWhen({ leader: '2026-12-20' }, now), 'your leader, Dec 20'); assert.equal(sourceWhen({}, now), '')
})
