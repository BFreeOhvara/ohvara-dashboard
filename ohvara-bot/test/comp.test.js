// P1208: which Discord posts talk about comp (so they can say 55%–120%).
import { test } from 'node:test'
import assert from 'node:assert/strict'
const { COMP, textOf, pickComp } = await import('../src/comp.js')

test('comp words are found in text and in embeds', () => {
  assert.ok(COMP.test('Start at 55% comp'))
  assert.ok(COMP.test('Commission only'))
  assert.ok(COMP.test('55 % to start'))
  assert.ok(!COMP.test('Welcome to Saint Imperial, 6-10 calls a day'))
  assert.ok(!COMP.test('compliance training'))
  assert.match(textOf({ embeds: [{ title: 'Pay', fields: [{ name: 'Comp', value: '55%' }] }] }), /Comp\n55%/)
})

test('only our bot and webhook posts are picked, never people', () => {
  const msgs = [
    { id: '1', webhook_id: 'H', author: { id: 'H' }, content: '55% starting comp' },
    { id: '2', author: { id: 'U' }, content: 'is it 55% comp?' },
    { id: '3', author: { id: 'B', bot: true }, content: '', embeds: [{ description: 'commission only' }] },
    { id: '4', webhook_id: 'H', author: { id: 'H' }, content: 'Daily training' },
  ]
  assert.deepEqual(pickComp(msgs, 'B').map(m => m.id), ['1', '3'])
})
