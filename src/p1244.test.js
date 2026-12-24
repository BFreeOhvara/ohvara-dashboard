// P1244 — one Agents page: everyone on the team, once, in one of two views; the numbers above the tabs; no "Tracker".
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { countPeople, filterPeople, findOne, neediest, splitPeople, teamPeople } from './lib/team1244.js'
import { buildRows, countRows, statusOf } from './lib/tracker1223.js'
import { asksFor } from './lib/athena1224.js'
import { teamTabFor } from './lib/team1120.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const n = (sales, ap, appointments = 0) => ({ sales, ap, appointments })
const agent = (id, name, m = n(0, 0), more = {}) => ({ agent_id: id, name, month: m, all: m, status: 'offline', ...more })
const wa = (key, name, deals = 0, ap = 0, more = {}) => ({ sender_key: key, wa_name: name, real_name: name, named: true, name, ends: key.slice(-4), agent_id: null, month: { ap, deals }, all: { ap, deals }, ...more })
const person = (id, name, step, more = {}) => ({ id, name, step, step_at: new Date().toISOString(), dates: {}, done: {}, carriers: [], training: [], log: [], confirmed_at: new Date().toISOString(), ...more })
const page = ({ people = [], ...rest }) => teamPeople({ rows: buildRows(people, {}), ...rest })
const names = l => l.map(p => p.name).sort()

test('the same person from the portal, WhatsApp and their steps is one row with one set of numbers', () => {
  const l = page({ agents: [agent('a1', 'Ben Cole', n(4, 800, 9), { status: 'call' })], roster: [wa('+15125550111', 'Benny', 2, 500, { agent_id: 'a1' })], people: [person('p1', 'Ben Cole', 'selling', { agent_id: 'a1', sender_keys: ['+15125550111'], sales: { month: { ap: 800, deals: 4 } } })] })
  assert.equal(l.length, 1)
  assert.deepEqual([l[0].id, l[0].ap, l[0].sales, l[0].appts, l[0].call, l[0].view], ['p1', 800, 4, 9, true, 'lic'])
})
test('a number that is not linked yet adds its own deals, by phone, key or one exact name; never by a shared name', () => {
  const by = (p, w) => page({ people: [p].flat(), roster: [w] })
  assert.equal(by(person('p1', 'A B', 'selling', { phone: '(512) 555-0199' }), wa('+15125550199', 'x', 1, 300)).length, 1)
  assert.equal(by(person('p1', 'A B', 'selling', { sender_keys: ['k1'] }), wa('k1', 'x', 1, 300))[0].ap, 300)
  assert.equal(by(person('p1', 'José Ruiz', 'selling'), wa('k1', 'Jose Ruiz', 1, 300)).length, 1)
  assert.equal(by([person('p1', 'A B', 'selling'), person('p2', 'A B', 'selling')], wa('k1', 'A B', 1, 300)).length, 3)
})
test('nobody is missing: an account, a number and a person with only steps each show, in exactly one view', () => {
  const l = page({ agents: [agent('a1', 'New Agent')], roster: [wa('k1', 'Seller', 1, 100), wa('k2', 'Quiet')], people: [person('p1', 'Student', 'studying'), person('p2', 'Gone', 'selling', { out: 'left' })] })
  assert.deepEqual(names(l), ['New Agent', 'Quiet', 'Seller', 'Student'])
  const s = splitPeople(l); assert.equal(s.new.length + s.lic.length, l.length); assert.deepEqual(names(s.lic), ['Seller'])
})
test('someone whose record says they left but who is on the team still shows, once', () => {
  assert.deepEqual(names(page({ agents: [agent('a1', 'Nate Hester', n(0, 0), { leader: true })], people: [person('p1', 'Test Test', 'studying', { agent_id: 'a1', out: 'left' })], leaders: [{ id: 'a1' }] })), ['Nate Hester'])
})
test('a leader who sells is in Licensed with a tag, last, and is never judged, counted or asked about', () => {
  const p = person('p1', 'Quincy', 'contracting', { agent_id: 'a1', leader: true, step_at: '2026-01-01T00:00:00Z', carriers: [{ name: 'Americo', status: 'Sent to Carrier', at: '2026-01-01' }] })
  assert.equal(statusOf(p, {}).status, 'lead'); assert.deepEqual(countRows(buildRows([p], {})), { off: 0, watch: 0, on: 0, none: 0 })
  assert.deepEqual(asksFor(p, {}, {}, new Date(), 'America/Chicago'), []); assert.ok(asksFor({ ...p, leader: false }, {}, {}, new Date(), 'America/Chicago').length > 0)
  const l = page({ agents: [agent('a1', 'Quincy', n(2, 900), { leader: true })], people: [p, person('p2', 'Zoe', 'selling', { sales: { month: { ap: 1, deals: 1 }, last: new Date().toISOString() } })], leaders: [{ id: 'a1' }] })
  assert.deepEqual([l.at(-1).name, l.at(-1).view, l.at(-1).status, l.at(-1).guess, l.at(-1).ap], ['Quincy', 'lic', 'lead', false, 900])
  assert.equal(filterPeople(l, { step: 'contracting' }).length, 0)
})
test('moving on moves them across by itself, and the counts follow', () => {
  const at = done => splitPeople(page({ people: [person('p1', 'Tia', 'npn', { done, dates: { license_at: '2026-12-20' } })] }))
  assert.equal(at({}).new.length, 1); const s = at({ npn_issued: {}, fingerprints_done: {} }); assert.deepEqual([s.new.length, s.lic.length], [0, 1])
})
test('it opens on the view that needs a look', () => {
  const s = (a, b) => ({ new: a.map(status => ({ status })), lic: b.map(status => ({ status })) })
  assert.equal(neediest(s(['off'], ['off', 'off'])), 'lic'); assert.equal(neediest(s(['off'], ['watch', 'watch', 'watch'])), 'new')
  assert.equal(neediest(s(['on'], ['on'])), 'new'); assert.equal(neediest(s([], ['on'])), 'lic'); assert.equal(neediest(s([], [])), 'lic')
})
test('a step nobody confirmed is a guess; a posted deal is a fact', () => {
  const l = page({ agents: [agent('a1', 'New')], roster: [wa('k1', 'Sells', 2, 400)], people: [person('p1', 'Def', 'contracting', { guess: true }), person('p2', 'Sure', 'contracting')] })
  assert.deepEqual(l.filter(p => p.guess).map(p => p.name).sort(), ['Def', 'New'])
})
test('"Same person?" is asked once, on the row with less behind it, and never again after a no', () => {
  const marie = person('p1', 'Ann-Marie Jones', 'selling'), one = (x, y = {}) => page({ people: [{ ...marie, ...y }, person('p2', 'marie 🫶', 'selling', { sender_keys: ['k'], ...x })] }).flatMap(p => p.same.map(q => [p.name, q.name, q.why]))
  assert.deepEqual(one({}), [['marie 🫶', 'Ann-Marie Jones', 'The names look alike']])
  assert.deepEqual(one({ not_same: ['p1'] }), []); assert.deepEqual(one({}, { not_same: ['p2'] }), [])
  assert.equal(one({ name: 'Ann-Marie Jones' }).length, 1); assert.deepEqual(one({ name: 'Mar' }), [])
  assert.equal(page({ agents: [agent('a1', 'Lee Fox')], people: [person('p1', 'Lee Fox', 'studying')] }).find(p => p.id === 'p1').same[0].id, 'a1')
})
test('one phone, two names: two rows and a question', () => {
  const l = page({ people: [person('p1', 'Kara Wed', 'studying', { phone: '5125550778' }), person('p2', 'Luis Wed', 'studying', { phone: '(512) 555-0778' })] })
  assert.equal(l.length, 2); assert.deepEqual(l.flatMap(p => p.same.map(q => q.why)), ['Same phone number'])
})
test('find looks at names, WhatsApp names and phone digits; links open by person, account or number', () => {
  const l = page({ agents: [agent('a1', 'Ben Cole')], roster: [wa('+15125550111', 'Benny', 0, 0, { agent_id: 'a1' })], people: [person('p1', 'Ben Cole', 'studying', { agent_id: 'a1', aliases: ['Big Ben'] }), person('p2', 'Zed', 'studying')] })
  for (const q of ['ben c', 'benny', 'big b', '0111']) assert.deepEqual(filterPeople(l, { q }).map(p => p.id), ['p1'], q)
  assert.equal(findOne(l, 'a1').id, 'p1'); assert.equal(findOne(l, 'p2').name, 'Zed'); assert.equal(findOne(l, 'nope'), null); assert.equal(findOne(l, null), null)
})
test('4, 20 and 80 people: everyone once, and the tab’s count is the two views’ counts', () => {
  for (const size of [4, 20, 80]) {
    const steps = ['studying', 'exam', 'contracting', 'selling'], people = Array.from({ length: size }, (_, i) => person(`p${i}`, `Person ${i}`, steps[i % 4], { step_at: '2026-10-01T00:00:00Z', agent_id: i % 2 ? `a${i}` : null }))
    const l = page({ agents: people.filter(p => p.agent_id).map(p => agent(p.agent_id, p.name)), people }), s = splitPeople(l)
    assert.equal(l.length, size); assert.equal(new Set(l.map(p => p.id)).size, size)
    assert.equal(countPeople(l).off, countPeople(s.new).off + countPeople(s.lic).off)
  }
})
test('old links open Agents, and nothing people read says Tracker', () => {
  assert.deepEqual(teamTabFor('tracker'), { tab: 'agents' })
  const files = ['./template', './template/m', './lib', './hooks', './adminshell/screens', './adminshell/m'].flatMap(d => readdirSync(new URL(d, import.meta.url)).filter(f => /\.jsx?$/.test(f) && !/test/.test(f)).map(f => `${d}/${f}`))
  for (const f of files) {
    const s = read(f).replace(".replace(' on the Tracker.', '.')", '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[\s;{(])\/\/.*$/gm, '$1')
    const said = s.match(/.{0,40}(the |on |your )Tracker\b.{0,30}|>[^<{]*\bTracker\b[^<{]*</g)?.filter(x => !/may call it the Tracker/.test(x))
    assert.ok(!said?.length, `${f}: ${said}`); assert.doesNotMatch(s, /\?tab=tracker/, f)
  }
})
test('the numbers sit above the tabs, and there is no trend line', () => {
  const t = read('./template/Team1159.jsx'); assert.ok(t.indexOf('<TeamStats') < t.indexOf('<PillTabs label="Team"') && t.indexOf('t30-top') < t.indexOf('<TeamStats'))
  for (const f of ['TeamStats1230.jsx', 'Team1183.jsx', 'team1230.css', 'team1169.css']) assert.doesNotMatch(read(`./template/${f}`), /polyline|spark|>Last 30 days/i, f)
})
test('"Same person?" and its answer are wired to the server', () => {
  assert.match(read('./lib/team1120.js'), /team_people_same', \{ p_id: id, p_other: other, p_same: yes === true \}/)
  assert.match(read('../supabase/migrations/372_p1244_one_person.sql'), /revoke all on function public\.team_people_same\(uuid, uuid, boolean\) from public, anon/)
})
