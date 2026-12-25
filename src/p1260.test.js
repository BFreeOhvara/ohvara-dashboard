// P1260 — deleting an account clears what the person gave us. Every table that points at a person has a decision, and the clean-up does what the
// decisions say. What it really leaves behind is searched for in supabase/tests/p1260_delete_clears.sql (npm run test:sql).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { DECIDED, TWICE, personTables } from '../scripts/delete-decisions.mjs'

const dir = new URL('../supabase/migrations/', import.meta.url)
const files = readdirSync(dir).filter(f => f.endsWith('.sql')).sort().map(f => readFileSync(new URL(f, dir), 'utf8').replace(/--[^\n]*/g, ''))
// The newest words of each function that runs when an account goes.
const RUNS = ['account_delete', 'recruit_delete', 'account_clear', 'account_clear_person', 'account_clear_application', 'account_drop_bells', 'call_sheets_account_gone', 'idea_account_gone']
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
  const hit = new Set([...body.matchAll(/\b(?:update|delete from) (?:public\.)?([a-z_]+)/g)].map(m => m[1]))
  const wrong = [...hit].filter(t => !(t in DECIDED) || (DECIDED[t].startsWith('kept') && t !== 'team_wa_senders'))
  assert.deepEqual(wrong.filter(t => t !== 'auth'), [], 'cleared, but the list says it stays or doesn’t have it')
})
