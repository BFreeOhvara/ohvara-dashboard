// meta-ads — P1119, the fresh leads engine on Meta. See engine.js (the work) and rules.js (the rules).
// Deployed with jwt verification OFF (pg_cron calls it with the x-ohvara-cron secret; admins with their JWT, checked here):
//   supabase functions deploy meta-ads --no-verify-jwt --project-ref jjextitmbptoaolacocs
// Secret: META_SYSTEM_TOKEN (Brayden pastes it in Supabase › Edge Functions › Secrets; never in chat).
//
//   POST { action: 'tick' | 'nightly' | 'capi' }   cron (x-ohvara-cron)      — no-ops while meta_ads_live is off
//   POST { action: 'check' | 'tick' }               an admin (Authorization) — check is read-only and works when off
import { createClient } from 'npm:@supabase/supabase-js'
import { isCron } from '../_shared/cronAuth.ts'
import { graphClient } from './graph.js'
import { tick, nightly, capi, check } from './engine.js'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)

// deno-lint-ignore no-explicit-any
type Any = any
const must = <T>(r: { data: T; error: Any }, what: string): T => {
  if (r.error) throw new Error(`${what}: ${r.error.message}`)
  return r.data
}

const store = {
  async settings() {
    const s = must(await db.from('meta_ads_settings').select('*').eq('id', true).maybeSingle(), 'settings') as Any
    const a = must(await db.from('app_settings').select('meta_ads_live').order('id').limit(1).maybeSingle(), 'switch') as Any
    return { ...(s || {}), live: a?.meta_ads_live === true }
  },
  async saveSettings(patch: Any) {
    const clean = Object.fromEntries(Object.entries(patch).filter(([, v]) => v !== undefined))
    must(await db.from('meta_ads_settings').update({ ...clean, updated_at: new Date().toISOString() }).eq('id', true), 'save settings')
  },
  async pendingControls() { return must(await db.rpc('meta_pending_controls'), 'pending') as Any[] },
  async regionKeys() {
    const rows = must(await db.from('meta_region_keys').select('state, key'), 'regions') as Any[]
    return Object.fromEntries(rows.map(r => [r.state, r.key]))
  },
  async saveRegionKeys(rows: Any[]) {
    if (rows.length) must(await db.from('meta_region_keys').upsert(rows.map(r => ({ ...r, updated_at: new Date().toISOString() }))), 'save regions')
  },
  async saveCampaign(agentId: string, patch: Any) {
    must(await db.from('meta_campaigns').upsert({ agent_id: agentId, ...patch }, { onConflict: 'agent_id' }), 'save campaign')
  },
  async campaignSaved(agentId: string, campaignId: string, adsetId: string | null, name: string) {
    must(await db.rpc('meta_campaign_saved', { p_agent: agentId, p_campaign: campaignId, p_adset: adsetId, p_name: name }), 'campaign saved')
  },
  async confirm(agentId: string, state: string) {
    must(await db.rpc('campaign_control_confirm', { p_agent: agentId, p_type: 'appts', p_state: state, p_pushed_at: null }), 'confirm')
  },
  async log(agentId: string | null, kind: string, ok: boolean, detail: string) {
    await db.from('meta_ads_log').insert({ agent_id: agentId, kind, ok, detail: String(detail).slice(0, 500) })
  },
  async alert(type: string, title: string, detail: string, key: string) {
    const r = await db.rpc('meta_ads_alert', { p_type: type, p_title: title, p_detail: detail, p_key: key })
    if (r.error) console.error('[meta-ads] alert', r.error.message)
  },
  async creatives(all = false) {
    let q = db.from('ad_creatives').select('id, name, image_path, meta_image_hash, headline, primary_text, description, angle, status, created_at')
    if (!all) q = q.neq('status', 'retired')
    return must(await q, 'creatives') as Any[]
  },
  async setImageHash(id: string, hash: string) { must(await db.from('ad_creatives').update({ meta_image_hash: hash }).eq('id', id), 'image hash') },
  async setCreativeStatus(id: string, status: string) { must(await db.from('ad_creatives').update({ status, updated_at: new Date().toISOString() }).eq('id', id), 'creative status') },
  async imageBytes(path: string) {
    const { data, error } = await db.storage.from('ad-creatives').download(path)
    if (error || !data) throw new Error(`Creative image ${path}: ${error?.message || 'missing'}`)
    const buf = new Uint8Array(await data.arrayBuffer())
    let bin = ''
    for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
    return btoa(bin)
  },
  async runs() { return must(await db.from('creative_runs').select('*'), 'runs') as Any[] },
  async liveBy() {
    const rows = must(await db.from('creative_runs').select('agent_id, creative_id').is('stopped_at', null), 'live runs') as Any[]
    const st = await store.agentStates()
    return rows.map(r => ({ ...r, states: st[r.agent_id]?.states || [] }))
  },
  async startRun(agentId: string, creativeId: string, adId: string, metaCreativeId: string) {
    const r = must(await db.from('creative_runs').insert({ agent_id: agentId, creative_id: creativeId, ad_id: adId, meta_creative_id: metaCreativeId }).select('id').single(), 'start run') as Any
    return r.id
  },
  async scores() {
    const rows = must(await db.from('ad_creative_scores').select('*'), 'scores') as Any[]
    return Object.fromEntries(rows.map(r => [r.creative_id, r]))
  },
  async saveScores(map: Record<string, Any>) {
    const rows = Object.entries(map).map(([id, s]) => ({ creative_id: id, computed_at: new Date().toISOString(), ...s }))
    if (rows.length) must(await db.from('ad_creative_scores').upsert(rows), 'save scores')
  },
  async swapsToMake(all = false) { return must(await db.rpc('meta_swaps_open', { p_all: all }), 'swaps') as Any[] },
  async updateSwap(id: number, patch: Any) { must(await db.from('meta_swaps').update(patch).eq('id', id), 'swap') },
  async swapDone(w: Any, oldAd: string | null) { must(await db.rpc('meta_swap_done', { p_swap: w.id, p_old_ad: oldAd }), 'swap done') },
  async swapFailedRun(w: Any) { must(await db.rpc('meta_swap_failed_run', { p_swap: w.id }), 'swap failed') },
  async proposeSwap(p: Any) {
    const r = await db.from('meta_swaps').insert(p)
    if (r.error && !/duplicate|unique/i.test(r.error.message)) throw new Error(`propose swap: ${r.error.message}`)
  },
  async activeCampaigns() {
    const rows = must(await db.from('meta_campaigns').select('agent_id, campaign_id, adset_id, live_ad_id, live_creative_id, status').eq('status', 'active'), 'campaigns') as Any[]
    const sw = must(await db.from('meta_swaps').select('agent_id, done_at').eq('status', 'done'), 'last swaps') as Any[]
    const last: Record<string, string> = {}
    for (const s of sw) if (!last[s.agent_id] || s.done_at > last[s.agent_id]) last[s.agent_id] = s.done_at
    return rows.map(r => ({ ...r, last_swap_at: last[r.agent_id] ?? null }))
  },
  async allCampaigns() { return must(await db.from('meta_campaigns').select('agent_id, campaign_id, adset_id'), 'campaigns') as Any[] },
  async agentStates() {
    const rows = must(await db.from('agent_lead_settings').select('agent_id, states, licensed_states'), 'states') as Any[]
    return Object.fromEntries(rows.map(r => [r.agent_id, { states: (r.states?.length ? r.states : r.licensed_states) || [] }]))
  },
  async saveInsights(rows: Any[]) {
    for (let i = 0; i < rows.length; i += 500) {
      const chunk = rows.slice(i, i + 500).map(r => ({ ...r, updated_at: new Date().toISOString() }))
      must(await db.from('ad_insights_daily').upsert(chunk, { onConflict: 'ad_id,day' }), 'save insights')
    }
  },
  async insightsBetween(from: string, to: string) {
    return must(await db.from('ad_insights_daily').select('*').gte('day', from).lte('day', to).limit(50000), 'insights') as Any[]
  },
  async recordDelivered(agentId: string, day: string, cents: number) {
    must(await db.rpc('lead_spend_record_delivered', { p_agent: agentId, p_type: 'appts', p_day: day, p_cents: cents, p_source: 'meta' }), 'delivered spend')
  },
  async bookedByAd(since: string) { return must(await db.rpc('meta_booked_by_ad', { p_since: since }), 'booked') as Record<string, number> },
  async capiPending(n: number) { return must(await db.rpc('meta_capi_pending', { p_limit: n }), 'capi pending') as Any[] },
  async capiDone(id: number, status: string, response: string) {
    must(await db.rpc('meta_capi_done', { p_id: id, p_status: status, p_response: response }), 'capi done')
  },
}

async function graphFor() {
  const s = await store.settings()
  return graphClient({ version: s.graph_version || 'v25.0', token: Deno.env.get('META_SYSTEM_TOKEN') })
}

async function isAdmin(req: Request) {
  const jwt = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '')
  if (!jwt) return false
  const { data } = await db.auth.getUser(jwt)
  if (!data?.user) return false
  const { data: p } = await db.from('profiles').select('role, is_active').eq('id', data.user.id).maybeSingle()
  return p?.role === 'admin' && p?.is_active !== false
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  let body: Any = {}
  try { body = await req.json() } catch { /* empty body */ }
  const action = String(body?.action || '')
  const cron = await isCron(req, db)
  const admin = cron ? false : await isAdmin(req)
  if (!cron && !admin) return json({ error: 'Not allowed' }, 401)
  const allowed = cron ? ['tick', 'nightly', 'capi'] : ['check', 'tick']
  if (!allowed.includes(action)) return json({ error: 'Unknown action' }, 400)
  try {
    const deps = { store, graph: null as Any, now: () => Date.now() }
    const s = await store.settings()
    // Off: nothing but the read-only check touches Meta.
    if (action !== 'check' && !s.live) return json({ skipped: 'off' })
    deps.graph = await graphFor()
    const r = action === 'check' ? await check(deps) : action === 'tick' ? await tick(deps) : action === 'nightly' ? await nightly(deps) : await capi(deps)
    return json(r)
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e)
    console.error('[meta-ads]', action, msg)
    await store.log(null, action, false, msg)
    return json({ error: msg }, 500)
  }
})
