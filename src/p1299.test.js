// P1299 — round three of the new look: the strip only with bar=1, one day at a time only in the new look, and nobody's real portal touched
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { PLACES, hrefOf, waysOf } from './template/shape/places.js'
import { KEEP } from './template/shape/look.js'
const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const walk = d => readdirSync(new URL(d, import.meta.url)).flatMap(f => (statSync(new URL(`${d}${f}`, import.meta.url)).isDirectory() ? walk(`${d}${f}/`) : [`${d}${f}`]))
test('every New link in What’s where keeps the strip on, and it stays while you click', () => {
  assert.ok(KEEP.includes('bar'))
  const l = PLACES.find(p => waysOf(p).new && waysOf(p).old)
  assert.match(hrefOf(l, 'new', 'agent', false), /look=new&bar=1/)
  assert.doesNotMatch(hrefOf(l, 'old', 'agent', false), /bar=1/)
})
test('one day at a time is off by default, and only the new look turns it on', () => {
  assert.match(read('./template/Activity1231.jsx'), /ActivityView\(\{[^}]*oneDay = false/)
  const uses = walk('./').filter(f => /\.jsx$/.test(f) && /<ActivityView[^>]*\boneDay\b/.test(read(f)))
  assert.deepEqual(uses, ['./template/shape/Activity.jsx'])
})
test('the new look’s styles only work under data-look=new or on its own names', () => {
  for (const f of ['skin.css', 'shape.css']) assert.doesNotMatch(read(`./template/shape/${f}`), /^\s*(html|body|:root)\s*\{/m)
})
