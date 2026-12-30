// P1205 — #🎉-wins clean-up and the name-alert pause, run by the bot (it holds the Discord keys).
// Bot state 'p1205_wins' (team_bot_state):
//   * test   — on start the bot posts ONE test card message in #🤴-leaders-chat for Brayden (full card + one with no
//              carrier that drafts Immediately). {test_delete:true} takes it down.
//   * plan   — on start (and {replan:true}) it only LISTS #wins (what it would delete) and every bot/webhook post in the
//              server that still talks about the old format (Product, Annual Premium, "turns on"), full text.
//   * go     — {go:true}: new info post (pinned) first, then every approved deal so far, oldest first, as cards, silent
//              (no pings, no sound); only then the old posts come down. Progress is saved, so a restart picks up.
//              Then it checks the channel: info pinned and first, the cards in order, none of the old ones left.
//   * edits  — [{channel, id, content?, embeds?}]: edit our own webhook posts elsewhere (once each).
// And once, while name alerts are off: the "unnamed number" alerts already in #🤴-leaders-chat come down.
import { rpc, discord, TEAM } from './services.js'
import { health, note, winsGate } from './deals.js'
import { cardBody, infoBody, isInfoPost, winCard, draftField } from './cards.js'
import { SWITCH, alertsSwitch } from './leaders.js'

const KEY = 'p1205_wins'
const env = k => (process.env[k] || '').trim()
const iso = ms => new Date(ms).toISOString()
const hookIdOf = url => (String(url).match(/webhooks\/(\d+)\//) || [])[1] || null
const OLD_FORMAT = /\bproduct\b|annual premium|living promise|turns on as soon|as soon as our deal bot/i
const ALERT_TEXT = /^(🆕 \*\*New deal from an unnamed number|🆕 \*\*No name yet|⏰ \*\*Still no name)/u
const get = () => rpc('team_bot_state_get', { p_key: KEY }).then(v => v || {})
const put = v => rpc('team_bot_state_put', { p_key: KEY, p_value: v })

// ── Pure (tested) ───────────────────────────────────────────────────────────────────────────────────────────────────
// Which #wins messages are ours (come down in the rebuild)? Ours = the wins webhook, any webhook of this app, the bot.
export function oursIn(msgs, { winsHookId, appId, botId, keep = [] }) {
  return msgs.filter(m => !keep.includes(m.id) && (
    (m.webhook_id && (m.webhook_id === winsHookId || (m.application_id && m.application_id === appId))) ||
    (m.webhook_id && /saint\s*imperial/i.test(m.author?.username || '')) ||
    (!m.webhook_id && m.author?.id === botId)))
}
// After the rebuild: our posts in the channel, oldest first, must be exactly [info, ...cards in order]; info pinned.
export function checkWins(msgs, pins, { infoId, cardIds, winsHookId, appId, botId }) {
  const ours = oursIn(msgs, { winsHookId, appId, botId }).map(m => m.id)
  const want = [infoId, ...cardIds]
  const bad = []
  if (ours.length !== want.length || ours.some((id, i) => id !== want[i])) bad.push(`order/extra: have ${ours.length}, want ${want.length}`)
  if (!pins.includes(infoId)) bad.push('info not pinned')
  return bad
}
const textOf = m => [m.content, ...(m.embeds || []).flatMap(e => [e.title, e.description, ...(e.fields || []).flatMap(f => [f.name, f.value])])].filter(Boolean).join('\n')
export const oldFormat = m => OLD_FORMAT.test(textOf(m))

// ── Discord (raw REST) ──────────────────────────────────────────────────────────────────────────────────────────────
async function allMessages(rest, channelId) {
  const out = []
  let before
  for (;;) {
    const q = new URLSearchParams({ limit: '100', ...(before ? { before } : {}) })
    const page = await rest.get(`/channels/${channelId}/messages`, { query: q })
    out.push(...page)
    if (page.length < 100) break
    before = page[page.length - 1].id
  }
  return out.reverse()   // oldest first
}
const channelOf = async url => (await (await fetch(url, { signal: AbortSignal.timeout(15000) })).json()).channel_id
const ctxOf = client => ({ winsHookId: hookIdOf(env('DISCORD_WINS_WEBHOOK')), appId: client.application?.id || client.user.id, botId: client.user.id })

// ── The test card ───────────────────────────────────────────────────────────────────────────────────────────────────
// Built from two real deals (so the time is the real WhatsApp post time): one with every item, one with a blank (no
// carrier) or that drafts Immediately. v3 puts two long names on them to check the width. Bump TEST_V to replace the
// test post (the old one is deleted first).
export const TEST_V = 3
export const TEST_NAMES = ['Christopher Washington', 'Michael Montgomery-Johnson']
export function testBody(wins = []) {
  const full = wins.find(w => w.carrier && w.draft) || { name: 'Isaiah', ap: 489.6, draft: '2026-12-28', carrier: 'Ethos', posted_at: new Date().toISOString() }
  const other = wins.find(w => w !== full && (!w.carrier || draftField(w.draft, w.posted_at) === 'Immediately')) ||
    { name: 'selena l', ap: 3534.24, draft: null, carrier: null, posted_at: new Date().toISOString() }
  return {
    content: '🧪 **Test: the new #wins card, v3** (P1205). No big logo, long test names on two real deals (one with everything, one with a blank). I\'ll delete this once you\'ve looked.',
    embeds: [winCard({ ...full, name: TEST_NAMES[0] }), winCard({ ...other, name: TEST_NAMES[1] })],
    flags: 1 << 12,
  }
}

// ── 1. The list ─────────────────────────────────────────────────────────────────────────────────────────────────────
async function plan(client) {
  const rest = client.rest
  const ctx = ctxOf(client)
  const winsCh = await channelOf(env('DISCORD_WINS_WEBHOOK'))
  const msgs = await allMessages(rest, winsCh)
  const pins = (await rest.get(`/channels/${winsCh}/pins`).catch(() => [])).map(m => m.id)
  const ours = new Set(oursIn(msgs, ctx).map(m => m.id))
  const items = msgs.filter(m => m.type === 0 || m.type === 19 || m.type === 20).map(m => ({
    id: m.id, author: m.author?.username, ours: ours.has(m.id), pinned: pins.includes(m.id),
    first: (m.content || m.embeds?.[0]?.title || m.embeds?.[0]?.description || '').split('\n')[0].slice(0, 80),
  }))
  const wins = (await rpc('team_bot_posted_wins', { p_team: TEAM(), p_days: 365 })) || []
  // Every other post of ours in the server that still describes the old win format (full text, for the edit list)
  const texts = []
  const channels = await rest.get(`/guilds/${env('DISCORD_GUILD_ID')}/channels`)
  for (const ch of channels.filter(c => c.type === 0 || c.type === 5)) {
    if (ch.id === winsCh) continue
    const list = await allMessages(rest, ch.id).catch(() => [])
    for (const m of list) {
      if (!(m.webhook_id || m.author?.id === ctx.botId) || !oldFormat(m)) continue
      texts.push({ channel: ch.id, name: ch.name, id: m.id, webhook: m.webhook_id || null, content: m.content,
        embeds: (m.embeds || []).map(e => ({ title: e.title, description: e.description, fields: e.fields })) })
    }
  }
  return { planned_at: iso(Date.now()), channel: winsCh, items, delete: items.filter(i => i.ours).length,
    keep: items.filter(i => !i.ours).length, cards: wins.length, texts }
}

// ── 2. The rebuild ──────────────────────────────────────────────────────────────────────────────────────────────────
async function rebuild(client, st) {
  const rest = client.rest
  const ctx = ctxOf(client)
  const ch = st.plan.channel
  const r = st.rebuild || { posted: {}, deleted: 0 }
  const save = () => put({ ...st, rebuild: r })
  const wins = r.wins || ((await rpc('team_bot_posted_wins', { p_team: TEAM(), p_days: 365 })) || [])
    .sort((a, b) => Date.parse(a.posted_at) - Date.parse(b.posted_at))
  r.wins = wins.map(w => ({ ...w }))
  // info post first, pinned, the "pinned a message" line taken out
  if (!r.info) { r.info = await discord.postWin(infoBody()); await save() }
  if (!r.pinned) {
    await rest.put(`/channels/${ch}/pins/${r.info}`)
    const recent = await rest.get(`/channels/${ch}/messages`, { query: new URLSearchParams({ limit: '10' }) })
    for (const s of recent.filter(x => x.type === 6)) await rest.delete(`/channels/${ch}/messages/${s.id}`).catch(() => {})
    r.pinned = true; await save()
  }
  // every approved deal so far, oldest first, silent
  for (const w of r.wins) {
    if (r.posted[w.id]) continue
    const id = await discord.postWin(cardBody(w, { silent: true }))
    r.posted[w.id] = id
    await rpc('team_win_discord', { p_win: w.id, p_message: id, p_state: 'posted', p_name: w.name })
    await save()
  }
  // only now: the old posts come down (ours only; people's messages and other apps stay)
  const keep = [r.info, ...Object.values(r.posted)]
  const old = oursIn(await allMessages(rest, ch), { ...ctx, keep })
  for (const m of old) {
    await rest.delete(`/channels/${ch}/messages/${m.id}`).catch(e => { if (e.status !== 404) throw e })
    r.deleted++
    await save()
  }
  // check
  const after = await allMessages(rest, ch)
  const pins = (await rest.get(`/channels/${ch}/pins`)).map(m => m.id)
  const bad = checkWins(after, pins, { ...ctx, infoId: r.info, cardIds: r.wins.map(w => r.posted[w.id]) })
  if (!after.some(m => m.id === r.info && isInfoPost(m))) bad.push('info post unreadable')
  if (bad.length) throw new Error('wins check failed: ' + bad.join('; '))
  return { info: r.info, cards: r.wins.length, deleted: r.deleted, at: iso(Date.now()) }
}

// ── 3. Edits to our posts elsewhere ─────────────────────────────────────────────────────────────────────────────────
async function applyEdits(client, st) {
  const done = st.edits_done || {}
  for (const e of st.edits || []) {
    if (done[e.id]) continue
    const m = await client.rest.get(`/channels/${e.channel}/messages/${e.id}`)
    const body = { ...(e.content !== undefined ? { content: e.content } : {}), ...(e.embeds ? { embeds: e.embeds } : {}), allowed_mentions: { parse: [] } }
    if (m.webhook_id) {
      const hooks = await client.rest.get(`/channels/${e.channel}/webhooks`)
      const h = hooks.find(x => x.id === m.webhook_id && x.token)
      if (!h) throw new Error(`edit ${e.id}: not one of our webhooks`)
      await client.rest.patch(`/webhooks/${h.id}/${h.token}/messages/${e.id}`, { body, auth: false })
    } else if (m.author?.id === client.user.id) await client.rest.patch(`/channels/${e.channel}/messages/${e.id}`, { body })
    else throw new Error(`edit ${e.id}: not ours`)
    done[e.id] = iso(Date.now())
    await put({ ...st, edits_done: done })
  }
}

// ── 4. Alerts paused: take down the ones already posted (once) ──────────────────────────────────────────────────────
export async function clearAlertPosts(client) {
  const sw = await alertsSwitch()
  if (sw.on || sw.cleaned_at) return null
  const rest = client.rest
  const ids = new Set()
  const alerts = (await rpc('team_bot_state_get', { p_key: 'unnamed_alerts' })) || {}
  const leadersHook = hookIdOf(env('DISCORD_LEADERS_WEBHOOK'))
  const ch = await channelOf(env('DISCORD_LEADERS_WEBHOOK'))
  for (const m of await allMessages(rest, ch)) {
    const ours = m.author?.id === client.user.id || (m.webhook_id && (m.webhook_id === leadersHook || /saint\s*imperial/i.test(m.author?.username || '')))
    if (ours && ALERT_TEXT.test(m.content || '')) ids.add(m.id)
  }
  for (const a of Object.values(alerts)) if (a?.ref?.id) ids.add(a.ref.id)
  let n = 0
  for (const id of ids) {
    await rest.delete(`/channels/${ch}/messages/${id}`).then(() => n++, e => { if (e.status !== 404) throw e })
  }
  await rpc('team_bot_state_put', { p_key: 'unnamed_alerts', p_value: {} })   // fresh start: alerts can fire again once on
  const now = await alertsSwitch()
  await rpc('team_bot_state_put', { p_key: SWITCH, p_value: { ...now, on: !!now.on, cleaned_at: iso(Date.now()), cleaned: n } })
  return n
}

// ── 5. P1282: the pinned post says "Submit a deal" (once, bot state 'p1282_wins_post' = { go: true }) ─────────────────
export async function pinnedWords(client) {
  const key = 'p1282_wins_post'
  const st = (await rpc('team_bot_state_get', { p_key: key })) || {}
  if (!st.go || st.done_at) return null
  try {
    const ch = await channelOf(env('DISCORD_WINS_WEBHOOK'))
    const ours = (await client.rest.get(`/channels/${ch}/pins`)).filter(isInfoPost)
    if (ours.length !== 1) throw new Error(`${ours.length} pinned posts with that title`)
    await discord.editWin(ours[0].id, infoBody({ submit: true }))
    const now = await client.rest.get(`/channels/${ch}/messages/${ours[0].id}`)
    await rpc('team_bot_state_put', { p_key: key, p_value: { ...st, done_at: iso(Date.now()), id: ours[0].id, says: now.embeds?.[0]?.description } })
  } catch (e) { await rpc('team_bot_state_put', { p_key: key, p_value: { ...st, go: false, error: String(e.message).slice(0, 300) } }); throw e }
}

// ── The tick (every 2 min from discordBot.js) ───────────────────────────────────────────────────────────────────────
let busy = false
export async function winsTick(client) {
  if (busy || !client?.isReady?.()) return
  busy = true
  try {
    const cleared = await clearAlertPosts(client).catch(e => { note(e, 'alert clean-up'); return null })
    if (cleared != null) console.log(`P1205: took down ${cleared} name-alert posts`)
    await pinnedWords(client).catch(e => note(e, 'p1282 pinned post'))
    let st = await get()
    if (!st.test || (st.test.v || 1) < TEST_V) {
      if (st.test?.id && !st.test.deleted_at) await discord.leadersDelete(st.test.id)
      const wins = (await rpc('team_bot_posted_wins', { p_team: TEAM(), p_days: 365 })) || []
      const id = await discord.leadersPost(testBody(wins))
      st = { ...st, test: { id, v: TEST_V, posted_at: iso(Date.now()) } }; await put(st)
    } else if (st.test_delete && st.test.id && !st.test.deleted_at) {
      await discord.leadersDelete(st.test.id)
      st = { ...st, test: { ...st.test, deleted_at: iso(Date.now()) } }; await put(st)
    }
    if (st.edits?.length) await applyEdits(client, st).catch(e => note(e, 'p1205 edits'))
    st = await get()
    if (st.result && !st.replan) { health.wins_job = `done ${st.result.at}: ${st.result.cards} cards, ${st.result.deleted} old posts down`; return }
    if (st.error && !st.retry) { health.wins_job = 'stopped: ' + st.error; return }
    if (!st.plan || st.replan) {
      const p = await plan(client)
      const { replan, result, ...rest } = st
      await put({ ...rest, plan: p, rebuild: null, error: null })
      health.wins_job = `listed: ${p.delete} old posts to take down, ${p.keep} left alone, ${p.cards} cards, ${p.texts.length} old-format posts elsewhere; waiting for go`
      return
    }
    if (!st.go) { health.wins_job = `listed ${st.plan.delete} to take down, ${st.plan.cards} cards; waiting for go`; return }
    let release
    winsGate.wait = new Promise(res => { release = res })
    try {
      health.wins_job = 'rebuilding #wins'
      const result = await rebuild(client, { ...st, error: null, retry: false })
      const fin = await get()
      await put({ ...fin, result, error: null, retry: false })
      health.wins_job = `done ${result.at}: ${result.cards} cards, ${result.deleted} old posts down`
    } finally { winsGate.wait = null; release() }
  } catch (e) {
    note(e, 'p1205 wins')
    const st = await get().catch(() => ({}))
    await put({ ...st, error: String(e.message).slice(0, 300), retry: false }).catch(() => {})
    health.wins_job = 'stopped: ' + String(e.message).slice(0, 120)
  } finally { busy = false }
}
