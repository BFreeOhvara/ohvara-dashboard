import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { FILE_KINDS, forState, groupMessage, lastMonths, lastWord, messageReady, oldContracts, pathView } from './lib/path1234.js'
import { missingFor } from './lib/plan1246.js'
import { groupDone, groupWord, groupsOf } from './template/recruitCtx1246.js'
import { BEFORE46, RECRUITS46 as R, sampleChange } from './template/recruitSample1246.js'
import { handle } from '../supabase/functions/recruit-path/core.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8'), keys = p => pathView(p).stages.flatMap(s => s.items.map(i => i.key)), g = me => groupsOf(me).map(x => x.key)

test('P1254: only someone who already has a license is asked about their last agency, once', () => {
  assert.equal(pathView(forState(R.licensed)).next.key, 'before'); assert.ok(g(R.licensed).includes('before'))
  for (const k of ['day1', 'failed', 'license', 'almost']) { assert.ok(!keys(forState(R[k])).includes('before'), k); assert.ok(!g(R[k]).includes('before'), k) }
  assert.ok(!groupsOf(R.licensed).find(x => x.key === 'work').f.some(([k]) => k === 'past')); assert.ok(groupsOf(R.day1).find(x => x.key === 'work').f.some(([k]) => k === 'past'))
  // past contracting it no longer matters, so nobody is sent back for it
  assert.ok(!missingFor(forState({ ...R.licensed, step: 'signoff' })).some(m => m.key === 'before'))
})
test('P1254: old contracts to end only when there are some and no sure release', () => {
  assert.equal(oldContracts(BEFORE46), true); assert.equal(oldContracts({ ...BEFORE46, release: 'yes' }), false); assert.equal(oldContracts({ ...BEFORE46, release: 'unsure' }), true)
  assert.equal(oldContracts({ ...BEFORE46, carriers: [] }), false); assert.equal(oldContracts({ had: false }), false); assert.equal(oldContracts(null), false)
  assert.ok(keys(forState(R.moved)).includes('old_contracts')); assert.ok(!keys(forState(R.free)).includes('old_contracts'))
  const p = sampleChange(R.licensed, { before: BEFORE46 }); assert.notEqual(pathView(forState(p)).next.key, 'before'); assert.equal(p.before.carriers.length, 4)
})
test('P1254: the words for each answer', () => {
  const w = b => groupWord({ key: 'before' }, { before: b })
  assert.deepEqual([w(null), w({ covered: true }), w(BEFORE46), w({ had: false })], ['Not answered yet', 'Answered, not shared yet', 'Bright Path Life', 'No other agency']); assert.equal(groupDone({ key: 'before' }, R.licensed), false)
  const m = lastMonths(new Date(2026, 0, 31)); assert.deepEqual([m[0].value, m[1].value, m[23].value, m.length], ['2026-01', '2025-12', '2024-02', 27])
  assert.equal(lastWord('2026-10'), 'October 2026'); assert.equal(lastWord('never'), 'never sent any'); assert.equal(lastWord('nonsense'), '')
})
test('P1254: the message for the group shows once only the leader’s part is left', () => {
  assert.equal(messageReady(forState(R.ready)), true); assert.equal(messageReady(forState(R.almost)), false); assert.equal(messageReady(forState(R.day5)), false)
  const done = Object.fromEntries(Object.entries(R.ready.done).filter(([k]) => k !== 'cleared')); assert.equal(messageReady(forState({ ...R.ready, done })), true)
  assert.match(groupMessage(forState({ ...R.ready, states: ['TX', 'FL'] })), /^Onboarding complete:\nFull Name: Marcus Dunn\nState\(s\): TX, FL\nNPN: 20010046\n/); assert.match(groupMessage(forState(R.ready)), /State\(s\): TX\n/)
})
test('P1254: every kind of file on the list is one the database takes', () => {
  const sql = read('../supabase/migrations/419_p1300_start.sql'), list = /check \(kind in \(([^)]+)\)\)/.exec(sql)[1].split(',').map(x => x.trim().slice(1, -1))
  assert.deepEqual([...FILE_KINDS, 'Form confirmation'].sort(), [...list].sort()) // the last one is the forms robot's (P1239)
})
test('P1254: deleting needs the word, removes the files first, and stops if they can’t be removed', async () => {
  const run = async (body, x = {}) => { const did = []; const d = { over: async () => false, user: async () => ('user' in x ? x.user : { id: 'me' }), log: () => did.push('log'),
    admin: async fn => { did.push(fn); return fn === 'recruit_delete_files' ? x.files ?? ['a/1'] : { ok: true } }, removeFiles: async f => { if (x.stuck) throw new Error('storage'); did.push(`files ${f.length}`) }, account: { remove: async () => { did.push('login'); if (x.login) throw new Error('auth') } } }
    try { const r = await handle(d, { action: 'delete', ...body }); return [r.status, did.join(', ')] } catch (e) { return [e.message, did.join(', ')] } }
  assert.deepEqual(await run({ confirm: 'DELETE' }), [200, 'recruit_delete_files, files 1, account_files, recruit_delete, login'])
  assert.deepEqual(await run({ confirm: 'delete' }), [400, '']); assert.deepEqual(await run({}), [400, '']); assert.deepEqual(await run({ confirm: 'DELETE' }, { user: null }), [401, ''])
  assert.deepEqual(await run({ confirm: 'DELETE' }, { stuck: true }), ['storage', 'recruit_delete_files']); assert.deepEqual(await run({ confirm: 'DELETE' }, { files: [] }), [200, 'recruit_delete_files, account_files, recruit_delete, login'])
  assert.deepEqual(await run({ confirm: 'DELETE' }, { login: true }), [200, 'recruit_delete_files, files 1, account_files, recruit_delete, login, login, log'])
})
