// Dec 22 — InstaBrain and Fidelity Life are one carrier, "Fidelity Life (InstaBrain)": every way agents write it, emoji
// that stand in for words, never F&G or Instagram as a lead source, and "Fidelity" alone is asked every time. No network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findCarrier, teachable, whichFidelity, PICKS, FIDELITY_LIFE as FL } from '../src/carriers.js'
import { readPostRules } from '../src/parse.js'
import { settleCarrier, readPost } from '../src/ai.js'

const AT = Date.parse('2026-12-22T16:00:00Z')
const is = (t, a) => findCarrier(t, a)?.name ?? null
const rules = (t, a) => readPostRules(t, { postedAt: AT, aliases: a }).deals

test('every way agents write it', () => {
  assert.equal(FL, 'Fidelity Life (InstaBrain)')
  for (const w of ['insta🧠', 'insta 🧠', 'Insta🧠🧠', 'INSTA-🧠', 'instabrain', 'insta brain', 'Insta-Brain', 'instabrian', 'insta WL', 'insta term', 'insta', '🧠', 'Fidelity Life', 'fidelity life ins', 'Fidelty Life', FL]) assert.equal(is(w), FL, w)
  for (const w of ['insta🧠', 'insta 🧠', '🧠', 'instabrain', 'insta brain', 'insta WL', 'insta term', '🧠 term', 'insta🧠 WL', 'Fidelity Life', 'Fidelity 🧠', 'Fidelity insta']) {
    for (const post of [`$900 ${w}\n1/4\nInbound`, `$900 AP\n${w}\n1/4`, `${w} $900 1/4`, `sold $75/mo ${w} 1/4`]) assert.deepEqual(rules(post), [{ carrier: FL, ap: 900, draft: '2027-01-04' }], post)
  }
})

test('F&G, Instagram leads and decoration are not it', () => {
  for (const w of ['F&G', 'f and g', 'FnG', 'FG', 'Fidelity & Guaranty', 'Fidelity and Guaranty Life', 'fidelity guaranty', 'Fidelity & Guarantee', 'Fidelty & Guaranty', 'F&G 🧠', 'F&G insta lead']) assert.equal(is(w), 'F&G', w)
  for (const w of ['insta lead', 'off insta', 'from my insta', 'Instagram', 'instagram lead', 'insta dm', 'insta ad']) assert.equal(is(`$900 ${w} 1/4`), null, w)
  assert.equal(is('$900 Ethos 🧠 1/4'), 'Ethos'); assert.equal(is('$900 trans insta lead 🧠'), 'Transamerica')
  for (const t of ['$900 🧠 easy close', 'easy close 🧠 $900', '🧠 900 AP for John', '$1.2k AP 🧠 for John']) assert.equal(is(t), FL, t)
  assert.equal(is('$900 🧠 insta lead'), FL); assert.equal(is('$900 insta🧠 lead'), FL)
  for (const t of ['feeling so smart 🧠\n$900 sold 1/4', 'big brain 🧠 energy', 'use your 🧠 guys', 'so smart 🧠 12/24', 'we are 🧠 100%']) assert.equal(is(t), null, t)
  assert.equal(is('Guarantee Trust'), 'GTL')
})

test('other emoji that stand in for a word', () => {
  assert.equal(is('$900 🐮 1/4'), 'Mutual of Omaha'); assert.equal(is('🐄'), 'Mutual of Omaha'); assert.equal(is('$900 core🌉'), 'Corebridge')
  assert.equal(is('holy 🐮 what a day'), null); assert.equal(is('$900 americo 🐮'), 'Americo')
  assert.equal(rules('$900 🦅 sold 1/4', { '🦅': { carrier: 'American National' } })[0].carrier, 'American National', 'a taught emoji works without the AI too')
  assert.deepEqual(settleCarrier({ carrier_text: '🦅', carrier: 'American National' }, '$900 🦅'), { carrier: 'American National' })
})

test('two carriers in one post stay apart', () => {
  assert.deepEqual(rules('$900 🧠 1/4\n$800 F&G 1/4').map(d => d.carrier), [FL, 'F&G'])
  assert.deepEqual(rules('$900 Fidelity 1/4\n$800 Ethos 1/4').map(d => [d.carrier, d.raw]), [[null, 'Fidelity'], ['Ethos', undefined]])
})

test('"Fidelity" alone is never guessed or learned', () => {
  for (const w of ['Fidelity', 'fidelity WL', 'Fidelity term', 'Fidelity insta lead', 'Fidelty', 'fid']) {
    assert.equal(is(w), null, w); assert.ok(whichFidelity(w), w); assert.equal(teachable(w), false, w)
    assert.equal(rules(`$900 ${w} 1/4 sold`)[0].raw, whichFidelity(w), w)
  }
  assert.equal(rules('$900 Fidelity WL\n1/4')[0].raw, 'Fidelity'); assert.deepEqual(rules('my fidelity account is up $900'), [])
  for (const w of ['F&G', 'Fidelity Life', 'infidelity', 'Ethos']) assert.equal(whichFidelity(w), null, w)
  const s = (d, t, o) => settleCarrier(d, t, { single: true, ruled: findCarrier(t), ...o })
  for (const c of ['', 'Fidelity Life', 'Fidelity & Guaranty', 'Fidelity']) assert.deepEqual(s({ carrier_text: 'Fidelity', carrier: c }, '$900 Fidelity term'), { carrier: null, raw: 'Fidelity' }, c)
  assert.deepEqual(s({ carrier_text: '', carrier: '' }, '$900 Fidelity term'), { carrier: null, raw: 'Fidelity' })
  assert.deepEqual(s({ carrier_text: 'Fidelity', carrier: '' }, '$900 Fidelity 🧠'), { carrier: FL })
  assert.deepEqual(s({ carrier_text: 'Athene', carrier: 'Athene Annuity and Life' }, '$50,000 Athene, rollover from Fidelity'), { carrier: 'Athene Annuity and Life' })
})

test('through the AI step', () => {
  const s = (d, t) => settleCarrier(d, t, { ruled: findCarrier(t), single: true })
  for (const [word, said, t] of [['insta🧠', 'Fidelity Life', '$900 insta🧠'], ['insta', '', '$900 insta 🧠'], ['🧠', '', '$900 easy one 🧠'], ['insta🧠', '', 'got it from insta🧠 $900'], ['', '', '$900 🧠'], ['instabrain', 'Instabrain', '$900 instabrain']]) assert.deepEqual(s({ carrier_text: word, carrier: said }, t), { carrier: FL }, t)
  assert.deepEqual(s({ carrier_text: 'insta', carrier: FL }, '$900 insta lead 1/3'), { carrier: null })
  assert.deepEqual(s({ carrier_text: 'F&G', carrier: 'Fidelity & Guaranty' }, '$900 F&G'), { carrier: 'F&G' })
  assert.ok(PICKS.includes(FL) && PICKS.includes('F&G') && !PICKS.includes('Instabrain'))
})
