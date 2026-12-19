import { test } from 'node:test'
import assert from 'node:assert/strict'
import { decideArrival, arrivalFor, takeSheet, forgetArrival, readTabMark, NEXT_VISIT_MS, TAB_KEY, _reset } from './appArrival.js'

const NOW = Date.parse('2026-12-09T12:00:00Z')
const ago = ms => new Date(NOW - ms).toISOString()

test('no answer from the server: no pop-up; video as before, except never on a phone browser', () => {
  for (const where of ['app', 'desktop']) assert.deepEqual(decideArrival({ where, state: null }), { sheet: false, mark: null, intro: true })
  assert.deepEqual(decideArrival({ where: 'phone', state: null }), { sheet: false, mark: null, intro: false })
})

test('P1221: new account on a phone browser: pop-up, no video, recorded', () => {
  assert.deepEqual(decideArrival({ where: 'phone', state: { sheet: null, appOpened: false }, now: NOW }), { sheet: true, mark: 'sheet_shown', intro: false })
})

test('P1221: every phone-browser visit brings the pop-up back until they open the app (returning and older accounts too)', () => {
  for (const sheet of ['shown', 'skipped', 'existing']) {
    assert.deepEqual(decideArrival({ where: 'phone', state: { sheet, sheetAt: ago(3 * 864e5), appOpened: false }, now: NOW }), { sheet: true, mark: null, intro: false })
  }
})

test('P1221: same tab, soon after it showed: not again; a later visit in that tab: again', () => {
  const st = { sheet: 'shown', appOpened: false }
  assert.deepEqual(decideArrival({ where: 'phone', state: st, now: NOW, tabAt: NOW - 5 * 60 * 1000 }), { sheet: false, mark: null, intro: false })
  assert.equal(decideArrival({ where: 'phone', state: st, now: NOW, tabAt: NOW - NEXT_VISIT_MS }).sheet, true)
})

test('new account on a computer: no pop-up, video as today, recorded as skipped', () => {
  assert.deepEqual(decideArrival({ where: 'desktop', state: { sheet: null, appOpened: false } }), { sheet: false, mark: 'sheet_skipped', intro: true })
  assert.deepEqual(decideArrival({ where: 'desktop', state: { sheet: 'shown', appOpened: false } }), { sheet: false, mark: null, intro: true })
})

test('inside the phone app: never the pop-up, video allowed, first open recorded', () => {
  assert.deepEqual(decideArrival({ where: 'app', state: { sheet: 'shown', appOpened: false } }), { sheet: false, mark: 'app_opened', intro: true })
  assert.deepEqual(decideArrival({ where: 'app', state: { sheet: null, appOpened: false } }), { sheet: false, mark: 'app_opened', intro: true })
  assert.deepEqual(decideArrival({ where: 'app', state: { sheet: 'shown', appOpened: true } }), { sheet: false, mark: null, intro: true })
})

test('phone browser after opening the app: no pop-up, video saved for the app', () => {
  assert.deepEqual(decideArrival({ where: 'phone', state: { sheet: 'shown', appOpened: true }, now: NOW }), { sheet: false, mark: null, intro: false })
  assert.deepEqual(decideArrival({ where: 'phone', state: { sheet: null, appOpened: true } }), { sheet: false, mark: null, intro: false })
})

test('the tab mark reads old and new forms', () => {
  assert.equal(readTabMark('u1'), null)
  assert.equal(readTabMark(null), null)
  assert.deepEqual(readTabMark(JSON.stringify({ u: 'u1', at: 5 })), { u: 'u1', at: 5 })
})

const fakeClient = (state) => {
  const calls = []
  return { calls, rpc: async (fn, args) => { calls.push([fn, args]); return fn === 'app_arrival_state' ? { data: state, error: null } : { data: null, error: null } } }
}
const memStore = () => { const m = new Map(); return { getItem: k => m.get(k) ?? null, setItem: (k, v) => m.set(k, v), removeItem: k => m.delete(k), m } }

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
  assert.equal(readTabMark(s.m.get(TAB_KEY)).u, 'u1')
  assert.equal(takeSheet('u1'), true)
  assert.equal(takeSheet('u1'), false)
})

test('a server error never opens the sheet', async () => {
  _reset()
  const c = { rpc: async () => ({ data: null, error: { message: 'no function' } }) }
  const d = await arrivalFor({ supabase: c, userId: 'u2', where: 'phone', storage: memStore() })
  assert.deepEqual(d, { sheet: false, mark: null, intro: false })
})

test('P1221: signing out makes the next sign-in in the same tab a new visit', async () => {
  _reset()
  const s = memStore()
  const c = fakeClient({ sheet: 'shown', sheet_at: null, app_opened: false })
  assert.equal((await arrivalFor({ supabase: c, userId: 'u3', where: 'phone', storage: s, now: NOW })).sheet, true)
  assert.equal(takeSheet('u3'), true)
  _reset()
  assert.equal((await arrivalFor({ supabase: c, userId: 'u3', where: 'phone', storage: s, now: NOW + 60e3 })).sheet, false, 'same tab, a minute later')
  forgetArrival(s)
  assert.equal(s.m.has(TAB_KEY), false)
  assert.equal((await arrivalFor({ supabase: c, userId: 'u3', where: 'phone', storage: s, now: NOW + 120e3 })).sheet, true)
  assert.equal(takeSheet('u3'), true)
})
