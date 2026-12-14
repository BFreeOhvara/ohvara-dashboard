// P1161 — soft launch: Leads tabs (All leads · Dialer · Message campaigns · Hot leads) and Fresh leads "Coming soon"
// until admin opens them after the Meta test (migration 325: app_settings.fresh_leads_open + the charge guard).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { LEADS_TABS, hotCount } from './template/leadsTabs1147.js'
import { freshOpenOf, freshAddRow, FRESH_SOON_LINE, sampleFresh } from './lib/freshLeads1161.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('tabs: All leads first; no Campaigns / Live transfers tabs', () => {
  assert.equal(LEADS_TABS[0][0], 'all')
  const labels = LEADS_TABS.map(([, l]) => l)
  assert.ok(!labels.includes('Campaigns') && !labels.includes('Live transfers'))
})

test('Hot leads badge = open replies + live transfers waiting for a result', () => {
  assert.equal(hotCount([{ status: 'hot' }, { status: 'hot', outcome: 'sold' }], [{ id: 1 }, { id: 2 }]), 3)
  assert.equal(hotCount([], []), 0)
})

test('desktop and phone: Dialer tab is the Dialer page; Hot leads holds live transfers too', () => {
  const d = read('./template/screens/Leads.jsx')
  assert.match(d, /tab === 'dialer' && <div className="lc-dialer"><DialerPage \/><\/div>/)
  assert.match(d, /function HotTab\(/)
  assert.ok(d.indexOf('<HotPage') > d.indexOf('function HotTab(')) // P1181: the switch is in the Live transfers banner (Hot1181.jsx)
  assert.match(read('./template/Hot1181.jsx'), /function LiveBanner\(/)
  assert.ok(!d.includes("tab === 'live'"))
  assert.doesNotMatch(d, /<FilterPills label="Status"/) // P1166: no status chip row
  const m = read('./template/m/ALeads.jsx')
  assert.match(m, /<DialerPage phone \/>/)
  assert.ok(!m.includes("tab === 'live'"))
})

test('campaign cards show opt-outs', () => {
  assert.match(read('./template/Reactivate.jsx'), /\['Opted out', p\.stop\]/)
})

test('Fresh leads switch: anything but a true answer reads closed', () => {
  assert.equal(freshOpenOf(true, null), true)
  assert.equal(freshOpenOf(false, null), false)
  assert.equal(freshOpenOf(null, { message: 'missing' }), false)
  assert.equal(freshOpenOf(true, { message: 'x' }), false)
  assert.equal(sampleFresh.get(), false)
  const row = { k: 'leads', line: '$699 a month' }
  assert.equal(freshAddRow(true, row), row)
  assert.deepEqual(freshAddRow(false, row), { k: 'leads', line: FRESH_SOON_LINE, soon: true })
})

test('every Fresh leads buy path is gated: Billing (desk + phone), the Add drawer, the Leads card, sign-up, admin switch', () => {
  // P1180: the grayed Fresh leads banner: Start only once admin opens it, else Coming soon (desk + phone)
  assert.match(read('./template/screens/Billing.jsx'), /: FRESH_SOON_LINE\}\s*\n\s*actions=\{freshOpen \? <button[^\n]*data-add="leads"[^\n]*: <span data-soon="leads"><Chip tone="mute">\{FRESH_SOON\}/)
  assert.match(read('./template/m/ABilling.jsx'), /: FRESH_SOON_LINE\}\s*\n\s*chip=\{!freshOpen && [^\n]*data-soon="leads"[^\n]*\n\s*actions=\{freshOpen && !native && <button[^\n]*data-add="leads"/)
  const p = read('./template/Products955.jsx')
  assert.match(p, /if \(!freshOpen\) \{\s*\n\s*return \(\s*\n\s*<Drawer open=\{open\} onClose=\{onClose\} title="Fresh leads" sub=\{FRESH_SOON\}/)
  assert.match(p, /useQuote\(open && freshOpen,/)
  assert.match(p, /if \(!freshOpen\) return null\s*\n\s*if \(nudge\.show\)/)
  assert.match(p, /\{freshOpen && <StartLink product="leads">Get fresh leads<\/StartLink>\}/)
  const s = read('./components/agent/SignupCheckout.jsx')
  assert.match(s, /const freshOpen = REAL_FRESH.useOpen\(\)/)
  assert.match(s, /chosen \|\| \(freshOpen \? \['leads'\] : \['reactivation'\]\)/)
  assert.match(s, /if \(k === 'leads' && !freshOpen\) return/)
  assert.match(read('./adminshell/screens/Ads1119.jsx'), /<FreshSwitch src=\{data.src\} \/>/)
})

test('migration 325: column off by default, public read, admin-only set, charge guard', () => {
  const sql = read('../supabase/migrations/325_p1161_fresh_leads_open.sql')
  assert.match(sql, /add column if not exists fresh_leads_open boolean not null default false/)
  assert.match(sql, /grant execute on function public\.fresh_leads_open\(\) to anon, authenticated, service_role/)
  assert.match(sql, /if not is_admin\(\) then raise exception 'Admins only'/)
  assert.match(sql, /create trigger fresh_leads_guard before insert or update of products on public\.lead_spend_charges/)
})
