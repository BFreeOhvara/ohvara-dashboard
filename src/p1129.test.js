// P1129 — admin side final changes (Brayden's run-through, part 3): fewer settings, a shorter left rail, a real "+"
// menu, realistic sample leads. Run: node --test src/p1129.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
// The code without its comments (they say what left, by name).
const code = p => read(p).replace(/\{\/\*[\s\S]*?\*\/\}/g, '').split('\n').filter(l => !/^\s*\/\//.test(l)).join('\n')

test('Settings keeps only Profile, People, Audit log, Preferences and Test team (P1224); old tab links land on Profile', () => {
  const s = code('./adminshell/screens/Settings.jsx')
  const tabs = s.match(/const TABS = \[([\s\S]*?)\]\]/)[1].match(/\['(\w+)'/g).map(t => t.slice(2, -1))
  assert.deepEqual(tabs, ['profile', 'people', 'audit', 'prefs', 'test'])
  for (const k of ['pay', 'stripe', 'servicing', 'ai', 'review']) assert.match(s, new RegExp(`${k}: 'profile'`))
  for (const w of ['Hourly rate', 'Live Room link', 'StripeBilling', 'AiCallerSettings', 'AppReviewLogins', 'BookingGap']) assert.ok(!s.includes(w), w)
})

test('the rail: Search, +, Calendar, Messages, Ads, Activity, Ideas (P1238), Compliance, Help, Settings, theme', () => {
  const f = read('./adminshell/AdminFrame.jsx')
  const rail = f.slice(f.indexOf('<aside className="tp-rail'), f.indexOf('</aside>'))
  const labels = [...rail.matchAll(/aria-label="([^"]+)"/g)].map(m => m[1]).slice(1) // the rail's own label first
  assert.deepEqual(labels, ['Search (Ctrl K)', 'Add', 'Calendar', 'Messages', 'Ads', 'Activity', 'Ideas', 'Compliance', 'Help and support', 'Settings', 'Switch theme'])
  assert.ok(!f.includes('Add a VA'))
})

test('the + menu says exactly what each choice does; Invite an admin is for the owner only', () => {
  const f = read('./adminshell/AdminFrame.jsx')
  for (const w of ['Invite an agent', 'Invite a VA', 'Add a client', 'Upload a creative']) assert.ok(f.includes(`'${w}'`), w)
  assert.match(f, /\{owner && row\('invite-admin', UserCog, 'Invite an admin'/)
  assert.match(f, /<AddSomeone open=\{panel === 'invite-va'\} role="fulfillment"/)
  assert.match(f, /navigate\(`\$\{ap\('ads'\)\}\?tab=creatives&add=1`\)/)
  assert.match(read('./adminshell/m/ATeam.jsx'), /<AddVaSheet open=\{addVa\} role="fulfillment"/)
})

test('Ads shows only what Meta cannot: switch, swaps, campaigns, errors', () => {
  const a = code('./adminshell/screens/Ads1119.jsx')
  for (const w of ['Compare to template', 'Account spending limit', 'Conversions API', 'RULE_FIELDS']) assert.ok(!a.includes(w), w) // P1134: the Connection card (CONNECTION_FIELDS) is back
  for (const w of ['decideSwap', 'Spent / collected', 'Last error', 'SWAP_MODES']) assert.ok(a.includes(w), w)
})

test('Add a client: admin only, an agent with Servicing, the agent form fields, audit-logged', () => {
  const m = read('../supabase/migrations/305_p1129_admin_add_client.sql')
  assert.match(m, /if not public\.is_admin\(\) then raise exception 'admins only'/)
  assert.match(m, /has_servicing is false/)
  assert.match(m, /insert into admin_audit_log/)
  assert.match(m, /revoke all on function public\.admin_add_client\(uuid, jsonb, boolean\) from public, anon/)
  const d = code('./adminshell/AddClient1129.jsx')
  assert.ok(!/policy_number|face_amount|product/.test(d))
})

test('sample leads: no city (the form never asks), age and mortgage bands, premium only when sold with Servicing', () => {
  const d = read('./adminshell/data.js')
  assert.match(d, /state, city: '',/)
  assert.match(d, /premium: stage === 'sold' && agent\.servicing \?/)
  assert.match(read('./lib/admReal.js'), /age_band: l\.qualifier_answers\?\.age_band/)
})
