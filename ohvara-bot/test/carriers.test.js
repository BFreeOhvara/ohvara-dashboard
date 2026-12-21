// P1222 — carrier slang: the known list, typos and stretched letters, the AI's reading checked against the post, and the
// words leaders teach it. No network.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { findCarrier, aliasKey, teachable, typos, PICKS, CARRIERS } from '../src/carriers.js'
import { readPostRules, parseDeals } from '../src/parse.js'
import { settleCarrier, readPost } from '../src/ai.js'
import { confirmRows } from '../src/discordBot.js'

const AT = Date.parse('2026-12-18T20:20:00Z')
const name = (t, a) => findCarrier(t, a)?.name ?? null

test('slang, abbreviations, stretched letters, lowercase', () => {
  const says = {
    'Baltimore Life': ['Balt', 'Baltyyy', 'balty', 'BALTIMORE', 'baltimore life', 'Balttt'],
    Transamerica: ['Trans', 'TA', 'transam', 'Trans America', 'transsss'],
    'Mutual of Omaha': ['MOO', 'Moo', 'moooo', 'Omaha', 'mutual', 'M.O.O', 'Mutual of Omaha', 'United of Omaha'],
    'American Amicable': ['AmAm', 'am am', 'amicable'],
    'F&G': ['F&G', 'f and g', 'FnG'], Corebridge: ['corebridge', 'AIG', 'core bridge', 'American General'],
    Aetna: ['aetna', 'CVS', 'aetnaaa', 'Accendo'], 'Royal Neighbors': ['RNA', 'Royal Neighbors'],
    'Liberty Bankers': ['LBL', 'liberty bankers'], 'National Life': ['LSW', 'NLG', 'National Life'], 'John Hancock': ['hancock'],
    Ethos: ['ethosss'], Americo: ['americo'], CICA: ['cica'], Foresters: ['forester'], SBLI: ['sbli'], Gerber: ['gerber'], GTL: ['gtl'],
    Lincoln: ['lincoln'], Protective: ['protective'], 'Senior Life': ['senior life'], Banner: ['banner', 'LGA'],
  }
  for (const [want, words] of Object.entries(says)) for (const w of words) assert.equal(name(w), want, w)
})

test('typos of long carrier words only', () => {
  assert.equal(name('Baltimroe'), 'Baltimore Life')
  assert.equal(name('corbridge'), 'Corebridge')
  assert.equal(name('Transameica'), 'Transamerica')
  assert.equal(name('occidentl'), 'Occidental Life')
  assert.equal(typos('ab', 'ba'), 1)
  for (const w of ['property', 'security', 'protection', 'american', 'america', 'forecast', 'Zephyrr', '']) assert.equal(name(w), null, w)
})

test('another company\'s name isn\'t folded into a shorter one', () => {
  for (const w of ['Liberty Mutual', 'Penn Mutual', 'MassMutual', 'Northwestern Mutual']) assert.equal(name(w), null, w)
  assert.equal(name('Lincoln Heritage'), 'Lincoln Heritage')
  assert.equal(name('American National Life'), 'American National')
  assert.equal(name('Security National Life'), 'Security National')
})

test('Selena\'s posts, by the rules alone', () => {
  assert.deepEqual(readPostRules('$3,534.24\nBaltyyy\n12/21', { postedAt: AT }).deals, [{ carrier: 'Baltimore Life', ap: 3534.24, draft: '2026-12-21' }])
  assert.deepEqual(readPostRules('$1,023.84 Hers\nBalt\n12/28', { postedAt: AT }).deals, [{ carrier: 'Baltimore Life', ap: 1023.84, draft: '2026-12-28' }])
})

test('learned words: whole word, repeated letters don\'t matter, short ones never inside a post', () => {
  const a = { [aliasKey('Zephyrrr')]: { carrier: 'Zephyr Life' }, al: { carrier: 'Allianz' }, '🦅': { carrier: 'American National' } }
  assert.equal(aliasKey('Zephyrrr'), aliasKey('zephyr'))
  assert.equal(name('sold zephyr $900', a), 'Zephyr Life')
  assert.equal(name('AL', a), 'Allianz')
  assert.equal(name('client in AL $900', a), null)
  assert.equal(name('🦅 $900', a), 'American National')
  assert.equal(parseDeals('sold $900 zephyr', { aliases: a })[0].carrier, 'Zephyr Life')
})

test('product and lead words, dates and names it already reads are never taught', () => {
  for (const w of ['WL', 'whole life', 'IMM', 'hers', 'Inbound lay down', '12/28', 'Balt', 'a', '']) assert.equal(teachable(w), false, w)
  for (const w of ['Zephyrr', 'Zed life co', '🦅']) assert.equal(teachable(w), true, w)
})

test('the AI\'s carrier must rest on a word in the post', () => {
  const s = (d, t, o) => settleCarrier(d, t, o)
  assert.deepEqual(s({ carrier_text: 'Baltyyy', carrier: '' }, '$1 Baltyyy'), { carrier: 'Baltimore Life' }, 'known list reads it when the AI doesn\'t')
  assert.deepEqual(s({ carrier_text: 'Occi', carrier: 'Occidental Life' }, '$1 occi 1/3'), { carrier: 'Occidental Life' })
  assert.deepEqual(s({ carrier_text: '🐮', carrier: 'Mutual of Omaha' }, '$1 🐮'), { carrier: 'Mutual of Omaha' })
  assert.deepEqual(s({ carrier_text: 'Zephyrr', carrier: '' }, '$1 Zephyrr'), { carrier: null, raw: 'Zephyrr' })
  assert.deepEqual(s({ carrier_text: 'Zephyrr', carrier: 'Zephyrr' }, '$1 Zephyrr'), { carrier: null, raw: 'Zephyrr' }, 'an echo isn\'t a reading')
  assert.deepEqual(s({ carrier_text: '', carrier: 'Ethos' }, '$1 sold'), { carrier: null }, 'invented')
  assert.deepEqual(s({ carrier_text: 'Ethos', carrier: 'Ethos' }, '$1 sold'), { carrier: null }, 'word isn\'t in the post')
  assert.deepEqual(s({ carrier_text: '5551234567', carrier: '' }, '$1 5551234567'), { carrier: null }, 'a phone number never comes out')
  assert.deepEqual(s({ carrier_text: 'Zephyrr', carrier: '' }, '$1 Zephyrr', { aliases: { zephyr: { carrier: 'Zephyr Life' } } }), { carrier: 'Zephyr Life' })
  const banner = 'banner day $900 1/3'
  assert.deepEqual(s({ carrier_text: '', carrier: '' }, banner, { ruled: findCarrier(banner) }), { carrier: null }, 'an everyday word doesn\'t overrule the AI')
  assert.deepEqual(s({ carrier_text: '', carrier: '' }, '$900 trans', { ruled: findCarrier('$900 trans') }), { carrier: 'Transamerica' })
})

test('a whole post through the AI step, with what leaders taught passed along', async () => {
  process.env.ANTHROPIC_API_KEY = 'test'
  try {
    let got
    const aliases = { zephyr: { carrier: 'Zephyr Life', raw: 'Zephyrr' } }
    const r = await readPost('$900 / Zephyrr / 1/4\n$800 / Qwerty / 1/5', { postedAt: AT, aliases, aiRead: async (t, a) => { got = a; return { kind: 'approved_deal', deals: [
      { amount: 900, basis: 'annual', carrier_text: 'Zephyrr', carrier: '', draft: '1/4' }, { amount: 800, basis: 'annual', carrier_text: 'Qwerty', carrier: '', draft: '1/5' }] } } })
    assert.equal(got, aliases)
    assert.deepEqual(r.deals, [{ ap: 900, draft: '2027-01-04', carrier: 'Zephyr Life' }, { ap: 800, draft: '2027-01-05', carrier: null, raw: 'Qwerty' }])
  } finally { delete process.env.ANTHROPIC_API_KEY }
})

test('the Discord buttons fit Discord\'s limits', () => {
  assert.ok(PICKS.length <= 25 && new Set(PICKS).size === PICKS.length)
  for (const p of PICKS) assert.ok(CARRIERS.some(([n]) => n === p) && name(p) === p, p)
  const msg = 'A'.repeat(32)
  const rows = ui => confirmRows(msg, ui).map(r => r.toJSON().components)
  const both = rows({ day: '2026-12-18', draft: true, carrier: 0, change: null })
  assert.equal(both.length, 3)
  assert.deepEqual(both[0].map(b => b.label), ['Drafts IMM (Dec 18)', 'Set draft date', 'Don\'t count'])
  assert.equal(both[1][0].options.length, PICKS.length)
  assert.ok(both.flat().every(c => c.custom_id.length <= 100))
  assert.deepEqual(rows({ carrier: 1, draft: false }).flat().map(c => c.custom_id.split('|')[1]), ['pick', 'type', 'blank'])
  assert.deepEqual(rows({ carrier: null, change: 0 }).flat().map(c => c.label), ['Change carrier'])
  assert.deepEqual(rows({ carrier: null, change: null }), [])
})
