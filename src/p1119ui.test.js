// P1119 — the fresh leads engine, portal side: Admin › Ads and Admin › Creatives are registered (address, label,
// title, route, rail), the admin helpers (connection IDs, rules, limits, links, prompts) and the API bodies, and the
// agent's "Your fresh leads" card never says what runs behind it.
// Run: node --test src/p1119ui.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { ADM, ADM_LABELS, admTitleOf, admPageOf, admRoutes } from './adminshell/paths.js'
import * as M from './lib/metaAds.js'
import { batchPrompts, DEFAULTS } from '../supabase/functions/meta-ads/rules.js'
import { resultRows, resultsApi, RESULT_SPANS } from './lib/leadResults.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('Ads and Creatives: address, label, title and route', () => {
  assert.equal(ADM.ads, '/admin/ads')
  assert.equal(ADM.creatives, '/admin/creatives')
  assert.equal(ADM_LABELS.ads, 'Ads')
  assert.equal(ADM_LABELS.creatives, 'Creatives')
  assert.deepEqual(admTitleOf('ads'), ['On Meta', 'Ads']) // P1129
  assert.deepEqual(admTitleOf('creatives'), ['What the ads show', 'Creatives'])
  assert.equal(admPageOf('/admin/ads'), 'ads')
  assert.equal(admPageOf('/preview/admin/creatives'), 'creatives')
  const keys = admRoutes(false).map(([k]) => k)
  assert.ok(keys.includes('ads') && keys.includes('creatives'))
  const routes = read('./adminshell/routes.jsx')
  // P1129: Creatives is a tab of Ads; its old address lands there.
  assert.match(routes, /ads: AdsPage, creatives: toTab\('ads', 'creatives'\)/)
  const ads = read('./adminshell/screens/Ads1119.jsx')
  assert.match(ads, /const TABS = \[\['campaigns', 'Campaigns'\], \['creatives', 'Creatives'\]\]/)
  assert.match(ads, /<CreativesAdmin data=\{data\}/)
})

test('the rail links to both pages', () => {
  const frame = read('./adminshell/AdminFrame.jsx')
  assert.match(frame, /<NavLink to=\{ap\('ads'\)\}[^>]*aria-label="Ads"/)
  assert.doesNotMatch(frame, /ap\('creatives'\)/) // P1129: one Ads button; Creatives is its tab
})

test('admin pages: real data only, "Not set up yet" until migration 301, no supabase import in the screens', () => {
  for (const f of ['./adminshell/screens/Ads1119.jsx', './adminshell/screens/Creatives1119.jsx']) {
    const s = read(f)
    assert.match(s, /Real data only/)
    assert.match(s, /title="Not set up yet"/)
    assert.doesNotMatch(s, /from '[^']*lib\/supabase'/)
    assert.match(s, /hooks\/metaAdsReal/)
    assert.doesNotMatch(s, /#[0-9a-fA-F]{3,8}\b/)
  }
  assert.doesNotMatch(read('./adminshell/ads1119.css'), /#[0-9a-fA-F]{3,8}\b/)
})

test('the API sends what migration 301 and the meta-ads function expect', async () => {
  const sent = []
  const db = {
    rpc: async (fn, args) => { sent.push(['rpc', fn, args]); return { data: { ok: true }, error: null } },
    functions: { invoke: async (fn, { body }) => { sent.push(['fn', fn, body]); return { data: { ok: true }, error: null } } },
    storage: { from: b => ({
      upload: async (path, file, o) => { sent.push(['up', b, path, o.contentType]); return { error: null } },
      createSignedUrls: async (paths, secs) => { sent.push(['sign', b, paths, secs]); return { data: paths.map(p => ({ path: p, signedUrl: `https://x/${p}` })), error: null } },
    }) },
  }
  const api = M.metaApi(db)
  await api.load()
  await api.saveSettings({ page_id: '12345' })
  await api.setLive(true)
  await api.saveCreative({ name: 'A' })
  await api.setStatus('c1', 'winner')
  await api.decideSwap(7, false)
  await api.retry('a1')
  await api.check()
  await api.sync()
  const path = await api.upload({ type: 'image/png', size: 2000 }, 'abc')
  const urls = await api.imageUrls(['abc.png'])
  assert.equal(path, 'abc.png')
  assert.deepEqual(urls, { 'abc.png': 'https://x/abc.png' })
  assert.deepEqual(sent, [
    ['rpc', 'admin_meta_ads', undefined],
    ['rpc', 'admin_meta_settings_save', { p: { page_id: '12345' } }],
    ['rpc', 'admin_meta_live_set', { p_on: true }],
    ['rpc', 'admin_creative_save', { p: { name: 'A' } }],
    ['rpc', 'admin_creative_status', { p_id: 'c1', p_status: 'winner' }],
    ['rpc', 'admin_swap_decide', { p_id: 7, p_ok: false }],
    ['rpc', 'admin_meta_retry', { p_agent: 'a1' }],
    ['fn', 'meta-ads', { action: 'check' }],
    ['fn', 'meta-ads', { action: 'tick' }],
    ['up', 'ad-creatives', 'abc.png', 'image/png'],
    ['sign', 'ad-creatives', ['abc.png'], 3600],
  ])
  await assert.rejects(api.upload({ type: 'image/gif', size: 10 }), /JPG or PNG/)
  await assert.rejects(api.upload({ type: 'image/jpeg', size: 11 * 1024 * 1024 }), /10 MB/)
  const refusing = M.metaApi({ rpc: async () => ({ data: null, error: { message: 'Run Check connection first' } }) })
  await assert.rejects(refusing.setLive(true), /Run Check connection first/)
})

test('connection IDs: bare digits become act_…, bad IDs refused', () => {
  assert.deepEqual(M.connectionPatch({ ad_account_id: ' 1234567 ', page_id: '123456', pixel_id: '', template_campaign_id: '99999' }).patch,
    { ad_account_id: 'act_1234567', page_id: '123456', pixel_id: '', template_campaign_id: '99999' })
  assert.match(M.connectionPatch({ ad_account_id: 'act_12', page_id: '', pixel_id: '', template_campaign_id: '' }).error, /Ad account/)
  assert.match(M.connectionPatch({ ad_account_id: '', page_id: 'abc', pixel_id: '', template_campaign_id: '' }).error, /Page ID/)
})

test('rules: draft shows dollars and percent, save sends cents and 0–1, out of range refused', () => {
  const d = M.rulesDraft({})
  assert.equal(d.target_cpl_cents, '25')
  assert.equal(d.tired_ratio, '70')
  assert.equal(d.purchase_value_cents, '1000')
  assert.equal(d.swap_mode, 'approve')
  const { patch } = M.rulesPatch({ ...d, target_cpl_cents: '30', tired_ratio: '65', swap_mode: 'auto' })
  assert.equal(patch.target_cpl_cents, 3000)
  assert.equal(patch.tired_ratio, 0.65)
  assert.equal(patch.purchase_value_cents, DEFAULTS.purchase_value_cents)
  assert.equal(patch.swap_mode, 'auto')
  assert.equal(patch.winner_min_agents, 2)
  assert.match(M.rulesPatch({ ...d, loser_index: '1.5' }).error, /Loser/)
  assert.match(M.rulesPatch({ ...d, winner_min_leads: '2.5' }).error, /whole number/)
})

test('limit bar warns at 80%; links, status chips, cap room, cost per lead', () => {
  assert.deepEqual(M.limitBar({ spent_cents: 80000, cap_cents: 100000 }), { spent: 80000, cap: 100000, pct: 80, warn: true })
  assert.equal(M.limitBar({ spent_cents: 79000, cap_cents: 100000 }).warn, false)
  assert.equal(M.limitBar(null).pct, null)
  assert.equal(M.adsManagerUrl('act_123456', '777'), 'https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=123456&selected_campaign_ids=777')
  assert.equal(M.adsManagerUrl(null, '777'), null)
  assert.deepEqual(M.campaignStatus({ status: 'error' }), ['Error', 'warn'])
  assert.deepEqual(M.campaignStatus({ status: null }), ['Not made', 'outline'])
  assert.equal(M.capHeadroom({ spend_cap_cents: 50000, spend_cents: 12000 }), 38000)
  assert.equal(M.capHeadroom({ spend_cap_cents: null }), null)
  assert.equal(M.perLead(10000, 4), 2500)
  assert.equal(M.perLead(10000, 0), null)
})

test('template dump reads the settings Brayden checks', () => {
  const rows = Object.fromEntries(M.templateRows({
    campaign: { objective: 'OUTCOME_LEADS', special_ad_categories: ['FINANCIAL_PRODUCTS_SERVICES'], bid_strategy: 'LOWEST_COST_WITHOUT_CAP' },
    adset: { optimization_goal: 'OFFSITE_CONVERSIONS', promoted_object: { pixel_id: '1', custom_event_type: 'LEAD' }, targeting: { age_min: 25, age_max: 65, publisher_platforms: ['facebook', 'instagram'] } },
    ad: { creative: { call_to_action_type: 'LEARN_MORE', url_tags: 'utm_source=fb' } },
  }).flatMap(([, r]) => r))
  assert.equal(rows.Objective, 'OUTCOME_LEADS')
  assert.equal(rows['Special ad categories'], 'FINANCIAL_PRODUCTS_SERVICES')
  assert.equal(rows.Age, '25 to 65')
  assert.equal(rows.Placements, 'facebook, instagram')
  assert.match(rows['Promoted object'], /LEAD/)
  assert.equal(rows['Call to action'], 'LEARN_MORE')
  assert.equal(rows['URL tags'], 'utm_source=fb')
  assert.deepEqual(M.templateRows(null), [])
})

test('creatives: text limits, angles, swaps waiting, prompts are batchPrompts joined by blank lines', () => {
  const ok = { name: 'Porch', headline: 'Keep the home in the family', primary_text: 'Plain words.', description: '', angle: 'Family Home' }
  assert.equal(M.creativeProblem(ok), null)
  assert.match(M.creativeProblem({ ...ok, headline: 'x'.repeat(61) }), /Headline/)
  assert.equal(M.creativeProblem({ ...ok, headline: 'x'.repeat(50) }), null) // over 40 is a warning, not a refusal
  assert.match(M.creativeProblem({ ...ok, angle: '' }), /angle/)
  assert.equal(M.creativeBody(ok).angle, 'family home')
  assert.match(M.CREATIVE_RULES, /no people, mortgage protection only, no prices or approval promises/)
  const cr = [{ status: 'winner', angle: 'payoff', headline: 'H1', score: { leads: 3 } }, { status: 'winner', angle: 'family home', headline: 'H2', score: { leads: 9 } }, { status: 'testing', angle: 'x' }]
  const w = M.winnersOf(cr)
  assert.equal(w.length, 2)
  assert.deepEqual(M.anglesOf(w).map(a => a.angle), ['family home', 'payoff'])
  assert.equal(M.promptsText(w), batchPrompts(w).join('\n\n'))
  assert.equal(M.promptsText(w).split('\n\n').length, 10)
  assert.deepEqual(M.pendingSwaps([{ id: 1, status: 'proposed' }, { id: 2, status: 'done' }]).map(x => x.id), [1])
  const page = read('./adminshell/screens/Creatives1119.jsx')
  assert.match(page, /navigator\.clipboard\.writeText\(promptsText\(winners\)\)/)
  assert.match(page, /Copy ChatGPT prompts for the next 10/)
  assert.match(read('./lib/metaAds.js'), /promptsText = winners => batchPrompts\(winners\)\.join\('\\n\\n'\)/)
})

test('agent card: the numbers, "None yet" with no leads, real data only', async () => {
  const r = Object.fromEntries(resultRows({ leads: 4, booked: 2, transfers: 1, spent_cents: 10000 }).map(x => [x.key, x.value]))
  assert.deepEqual(r, { leads: '4', booked: '2', transfers: '1', spent: '$100.00', cpl: '$25.00' })
  assert.equal(resultRows({ leads: 0, spent_cents: 0 }).find(x => x.key === 'cpl').value, 'None yet')
  assert.deepEqual(RESULT_SPANS.map(s => s.label), ['7 days', '30 days'])
  const sent = []
  await resultsApi({ rpc: async fn => { sent.push(fn); return { data: {}, error: null } } }).mine()
  assert.deepEqual(sent, ['my_lead_results'])
  const card = read('./template/FreshLeads1119.jsx')
  assert.match(read('./template/useLeadResults.js'), /useDataSource\(\) === 'real'/)
  assert.match(card, /useLeadResults/)
  assert.match(card, /if \(!data\) return null/)
  assert.match(read('./template/screens/Overview.jsx'), /<FreshLeadsCard /)
  assert.match(read('./template/screens/Leads.jsx'), /<FreshLeadsCard /)
})

// Agents never see Meta, Facebook, ads, campaign or creative: not in the card, its CSS, its helper or its hook.
const BANNED = /\bmeta\b|facebook|\bads?\b|campaign|creative/i
const strings = src => {
  const out = []
  // JSX text between tags, and every string / template literal.
  for (const m of src.matchAll(/>([^<>{}]+)</g)) if (m[1].trim()) out.push(m[1].trim())
  for (const m of src.matchAll(/'([^'\n]*)'|"([^"\n]*)"|`([^`]*)`/g)) out.push(m[1] ?? m[2] ?? m[3])
  return out
}
test('agent card never contains the banned words in rendered strings', () => {
  for (const f of ['./template/FreshLeads1119.jsx', './template/useLeadResults.js', './lib/leadResults.js']) {
    const src = read(f).split('\n').filter(l => !/^\s*(\/\/|import )/.test(l)).join('\n')
    const hits = strings(src).filter(s => BANNED.test(s))
    assert.deepEqual(hits, [], f)
  }
  assert.doesNotMatch(read('./template/freshleads1119.css').replace(/\/\*[\s\S]*?\*\//g, ''), BANNED)
  assert.doesNotMatch(read('./template/FreshLeads1119.jsx'), /metaAds|meta-ads/i)
})

test('nothing in src/template imports supabase or the admin engine helpers', () => {
  const root = new URL('./template', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1')
  const walk = dir => readdirSync(dir).flatMap(n => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p] })
  const hits = walk(root).filter(f => /\.jsx?$/.test(f)).filter(f => /from ['"][^'"]*(supabase|metaAds)/i.test(readFileSync(f, 'utf8')))
  assert.deepEqual(hits, [])
})
