import { test } from 'node:test'
import assert from 'node:assert/strict'
import { openLink } from './lookLink1288.js'

const db = (answer, no = null) => { const did = []; return { did, functions: { invoke: async (fn, { body }) => { did.push([fn, body]); if (answer instanceof Error) throw answer; return answer } }, auth: { verifyOtp: async a => { did.push(['signin', a]); return { error: no } } } } }

test('the link gives one sign-in, asked for once even when the page asks twice', async () => {
  const d = db({ data: { token: 'once' }, error: null })
  assert.deepEqual(await Promise.all([openLink(d, 'key-1'), openLink(d, 'key-1')]), ['ready', 'ready'])
  assert.deepEqual(d.did, [['look-only-mail', { action: 'open', k: 'key-1' }], ['signin', { type: 'recovery', token_hash: 'once' }]])
})
test('too old or used is gone; no answer is only "try again"', async () => {
  assert.equal(await openLink(db({ data: null, error: { context: { status: 400 } } }), 'key-2'), 'gone')
  assert.equal(await openLink(db({ data: null, error: { context: { status: 500 } } }), 'key-3'), 'again')
  assert.equal(await openLink(db({ data: null, error: { context: { status: 429 } } }), 'key-4'), 'again')
  assert.equal(await openLink(db(new Error('offline')), 'key-5'), 'again')
  assert.equal(await openLink(db({ data: { token: 'once' }, error: null }, { message: 'no' }), 'key-6'), 'again')
})
