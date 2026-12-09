// meta-ads engine — P1119. The work, free of Deno/Supabase imports: index.ts gives it a `store` (the database) and a
// `graph` (Meta's Graph API); the tests give it fakes. Nothing here writes to Meta unless settings.live
// (app_settings.meta_ads_live) is on; `check` only reads.
//
//   tick     every 5 min: control changes → each agent's campaign (create from the template / budget / spend cap /
//            pause / resume / states), approved swaps (new ad first, old one paused once the new one delivers), CAPI
//   nightly  1:10 AM Central: insights → ad_insights_daily + the billing spend feed, scores, swap proposals, account cap
//   capi     the Conversions API queue (Lead from the form, then booked / sold / not a fit)
//   check    read-only: token, ad account, Page, Pixel, the template's settings dump, state region keys, drift

import {
  settingsOf, syncPlan, spendCap, retryAfterMs, campaignName, adLink, adName, URL_TAGS, insightRow, scoreAll, sevenDay,
  proposeSwaps, pickCreative, capiEvent, tooOld, STATE_NAMES, templateDrift, adsetStart, DAY_MS,
} from './rules.js'

const errText = e => String(e?.message || e).slice(0, 400)
const ymd = t => new Date(t).toISOString().slice(0, 10)
const sameSet = (a = [], b = []) => a.length === b.length && [...a].sort().join() === [...b].sort().join()

async function ready(store) {
  const raw = await store.settings()
  const s = settingsOf(raw)
  const ids = s.ad_account_id && s.page_id && s.pixel_id && s.template_campaign_id
  return { s, ids: !!ids }
}

// ── tick ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function tick(d) {
  const { s, ids } = await ready(d.store)
  if (!s.live) return { skipped: 'off' }
  if (!ids) return { skipped: 'ids' }
  const out = { synced: [], swaps: [], capi: null }
  for (const c of await d.store.pendingControls()) out.synced.push(await syncAgent(d, s, c))
  out.swaps = await makeSwaps(d, s)
  out.capi = await capi(d, s)
  return out
}

// c: { agent_id, run, daily_budget_cents, cap_cents, code, name, states, camp, live_on, prepare }
// P1135: prepare = the agent's first live day is still to come. The campaign is made then, left PAUSED, its ad set
// starting at 12:00 AM Central that day; at midnight the hourly refresh turns run on and the next tick sets the budget,
// cap and resumes it.
export async function syncAgent(d, s, c) {
  const now = d.now()
  const camp = c.camp
  const prep = !c.run && !!c.prepare
  const incomplete = (c.run || prep) && (!camp?.campaign_id || !camp?.adset_id || !camp?.live_ad_id)
  let steps = incomplete && !(camp?.status === 'error' && camp.next_try_at && Date.parse(camp.next_try_at) > now)
    ? (c.run ? ['create', 'budget', 'cap', 'resume'] : ['create'])
    : syncPlan(c, camp, now)
  if (!incomplete && camp?.adset_id && c.run && !sameSet(camp.states || [], c.states || [])) steps = ['states', ...steps]
  if (!steps.length) {
    if (!(camp?.status === 'error')) await d.store.confirm(c.agent_id, camp?.status || 'none')
    return { agent: c.agent_id, steps }
  }
  let cur = { ...(camp || {}) }
  try {
    for (const step of steps) {
      if (step === 'create') cur = await createCampaign(d, s, c, cur)
      else if (step === 'budget') {
        await d.graph.post(cur.campaign_id, { daily_budget: c.daily_budget_cents })
        cur.budget_cents = c.daily_budget_cents
      } else if (step === 'cap') {
        const spent = await lifetimeSpend(d, cur.campaign_id)
        cur.spend_cap_cents = spendCap(spent, c.cap_cents)
        await d.graph.post(cur.campaign_id, { spend_cap: cur.spend_cap_cents })
      } else if (step === 'resume') {
        await d.graph.post(cur.campaign_id, { status: 'ACTIVE' })
        cur.status = 'active'
      } else if (step === 'pause') {
        await d.graph.post(cur.campaign_id, { status: 'PAUSED' })
        cur.status = 'paused'
      } else if (step === 'states') {
        await setStates(d, cur.adset_id, c.states)
        cur.states = c.states
      }
    }
    await d.store.saveCampaign(c.agent_id, {
      campaign_id: cur.campaign_id, adset_id: cur.adset_id, live_ad_id: cur.live_ad_id, live_creative_id: cur.live_creative_id,
      status: cur.status === 'error' ? (c.run ? 'active' : 'paused') : (cur.status || (c.run ? 'active' : 'paused')),
      budget_cents: cur.budget_cents ?? null, spend_cap_cents: cur.spend_cap_cents ?? null, states: cur.states ?? c.states,
      synced_at: new Date(now).toISOString(), last_error: null, error_at: null, attempts: 0, next_try_at: null,
    })
    await d.store.confirm(c.agent_id, c.run ? 'live' : 'paused')
    await d.store.log(c.agent_id, steps.join('+'), true, c.run ? `Budget ${c.daily_budget_cents / 100}/day` : 'Paused')
    return { agent: c.agent_id, steps, ok: true }
  } catch (e) {
    const attempts = (camp?.attempts || 0) + 1
    await d.store.saveCampaign(c.agent_id, {
      ...pick(cur, ['campaign_id', 'adset_id', 'live_ad_id', 'live_creative_id', 'budget_cents', 'spend_cap_cents', 'states']),
      status: 'error', last_error: errText(e), error_at: new Date(now).toISOString(), attempts,
      next_try_at: new Date(now + retryAfterMs(attempts)).toISOString(),
    })
    await d.store.log(c.agent_id, steps.join('+'), false, errText(e))
    if (attempts === 1) {
      await d.store.alert('meta_ads_error', `${c.name || 'An agent'}: lead campaign error`, errText(e).slice(0, 200), `meta-err:${c.agent_id}:${ymd(now)}`)
    }
    return { agent: c.agent_id, steps, ok: false, error: errText(e) }
  }
}
const pick = (o, ks) => Object.fromEntries(ks.filter(k => o[k] !== undefined).map(k => [k, o[k]]))

async function lifetimeSpend(d, campaignId) {
  const r = await d.graph.get(`${campaignId}/insights`, { fields: 'spend', date_preset: 'maximum' })
  return Math.round(Number(r?.data?.[0]?.spend || 0) * 100)
}

async function regionKeys(d, states) {
  const map = await d.store.regionKeys()
  const missing = states.filter(x => !map[x])
  if (missing.length) throw new Error(`No Meta region key for ${missing.join(', ')}. Run Check connection in Admin › Ads.`)
  return states.map(x => ({ key: map[x] }))
}

async function setStates(d, adsetId, states) {
  if (!states?.length) throw new Error('The agent has no states set')
  const regions = await regionKeys(d, states)
  const t = (await d.graph.get(adsetId, { fields: 'targeting' })).targeting || {}
  t.geo_locations = { regions, location_types: t.geo_locations?.location_types || ['home', 'recent'] }
  await d.graph.post(adsetId, { targeting: t })
}

// The template's one ad set and one ad (its CTA and tracking are reused; its creative is not).
async function templateParts(d, s) {
  const sets = await d.graph.get(`${s.template_campaign_id}/adsets`, { fields: 'id', limit: 5 })
  const adsetId = sets?.data?.[0]?.id
  if (!adsetId) throw new Error('The template campaign has no ad set')
  const ads = await d.graph.get(`${adsetId}/ads`, { fields: 'id,tracking_specs,creative{call_to_action_type}', limit: 5 })
  return { adsetId, ad: ads?.data?.[0] || null }
}

// Copy the template (campaign, then its ad set into the copy, both PAUSED), rename, set the agent's states, then make
// the first ad from the library. Each part is saved as soon as it exists, so a retry finishes the job instead of
// making a second campaign.
export async function createCampaign(d, s, c, cur) {
  if (!c.code) throw new Error('The agent has no agent code')
  if (!c.states?.length) throw new Error('The agent has no states set')
  const regions = await regionKeys(d, c.states)
  const tpl = await templateParts(d, s)
  const name = campaignName({ code: c.code, name: c.name })
  if (!cur.campaign_id) {
    const r = await d.graph.post(`${s.template_campaign_id}/copies`, { deep_copy: false, status_option: 'PAUSED' })
    cur.campaign_id = String(r.copied_campaign_id || r.id || '')
    if (!cur.campaign_id) throw new Error('Meta did not return the copied campaign')
    await d.graph.post(cur.campaign_id, { name })
    cur.status = 'paused'
    await d.store.campaignSaved(c.agent_id, cur.campaign_id, null, name)
  }
  if (!cur.adset_id) {
    const r = await d.graph.post(`${tpl.adsetId}/copies`, { campaign_id: cur.campaign_id, deep_copy: false, status_option: 'PAUSED' })
    cur.adset_id = String(r.copied_adset_id || r.id || '')
    if (!cur.adset_id) throw new Error('Meta did not return the copied ad set')
    const t = (await d.graph.get(cur.adset_id, { fields: 'targeting' })).targeting || {}
    t.geo_locations = { regions, location_types: t.geo_locations?.location_types || ['home', 'recent'] }
    // P1135: the ad set starts at 12:00 AM Central on the agent's first live day (made on the day itself: now).
    const start = adsetStart(c.live_on, d.now())
    await d.graph.post(cur.adset_id, { name, targeting: t, ...(start ? { start_time: start } : {}) })
    cur.states = c.states
    await d.store.campaignSaved(c.agent_id, cur.campaign_id, cur.adset_id, name)
  }
  if (!cur.live_ad_id) {
    const [creatives, runs, live] = await Promise.all([d.store.creatives(), d.store.runs(), d.store.liveBy()])
    const scores = await d.store.scores()
    const cr = pickCreative({ id: c.agent_id, states: c.states }, 'new', { creatives, runs, scores, liveBy: live })
    if (!cr) throw new Error('No creative in the library to run. Add one in Admin › Creatives.')
    const ad = await makeAd(d, s, c, cr, cur.adset_id, tpl.ad)
    cur.live_ad_id = ad.ad_id
    cur.live_creative_id = cr.id
    await d.store.saveCampaign(c.agent_id, { campaign_id: cur.campaign_id, adset_id: cur.adset_id, live_ad_id: cur.live_ad_id, live_creative_id: cr.id, status: 'paused', states: c.states })
  }
  await d.graph.post(cur.adset_id, { status: 'ACTIVE' })
  return cur
}

// A new ad from a library creative (never an edit of a running one): image uploaded once per creative, a per-agent
// ad creative (the link carries the agent's code), the ad ACTIVE inside the ad set.
export async function makeAd(d, s, c, cr, adsetId, tplAd) {
  let hash = cr.meta_image_hash
  if (!hash) {
    const bytes = await d.store.imageBytes(cr.image_path)
    const r = await d.graph.post(`${s.ad_account_id}/adimages`, { bytes })
    hash = Object.values(r.images || {})[0]?.hash
    if (!hash) throw new Error('Meta did not take the image')
    await d.store.setImageHash(cr.id, hash)
  }
  const link = adLink(c.code)
  const cta = tplAd?.creative?.call_to_action_type || 'LEARN_MORE'
  const creative = await d.graph.post(`${s.ad_account_id}/adcreatives`, {
    name: adName(c.code, cr.name),
    object_story_spec: {
      page_id: s.page_id,
      link_data: { image_hash: hash, link, message: cr.primary_text, name: cr.headline, ...(cr.description ? { description: cr.description } : {}), call_to_action: { type: cta, value: { link } } },
    },
    url_tags: URL_TAGS,
  })
  const ad = await d.graph.post(`${s.ad_account_id}/ads`, {
    name: adName(c.code, cr.name), adset_id: adsetId, creative: { creative_id: creative.id }, status: 'ACTIVE',
    ...(tplAd?.tracking_specs ? { tracking_specs: tplAd.tracking_specs } : {}),
  })
  const runId = await d.store.startRun(c.agent_id, cr.id, String(ad.id), String(creative.id))
  return { ad_id: String(ad.id), run_id: runId }
}

// ── swaps ─────────────────────────────────────────────────────────────────────────────────────────────────────────
// approved → make the new ad in the same ad set (status waiting); waiting → once Meta delivers it (impressions > 0),
// pause the old ad the same day; disapproved or 3 days without delivery → failed, the old ad keeps running.
export async function makeSwaps(d, s) {
  const out = []
  const now = d.now()
  for (const w of await d.store.swapsToMake()) {
    const camp = w.camp
    try {
      if (!camp?.adset_id || camp.status !== 'active') continue // waits until the campaign runs again
      if (w.status === 'approved') {
        await d.store.updateSwap(w.id, { status: 'making' })
        const tpl = await templateParts(d, s)
        const cr = (await d.store.creatives()).find(x => x.id === w.to_creative)
        if (!cr || cr.status === 'retired') throw new Error('The new creative is gone or retired')
        const ad = await makeAd(d, s, { agent_id: w.agent_id, code: w.code }, cr, camp.adset_id, tpl.ad)
        await d.store.updateSwap(w.id, { status: 'waiting', new_ad_id: ad.ad_id })
        await d.store.log(w.agent_id, 'swap_start', true, `New ad ${ad.ad_id}`)
        out.push({ id: w.id, status: 'waiting' })
      } else if (w.status === 'waiting' || w.status === 'making') {
        if (!w.new_ad_id) { await d.store.updateSwap(w.id, { status: 'approved' }); continue }
        const ad = await d.graph.get(w.new_ad_id, { fields: 'effective_status' })
        if (['DISAPPROVED', 'WITH_ISSUES'].includes(ad.effective_status)) throw new Error(`Meta ${ad.effective_status.toLowerCase().replace('_', ' ')} the new ad`)
        const ins = await d.graph.get(`${w.new_ad_id}/insights`, { fields: 'impressions', date_preset: 'last_3d' })
        const imps = Number(ins?.data?.[0]?.impressions || 0)
        if (imps > 0) {
          if (camp.live_ad_id && camp.live_ad_id !== w.new_ad_id) await d.graph.post(camp.live_ad_id, { status: 'PAUSED' })
          await d.store.swapDone(w, camp.live_ad_id)
          await d.store.log(w.agent_id, 'swap_done', true, `Old ad ${camp.live_ad_id} paused`)
          out.push({ id: w.id, status: 'done' })
        } else if (now - Date.parse(w.decided_at || w.proposed_at) > 3 * DAY_MS) {
          throw new Error('The new ad did not start delivering in 3 days')
        }
      }
    } catch (e) {
      if (w.new_ad_id) await d.graph.post(w.new_ad_id, { status: 'PAUSED' }).catch(() => {})
      await d.store.updateSwap(w.id, { status: 'failed', error: errText(e) })
      await d.store.swapFailedRun(w)
      await d.store.log(w.agent_id, 'swap_failed', false, errText(e))
      await d.store.alert('meta_ads_error', 'A creative swap failed', errText(e).slice(0, 200), `meta-swap:${w.id}`)
      out.push({ id: w.id, status: 'failed' })
    }
  }
  return out
}

// ── capi ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function capi(d, sIn) {
  const s = sIn || (await ready(d.store)).s
  if (!s.live || !s.pixel_id) return { skipped: 'off' }
  const rows = await d.store.capiPending(100)
  if (!rows.length) return { sent: 0 }
  const now = d.now()
  const send = []
  for (const r of rows) {
    if (tooOld(r, now)) { await d.store.capiDone(r.id, 'skipped', 'older than Meta accepts'); continue }
    send.push({ r, ev: await capiEvent(r, r.lead, r.match, s) })
  }
  if (!send.length) return { sent: 0 }
  try {
    const res = await d.graph.post(`${s.pixel_id}/events`, { data: send.map(x => x.ev), ...(s.capi_test_code ? { test_event_code: s.capi_test_code } : {}) })
    for (const x of send) await d.store.capiDone(x.r.id, 'sent', `received ${res.events_received ?? '?'}`)
    return { sent: send.length }
  } catch (e) {
    for (const x of send) await d.store.capiDone(x.r.id, x.r.attempts >= 2 ? 'failed' : 'pending', errText(e))
    await d.store.log(null, 'capi', false, errText(e))
    return { sent: 0, error: errText(e) }
  }
}

// ── nightly ───────────────────────────────────────────────────────────────────────────────────────────────────────
export async function nightly(d) {
  const { s, ids } = await ready(d.store)
  if (!s.live) return { skipped: 'off' }
  if (!ids) return { skipped: 'ids' }
  const now = d.now()
  const today = ymd(now)
  const since = ymd(now - 3 * DAY_MS)
  // 1. The last 3 days by ad and day (Meta revises recent days); rows tied to their agent and creative by the ad.
  const runs = await d.store.runs()
  const byAd = Object.fromEntries(runs.filter(r => r.ad_id).map(r => [r.ad_id, r]))
  const raw = await d.graph.all(`${s.ad_account_id}/insights`, {
    level: 'ad', time_range: { since, until: today }, time_increment: 1, limit: 500,
    fields: 'ad_id,campaign_id,spend,impressions,clicks,reach,actions',
  })
  const rows = raw.map(insightRow).map(r => ({ ...r, agent_id: byAd[r.ad_id]?.agent_id ?? null, creative_id: byAd[r.ad_id]?.creative_id ?? null }))
  await d.store.saveInsights(rows)
  // 2. The billing spend feed: each agent's real spend per finished day (the 237 true-up handles later revisions).
  const perDay = {}
  for (const r of await d.store.insightsBetween(since, ymd(now - DAY_MS))) {
    if (!r.agent_id) continue
    const k = `${r.agent_id}|${r.day}`
    perDay[k] = (perDay[k] || 0) + r.spend_cents
  }
  for (const [k, cents] of Object.entries(perDay)) {
    const [agent, day] = k.split('|')
    await d.store.recordDelivered(agent, day, cents)
  }
  // 3. Frequency over the last 7 days per ad (tired check).
  const fq = await d.graph.all(`${s.ad_account_id}/insights`, { level: 'ad', date_preset: 'last_7d', fields: 'ad_id,frequency', limit: 500 })
  const freq7 = Object.fromEntries(fq.map(r => [String(r.ad_id), Number(r.frequency) || null]))
  // 4. Scores across all agents (state-adjusted), saved for Admin › Creatives; clear winners are marked.
  const hist = await d.store.insightsBetween(ymd(now - s.baseline_days * DAY_MS), today)
  const agents = await d.store.agentStates()
  const booked = await d.store.bookedByAd(ymd(now - s.baseline_days * DAY_MS))
  const sc = scoreAll({ runs, rows: hist, booked, agents, s })
  await d.store.saveScores(sc.creatives)
  const creatives = await d.store.creatives(true)
  for (const c of creatives) if (c.status === 'testing' && sc.creatives[c.id]?.verdict === 'winner') await d.store.setCreativeStatus(c.id, 'winner')
  // 5. Swap proposals (one per agent at most, never within swap_min_days).
  const camps = await d.store.activeCampaigns()
  const openSwaps = new Set((await d.store.swapsToMake(true)).map(w => w.agent_id))
  const statusOf = Object.fromEntries(creatives.map(c => [c.id, c.status]))
  const live = []
  for (const cp of camps) {
    const run = runs.find(r => r.agent_id === cp.agent_id && r.ad_id === cp.live_ad_id && !r.stopped_at)
    if (!run) continue
    const rs = hist.filter(r => r.ad_id === run.ad_id)
    live.push({
      agent_id: cp.agent_id, states: agents[cp.agent_id]?.states || [], run, stats: sc.runs[run.id], seven: sevenDay(rs, sc.baselines[cp.agent_id], s, today),
      freq7: freq7[run.ad_id] ?? null, lastSwapAt: cp.last_swap_at, creativeStatus: statusOf[run.creative_id], openSwap: openSwaps.has(cp.agent_id),
    })
  }
  const props = proposeSwaps(live, { creatives: creatives.filter(c => c.status !== 'retired'), runs, scores: sc.creatives }, s, now)
  for (const p of props) {
    await d.store.proposeSwap({ ...p, status: s.swap_mode === 'auto' ? 'approved' : 'proposed' })
    if (s.swap_mode !== 'auto') await d.store.alert('meta_swap_ready', 'A creative swap is ready', p.why, `meta-swap-ready:${p.agent_id}:${today}`)
  }
  // 6. The account's own spending limit (Brayden's backstop): warn at 80%.
  const act = await d.graph.get(s.ad_account_id, { fields: 'name,account_status,currency,amount_spent,spend_cap,timezone_name' })
  const account = { name: act.name, status: act.account_status, currency: act.currency, tz: act.timezone_name, spent_cents: Number(act.amount_spent || 0), cap_cents: Number(act.spend_cap || 0) }
  await d.store.saveSettings({ account })
  if (account.cap_cents > 0 && account.spent_cents >= 0.8 * account.cap_cents) {
    await d.store.alert('meta_account_limit', 'Ad account at 80% of its spending limit', 'Raise it in Meta Billing before it stops every campaign.', `meta-cap:${today}`)
  }
  return { insights: rows.length, days: Object.keys(perDay).length, swaps: props.length }
}

// ── check (read-only; works with the switch off) ─────────────────────────────────────────────────────────────────
export async function check(d) {
  const raw = await d.store.settings()
  const s = settingsOf(raw)
  const out = { token: false, account: null, page: null, pixel: null, template: null, regions: 0, missing: [], drift: [] }
  for (const k of ['ad_account_id', 'page_id', 'pixel_id', 'template_campaign_id']) if (!s[k]) out.missing.push(k)
  try {
    await d.graph.get('me', { fields: 'id,name' })
    out.token = true
  } catch (e) {
    await d.store.saveSettings({ token_ok: false, token_checked_at: new Date(d.now()).toISOString() })
    return { ...out, error: `Token: ${errText(e)}` }
  }
  const errs = []
  const tryGet = async (label, fn) => { try { return await fn() } catch (e) { errs.push(`${label}: ${errText(e)}`); return null } }
  if (s.ad_account_id) {
    const a = await tryGet('Ad account', () => d.graph.get(s.ad_account_id, { fields: 'name,account_status,currency,amount_spent,spend_cap,timezone_name' }))
    if (a) out.account = { name: a.name, status: a.account_status, currency: a.currency, tz: a.timezone_name, spent_cents: Number(a.amount_spent || 0), cap_cents: Number(a.spend_cap || 0) }
  }
  if (s.page_id) out.page = (await tryGet('Page', () => d.graph.get(s.page_id, { fields: 'name' })))?.name ?? null
  if (s.pixel_id) out.pixel = (await tryGet('Pixel', () => d.graph.get(s.pixel_id, { fields: 'name' })))?.name ?? null
  if (s.template_campaign_id) {
    out.template = await tryGet('Template', async () => {
      const campaign = await d.graph.get(s.template_campaign_id, { fields: TEMPLATE_FIELDS.campaign })
      const sets = await d.graph.get(`${s.template_campaign_id}/adsets`, { fields: TEMPLATE_FIELDS.adset, limit: 5 })
      const adset = sets?.data?.[0] || null
      const ads = adset ? await d.graph.get(`${adset.id}/ads`, { fields: TEMPLATE_FIELDS.ad, limit: 5 }) : null
      return { campaign, adset, ad: ads?.data?.[0] || null, adsets: sets?.data?.length || 0, ads: ads?.data?.length || 0 }
    })
  }
  // State → Meta region key, from Meta's own location search.
  const geo = await tryGet('Regions', () => d.graph.get('search', { type: 'adgeolocation', location_types: ['region'], country_code: 'US', limit: 100 }))
  if (geo?.data) {
    const rows = []
    for (const g of geo.data) {
      const st = STATE_NAMES[String(g.name).toLowerCase()]
      if (st && g.country_code === 'US') rows.push({ state: st, key: String(g.key), name: g.name })
    }
    await d.store.saveRegionKeys(rows)
    out.regions = rows.length
  }
  // Drift: each agent campaign's key settings against the template.
  if (out.template) {
    for (const cp of await d.store.allCampaigns()) {
      if (!cp.campaign_id || !cp.adset_id) continue
      const got = await tryGet(`Campaign ${cp.campaign_id}`, async () => ({
        campaign: await d.graph.get(cp.campaign_id, { fields: TEMPLATE_FIELDS.campaign }),
        adset: await d.graph.get(cp.adset_id, { fields: TEMPLATE_FIELDS.adset }),
      }))
      if (got) for (const x of templateDrift(out.template, got)) out.drift.push({ agent_id: cp.agent_id, ...x })
    }
  }
  await d.store.saveSettings({
    token_ok: true, token_checked_at: new Date(d.now()).toISOString(), account: out.account,
    template: out.template ? { ...out.template, drift: out.drift, page: out.page, pixel: out.pixel } : null,
    template_checked_at: out.template ? new Date(d.now()).toISOString() : null,
  })
  return { ...out, errors: errs }
}

export const TEMPLATE_FIELDS = {
  campaign: 'id,name,objective,status,special_ad_categories,special_ad_category_country,buying_type,bid_strategy,daily_budget,lifetime_budget,spend_cap,is_adset_budget_sharing_enabled',
  adset: 'id,name,status,optimization_goal,billing_event,promoted_object,attribution_spec,destination_type,bid_strategy,bid_amount,pacing_type,targeting,start_time,end_time',
  ad: 'id,name,status,tracking_specs,conversion_domain,creative{id,call_to_action_type,object_story_spec,url_tags}',
}
