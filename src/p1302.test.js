import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { split } from './template/shape/split.js'
import { colorOf } from './template/shape/tones.js'
import { LOST } from './template/shape/placesLost.js'
import { PLACES, waysOf } from './template/shape/places.js'
import { leadsPlace } from './template/shape/where.js'

// P1302 — three layers, one list, the podium back.
const DIR = 'src/template/shape/', read = f => readFileSync(DIR + f, 'utf8'), CSS = readdirSync(DIR).filter(f => f.endsWith('.css'))
const who = (n, sold) => Array.from({ length: n }, (_, i) => ({ agent_id: `a${i}`, name: `A ${i}`, rank: i + 1, ap: i < sold ? 1000 - i : 0 }))

test('the podium: second, first, third, only people who sold, and nobody lost', () => {
  for (const [n, sold, stand] of [[10, 8, [2, 1, 3]], [5, 2, [2, 1]], [5, 1, [1]], [5, 0, []], [0, 0, []], [306, 200, [2, 1, 3]]]) {
    const s = split(who(n, sold))
    assert.deepEqual(s.stand.map(a => a.rank), stand)
    assert.equal(s.stand.length + s.rest.length, n)
    assert.deepEqual(s.rest.map(a => a.rank), [...s.rest.map(a => a.rank)].sort((a, b) => a - b), 'the list goes on in the same order')
  }
})
test('a status has one of five soft colors', () => {
  for (const [what, color] of [['hot', 'red'], ['booked', 'blue'], ['sold', 'green'], ['no_show', 'gray']]) assert.equal(colorOf(what), color, what)
  assert.equal(colorOf('yellow'), 'yellow'); assert.equal(colorOf('orange'), 'yellow', 'orange is yellow now')
})
test('the page is flat: its gray and its boxes are solid colors, light and dark', () => {
  const skin = read('skin.css').split('\n').filter(l => !/\.nw-(rail|top|bar)/.test(l)).slice(0, 45).join('\n') // the menu and the bar on top lie on the blue and keep their glass
  for (const k of ['--nl-panel', '--nl-card']) { const all = [...skin.matchAll(new RegExp(`${k}: ([^;]+);`, 'g'))].map(m => m[1]); assert.ok(all.length >= 2, k); for (const v of all) assert.match(v, /^#[0-9a-f]{6}$/i, `${k} is see-through: ${v}`) }
})
test('no word under 14 in the new look, but the count on a round button', () => {
  for (const f of CSS.filter(f => f !== 'strip.css')) for (const line of read(f).split('\n')) for (const m of line.matchAll(/([^{}]*)\{[^{}]*font-size: ([\d.]+)px/g)) if (Number(m[2]) > 0 && Number(m[2]) < 14) assert.match(m[1], /badge/, `${f}: ${m[1].trim().slice(0, 90)} is ${m[2]}`)
})
test('only move, fade and clip: nothing tilts, and a page is still within 0.7 s', () => {
  const s = read('move.js'); assert.doesNotMatch(s, /rotate|skew|perspective|height:|width:/)
  assert.match(s, /LEAVE = 250, ALL = 700/)
})
test('Athena’s owl comes from one file', () => {
  for (const f of ['shape/Frame.jsx', 'Athena1235.jsx', 'Activity1231.jsx']) assert.match(readFileSync(`src/template/${f}`, 'utf8'), /AthenaMark/, f)
})
test('what’s where: nothing lost, and what left Overview has its new place', () => {
  assert.deepEqual(LOST, [])
  for (const l of PLACES) if (l.kind !== 'hide' && !l.later && waysOf(l).old && !waysOf(l).new) assert.fail(`${l.what} has no way in the new look`)
  assert.ok(!PLACES.some(l => JSON.stringify(waysOf(l).new || '').includes('/?open=')), 'nothing is one tap deeper on Overview anymore')
  assert.equal(leadsPlace('?open=go').go, true)
})
test('small.css is what its maker makes from today’s styles', async () => {
  const { small } = await import('../scripts/p1302/small.mjs')
  assert.equal(readFileSync(`${DIR}small.css`, 'utf8').replace(/\r/g, ''), small().replace(/\r/g, ''), 'run node scripts/p1302/small.mjs again')
})
test('Team’s title counts the same people as its tabs: who’s on the list and who came in from Eterna', () => {
  assert.match(read('Team.jsx'), /n=\{`\$\{t\.people\.length \+ quiet\} people`\}/); assert.match(read('Agents.jsx'), /start: started\.length \+ quiet\.length, sell: sells\.length/)
})
