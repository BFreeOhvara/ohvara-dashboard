// P1119 — Admin › Ads and Admin › Creatives, as plain logic (no React). The rules are the edge function's own file
// (supabase/functions/meta-ads/rules.js), re-exported here so the admin pages and the engine never disagree. The
// network only goes through the `db` handed in (the supabase client), so node --test can fake it; the real binding is
// src/hooks/metaAdsReal.js. Admin pages only: agents never see these words (their card is template/FreshLeads1119.jsx).
import { batchPrompts, settingsOf, DEFAULTS } from '../../supabase/functions/meta-ads/rules.js'
export * from '../../supabase/functions/meta-ads/rules.js'

export const BUCKET = 'ad-creatives'
export const IMAGE_MAX_BYTES = 10 * 1024 * 1024
const IMAGE_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png' }

// supabase.functions.invoke with the refusal's own words (it hides the body behind error.context).
async function invoke(db, fn, body) {
  const { data, error } = await db.functions.invoke(fn, { body })
  if (!error) return data
  let payload = null
  try { payload = await error.context?.json() } catch { /* not JSON */ }
  throw new Error(payload?.error || error.message || 'Request failed')
}
async function rpc(db, fn, args) {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw new Error(error.message || 'Something went wrong. Try again.')
  return data
}

export const imageExt = file => IMAGE_TYPES[file?.type] || null
// Why an image can't be used, or null.
export function imageProblem(file) {
  if (!file) return 'Pick an image first.'
  if (!imageExt(file)) return 'Use a JPG or PNG image.'
  if (file.size > IMAGE_MAX_BYTES) return 'The image is over 10 MB.'
  return null
}
const newId = () => globalThis.crypto.randomUUID()
export const imagePath = (file, id = newId()) => `${id}.${imageExt(file)}`

export const metaApi = db => ({
  load: () => rpc(db, 'admin_meta_ads'),
  saveSettings: p => rpc(db, 'admin_meta_settings_save', { p }),
  setLive: on => rpc(db, 'admin_meta_live_set', { p_on: on }),
  saveCreative: p => rpc(db, 'admin_creative_save', { p }),
  setStatus: (id, status) => rpc(db, 'admin_creative_status', { p_id: id, p_status: status }),
  decideSwap: (id, ok) => rpc(db, 'admin_swap_decide', { p_id: id, p_ok: ok }),
  retry: agentId => rpc(db, 'admin_meta_retry', { p_agent: agentId }),
  check: () => invoke(db, 'meta-ads', { action: 'check' }),
  sync: () => invoke(db, 'meta-ads', { action: 'tick' }),
  // The image goes to the private bucket first; admin_creative_save then records its path.
  async upload(file, id) {
    const bad = imageProblem(file)
    if (bad) throw new Error(bad)
    const path = imagePath(file, id)
    const { error } = await db.storage.from(BUCKET).upload(path, file, { upsert: false, contentType: file.type })
    if (error) throw new Error(error.message || 'The upload failed. Try again.')
    return path
  },
  // Private bucket: short-lived signed links, one call for the whole grid. { [path]: url }
  async imageUrls(paths) {
    if (!paths.length) return {}
    const { data, error } = await db.storage.from(BUCKET).createSignedUrls(paths, 3600)
    if (error) throw new Error(error.message || 'Images did not load')
    return Object.fromEntries((data || []).filter(x => x.signedUrl).map(x => [x.path, x.signedUrl]))
  },
})

// ── Numbers ───────────────────────────────────────────────────────────────────────────────────────────────────────
export const usd = (cents, withCents = false) => {
  if (cents == null || Number.isNaN(Number(cents))) return '—'
  const v = Number(cents) / 100
  return `$${v.toLocaleString('en-US', { minimumFractionDigits: withCents ? 2 : 0, maximumFractionDigits: withCents ? 2 : 0 })}`
}
export const perLead = (spendCents, leads) => (Number(leads) > 0 ? Math.round(Number(spendCents) / Number(leads)) : null)
export const idx = v => (v == null ? '—' : Number(v).toFixed(2))
export const ctrPct = v => (v == null ? '—' : `${(Number(v) * 100).toFixed(2)}%`)
export const when = iso => (iso ? new Date(iso).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : '—')

// Ads Manager link for one campaign.
export function adsManagerUrl(account, campaignId) {
  const act = String(account || '').replace(/\D/g, '')
  if (!act || !campaignId) return null
  return `https://adsmanager.facebook.com/adsmanager/manage/campaigns?act=${act}&selected_campaign_ids=${encodeURIComponent(campaignId)}`
}

// The account's spending limit (from the last Check connection): spent vs cap, warn at 80%.
export function limitBar(account) {
  const cap = Number(account?.cap_cents || 0)
  const spent = Number(account?.spent_cents || 0)
  if (!cap) return { spent, cap: 0, pct: null, warn: false }
  const pct = Math.min(100, Math.round((spent / cap) * 100))
  return { spent, cap, pct, warn: spent >= 0.8 * cap }
}

// ── Campaign rows ─────────────────────────────────────────────────────────────────────────────────────────────────
const STATUS = { active: ['Active', 'green'], paused: ['Paused', 'mute'], error: ['Error', 'warn'], creating: ['Creating', 'blue'] }
export const campaignStatus = c => (c?.status && STATUS[c.status]) || ['Not made', 'outline']
// Room left under the campaign's spend limit (what the agent has paid for) before it stops.
export const capHeadroom = c => (c?.spend_cap_cents == null ? null : Math.max(0, Number(c.spend_cap_cents) - Number(c.spend_cents || 0)))

// ── Connection + template ─────────────────────────────────────────────────────────────────────────────────────────
export const CONNECTION_FIELDS = [
  ['ad_account_id', 'Ad account ID', 'act_ then digits', /^act_[0-9]{5,25}$/],
  ['page_id', 'Page ID', 'Digits only', /^[0-9]{5,25}$/],
  ['pixel_id', 'Pixel ID', 'Digits only', /^[0-9]{5,25}$/],
  ['template_campaign_id', 'Template campaign ID', 'The paused KINWARD TEMPLATE campaign', /^[0-9]{5,25}$/],
]
export function connectionPatch(draft) {
  const p = {}
  for (const [k, label, , re] of CONNECTION_FIELDS) {
    let v = String(draft[k] ?? '').trim()
    if (k === 'ad_account_id' && /^[0-9]+$/.test(v)) v = `act_${v}`
    if (v && !re.test(v)) return { error: `${label} doesn't look right.` }
    p[k] = v
  }
  return { patch: p }
}

const at = (o, path) => path.split('.').reduce((v, k) => (v == null ? v : v[k]), o)
const shown = v => {
  if (v == null || v === '') return '—'
  if (Array.isArray(v)) return v.length ? v.map(x => (typeof x === 'object' ? JSON.stringify(x) : String(x))).join(', ') : 'None'
  if (typeof v === 'object') return JSON.stringify(v)
  return String(v)
}
// The template, readably: [section, [[label, value]...]]. tpl = settings.template (or a check's template).
export function templateRows(tpl) {
  if (!tpl) return []
  const t = at(tpl, 'adset.targeting') || {}
  const age = t.age_min || t.age_max ? `${t.age_min ?? '?'} to ${t.age_max ?? '?'}` : null
  const placements = [shown(t.publisher_platforms), t.facebook_positions ? `Facebook: ${shown(t.facebook_positions)}` : null].filter(x => x && x !== '—').join(' · ')
  return [
    ['Campaign', [
      ['Name', at(tpl, 'campaign.name')], ['Objective', at(tpl, 'campaign.objective')], ['Special ad categories', at(tpl, 'campaign.special_ad_categories')],
      ['Buying type', at(tpl, 'campaign.buying_type')], ['Bid strategy', at(tpl, 'campaign.bid_strategy')],
    ]],
    ['Ad set', [
      ['Optimization goal', at(tpl, 'adset.optimization_goal')], ['Billing event', at(tpl, 'adset.billing_event')], ['Promoted object', at(tpl, 'adset.promoted_object')],
      ['Attribution', at(tpl, 'adset.attribution_spec')], ['Placements', placements || null], ['Age', age],
      ['Advantage audience', at(tpl, 'adset.targeting.targeting_automation')],
    ]],
    ['Ad', [
      ['Call to action', at(tpl, 'ad.creative.call_to_action_type')], ['URL tags', at(tpl, 'ad.creative.url_tags')],
      ['Page', tpl.page], ['Pixel', tpl.pixel],
    ]],
  ].map(([h, rows]) => [h, rows.map(([l, v]) => [l, shown(v)])])
}

// ── Rules settings ────────────────────────────────────────────────────────────────────────────────────────────────
// [key, label, kind, min, max, hint]. kind: dollars (stored in cents), pct (stored 0–1), num, int.
export const RULE_FIELDS = [
  ['judge_mult', 'Judge after (× target cost per lead)', 'num', 1, 20, 'A creative is judged only after this much spend'],
  ['target_cpl_cents', 'Target cost per lead', 'dollars', 1, 1000],
  ['loser_index', 'Loser at lead index or under', 'num', 0.1, 1],
  ['winner_index', 'Winner at lead index or over', 'num', 1, 5],
  ['winner_min_agents', 'Winner needs agents judged', 'int', 1, 50],
  ['winner_min_leads', 'Winner needs leads', 'int', 1, 1000],
  ['tired_ratio', 'Tired at % of its best 7 days', 'pct', 10, 100],
  ['tired_freq', 'Tired at 7-day frequency', 'num', 1, 20],
  ['swap_min_days', 'Days between swaps (per agent)', 'int', 1, 60],
  ['purchase_value_cents', 'Sale value sent back', 'dollars', 0, 100000, 'The value on the Purchase event'],
]
export const SWAP_MODES = [{ key: 'approve', label: 'Approve each swap' }, { key: 'auto', label: 'Automatic' }]

export function rulesDraft(settings) {
  const s = settingsOf(settings)
  const out = { swap_mode: s.swap_mode }
  for (const [k, , kind] of RULE_FIELDS) {
    const v = Number(s[k] ?? DEFAULTS[k])
    out[k] = String(kind === 'dollars' ? v / 100 : kind === 'pct' ? Math.round(v * 100) : v)
  }
  return out
}
export function rulesPatch(draft) {
  const p = { swap_mode: draft.swap_mode === 'auto' ? 'auto' : 'approve' }
  for (const [k, label, kind, min, max] of RULE_FIELDS) {
    const raw = String(draft[k] ?? '').trim()
    const v = Number(raw)
    if (raw === '' || !Number.isFinite(v) || v < min || v > max || (kind === 'int' && !Number.isInteger(v))) {
      return { error: `${label}: ${kind === 'dollars' ? '$' : ''}${min} to ${kind === 'dollars' ? '$' : ''}${max}${kind === 'pct' ? '%' : ''}${kind === 'int' ? ', whole number' : ''}.` }
    }
    p[k] = kind === 'dollars' ? Math.round(v * 100) : kind === 'pct' ? Math.round(v) / 100 : v
  }
  return { patch: p }
}

// ── Creatives ─────────────────────────────────────────────────────────────────────────────────────────────────────
export const CREATIVE_RULES = 'Premium, no people, mortgage protection only, no prices or approval promises, nothing that says we know the viewer’s age, money or health.'
export const TEXT_LIMITS = { name: 80, headline: 60, headlineRec: 40, primary_text: 600, description: 60, angle: 40 }
export const CREATIVE_STATUS = { testing: ['Testing', 'blue'], winner: ['Winner', 'green'], tired: ['Tired', 'warn'], retired: ['Retired', 'mute'] }
export const VERDICT_WORD = { testing: 'Still testing', winner: 'Winner', loser: 'Losing', tired: 'Tired' }
export const EMPTY_CREATIVE = { name: '', headline: '', primary_text: '', description: '', angle: '' }

// Why the text can't be saved, or null.
export function creativeProblem(d) {
  const L = TEXT_LIMITS
  const len = k => String(d[k] ?? '').trim().length
  if (!len('name')) return 'Give it a name.'
  if (len('name') > L.name) return `Name: ${L.name} characters at most.`
  if (!len('headline')) return 'Add a headline.'
  if (len('headline') > L.headline) return `Headline: ${L.headline} characters at most (${L.headlineRec} or under shows best).`
  if (!len('primary_text')) return 'Add the primary text.'
  if (len('primary_text') > L.primary_text) return `Primary text: ${L.primary_text} characters at most.`
  if (len('description') > L.description) return `Description: ${L.description} characters at most.`
  if (!len('angle')) return 'Add an angle tag (e.g. family home).'
  if (len('angle') > L.angle) return `Angle: ${L.angle} characters at most.`
  return null
}
export const creativeBody = d => ({
  name: d.name.trim(), headline: d.headline.trim(), primary_text: d.primary_text.trim(), description: (d.description || '').trim(), angle: d.angle.trim().toLowerCase(),
})

export const winnersOf = creatives => (creatives || []).filter(c => c.status === 'winner')
// The winning angles, best first: [{ angle, n, leads }].
export function anglesOf(winners) {
  const by = {}
  for (const w of winners) {
    const a = (by[w.angle] ||= { angle: w.angle, n: 0, leads: 0 })
    a.n += 1
    a.leads += Number(w.score?.leads || 0)
  }
  return Object.values(by).sort((x, y) => y.leads - x.leads || y.n - x.n)
}
// "Copy ChatGPT prompts for the next 10": the engine's batchPrompts, one blank line between prompts.
export const promptsText = winners => batchPrompts(winners).join('\n\n')

export const pendingSwaps = swaps => (swaps || []).filter(w => w.status === 'proposed')
export const SWAP_WORD = { proposed: 'Waiting', approved: 'Approved', making: 'Making', waiting: 'In review', done: 'Done', rejected: 'Skipped', failed: 'Failed' }
export const SWAP_TONE = { proposed: 'warn', approved: 'blue', making: 'blue', waiting: 'blue', done: 'green', rejected: 'mute', failed: 'warn' }
export const REASON_WORD = { loser: 'Losing', tired: 'Tired', retired: 'Retired' }

// P1134 — what's still missing, in words, from the saved settings (the Ads bar lists only these).
const ID_WORD = { ad_account_id: 'ad account ID', page_id: 'Page ID', pixel_id: 'Pixel ID', template_campaign_id: 'template campaign ID' }
export const missingIds = s => CONNECTION_FIELDS.map(([k]) => k).filter(k => !String(s?.[k] ?? '').trim())
const andList = xs => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs[xs.length - 1]}`)
export function missingLine(s) {
  const m = missingIds(s)
  return m.length ? `Add the ${andList(m.map(k => ID_WORD[k]))}` : ''
}
// The switch's refusal names all four IDs whatever is saved; say only what's actually missing.
export const liveRefusal = (msg, s) => (/^Add the ad account/.test(String(msg)) && missingLine(s) ? `${missingLine(s)} first.` : msg)
// A Check connection result in plain words: { ok, line, notes[] }.
export function checkSummary(chk) {
  if (!chk) return null
  if (chk.error) return { ok: false, line: `Not connected. ${chk.error}`, notes: [] }
  const parts = [chk.account?.name, chk.page && `${chk.page} page`, chk.pixel].filter(Boolean)
  const miss = chk.missing || []
  const notes = [...(miss.length ? [`Add the ${andList(miss.map(k => ID_WORD[k] || k))}.`] : []), ...(chk.errors || [])]
  const ok = !!chk.token && parts.length > 0 && !(chk.errors || []).length
  return { ok, line: parts.length ? `Connected: ${parts.join(' · ')}` : 'Token works, but nothing else was found yet.', notes }
}
