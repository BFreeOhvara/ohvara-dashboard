// P1185 — Import leads: we match the columns ourselves, ask only for what we can't find, and show the upload as a card.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parseCsv, autoMap, mappingMissing, cleanList, readyLine, skippedWhy } from './lib/reactivation.js'

const read = text => {
  const rows = parseCsv(text)
  const { head, map } = autoMap(rows)
  const body = head ? rows.slice(1) : rows
  return { head, map, missing: mappingMissing(map), body, clean: mappingMissing(map).length ? null : cleanList(body, map, { licensed: ['TX'] }) }
}
const brayden = c => ({ first: c.clean.kept[0].first, last: c.clean.kept[0].last, phone: c.clean.kept[0].phone, state: c.clean.kept[0].state })
const WANT = { first: 'Brayden', last: 'Freeman', phone: '+18063950374', state: 'TX' }

test('Brayden’s file: First name / Last name / Phone / State, nothing to ask', () => {
  const r = read('First name,Last name,Phone,State\r\nBrayden,Freeman,8063950374,TX\r\n')
  assert.deepEqual(r.missing, [])
  assert.deepEqual(brayden(r), WANT)
})

test('one "Name" column', () => {
  const r = read('Name,Phone,State\nBrayden Freeman,8063950374,TX')
  assert.deepEqual(r.missing, [])
  assert.deepEqual(brayden(r), WANT)
})

test('no header row: found by what is in each column', () => {
  for (const text of ['Brayden,Freeman,8063950374,TX', 'Brayden Freeman,TX,8063950374', 'Brayden\tFreeman\t(806) 395-0374\tTexas']) {
    const r = read(text)
    assert.equal(r.head, false, text)
    assert.deepEqual(r.missing, [], text)
    assert.deepEqual(brayden(r), WANT, text)
  }
  assert.deepEqual(brayden(read('Virginia,Washington,8063950374,TX')), { first: 'Virginia', last: 'Washington', phone: '+18063950374', state: 'TX' })
})

test('a file with no phone asks only for the phone', () => {
  assert.deepEqual(read('First name,Last name,State\nBrayden,Freeman,TX').missing, ['phone'])
  assert.deepEqual(read('First name,Last name,State,Notes\nBrayden,Freeman,TX,8063950374 is his old number').missing, ['phone'])
  const bare = read('Brayden,Freeman,TX')
  assert.equal(bare.head, false)
  assert.deepEqual(bare.missing, ['phone'])
})

test('Google Sheets paste (tabs), extra columns ignored, odd headings found by their values', () => {
  const sheet = read('Name\tPhone\tState\tAge\tMortgage\tNotes\nBrayden Freeman\t806-395-0374\tTX\t34\t$250,000\tcall after 5')
  assert.deepEqual(sheet.missing, [])
  assert.equal(sheet.clean.kept[0].mortgage_cents, 25000000)
  const odd = read('ID,Name,Digits,Where\n1,Brayden Freeman,8063950374,TX')
  assert.equal(odd.head, true)
  assert.deepEqual(odd.missing, [])
  assert.equal(odd.clean.kept[0].state, 'TX')
  assert.deepEqual(read('Prospect,Digits,Where\nBrayden Freeman,8063950374,TX').missing, ['name'])
})

test('the file card’s words', () => {
  assert.equal(readyLine(1, 1), '1 person ready')
  assert.equal(readyLine(312, 316), '312 people ready · 4 skipped')
  assert.equal(skippedWhy({ bad_number: 4, duplicate: 0 }), 'Skipped: no phone or a bad number')
  assert.equal(skippedWhy({ bad_number: 2, duplicate: 1 }), 'Skipped: 2 no phone or a bad number, 1 duplicate')
  assert.equal(skippedWhy({ bad_number: 0 }), '')
})

test('the drawer: no mapping box, name → upload → lead type, the button says how many', () => {
  const src = readFileSync(new URL('./template/Reactivate.jsx', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
  assert.doesNotMatch(src, /Which column is which|The first row is the column names|rx-map/)
  const at = s => { const i = src.indexOf(s); assert.ok(i > 0, s); return i }
  const order = ['label="List name"', 'Upload a CSV', 'Or paste from a sheet', 'data-rx-file', '{typeAndCampaign}\n        </>}'].map(at)
  assert.deepEqual(order, [...order].sort((a, b) => a - b))
  assert.match(src, /Paste from a sheet instead/)
  assert.match(src, /`Check card & start`|'Check card & start'/)
  assert.match(src, / · \$\{peopleWords\(fit\.fits\)\}/)
})
