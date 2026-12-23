// P1147 — Leads as four tabs (Hot leads · Campaigns · Live transfers · All leads) and the scroll trap fix.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { LEADS_TABS, pickLeadsTab, badge, openHot, liveCampaigns, transfers } from './template/leadsTabs1147.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const P = q => new URLSearchParams(q)

test('tabs in order (P1212: All leads · Outreach · Hot leads)', () => {
  assert.deepEqual(LEADS_TABS.map(([, l]) => l), ['All leads', 'Outreach', 'Hot leads & live transfers']) // P1166, P1212
})

test('which tab shows: URL, then ?react=1, then the last pick, else All leads (P1161: old Live transfers = Hot leads)', () => {
  assert.equal(pickLeadsTab(P('tab=live'), 'all'), 'hot')
  assert.equal(pickLeadsTab(P('tab=nope'), 'campaigns'), 'outreach') // P1212: old keys open Outreach
  assert.equal(pickLeadsTab(P('react=1'), 'all'), 'outreach')
  assert.equal(pickLeadsTab(P(''), 'live'), 'hot')
  assert.equal(pickLeadsTab(P(''), null), 'all')
  assert.equal(pickLeadsTab(P('tab=dialer'), null), 'outreach')
})

test('badges count what each tab holds; 0 shows nothing', () => {
  assert.equal(badge(0), null)
  assert.equal(badge(3), 3)
  assert.equal(openHot([{ status: 'hot' }, { status: 'hot', outcome: 'sold' }, { status: 'done' }, {}]).length, 2)
  assert.equal(liveCampaigns([{ status: 'working' }, { status: 'merged' }, { status: 'cancelled' }, { status: 'draft' }]).length, 2)
  assert.equal(transfers([{ kind: 'live_call' }, { kind: 'appointment' }]).length, 1)
})

test('desktop and phone Leads both use the tabs; search and filters only on All leads', () => {
  const d = read('./template/screens/Leads.jsx')
  assert.match(d, /<PillTabs label="Leads" className="fx-ptabs lc-tabs"/)
  assert.match(d, /tab === 'all' && <AllLeads/)
  assert.equal(d.split('aria-label="Find a lead"').length, 2)
  assert.ok(d.indexOf('aria-label="Find a lead"') > d.indexOf('function AllLeads('))
  // The phone build is ALeads (MobileFrame), not the old MLeads.
  const m = read('./template/m/ALeads.jsx')
  assert.match(m, /<FitTabs[^>]*label="Leads"/) // P1230: the shared phone tab bar
  assert.ok(m.indexOf(' label="Lead status"') > m.indexOf("tab === 'all' &&"))
  assert.ok(m.indexOf('aria-label="Find a lead"') > m.indexOf("tab === 'all' &&"))
})

test('scroll trap: sideways rows never scroll up and down, and columns hand the wheel back to the page', () => {
  const css = read('./template/flow.css')
  assert.match(css, /\.fx-fpills, \.fx-ptabs, [^{]*\.fx-board[^{]*\{ overflow-y: hidden; \}/)
  assert.match(css, /\.fx-lane-b \{ overscroll-behavior-y: auto; \}/)
})
