// P1011 — Servicing "Coming soon" until admin opens it (no VAs yet): every place it can be started shows Coming soon
// and can't buy it, Team Leaders can't pay for it, and the server refuses it (migration 333: app_settings.servicing_open
// + the charge and sponsorship guards). Same pattern as P1161 (Fresh leads).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { servicingOpenOf, servicingAddRow, sponsorable, sampleServicing, SERVICING_SOON_LINE, SERVICING_SOON_TITLE, loadServicingOpen, setServicingOpen } from './lib/servicing1011.js'
import { agentIndex } from './template/findIndex.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')

test('Servicing switch: anything but a true answer reads closed', async () => {
  assert.equal(servicingOpenOf(true, null), true)
  assert.equal(servicingOpenOf(false, null), false)
  assert.equal(servicingOpenOf(null, { message: 'missing' }), false)
  assert.equal(servicingOpenOf(true, { message: 'x' }), false)
  assert.equal(servicingOpenOf('true', null), false)
  assert.equal(sampleServicing.get(), false)
  assert.equal(await loadServicingOpen({ rpc: () => { throw new Error('down') } }, { fresh: true }), false)
  assert.equal(await loadServicingOpen({ rpc: async () => ({ data: true, error: null }) }, { fresh: true }), true)
  await assert.rejects(setServicingOpen({ rpc: async () => ({ data: null, error: { message: 'Admins only' } }) }, true), /Admins only/)
  assert.equal(SERVICING_SOON_TITLE, 'Servicing · Coming soon')
  assert.doesNotMatch(SERVICING_SOON_LINE, /\bVA|Meta|ads?\b|vendor/i)
})

test('sample switch flips and tells its listeners', () => {
  let n = 0
  const off = sampleServicing.subscribe(() => { n += 1 })
  sampleServicing.set(true)
  assert.equal(sampleServicing.get(), true)
  sampleServicing.set(false)
  off()
  assert.equal(n, 2)
  assert.equal(sampleServicing.get(), false)
})

test('Billing add rows: closed = Coming soon line, nothing to tap', () => {
  const desk = { k: 'servicing', line: '$499 a month', act: 'button' }
  assert.equal(servicingAddRow(true, desk), desk)
  assert.deepEqual(servicingAddRow(false, desk), { k: 'servicing', line: SERVICING_SOON_LINE, soon: true })
  const phone = { k: 'servicing', sub: '$499 a month', q: 'add=servicing' }
  assert.deepEqual(servicingAddRow(false, phone), { k: 'servicing', sub: SERVICING_SOON_LINE, soon: true })
})

test('Team Leaders: no paying for Servicing while closed', () => {
  const P = [{ key: 'dialer' }, { key: 'servicing' }, { key: 'leads_monthly' }]
  assert.deepEqual(sponsorable(P, false).map(p => p.key), ['dialer', 'leads_monthly'])
  assert.equal(sponsorable(P, true), P)
})

test('search: Add servicing shows Coming soon while closed', () => {
  const soon = agentIndex({ serve: false, servicingSoon: true }).find(e => e.id === 'a-servicing')
  assert.equal(soon.soon, true)
  const open = agentIndex({ serve: false, servicingSoon: false }).find(e => e.id === 'a-servicing')
  assert.equal(open.soon, false)
  assert.match(read('./template/useAgentFind.js'), /const servicingSoon = !useServicingOpen\(\)/)
})

test('every Servicing start path is gated: drawer + ?add=servicing, Billing (desk + phone), cards, sign-up, team pay, admin switch', () => {
  const p = read('./template/Products955.jsx')
  assert.match(p, /if \(!svcOpen\) \{\s*\n\s*return \(\s*\n\s*<Drawer open=\{open\} onClose=\{onClose\} title="Servicing" sub=\{SERVICING_SOON\}/)
  assert.match(p, /useQuote\(open && svcOpen, \{ product: 'servicing' \}\)/)
  assert.match(p, /\{!noServicing && svcOpen && sv\.kind === 'off'/)
  assert.match(p, /if \(!svcOpen \|\| serve \|\| !leads\.some/)
  assert.match(p, /<FirstRun icon=\{ShieldCheck\} title=\{SERVICING_SOON_TITLE\} sub=\{SERVICING_SOON_LINE\}>/)
  const d = read('./template/screens/Billing.jsx')
  // P1180: the grayed Servicing banner: Start only once admin opens it, else Coming soon
  assert.match(d, /line=\{svcOpen \? [^\n]*: SERVICING_SOON_LINE\}\s*\n\s*actions=\{svcOpen \? <button[^\n]*data-add="servicing"[^\n]*: <span data-soon="servicing"><Chip tone="mute">\{SERVICING_SOON\}/)
  assert.match(d, /svcOnly = [^\n]*&& \(svcOpen \|\| hasProduct\('servicing'\)\)/)
  assert.match(read('./template/m/ABilling.jsx'), /chip=\{!svcOpen && <span className="ma-tag" data-soon="servicing">\{SERVICING_SOON\}[\s\S]{0,40}actions=\{svcOpen && !native && <button[^\n]*data-add="servicing"/) // P1180
  const c = read('./components/agent/AddServicingCard.jsx')
  assert.match(c, /const svcOpen = REAL_SERVICING\.useOpen\(\)/)
  assert.match(c, /if \(!svcOpen\) \{/)
  const s = read('./components/agent/SignupCheckout.jsx')
  assert.match(s, /const svcOpen = REAL_SERVICING\.useOpen\(\)/)
  assert.match(s, /if \(k === 'servicing' && !svcOpen\) return/)
  assert.match(s, /\(k !== 'servicing' \|\| svcOpen\)/)
  const a = read('./template/Agency1131.jsx')
  assert.match(a, /const soon = p\.key === 'servicing' && !svcOpen && !l/)
  assert.match(a, /sponsorable\(PRODUCTS, svcOpen\)/)
  assert.match(read('./template/useAgency.js'), /product === 'servicing' && !sampleServicing\.get\(\)/)
  assert.match(read('./template/data/index.js'), /product === 'servicing' && !sampleServicing\.get\(\)/)
  assert.match(read('./adminshell/screens/Ads1119.jsx'), /<FreshSwitch src=\{data.src\} \/><ServicingSwitch src=\{data.src\} \/>/)
  assert.match(read('./template/data/index.js'), /servicing: SAMPLE_SERVICING/)
  assert.match(read('./hooks/agentRealData.js'), /servicing: REAL_SERVICING/)
})

test('migration 333: column off by default, public read, admin-only set, charge + team-pay guards, safe to rerun', () => {
  const sql = read('../supabase/migrations/333_p1011_servicing_open.sql')
  assert.match(sql, /add column if not exists servicing_open boolean not null default false/)
  assert.match(sql, /grant execute on function public\.servicing_open\(\) to anon, authenticated, service_role/)
  assert.match(sql, /if not is_admin\(\) then raise exception 'Admins only'/)
  assert.match(sql, /revoke all on function public\.admin_servicing_open\(boolean\) from public, anon/)
  assert.match(sql, /drop trigger if exists servicing_charge_guard on public\.lead_spend_charges/)
  assert.match(sql, /create trigger servicing_charge_guard before insert or update of products on public\.lead_spend_charges/)
  assert.match(sql, /drop trigger if exists servicing_sponsor_guard on public\.agency_sponsorships/)
  assert.match(sql, /create trigger servicing_sponsor_guard before insert on public\.agency_sponsorships/)
  assert.equal((sql.match(/set search_path = public/g) || []).length, 4)
})

// Brayden (Dec 14): Mark Sold works for every agent without Servicing. A lead from the agent's own list (texted back or
// reached on the Dialer, inbound_stage 'contacting') offers Sold on the Leads board; with no Servicing, Sold asks for
// the AP (LeadOutcome, P1169) rather than opening Submit. The server side is migration 333's lead_result_block.
test('Own-list lead reached on the Dialer: Sold offered, no Servicing needed', async () => {
  const { toLead } = await import('./lib/agentReal.js')
  const { resultsFor } = await import('./template/agentView.js')
  const row = { lead_id: 'l1', contact_name: 'Pat Doe', phone: '+15125550101', inbound_stage: 'contacting', qualifier_answers: { reactivation: true, reactivation_channel: 'dialer' }, created_at: '2026-12-14T15:00:00Z' }
  const lead = toLead(row, [])
  assert.equal(lead.hot, true)
  assert.ok(resultsFor(lead).includes('sold'))
  const team = toLead({ ...row, qualifier_answers: {} }, [])
  assert.equal(team.hot, undefined, 'a lead our team works is unchanged')
  const sold = toLead({ ...row, inbound_stage: 'sold', outcome: 'sold' }, [])
  assert.equal(sold.hot, undefined, 'a sold one stays final')
  const sheet = read('./template/LeadOutcome.jsx')
  assert.match(sheet, /how === 'sold' && !serve && <div className="rs-more is-green" data-sold-sale>/)
  assert.doesNotMatch(read('../supabase/migrations/331_p1169_sale_ap.sql').split('create or replace function public.lead_mark_sold')[1].split('$$;')[0], /servic/i)
})

test('Upload with no licensed states saved: says to pick states, links to Settings › Licence', () => {
  const src = read('./template/Reactivate.jsx')
  assert.match(src, /const noStates = source === 'real' && !terms\.loading && !terms\.unavailable && !\(terms\.licensed \|\| \[\]\)\.length/)
  assert.match(src, /\{noStates && <p className="bi-err"[^\n]*NO_STATES_WORDS[^\n]*\?tab=licence/)
  assert.match(src, /fit\.empty && noStates && <p[^\n]*NO_STATES_WORDS/)
  assert.match(read('./template/screens/Settings.jsx'), /\['licence', 'Licence'/)
})
