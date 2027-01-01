// P1260 — deleting an account clears what the person gave us. Every table that points at a person has a decision, and the clean-up does what the
// decisions say. What it really leaves behind, and what it must never touch, is checked on a real database in supabase/tests/p1260_delete_clears.sql
// and p1260_delete_others.sql (npm run test:sql).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DECIDED, TWICE, personTables } from '../scripts/delete-decisions.mjs'
import { handle } from '../supabase/functions/recruit-path/core.js'
import { teamPeople } from './lib/team1244.js'

const dir = new URL('../supabase/migrations/', import.meta.url)
const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(f => readFileSync(new URL(f, dir), 'utf8').replace(/--[^\n]*/g, ''))
// The newest words of each function that runs when an account goes.
const RUNS = ['account_delete', 'recruit_delete', 'account_clear', 'account_clear_person', 'account_clear_application', 'account_drop_bells', 'account_sweep', 'account_clear_logs', 'call_sheets_account_gone', 'deals_account_gone', 'old_policies_account_gone', 'idea_account_gone', 'account_number_back', 'account_quotes_gone', 'account_hide_numbers', 'licensed_account_gone', 'account_part', 'account_let_go', 'account_forget_also', 'pay_account_gone', 'pay_erase', 'forms_forget', 'path_forget', 'pay_forget', 'pay_person_gone', 'handbook_account_gone', 'owner_test_account_gone']
const body = RUNS.map(n => files.flatMap(t => [...t.matchAll(new RegExp(`create (?:or replace )?function public\\.${n}\\([\\s\\S]*?as (\\$[a-z]*\\$)([\\s\\S]*?)\\1`, 'gi'))].map(m => m[2])).at(-1) || '').join('\n')

test('every table that points at a person says what deleting an account does to it', () => {
  const all = personTables()
  const left = all.filter(t => !(t in DECIDED))
  assert.deepEqual(left, [], `\nNo decision for: ${left.join(', ')}\nClear it in account_clear, or say why it stays, in scripts/delete-decisions.mjs`)
  assert.ok(all.length > 180, 'the migrations were read')
  assert.deepEqual(TWICE, [], 'nothing is decided twice')
})
test('what the list calls gone or name off, the clean-up really touches', () => {
  assert.ok(body.length > 9000, 'the clean-up was read')
  for (const [t, what] of Object.entries(DECIDED)) {
    if (what === 'gone') assert.match(body, new RegExp(`delete from (public\\.)?${t}\\b`), `${t}: nothing deletes it`)
    else if (what.startsWith('name off: ')) assert.match(body, new RegExp(`(update|delete from) (public\\.)?${t}\\b`), `${t}: nothing changes it`)
    else assert.match(what, /^kept: .{12,}/, `${t}: say why it stays`)
  }
})
test('and it touches nothing the list keeps', () => {
  const hit = new Set([...body.matchAll(/(?<!for |do )\b(?:update|delete from) (?:public\.)?([a-z_]+)/g)].map(m => m[1]))
  const wrong = [...hit].filter(t => !(t in DECIDED) || DECIDED[t].startsWith('kept'))
  assert.deepEqual(wrong.filter(t => t !== 'auth'), [], 'cleared, but the list says it stays or doesn’t have it')
})
test('a recruit’s delete removes every file of theirs, bucket by bucket, before the rows go', async () => {
  const did = []
  const d = { user: async () => ({ id: 'me' }), over: async () => false, log: () => {}, account: { remove: async () => { did.push('login') } },
    admin: async fn => { did.push(fn); return fn === 'recruit_delete_files' ? ['t/p/1.pdf'] : fn === 'account_files' ? [{ bucket: 'avatars', path: 'me/a.jpg' }, { bucket: 'recruit-files', path: 't/p/never.pdf' }, { bucket: 'avatars', path: 'me/b.jpg' }] : { ok: true } },
    removeFiles: async (paths, bucket = 'recruit-files') => { did.push(`${bucket}: ${paths.join(' ')}`) } }
  assert.equal((await handle(d, { action: 'delete', confirm: 'DELETE' })).status, 200)
  assert.deepEqual(did, ['recruit_delete_files', 'recruit-files: t/p/1.pdf', 'account_files', 'avatars: me/a.jpg me/b.jpg', 'recruit-files: t/p/never.pdf', 'recruit_delete', 'login'])
})
test('someone who deleted their account is nobody to follow up: not from their account, not from their WhatsApp number', () => {
  const n = { today: {}, week: {}, month: { sales: 2, ap: 900 }, all: { sales: 2, ap: 900 } }
  const agents = [{ agent_id: 'g', name: 'Deleted user', ...n }, { agent_id: 'r', name: 'Rory Vale', ...n }]
  const roster = [{ sender_key: '+12145550001', agent_id: 'g', name: 'Deleted user', month: { ap: 900, deals: 2 } }, { sender_key: '+12145550002', name: 'Bea', real_name: 'Bea', named: true, month: { ap: 100, deals: 1 } }]
  assert.deepEqual(teamPeople({ agents, roster }).map(p => p.name).sort(), ['Bea', 'Rory Vale'])
})
