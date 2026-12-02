import { test } from 'node:test'
import assert from 'node:assert/strict'
import { SERVER_DOWN, isServerDown } from './serverDown.js'

// Dec 2: a paused database showed "That email and password don't match" on a username sign-in.
test('network failures and 5xx are the server, not the password', () => {
  assert.equal(isServerDown(new TypeError('Failed to fetch')), true)
  assert.equal(isServerDown(new TypeError('Load failed')), true)
  assert.equal(isServerDown(Object.assign(new Error('x'), { name: 'AuthRetryableFetchError' })), true)
  assert.equal(isServerDown(Object.assign(new Error('Bad gateway'), { status: 502 })), true)
  assert.equal(isServerDown(Object.assign(new Error('x'), { status: 0 })), true)
  assert.equal(isServerDown(new Error(SERVER_DOWN)), true)
})

test('a real refusal is still a wrong password', () => {
  assert.equal(isServerDown(Object.assign(new Error('Invalid login credentials'), { status: 400 })), false)
  assert.equal(isServerDown(new Error('Invalid login credentials')), false)
  assert.equal(isServerDown(null), false)
})
