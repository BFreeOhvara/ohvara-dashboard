// The AI reader's request and answer. No network. Run: node --test supabase/functions/payment-intake/aiRead.test.ts
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { aiRead } from './aiRead.ts'

const answer = (content: unknown[], ok = true) => {
  const sent: { body?: Record<string, unknown> } = {}
  const f = (async (_url: string, init: RequestInit) => {
    sent.body = JSON.parse(String(init.body))
    return { ok, json: async () => ({ content }) }
  }) as unknown as typeof fetch
  return { f, sent }
}

test('aiRead: low effort with room to think', async () => {
  const { f, sent } = answer([{ type: 'text', text: '{"category":"grace"}' }])
  assert.deepEqual(await aiRead('k-test', f)!('Notice', 'Body'), { category: 'grace' })
  assert.equal(sent.body!.model, 'claude-haiku-5-5')
  assert.ok((sent.body!.max_tokens as number) >= 1024)
  assert.deepEqual(sent.body!.output_config, { effort: 'low' })
})

test('aiRead: reads the text after a thinking block', async () => {
  const { f } = answer([{ type: 'thinking', thinking: '', signature: 's' }, { type: 'text', text: '{"category":"lapsed"}' }])
  assert.deepEqual(await aiRead('k-test', f)!('Notice', 'Body'), { category: 'lapsed' })
})

test('aiRead: no key = no reader; no text or an error = null, so the rules stand', async () => {
  assert.equal(aiRead(undefined, fetch), undefined)
  assert.equal(await aiRead('k', answer([{ type: 'thinking', thinking: '' }]).f)!('a', 'b'), null)
  assert.equal(await aiRead('k', answer([], false).f)!('a', 'b'), null)
})
