// P1137 — the Dialer on 2 lines: the agent's words (lib/dialer.js), migration 315's rules as text (the database checks
// are supabase/tests/p1137_two_lines.sql, the call flow is supabase/functions/_shared/dialer.test.ts), and the screens.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { sessionWords, MODES } from './lib/dialer.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const m315 = read('../supabase/migrations/315_p1137_two_lines.sql')
const shared = read('../supabase/functions/_shared/dialer.ts')
const admin = read('./adminshell/screens/Dialer1130.jsx')
const agent = read('./template/Dialer.jsx')

test('session words: two ringing says so; one ringing stays "Dialing…"; no "one at a time"', () => {
  const live = { status: 'live' }
  assert.equal(sessionWords({ session: live, call: { status: 'dialing', ringing: 2 } }).title, 'Ringing 2 people…')
  assert.equal(sessionWords({ session: live, call: { status: 'dialing', ringing: 1 } }).title, 'Dialing…')
  assert.doesNotMatch(sessionWords({ session: live, call: null, ready: 4 }).line, /one (call )?at a time/i)
  assert.doesNotMatch(JSON.stringify(MODES), /one at a time/i)
})

test('315: default 2 lines, 3 locked, 3% abandon drop for the day, admins told, billing hours untouched', () => {
  assert.match(m315, /alter column lines_at_once set default 2/)
  assert.match(m315, /update public\.dialer_settings set lines_at_once = 2/)
  assert.match(m315, /abandon_max_pct numeric\(4,1\) not null default 3\.0/)
  assert.match(m315, /lines not in \(1, 2\)/)
  assert.match(m315, /least\(2, /)
  assert.match(m315, /lines_dropped_on = dialer_day\(\)/)
  assert.match(m315, /route_notify_admins\('dialer_abandons'/)
  assert.match(m315, /'callback_needed'/)
  assert.doesNotMatch(m315, /dialer_usage_minutes\(p_agent uuid/, 'billing hours function not changed')
})

test('edge: first human wins, the others are cancelled (never hung up mid-call), abandon line with 469-896-8416', () => {
  assert.match(shared, /Status: 'canceled'/)
  assert.match(shared, /Sorry we missed you, this is Kinward Protection\. Please call us back at 4 6 9, 8 9 6, 8 4 1 6\./)
  assert.match(shared, /h\?\.abandon \? abandonLead\(\)/)
})

test('screens: admin picks 1 or 2 (3 locked), sees lines today + abandons; agents see no line count', () => {
  assert.match(admin, /disabled=\{k === 3\}/)
  assert.match(admin, /Abandons today/)
  assert.match(admin, /drops to 1 line until the next day/)
  assert.doesNotMatch(agent, /<Chip tone="stone">1 line<\/Chip>/)
  assert.doesNotMatch(agent, /one at a time/)
})
