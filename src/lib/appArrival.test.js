import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideArrival, arrivalFor, takeSheet, NEXT_VISIT_MS, TAB_KEY, _reset } from './appArrival.js'

const NOW = Date.parse('2026-12-09T12:00:00Z')
const ago = ms => new Date(NOW - ms).toISOString()

test('no answer from the server: no sheet, video as before', () => {
  for (const where of ['app', 'phone', 'desktop']) assert.deepEqual(decideArrival({ where, state: null }), { sheet: false, mark: null, intro: true })
})

test('new account on a phone browser: sheet once, no video, recorded', () => {
  assert.deepEqual(decideArrival({ where: 'phone', state: { sheet: null, appOpened: false }, now: NOW }), { sheet: true, mark: 'sheet_shown', intro: false })
})

test('new account on a computer: no sheet, video as today, recorded as skipped', () => {
  assert.deepEqual(decideArrival({ where: 'desktop', state: { sheet: null, appOpened: false } }), { sheet: false, mark: 'sheet_skipped', intro: true })
  assert.deepEqual(decideArrival({ where: 'desktop', state: { sheet: 'shown', appOpened: false } }), { sheet: false, mark: null, intro: true })
})

test('inside the phone app: never the sheet, video allowed, first open recorded', () => {
  assert.deepEqual(decideArrival({ where: 'app', state: { sheet: 'shown', appOpened: false } }), { sheet: false, mark: 'app_opened', intro: true })
  assert.deepEqual(decideArrival({ where: 'app', state: { sheet: null, appOpened: false } }), { sheet: false, mark: 'app_opened', intro: true })
  assert.deepEqual(decideArrival({ where: 'app', state: { sheet: 'shown', appOpened: true } }), { sheet: false, mark: null, intro: true })
})

test('phone browser, same tab soon after the sheet: still no video', () => {
  const d = decideArrival({ where: 'phone', state: { sheet: 'shown', sheetAt: ago(5 * 60 * 1000), appOpened: false }, now: NOW, tabShown: true })
  assert.deepEqual(d, { sheet: false, mark: null, intro: false })
})

test('phone browser, next visit and still no app: video plays', () => {
  const st = { sheet: 'shown', sheetAt: ago(5 * 60 * 1000), appOpened: false }
  assert.equal(decideArrival({ where: 'phone', state: st, now: NOW, tabShown: false }).intro, true)
  assert.equal(decideArrival({ where: 'phone', state: { ...st, sheetAt: ago(NEXT_VISIT_MS) }, now: NOW, tabShown: true }).intro, true)
})

test('phone browser after opening the app: video saved for the app, no sheet', () => {
  assert.deepEqual(decideArrival({ where: 'phone', state: { sheet: 'shown', sheetAt: ago(NEXT_VISIT_MS * 4), appOpened: true }, now: NOW }), { sheet: false, mark: null, intro: false })
  assert.deepEqual(decideArrival({ where: 'phone', state: { sheet: null, appOpened: true } }), { sheet: false, mark: null, intro: false })
})

test('people who already existed never get the sheet', () => {
  assert.deepEqual(decideArrival({ where: 'phone', state: { sheet: 'existing', appOpened: false } }), { sheet: false, mark: null, intro: true })
})

const fakeClient = (state) => {
  const calls = []
  return { calls, rpc: async (fn, args) => { calls.push([fn, args]); return fn === 'app_arrival_state' ? { data: state, error: null } : { data: null, error: null } } }
}
const memStore = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), m } }

test('one read and one record per person per page load; the tab remembers the sheet', async () => {
  _reset()
  const c = fakeClient({ sheet: null, sheet_at: null, app_opened: false })
  const s = memStore()
  const [a, b] = await Promise.all([arrivalFor({ supabase: c, userId: 'u1', where: 'phone', storage: s }), arrivalFor({ supabase: c, userId: 'u1', where: 'phone', storage: s })])
  assert.equal(a, b)
  assert.equal(a.sheet, true)
  assert.equal(a.intro, false)
  assert.deepEqual(c.calls.map(x => x[0]), ['app_arrival_state', 'mark_app_arrival'])
  assert.deepEqual(c.calls[1][1], { p_what: 'sheet_shown' })
  assert.equal(s.m.get(TAB_KEY), 'u1')
  assert.equal(takeSheet('u1'), true)
  assert.equal(takeSheet('u1'), false)
})

test('a server error never opens the sheet', async () => {
  _reset()
  const c = { rpc: async () => ({ data: null, error: { message: 'no function' } }) }
  const d = await arrivalFor({ supabase: c, userId: 'u2', where: 'phone', storage: memStore() })
  assert.deepEqual(d, { sheet: false, mark: null, intro: true })
})
