// P1166 — Leads tab polish (Hot leads & live transfers, always opens on All leads, no status chips), Overview by product,
// the account menu in one order for every role, the role label and Invite an agent in the + menu.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { LEADS_TABS, pickLeadsTab, readLeadsTab, keepLeadsTab, leaveLeads, isLeadsPath } from './template/leadsTabs1147.js'
import { overviewMode, dialerOn, weekStats, connectRate, hoursOf, chartRows, hasActivity, sampleWeeks, weekLabel } from './template/campaignWeek1166.js'
import { roleLabel, canInvite } from './template/roleLabel1166.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const P = q => new URLSearchParams(q)

test('last Leads tab reads "Hot leads & live transfers"', () => {
  assert.deepEqual(LEADS_TABS.at(-1), ['hot', 'Hot leads & live transfers'])
})

test('Leads remembers its tab only while the agent stays in Leads', () => {
  keepLeadsTab('u1', 'hot')
  assert.equal(pickLeadsTab(P(''), readLeadsTab('u1')), 'hot')      // opened a lead and closed it: same tab
  leaveLeads('/agent/inbounds/abc')                                    // a lead's own page is still Leads
  assert.equal(readLeadsTab('u1'), 'hot')
  leaveLeads('/agent/clients')                                         // left Leads
  assert.equal(pickLeadsTab(P(''), readLeadsTab('u1')), 'all')
  keepLeadsTab('u1', 'dialer'); leaveLeads('/agent/dialer')            // the sidebar Dialer is not Leads
  assert.equal(readLeadsTab('u1'), null)
  keepLeadsTab('u1', 'campaigns'); assert.equal(readLeadsTab('u2'), null) // another agent on this device
  assert.equal(pickLeadsTab(P('tab=hot'), null), 'hot')               // a link that names a tab still wins
  for (const p of ['/leads', '/leads/x', '/agent/leads', '/agent/inbounds/x', '/template/leads']) assert.ok(isLeadsPath(p), p)
  for (const p of ['/', '/agent', '/agent/clients', '/dialer', '/agent/leadsx']) assert.ok(!isLeadsPath(p), p)
})

test('nothing about the tab is stored on the device any more', () => {
  const t = read('./template/leadsTabs1147.js')
  assert.ok(!t.includes('localStorage'))
})

test('desktop All leads: no status chip row; search and Import leads stay', () => {
  const d = read('./template/screens/Leads.jsx')
  assert.doesNotMatch(d, /label="Status"/)
  assert.doesNotMatch(d, /All statuses/)
  assert.match(d, /aria-label="Find a lead"/)
  assert.match(d, /\(tab === 'outreach' \|\| tab === 'all'\) && <button[^>]*>.*Import leads/) // P1212
})

test('Overview mode from what the agent pays for', () => {
  assert.equal(overviewMode({ fresh: true, dialer: false }), 'fresh')
  assert.equal(overviewMode({ fresh: false, dialer: true }), 'dialer')
  assert.equal(overviewMode({ fresh: true, dialer: true }), 'both')
  assert.equal(overviewMode({ fresh: false, dialer: false }), 'none')
  assert.ok(dialerOn({ subscription: { status: 'active' } }))
  assert.ok(dialerOn({ subscription: { status: 'canceling' } }))
  assert.ok(!dialerOn({ subscription: null }))
  assert.ok(!dialerOn({ subscription: { status: 'cancelled' } }))
})

test('the week in the card\'s words: connect rate, hours of 25, left', () => {
  const s = weekStats({ texts: 212, replies: 16, hot: 5, dials: 74, connects: 14, booked: 2, minutes: 999 }, { minutes: 645, included: 1500 })
  assert.deepEqual([s.texts, s.replies, s.hot, s.dials, s.booked], [212, 16, 5, 74, 2])
  assert.equal(s.rate, 19)
  assert.equal(s.hours, '11')   // 645 min = 10.75 h (whole hours from 10 up)
  assert.equal(s.included, '25')
  assert.equal(s.left, '14')    // 855 min left
  assert.equal(connectRate(0, 0), null)
  assert.equal(hoursOf(90), '1.5')
  assert.equal(hoursOf(1500), '25')
  const empty = weekStats({}, null)
  assert.equal(empty.rate, null)
  assert.equal(empty.left, '25')
})

test('chart rows by week, and a quiet card until there is activity', () => {
  const w = sampleWeeks(new Date(2026, 11, 13))
  assert.equal(w.length, 8)
  assert.equal(w.at(-1).week, '2026-12-07')   // Sunday Dec 13 → the running week starts Monday Dec 7
  assert.equal(weekLabel('2026-12-07'), 'Dec 7')
  assert.deepEqual(Object.keys(chartRows(w)[0]), ['name', 'full', 'texts', 'dials', 'hot', 'booked'])
  assert.ok(hasActivity(w))
  assert.ok(!hasActivity([{ week: '2026-12-07', texts: 0, dials: 0 }]))
})

test('Overview: Get started instead of an empty chart; no lead spend chip without Fresh leads', () => {
  const o = read('./template/screens/Overview.jsx')
  assert.match(o, /cmp\.mode === 'none'\s*\n\s*\? dealsLead \? .*: <StartCard/) // P1282: Submit a deal takes its place once they have a lead or a deal
  assert.match(o, /<ModeSwitch value=\{view\}/)
  const c = read('./template/Campaign1166.jsx')
  assert.match(c, /Upload your first list/)
  assert.match(c, /Start the \{PLAN_NAME\}/)
  const f = read('./template/TemplateFrame.jsx')
  const block = f.slice(f.indexOf('const overview = {'), f.indexOf('}[cmp.mode]'))
  for (const k of ['dialer:', 'both:', 'none:']) {
    const line = block.slice(block.indexOf(k)).split('\n')[0]
    assert.ok(!line.includes('lead spend'), `${k} has no lead spend`)
  }
  const h = read('./template/m/AHome.jsx')
  assert.match(h, /<StartCard phone/)
})

test('role label and who can invite', () => {
  assert.equal(roleLabel({ show: false, kind: 'house' }), 'Agent')
  assert.equal(roleLabel({ show: true, kind: 'house' }), 'Team Leader')
  assert.equal(roleLabel({ show: true, kind: 'agency' }), 'Agency owner')
  assert.equal(roleLabel(null), 'Agent')
  assert.ok(canInvite({ show: true, kind: 'house' }))
  assert.ok(!canInvite({ show: false, kind: 'house' }))
})

// The order of the rows by their data-row / title, in source order.
const order = (src, names) => names.map(n => [n, src.indexOf(n)]).filter(([, i]) => i >= 0).sort((a, b) => a[1] - b[1]).map(([n]) => n)

test('account menu: one order in every role (Help above Settings above Sign out), no plan line', () => {
  const f = read('./template/TemplateFrame.jsx')
  const menu = f.slice(f.indexOf('function AccountMenu('), f.indexOf('// Three headline numbers'))
  assert.ok(!menu.includes('fx-mplan') && !menu.includes('planLine'))
  assert.match(menu, /const links = \[\[paths\.billing, 'Billing', CreditCard\], \[paths\.activity, 'Activity', History\]\]/)
  const jsx = menu.slice(menu.indexOf('return ('))
  const rows = ['data-row="theme"', '{links.map(go)}', 'data-row="app"', 'data-row="Help"', "'Settings'", 'data-row="signout"']
  assert.deepEqual(order(jsx, rows), rows)
  assert.match(menu, /<small data-role>\{role\}<\/small>/)
  for (const [file, rows] of [
    ['./template/ful/FulFrame.jsx', ['data-row="theme"', '{links.map(go)}', 'data-row="app"', "go(['settings'", 'data-row="signout"']],
    ['./adminshell/AdminFrame.jsx', ['data-row="theme"', '{links.map(go)}', 'data-row="app"', "go(['settings'", 'data-row="signout"']],
  ]) {
    const s = read(file)
    const m = s.slice(s.indexOf('P1166 (Brayden'))
    assert.match(m, file.includes('Ful') ? /const links = \[\['pay', 'Pay'/ : /const links = \[\['billing', 'Revenue'/)
    assert.deepEqual(order(m, rows), rows, file)
  }
  for (const file of ['./template/m/AAccount.jsx', './template/m/va/VMe.jsx', './adminshell/m/AYou.jsx']) {
    const s = read(file)
    const list = s.slice(s.indexOf('data-list="account"'))
    const help = list.indexOf('title="Help'), set = list.indexOf('title="Settings"'), out = list.indexOf('<SignOutButton />')
    assert.ok(list.indexOf('data-row="theme"') < help && help < set && set < out, file)
  }
})

test('+ menu: Invite an agent for Team Leaders and agency owners only', () => {
  const f = read('./template/TemplateFrame.jsx')
  assert.match(f, /\.\.\.\(canInvite\(teamTab\) \? \['invite'\] : \[\]\)/)
  assert.match(f, /'Invite an agent', 'Email or text an invite to join your team'/)
  assert.match(f, /\{canInvite\(teamTab\) && <InviteAgentDrawer open=\{panel === 'invite'\}/)
  const d = read('./template/InviteAgent1166.jsx')
  assert.match(d, /<Invite api=\{api\} agency=\{agency\}/)
  assert.ok(!/copy/i.test(d.replace(/no copy-a-link/i, '')))
})
