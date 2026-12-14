// P1173 — no previous account's data after a switch (lib/accountScope.js) and Overview cards one size (p1173.css).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { QueryClient } from '@tanstack/react-query'
import {
  scopedHash, scopeUser, switchAccount, onAccountReset, purgeAccountStorage, LAST_KEY, _resetScopeForTests,
} from './lib/accountScope.js'

function memStore(init = {}) {
  const m = new Map(Object.entries(init))
  return {
    get length() { return m.size },
    key: i => [...m.keys()][i] ?? null,
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)) },
    removeItem: k => { m.delete(k) },
    keys: () => [...m.keys()],
  }
}
const newQc = () => new QueryClient({ defaultOptions: { queries: { queryKeyHashFn: scopedHash } } })

test('the same query key is a different cache entry for each user', () => {
  _resetScopeForTests()
  const qc = newQc()
  const local = memStore(); const session = memStore()
  switchAccount('nate', { qc, local, session })
  qc.setQueryData(['p848', 'settings', 'x'], { name: 'Nate' })
  const hNate = scopedHash(['p848', 'settings', 'x'])
  assert.deepEqual(qc.getQueryData(['p848', 'settings', 'x']), { name: 'Nate' })
  // Even if the cache were not cleared, Test Agent's read of the same key finds nothing (the loading state).
  const realClear = qc.clear.bind(qc)
  qc.clear = () => {}
  switchAccount('test-agent', { qc, local, session })
  assert.notEqual(scopedHash(['p848', 'settings', 'x']), hNate)
  assert.equal(qc.getQueryData(['p848', 'settings', 'x']), undefined)
  qc.clear = realClear
})

test('switching account clears the query cache, runs every reset and drops channels; same user is a no-op', () => {
  _resetScopeForTests()
  const qc = newQc()
  const local = memStore(); const session = memStore()
  let resets = 0; let dropped = 0
  const off = onAccountReset(() => { resets++ })
  const db = { removeAllChannels: () => { dropped++ } }
  switchAccount('a', { qc, db, local, session })
  qc.setQueryData(['portal-access', 'a'], 1)
  assert.equal(resets, 1)
  assert.equal(switchAccount('a', { qc, db, local, session }), false, 'a token refresh / replayed SIGNED_IN for the same user')
  assert.equal(qc.getQueryCache().getAll().length, 1)
  assert.equal(switchAccount(null, { qc, db, local, session }), true, 'sign-out')
  assert.equal(qc.getQueryCache().getAll().length, 0)
  assert.equal(scopeUser(), null)
  assert.equal(resets, 2); assert.equal(dropped, 2)
  switchAccount('b', { qc, db, local, session })
  assert.equal(resets, 3)
  off()
})

test('account storage is cleared on sign-out and when a different account signs in, even across a reload', () => {
  _resetScopeForTests()
  const local = memStore({
    'ohvara-adm-recent-search': '["Dana"]', 'ohvara.va-desk.checklist.l1': '{}', 'ohvara-theme': 'dark', [LAST_KEY]: 'nate',
  })
  const session = memStore({ 'ohvara-practice': '{}', 'ohvara-signed-out-note': 'replaced_web' })
  // A reload: memory starts empty, the browser remembers Nate; Test Agent signs in.
  switchAccount('test-agent', { local, session })
  assert.equal(local.getItem('ohvara-adm-recent-search'), null)
  assert.equal(local.getItem('ohvara.va-desk.checklist.l1'), null)
  assert.equal(local.getItem('ohvara-theme'), 'dark', 'device preferences stay')
  assert.equal(session.getItem('ohvara-practice'), null)
  assert.equal(session.getItem('ohvara-signed-out-note'), 'replaced_web', 'the signed-out screen note stays')
  assert.equal(local.getItem(LAST_KEY), 'test-agent')
  // Same user reloading keeps their drafts.
  _resetScopeForTests()
  local.setItem('ohvara.va-desk.checklist.l2', '{}')
  switchAccount('test-agent', { local, session })
  assert.equal(local.getItem('ohvara.va-desk.checklist.l2'), '{}')
  switchAccount(null, { local, session })
  assert.equal(local.getItem('ohvara.va-desk.checklist.l2'), null)
  assert.equal(local.getItem(LAST_KEY), null)
})

test('purge tolerates blocked storage', () => {
  const bad = { get length() { throw new Error('blocked') }, removeItem() { throw new Error('blocked') } }
  assert.doesNotThrow(() => purgeAccountStorage(bad, bad))
  assert.doesNotThrow(() => switchAccount('x', { local: bad, session: bad }))
})

const src = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('every cache is wired: QueryClient hash, useAuth switch, module stores reset', () => {
  assert.match(src('./App.jsx'), /queryKeyHashFn: scopedHash/)
  const auth = src('./hooks/useAuth.jsx')
  assert.equal((auth.match(/scopeTo\(session\)/g) || []).length, 2, 'getSession and onAuthStateChange both switch first')
  assert.match(auth, /if \(stale\(\)\) return/)
  assert.match(auth, /data\.id !== userId/)
  for (const f of ['./hooks/campaignReal.js', './hooks/dialerReal.js', './adminshell/signins1172.js', './lib/dataMode.js', './template/leadsTabs1147.js', './lib/payHere.js']) {
    assert.match(src(f), /onAccountReset\(/, f)
  }
  assert.match(src('./hooks/campaignReal.js'), /cache\.uid === scopeUser\(\)/)
  assert.match(src('./hooks/dialerReal.js'), /if \(uid !== scopeUser\(\)\) return/)
})

test('Overview: one fixed top row, no fold-stretch, a loading card instead of Get started; P1180: at most 4 to-dos, See all past 4', () => {
  const ov = src('./template/screens/Overview.jsx')
  assert.doesNotMatch(ov, /data-fold/)
  assert.match(ov, /cmp\.mode === 'loading'/)
  assert.match(ov, /needs\.now\.length > TODOS_SHOWN && <button[^\n]*fx-ovl-seeall[^\n]*See all \(\{needs\.now\.length\}\)/) // P1180
  const css = src('./template/p1173.css')
  assert.match(css, /grid-template-rows: max\(480px, calc\(100vh - 400px\)\) auto auto/)
  assert.match(src('./template/useCampaign1166.js'), /pending \? 'loading'/)
  assert.match(src('./template/m/AHome.jsx'), /cmp\.mode === 'loading'/)
  assert.match(src('./template/m/MOverview.jsx'), /<NeedList items=\{allNeeds\.slice\(0, 4\)\} \/>/) // P1180: four, then See all
})
