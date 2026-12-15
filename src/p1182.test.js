// P1182 — the Dialer shows who it is calling: the words for each line, the masked number, the try count.
import test from 'node:test'
import assert from 'node:assert/strict'
import { lineWords, lineName, maskedPhone, tryWords, LINE_WORDS } from './lib/dialer.js'

test('p1182 each line status has plain words', () => {
  assert.deepEqual(lineWords('dialing'), ['Ringing', 'blue'])
  assert.equal(lineWords('no_answer')[0], 'No answer')
  assert.equal(lineWords('machine')[0], 'Voicemail, skipped')
  assert.equal(lineWords('busy')[0], 'Busy')
  assert.equal(lineWords('something_new')[0], 'Ringing')
  assert.ok(Object.keys(LINE_WORDS).every(k => lineWords(k)[0]))
})
test('p1182 name falls back to Unknown name, number shows only the last four', () => {
  assert.equal(lineName({ name: 'Lena Ortiz' }), 'Lena Ortiz')
  assert.equal(lineName({ name: null }), 'Unknown name')
  assert.equal(lineName(null), 'Unknown name')
  assert.equal(maskedPhone('4461'), '(•••) •••-4461')
  assert.equal(maskedPhone('+18304944461'), '(•••) •••-4461')
  assert.equal(maskedPhone(null), '')
  assert.doesNotMatch(maskedPhone('4461'), /830/)
})
test('p1182 try words', () => {
  assert.equal(tryWords(2, 3), 'Try 2 of 3')
  assert.equal(tryWords(1, undefined), 'Try 1')
  assert.equal(tryWords(0, 3), null)
  assert.equal(tryWords(undefined, 3), null)
})
