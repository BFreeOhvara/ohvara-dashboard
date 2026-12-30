// P1262 — a leader sees the team's own sign-up link again, and every word and tag on Eterna's policies page means something.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { planPolicies, readDrop } from './lib/door1237.js'
import { clsOf, eternaWord } from './lib/doorPolicies1240.js'
import { lostOf, splitMine, splitTeam, wordsFor } from './lib/saving1240.js'

const WORDS = { 'UW IN PROCESS': 'underwriting', 'UW APPROVED': 'approved', 'UW DECLINED': 'declined', 'UW LAPSED': 'lapsed', 'UW ACTION NEEDED': 'underwriting', 'PAYMENT PROCESSING': 'approved', 'EFF PAID': 'ok', 'EFF CANCELLED': 'lapsed', 'EFF RCB': 'lapsed' }
const T = ['Action', 'Conservation', 'Chargeback'], TAGS = ['', ...T, ...T.flatMap(a => T.filter(b => b !== a).map(b => `${a} ${b}`)), T.join(' ')]
const D = '2026-12-25', people = [{ id: 'a', name: 'Ana Ruiz', as: ['ana ruiz'] }]
const drop = words => readDrop({ type: 'policies', run: 'run-1', rows: words.map((w, i) => ({ STATUS: w, 'POLICY #': `AM${100 + i}`, 'CLIENT NAME': 'Maria G', AGENT: 'Ana Ruiz', CARRIER: 'Americo', ST: 'TX', AP: '$1,200.00' })) }, D)
const every = Object.entries(WORDS).flatMap(([w, c]) => TAGS.flatMap(t => [`${w} ${t}`, `${w}\n${t}`, `${w}${t}`, `${t} ${w}`].flatMap(x => [x, x.toUpperCase(), x.toLowerCase()].map(y => [y, c, w]))))

test('every Eterna word, with every tag, any case, spaced or glued', () => {
  assert.equal(every.length, 9 * 11 * 12)
  for (const [w, c] of every) assert.equal(clsOf(w), c, JSON.stringify(w))
})
test('through the door: none is a word we don’t know, and the cut-off one still reads', () => {
  const all = [...new Set(every.map(([w]) => w))], d = drop(all.slice(0, 1500))
  assert.equal(d.rows.length, all.length); assert.ok(!/don’t know/.test(d.notes.join())); assert.ok(d.rows.every(r => r.cls !== 'unknown'))
  for (const r of d.rows) assert.equal(clsOf(r.word), r.cls, r.word)   // the word we keep (40 letters) means the same as the one that came
})
test('the tags decide nothing, and other words still go the old way', () => {
  assert.equal(clsOf('Zebra'), 'unknown'); assert.equal(clsOf('EFF ZEBRA'), 'unknown'); assert.equal(clsOf('Action'), 'unknown'); assert.equal(clsOf(''), 'unknown')
  assert.equal(clsOf('UW APPROVED - payment failed'), 'missed'); assert.equal(clsOf('Pending Lapse'), 'missed'); assert.equal(clsOf('Chargeback'), 'lapsed'); assert.equal(eternaWord('Lapsed'), null)
})
test('paid clears it, lapsed and action needed are on the list, cancelled and charged back are lost', () => {
  const plan = (was, cls, w) => planPolicies(drop([w]), { people, known: [{ id: 'k', key: 'AM100', p: 'a', word: was, cls, first: 'Maria', last1: 'G', car: 'Americo', ap: 1200, st: 'TX', also: [] }] }).items[0].row
  assert.equal(plan('UW LAPSED', 'lapsed', 'EFF PAID Conservation').cls, 'ok')
  assert.equal(plan('EFF PAID', 'ok', 'EFF RCB Chargeback').cls, 'lapsed')
  const say = (word, x) => wordsFor({ first: 'Maria', carrier: 'Americo', since: '2026-12-19', times: 1, cls: clsOf(word), word, ...x })
  assert.deepEqual(say('UW ACTION NEEDED Action'), { what: 'Action needed since Dec 19', todo: 'Open it in Eterna and send Americo what it’s missing.', tone: 'rose' })
  assert.equal(say('UW LAPSED Action Conservation').what, 'Lapsed Dec 19'); assert.equal(say('UW IN PROCESS').tone, 'warn')
  assert.deepEqual(say('EFF RCB Chargeback'), { what: 'Lost, charged back Dec 19', todo: 'There’s nothing to save on this one.', tone: 'rose' })
  assert.equal(say('eff cancelled', { since: null }).what, 'Lost, cancelled')
  assert.equal(lostOf({ cls: 'lapsed', word: 'UW LAPSED Chargeback' }), null); assert.equal(lostOf({ cls: 'lapsed' }), null)
})
test('what can be saved is first, what’s lost is last', () => {
  const x = (id, word, level) => ({ id, word, cls: clsOf(word), level, days: 0 }), items = [x('rcb', 'EFF RCB', 0), x('lap', 'UW LAPSED', 2), x('app', 'UW APPROVED', 2), x('act', 'UW ACTION NEEDED', 2), x('pro', 'UW IN PROCESS', 1)]
  assert.equal(splitMine({ items }).now.map(i => i.id).join(), 'lap,act,app,pro,rcb'); assert.equal(splitTeam(items).pick.map(i => i.id).join(), 'lap,act,app')
  const g = splitTeam([...items, x('old', 'EFF CANCELLED', 2)]); assert.deepEqual([g.lost, g.rest].map(l => l.map(i => i.id).join()), ['rcb,old', ''])   // P1271: lost ones are apart, whatever level the server gave
})
test('the link sheet shows the team’s link it is handed', () => {
  const read = f => readFileSync(new URL(`./template/${f}`, import.meta.url), 'utf8')
  assert.match(read('LeaderLink1225.jsx'), /onAdd, children \}\)/); assert.match(read('LeaderLink1225.jsx'), /data-team-link>\{children\}/); assert.match(read('Agents1244.jsx'), /\{join\}<\/LeaderLinkSheet>/)
})
