import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import {
  agencyApi, priceColumns, lineText, startErrors, statusLine, coverOf, paidByWords, paysFor, billTotal, AGENCY_PRICES,
  PUBLIC_PRICES, HOUSE_PRICES, PRODUCTS, STATUS, isOn, ROSTER_LINE, START_REFUSAL,
} from './lib/agency1131.js'
import { sampleBill, sampleAgency, SAMPLE_SPONSORS } from './template/agencySample.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const sql308 = read('../supabase/migrations/308_p1131_agencies.sql')
const sql309 = read('../supabase/migrations/309_p1131_team_pays.sql')

test('agency prices: the portal mirror matches the 308 seed, with 314 (P1138) on top (Brayden, Dec 6-9)', () => {
  const sql314 = read('../supabase/migrations/314_p1138_agency_servicing.sql')
  const sql320 = read('../supabase/migrations/320_p1157_weekly_one_bill.sql')   // P1157: Dialer + Text campaign $129 a week
  for (const [k, v] of Object.entries(AGENCY_PRICES)) {
    const m = sql308.match(new RegExp(`\\b${k}\\s+int not null default (\\d+)`))
    assert.ok(m, `${k} in agency_settings`)
    const later = sql320.match(new RegExp(`agency_settings alter column ${k} set default (\\d+)`)) || sql314.match(new RegExp(`alter column ${k} set default (\\d+)`))
    assert.equal(Number((later || m)[1]), v, k)
  }
  assert.equal(AGENCY_PRICES.plan_cents, 29900)
  assert.equal(AGENCY_PRICES.delivered_cents, 1200)
  assert.equal(AGENCY_PRICES.leads_monthly_cents, 59900)
  assert.equal(AGENCY_PRICES.setup_fee_cents, 14900)
  assert.equal(AGENCY_PRICES.servicing_cents, 42900)
  assert.equal(AGENCY_PRICES.dialer_cents, 12900)
})

test('the three price columns: Public / Agency / Our team', () => {
  const rows = Object.fromEntries(priceColumns().map(r => [r.key, r]))
  assert.equal(rows.own, undefined, 'P1157: no per-appointment price')
  assert.deepEqual([rows.fresh.pub, rows.fresh.agency, rows.fresh.house], ['$699', '$599', '$499'])
  assert.deepEqual([rows.setup.pub, rows.setup.agency, rows.setup.house], ['$299', '$149', 'Waived'])
  assert.deepEqual([rows.spend.pub, rows.spend.agency, rows.spend.house], ['+10%', '+10%', '+10%'])
  assert.equal(rows.serv.agency, '$429 (+$249/100)')
  assert.equal(rows.serv.house, '$399 flat')
  assert.deepEqual([rows.dialer.pub, rows.dialer.agency, rows.dialer.house], ['$149', '$129', '$109'])
  assert.deepEqual([rows.team.pub, rows.team.agency, rows.team.house], ['—', '$299', 'None'])
  assert.equal(PUBLIC_PRICES.dialer_cents, 14900)
  assert.equal(HOUSE_PRICES.dialer_cents, 10900)
})

test('bill lines read the way Brayden wrote them', () => {
  assert.equal(lineText({ product: 'dialer', scope: 'team', monthly: true, weekly: true, count: 8, unit_cents: 12900, monthly_cents: 103200 }), 'Team Dialer + Text campaign: 8 agents × $129 = $1,032/wk')
  assert.equal(lineText({ product: 'dialer', scope: 'team', monthly: true, weekly: true, count: 1, unit_cents: 12900, monthly_cents: 12900 }), 'Team Dialer + Text campaign: 1 agent × $129 = $129/wk')
  assert.equal(lineText({ product: 'servicing', scope: 'team', monthly: true, count: 2, unit_cents: 44900, monthly_cents: 119700 }), 'Servicing: 2 agents = $1,197/mo')
  assert.equal(ROSTER_LINE, 'You’re billed for everyone on your team. Remove agents who leave.')
  assert.deepEqual(billTotal({ plan_cents: 29900, monthly_cents: 71200 }), { plan: 29900, items: 71200, total: 101100 })
})

test('sample bill: team dialer for everyone but the owner, monthly items only for agents who have them', () => {
  const b = sampleBill(SAMPLE_SPONSORS)
  const dialer = b.lines.find(l => l.product === 'dialer')
  assert.equal(dialer.count, 8)
  assert.equal(dialer.monthly_cents, 8 * 12900)
  assert.equal(b.monthly_cents, b.lines.filter(l => !l.weekly).reduce((t, l) => t + l.monthly_cents, 0), 'P1157: the weekly plan is not on the monthly total')
  const withLeads = sampleBill([{ id: 'x', product: 'leads_monthly', agent_id: null, status: 'active' }])
  assert.equal(withLeads.lines[0].count, 5)   // Ana, Ben, Dev, Fay, Hana have Fresh leads
  assert.equal(sampleAgency('none').team, null)
  assert.equal(sampleAgency('past_due').failed, 1)
})

test('Start a team form: name, NPN, size', () => {
  assert.deepEqual(startErrors({ name: 'Summit Life', npn: '1234567', size: '6-15', agree: true }), {})
  const e = startErrors({ name: 'S', npn: 'abc', size: '' })
  assert.ok(e.name && e.npn && e.size && e.agree)
  assert.ok(startErrors({ name: 'x'.repeat(61), npn: '1', size: '1-5' }).name)
  for (const hint of ['no_card', 'on_team', 'leader', 'on', 'removed', 'paused']) {
    assert.ok(sql308.includes(`hint = '${hint}'`), `server hint ${hint}`)
    assert.ok(START_REFUSAL[hint], `words for ${hint}`)
  }
})

test('status words and what counts as on', () => {
  for (const s of ['pending', 'active', 'past_due', 'canceling', 'paused', 'ended', 'removed']) {
    assert.ok(STATUS[s], s)
    assert.ok(sql308.includes(`'${s}'`), `${s} in the status check`)
  }
  assert.deepEqual(['active', 'past_due', 'canceling'].map(isOn), [true, true, true])
  assert.deepEqual(['pending', 'paused', 'ended', 'removed'].map(isOn), [false, false, false, false])
  assert.match(statusLine({ status: 'past_due', grace_until: '2026-12-10' }), /declined/)
  assert.match(statusLine({ status: 'canceling', period_end: '2026-12-20' }), /public prices/)
})

test('who is covered, and the agent’s "Paid by" words', () => {
  const bill = { lines: [{ product: 'dialer', scope: 'team', status: 'active' }, { product: 'servicing', scope: 'agent', agent_id: 'b', status: 'ending' }] }
  assert.equal(coverOf(bill, 'dialer', 'a'), 'team')
  assert.equal(coverOf(bill, 'servicing', 'b'), 'agent')
  assert.equal(coverOf(bill, 'servicing', 'c'), null)
  const pays = { team: 'Summit', items: [{ product: 'dialer' }, { product: 'leads_setup' }] }
  assert.equal(paidByWords(pays), 'Summit pays for: Dialer + Text campaign, Fresh leads setup.')
  assert.equal(paysFor(pays, 'dialer'), true)
  assert.equal(paysFor(pays, 'servicing'), false)
  assert.equal(paidByWords({ team: null, items: [] }), '')
})

test('every product an owner can pay for is one the server knows', () => {
  for (const p of PRODUCTS) assert.ok(sql309.includes(`'${p.key}'`), p.key)
  assert.equal(PRODUCTS.length, 5)   // P1157: uploaded-lead appointments are no longer charged
})

test('the API calls the 308/309 functions with their argument names', async () => {
  const calls = []
  const db = { rpc: async (fn, args) => { calls.push([fn, args]); return { data: { ok: true }, error: null } } }
  const api = agencyApi(db)
  await api.start({ name: 'S', npn: '1', size: '1-5', agree: true })
  await api.pay('dialer', null, true)
  await api.pay('servicing', 'a1', false)
  await api.remove('a2')
  await api.adminSet('t1', 'pause')
  assert.deepEqual(calls, [
    ['agency_start', { p_name: 'S', p_npn: '1', p_size: '1-5', p_agree: true, p_agree_version: 'p1132-v1' }],
    ['agency_sponsor_set', { p_product: 'dialer', p_agent: null, p_on: true }],
    ['agency_sponsor_set', { p_product: 'servicing', p_agent: 'a1', p_on: false }],
    ['team_remove_member', { p_agent: 'a2' }],
    ['admin_agency_set', { p_team: 't1', p_action: 'pause' }],
  ])
  for (const [fn] of calls) assert.ok(sql308.includes(`function public.${fn}(`) || sql309.includes(`function public.${fn}(`), fn)
  const bad = agencyApi({ rpc: async () => ({ data: null, error: { message: 'Add a card in Billing first', hint: 'no_card' } }) })
  await assert.rejects(bad.start({}), e => e.code === 'no_card')
})

test('wiring: Billing, Settings, Team page, both shells and admin show the agency pieces', () => {
  const billing = read('./template/screens/Billing.jsx')
  assert.match(billing, /<TeamPaysCard \/><\/div>/)
  assert.match(billing, /const join = useTeamJoin\(\)/) // P1180: no team = the grayed Team banner, Start your own team (StartDrawer)
  assert.match(read('./template/teamJoin1180.jsx'), /<StartDrawer open=\{open\}/)
  assert.match(billing, /Paid by \{team\}/) // P1148: team = pays.team
  assert.match(read('./template/screens/Settings.jsx'), /<StartTeamCard \/>/)
  const team = read('./template/Team1159.jsx') // P1159: one Team page, team billing is its "What the team pays for"
  assert.match(team, /data-tab="pays"/) // P1165: a tab
  assert.match(team, /<TeamBilling \/>/)
  assert.doesNotMatch(team, /JoinAgency/) // P1155: agencies are joined by invite only
  assert.match(read('./template/TemplateFrame.jsx'), /<AgencyDueBanner \/>/)
  assert.match(read('./template/m/MobileFrame.jsx'), /<AgencyDueBanner phone \/>/)
  assert.match(read('./adminshell/split1145.js'), /\['agencies', 'Agencies'\]/) // P1145: Our team · Agencies · Solo agents
  // No copyable invite link anywhere in the agency screens (invites by email or text only).
  assert.doesNotMatch(read('./template/Agency1131.jsx'), /navigator\.clipboard|copy link/i)
})

test('server: no text messages for agency billing, the owner’s card pays, anon locked out', () => {
  assert.doesNotMatch(sql308 + sql309, /sms_send|send_sms|send_text|twilio_send/i)
  assert.match(sql309, /coalesce\(c\.payer_id, c\.agent_id\)/)
  for (const fn of ['agency_start', 'agency_cancel', 'agency_keep', 'agency_retry', 'team_leave', 'team_remove_member', 'agency_find',
    'admin_agencies', 'admin_agency_set', 'admin_agency_settings_save']) {
    assert.match(sql308, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon;`), fn)
  }
  for (const fn of ['agency_sponsor_set', 'my_agency', 'my_team_pays']) {
    assert.match(sql309, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon;`), fn)
  }
  for (const fn of ['agency_tick', 'agency_charge_result', 'agency_end', 'agency_sponsor_result', 'dialer_start_for', 'agency_covers']) {
    assert.match(sql308 + sql309, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon, authenticated;`), fn)
  }
})
