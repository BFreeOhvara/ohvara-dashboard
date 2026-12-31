import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { PLACES, hrefOf, lineAt } from './template/shape/places.js'
import { LOST } from './template/shape/placesLost.js'
import { partsOf } from './template/shape/seek.js'
import { NUMBERS } from './template/shape/numbers.js'
import { STATUS, WAY, colorOf, wayOf } from './template/shape/tones.js'
import { bookOf, last12 } from './template/shape/book.js'
import { KINDS, monthsOf } from './template/shape/months.js'
import { swap } from './template/shape/look.js'
import { lineOf } from './template/shape/where.js'
import { SAMPLE_CLIENTS } from './template/data/index.js'
import { sampleDeals } from './template/dealsSample1282.js'

// P1296 — the sample's new look (/template?look=new), and What's where: everything today's portal has, and where it is in the new one.
const both = w => (Array.isArray(w) ? w : [w])
test('What’s where: every line says what it is, who has it and where it went, once', () => {
  assert.ok(PLACES.length > 150, `${PLACES.length} lines`)
  assert.equal(new Set(PLACES.map(l => l.id)).size, PLACES.length)
  assert.equal(new Set(PLACES.map(l => `${l.page}|${l.what}|${l.who}|${l.on}`)).size, PLACES.length, 'nothing is on it twice')
  for (const l of PLACES) {
    assert.ok(l.what && l.home && /^[ALR]+$/.test(l.who) && /^[DP]+$/.test(l.on), l.id)
    assert.equal(lineAt(l.id), l)
    if (!l.now) assert.ok(l.later || l.kind === 'hide' || /isn’t up|is past it|is on one|Not touched/.test(l.home), `${l.id} has no New link and doesn’t say why`)
  }
})
test('What’s where: every link is an address and then clicks the finder knows', () => {
  for (const l of PLACES) for (const [look, w] of [['old', l.old], ['new', l.now]]) for (const x of w ? both(w) : []) {
    const [at, ...rest] = x.split(' | ')
    assert.match(at, /^\//, l.id)
    for (const r of rest) assert.match(r, /^(@\w+|(link|button|tab|field|h|row|any) .+)$/, `${l.id} ${look}: ${r}`)
    assert.equal(partsOf(x, false).at, at)
    const u = new URL(hrefOf(l, look, l.who.includes('A') ? 'agent' : l.who.includes('L') ? 'leader' : 'recruit', false), 'http://x')
    assert.equal(u.searchParams.get('look'), look); assert.equal(u.searchParams.get('find'), l.id)
  }
})
test('nothing on it is lost (scripts/p1296/where.mjs opens every link and looks for the thing)', () => assert.deepEqual(LOST, []))
test('the numbers list says what the real portal doesn’t have, and where it could come from', () => {
  assert.ok(NUMBERS.some(n => !n.has) && NUMBERS.some(n => n.has))
  for (const n of NUMBERS) assert.ok(n.what && n.from.length > 8, n.what)
})

test('blue is the only color: red needs you, green is sold, everything else has a gray dot', () => {
  const want = { hot: 'red', booked: 'blue', follow: 'gray', sold: 'green', no_show: 'gray', not_interested: 'gray' }
  for (const [k, c] of Object.entries(want)) assert.equal(STATUS[k], c, k)
  for (const [k, , c] of KINDS) assert.equal(c, STATUS[k], `the big chart says ${k} in the same color`)
  assert.equal(colorOf('nothing we know'), 'gray')
  assert.deepEqual(['applied', 'exam', 'contracting', 'selling'].map(step => wayOf({ step })), [0, 1, 2, 3])
  assert.equal(wayOf({ leader: true, step: 'applied' }), 3); assert.equal(WAY.length, 4)
})
test('its colors are in one file, only under the new look', () => {
  const css = readFileSync('src/template/shape/skin.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '')
  for (const m of css.matchAll(/([^{}]+)\{/g)) if (!m[1].trim().startsWith('@')) for (const s of m[1].split(/,(?![^(]*\))/)) assert.match(s.trim(), /^html\[data-look='new'\]/, s.trim())
})

const store = sampleDeals(); await store.load()
const NOW = '2026-11-02', book = bookOf({ clients: SAMPLE_CLIENTS, deals: store.get().deals }, NOW)
test('the last 12 payments: only for a policy that has started, at most 12, and a missed one is the newest', () => {
  let some = 0
  for (const r of book) {
    const l = last12(r, NOW); assert.ok(l.length <= 12 && l.every(x => x === 'paid' || x === 'missed'), r.name)
    if (r.waiting || r.coming || r.ended || !r.first) assert.deepEqual(l, [], r.name)
    if (r.missed && l.length) assert.equal(l.at(-1), 'missed', r.name)
    some += l.length > 0
  }
  assert.ok(some > 5)
})
test('leads by month add up to the numbers next to it', () => {
  const by = { booked: 5, follow: 2, sold: 2, no_show: 1 }, m = monthsOf(by)
  assert.equal(m.rows.length, m.names.length); assert.equal(m.total, m.rows.flat().reduce((a, b) => a + b, 0)); assert.deepEqual(m.rows.at(-1), [5, 2, 2, 1]); assert.equal(m.more, m.total - m.was)
})
test('the left menu lights the page you’re on, and Old / New knows the pages only one has', () => {
  assert.deepEqual(['/', '/leads', '/calendar', '/clients/x', '/team', '/calls', '/carriers', '/messages'].map(lineOf), ['overview', 'leads', 'calendar', 'clients', 'team', 'outreach', 'pay', null])
  assert.match(swap('/calls', '?look=new&agency=house', 'old'), /^\/template\/leads\?look=old/)
  assert.doesNotMatch(swap('/leads', '?look=new&find=leads-3&live=1', 'old'), /find|live=/)
})
test('P1298: Help says where things are in the new look, and each change still matches one of today’s answers', async () => {
  const { MOVED, inNewPlaces } = await import('./template/shape/helpPlaces.js'), { helpFor } = await import('./template/helpFaq.js')
  const all = { known: true, leads: true, leader: true, house: true, news: true, portal: true, sheets: true, deals: true, athena: 'all', eterna: true, ideas: true, saving: true, old: 'call', pay: true, retention: 'team', own: true }
  const lists = [true, false].flatMap(phone => [all, { ...all, leader: false, house: false, member: true, retention: 'own' }, { ...all, leads: false, serve: true, deals: false, known: false }, { ...all, athena: 'team' }].map(c => helpFor({ ...c, phone })))
  for (const [id, changes] of Object.entries(MOVED)) for (const [from] of changes) assert.ok(lists.some(l => l.some(h => h.id === id && (from instanceof RegExp ? from.test(h.a) : h.a.includes(from)))), `${id}: ${from}`)
  for (const h of lists.flatMap(inNewPlaces)) assert.doesNotMatch(h.a, /left side of the page|bottom of the screen|\bon Home\b|on Account|Open Account|All leads|(Team|Pay) at the top|Call sheets/, h.id)
})
