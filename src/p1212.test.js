// P1212 — Leads › Outreach: Dialer + Message campaigns in one tab with an All · Calls · Texts filter.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { LEADS_TABS, pickLeadsTab, showsOutreach, showsDialer, forgetLeadsTab, liveCampaigns, badge } from './template/leadsTabs1147.js'
import { OUTREACH_FILTERS, pickOutreachFilter, readFilter, keepFilter, inFilter, todayRow, usageRow, needsNow, repliesWaiting, SWITCH, switchLabel } from './template/outreachLogic1212.js'
import { paths } from './template/paths.js'
import { appLink } from './lib/notifications.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const P = q => new URLSearchParams(q)

test('tabs: All leads · Outreach · Hot leads; the filter is All · Calls · Texts', () => {
  assert.deepEqual(LEADS_TABS.map(([k]) => k), ['all', 'outreach', 'hot'])
  assert.equal(LEADS_TABS[1][1], 'Outreach')
  assert.deepEqual(OUTREACH_FILTERS.map(([, l]) => l), ['All', 'Calls', 'Texts'])
})

test('old tab links open Outreach on the right filter', () => {
  assert.equal(pickLeadsTab(P('tab=dialer'), null), 'outreach')
  assert.equal(pickLeadsTab(P('tab=campaigns'), null), 'outreach')
  assert.equal(pickOutreachFilter(P('tab=dialer'), 'texts'), 'calls')
  assert.equal(pickOutreachFilter(P('tab=campaigns'), 'calls'), 'texts')
  assert.equal(pickOutreachFilter(P('react=1'), null), 'texts') // Billing → Start a campaign
  assert.equal(pickLeadsTab(P('react=1'), null), 'outreach')
  // bell rows, emails, pushes written with the old addresses
  assert.equal(appLink('/agent/leads?tab=dialer', 'agent'), '/agent/leads?tab=outreach&show=calls')
  assert.equal(appLink('/agent/leads?tab=campaigns', 'agent'), '/agent/leads?tab=outreach&show=texts')
  assert.equal(appLink('/leads?x=1&tab=campaigns', 'agent'), '/leads?tab=outreach&show=texts')
  assert.equal(appLink('/agent/dialer', 'agent'), '/agent/leads?tab=outreach&show=calls')
  assert.equal(appLink('/agent/leads?tab=hot', 'agent'), '/agent/leads?tab=hot')
  assert.equal(paths.dialer(), '/agent/leads?tab=outreach&show=calls')
  assert.equal(paths.outreach('texts'), '/agent/leads?tab=outreach&show=texts')
})

test('filter: URL first, then the agent’s last pick (per agent), else All', () => {
  assert.equal(pickOutreachFilter(P('show=texts'), 'calls'), 'texts')
  assert.equal(pickOutreachFilter(P('show=nope'), 'calls'), 'calls')
  assert.equal(pickOutreachFilter(P(''), null), 'all')
  keepFilter('agent-a', 'calls')
  keepFilter('agent-b', 'texts')
  assert.equal(readFilter('agent-a'), 'calls')
  assert.equal(readFilter('agent-b'), 'texts')
  assert.equal(readFilter('agent-c'), null)
  keepFilter('agent-a', 'bogus')
  assert.equal(readFilter('agent-a'), 'calls')
})

test('the rail lights on Calls only; the frame banner is off on every Outreach filter', () => {
  forgetLeadsTab()
  assert.ok(showsOutreach('/agent/leads', '?tab=outreach&show=texts', 'u'))
  assert.ok(showsOutreach('/agent/leads', '?tab=outreach&show=all', 'u'))
  assert.ok(!showsDialer('/agent/leads', '?tab=outreach&show=all', 'u'))
  assert.ok(showsDialer('/agent/leads', '?tab=outreach&show=calls', 'u'))
  assert.ok(!showsOutreach('/agent/leads', '?tab=hot', 'u'))
  assert.match(read('./template/TemplateFrame.jsx'), /\{!onOutreach && <DialerUsageBanner \/>\}/)
  assert.match(read('./template/m/MobileFrame.jsx'), /!onOutreach && <DialerUsageBanner phone \/>/)
})

test('the filter narrows the campaigns: Calls = Calls or Both, Texts = Texts or Both', () => {
  const lists = [{ mode: 'dialer' }, { mode: 'texts' }, { mode: 'both' }, {}]
  assert.equal(lists.filter(l => inFilter(l, 'all')).length, 4)
  assert.equal(lists.filter(l => inFilter(l, 'calls')).length, 2)
  assert.equal(lists.filter(l => inFilter(l, 'texts')).length, 3) // no mode = texts
  assert.deepEqual(SWITCH.map(([, l]) => l), ['Calls', 'Texts', 'Both'])
  assert.equal(switchLabel('dialer'), 'Calls'); assert.equal(switchLabel(null), 'Texts')
})

test('counts match the old tabs: Outreach carries Message campaigns’ count', () => {
  const lists = [{ status: 'working' }, { status: 'draft' }, { status: 'merged' }, { status: 'cancelled' }]
  assert.equal(badge(liveCampaigns(lists).length), 2)
  for (const f of ['./template/screens/Leads.jsx', './template/m/ALeads.jsx']) {
    assert.match(read(f), /outreach: badge\(liveCampaigns\(lists\)\.length\)/, f)
  }
})

test('All: one Today row for calls and texts; text tiles wait for migration 353', () => {
  const before = todayRow({ today: { dials: 12, connects: 3, talk_secs: 1500, sold: 1 } })
  assert.deepEqual(before.map(x => x.k), ['dials', 'connects', 'talk', 'sold'])
  const after = todayRow({ today: { dials: 1200, connects: 3, talk_secs: 1500, sold: 1, texts_sent: 40, replies: 5 } })
  assert.deepEqual(after.map(x => x.k), ['dials', 'connects', 'talk', 'texts', 'replies', 'sold'])
  assert.equal(after[0].v, '1,200'); assert.equal(after[3].v, '40')
  const u = usageRow({ usage: { minutes: 1230, included: 1500 }, texts: { sent: 1600, included: 2000 }, texting_live: true })
  assert.equal(u[0].line, '20 of 25 hours used'); assert.equal(u[0].level, 'warn')
  assert.equal(u[1].line, '1,600 of 2,000 texts sent'); assert.equal(u[1].level, 'warn')
  assert.equal(usageRow({ texting_live: false })[1].level, 'soon')
})

test('needs now: ready to call + text replies waiting (not Dialer-made hot leads)', () => {
  const hot = [{ status: 'hot' }, { status: 'hot', outcome: 'sold' }, { status: 'hot', via: 'dialer' }, {}]
  assert.equal(repliesWaiting(hot), 2)
  assert.deepEqual(needsNow({ ready: 7 }, hot), { ready: 7, replies: 2 })
  assert.deepEqual(needsNow(null, []), { ready: 0, replies: 0 })
})

test('wiring: one Dialer read, the Dialer stays mounted, sticky phone filter, big Start dialing', () => {
  const o = read('./template/Outreach1212.jsx')
  assert.equal(o.split('useDialer(').length, 2) // one poll for every filter
  assert.match(o, /<div className="or-calls" hidden=\{show !== 'calls'\}><DialerBody phone=\{phone\} dial=\{dial\} embedded \/><\/div>/)
  assert.match(o, /<ReactivationCards hot=\{false\} dialerLink=\{false\} only=\{l => inFilter\(l, show\)\}/)
  const d = read('./template/Dialer.jsx')
  assert.match(d, /\{!embedded && <DialerUsageBanner/)
  assert.match(d, /SWITCH\.map/)
  const css = read('./template/outreach1212.css')
  assert.match(css, /\.or-page\.is-phone \.or-bar \{ position: sticky; top: 0;/)
  assert.match(css, /\.or-page\.is-phone \.dl-go \{ width: 100%; min-height: 56px;/)
  assert.doesNotMatch(css, /#[0-9a-f]{3,8}\b/i) // tokens only
})

test('no agent-facing "Message campaigns" tab text is left', () => {
  for (const f of ['./template/screens/Leads.jsx', './template/m/ALeads.jsx', './template/Outreach1212.jsx', './template/leadsTabs1147.js']) {
    const code = read(f).split('\n').filter(l => !/^\s*(\/\/|\*|\/\*|\{\/\*)/.test(l)).join('\n')
    assert.doesNotMatch(code, /'Message campaigns'|"Message campaigns"|>Message campaigns</, f)
  }
})

test('migration 353: today’s texts sent + replies, read-only, locked down', () => {
  const sql = read('../supabase/migrations/353_p1212_outreach_today.sql')
  assert.match(sql, /'texts_sent', \(select count\(\*\) from sms_outbox o where o\.agent_id = p_agent and o\.status = 'sent' and o\.sent_at >= p_since\)/)
  assert.match(sql, /'replies', \(select count\(\*\) from reactivation_replies r where r\.agent_id = p_agent and r\.created_at >= p_since\)/)
  assert.match(sql, /revoke all on function public\.dialer_stats_for\(uuid, timestamptz\) from public, anon, authenticated;/)
})
