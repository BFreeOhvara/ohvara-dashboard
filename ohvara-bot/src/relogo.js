// P1201 — re-post every webhook message in the Saint Imperial Group server with the logo.
// A webhook message's picture is frozen when it's sent, so each one is posted again (same words, embeds, files, link
// buttons) as "Saint Imperial" with the logo, re-pinned if it was pinned, and only then is the old one deleted.
//
// Run by hand through bot state key 'relogo_all' (team_bot_state):
//   1. On start (and when {replan:true}) the bot only LISTS: permissions, every bot/webhook message per channel, what it
//      would re-post and what it leaves (other apps, the bot's own messages, #wins posts the brand job re-posts).
//   2. Set {go:true} → it re-posts one channel at a time, oldest first, and checks each channel before the next.
//      Progress is saved after every message, so a restart picks up where it stopped. Any failed check stops the run.
//   {include:[ids]} re-posts extra messages the list left out; {exclude:[ids]} leaves some alone.
import { rpc } from './services.js'
import { health, note } from './deals.js'
import { BRAND } from './schedule.js'

const KEY = 'relogo_all'
const env = k => (process.env[k] || '').trim()
const P = {   // permission bits
  ViewChannel: 1n << 10n, SendMessages: 1n << 11n, ManageMessages: 1n << 13n, ReadMessageHistory: 1n << 16n,
  ManageWebhooks: 1n << 29n, ManageGuild: 1n << 5n, ManageRoles: 1n << 28n, Administrator: 1n << 3n, PinMessages: 1n << 51n,
}
// Everything the bot needs (P1188's Manage Roles + this job). Re-authorising with this link updates the bot's role.
export const INVITE_PERMS = Object.entries(P).filter(([k]) => k !== 'Administrator').reduce((a, [, v]) => a | v, 0n)
const NEED_IN_CHANNEL = ['ViewChannel', 'ReadMessageHistory', 'ManageWebhooks', 'ManageMessages']
const TEXT = new Set([0, 5])            // text, announcement
const THREADS = new Set([10, 11, 12])   // announcement thread, public, private
const SUPPRESS_EMBEDS = 1 << 2, IS_CROSSPOST = 1 << 1, SUPPRESS_NOTIFICATIONS = 1 << 12
const hookIdOf = url => (String(url).match(/webhooks\/(\d+)\//) || [])[1] || null

// ── Pure helpers (tested) ───────────────────────────────────────────────────────────────────────────────────────────
// What to do with one message: 'repost' | a reason to leave it.
export function classify(m, { botId, appId, winsHookId, include = [], exclude = [] }) {
  if (exclude.includes(m.id)) return 'excluded'
  if (include.includes(m.id)) return 'repost'
  if (m.type !== 0 && m.type !== 20 && m.type !== 19) return 'system'
  if (!m.webhook_id && !m.author?.bot) return 'human'
  if (m.author?.id === botId || (m.webhook_id && m.webhook_id === appId)) return 'our bot (updates itself)'
  if (!m.webhook_id) return 'other app (bot user)'
  if (m.application_id && m.application_id !== appId) return 'other app'
  if ((m.flags || 0) & IS_CROSSPOST || m.message_reference?.guild_id && m.message_reference.guild_id !== m.guild_id) return 'followed from another server'
  if (winsHookId && m.webhook_id === winsHookId) return 'wins (brand job re-posts)'
  if (!/saint\s*imperial/i.test(m.author?.username || '')) return 'other webhook'
  if (m.poll || m.sticker_items?.length) return 'poll/sticker (cannot copy)'
  if ((m.components || []).some(row => (row.components || []).some(c => !(c.type === 2 && c.style === 5)))) return 'buttons (not links)'
  if (!m.content && !(m.embeds || []).length && !(m.attachments || []).length) return 'unreadable (Message Content intent off?)'
  return 'repost'
}

// The new post: same words, the rich embeds, link buttons, no pings, no notification sound.
export function copyBody(m) {
  const embeds = (m.embeds || []).filter(e => e.type === 'rich' || !e.type).map(e => {
    const { type, video, provider, ...rest } = e
    for (const k of ['image', 'thumbnail']) if (rest[k]) rest[k] = { url: rest[k].url }
    if (rest.author) rest.author = { name: rest.author.name, url: rest.author.url, icon_url: rest.author.icon_url }
    if (rest.footer) rest.footer = { text: rest.footer.text, icon_url: rest.footer.icon_url }
    return rest
  })
  return {
    content: m.content || '',
    embeds,
    components: m.components?.length ? m.components : undefined,
    username: BRAND.name,
    avatar_url: BRAND.avatar,
    allowed_mentions: { parse: [] },
    flags: SUPPRESS_NOTIFICATIONS | ((m.flags || 0) & SUPPRESS_EMBEDS),
  }
}

// Same words and the same number of embeds / files / button rows?
export function sameAs(oldM, newM) {
  const n = x => (x || []).length
  return (oldM.content || '') === (newM.content || '') &&
    n((oldM.embeds || []).filter(e => e.type === 'rich' || !e.type)) === n(newM.embeds) &&
    n(oldM.attachments) === n(newM.attachments) && n(oldM.components) === n(newM.components)
}

const firstLine = m => (m.content || m.embeds?.[0]?.title || m.embeds?.[0]?.description || (m.attachments?.[0]?.filename ?? '')).split('\n')[0].slice(0, 80)

// ── Discord calls (raw REST through discord.js) ─────────────────────────────────────────────────────────────────────
export async function allMessages(rest, channelId) {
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

function permsIn(guild, me, ch) {
  const everyone = guild.roles.find(r => r.id === guild.id)
  let p = BigInt(everyone?.permissions || 0)
  for (const r of guild.roles) if (me.roles.includes(r.id)) p |= BigInt(r.permissions)
  if (p & P.Administrator) return { all: true, p }
  const ow = ch.permission_overwrites || []
  const apply = o => { if (o) p = (p & ~BigInt(o.deny)) | BigInt(o.allow) }
  apply(ow.find(o => o.id === guild.id))
  let deny = 0n, allow = 0n
  for (const o of ow) if (o.type === 0 && me.roles.includes(o.id)) { deny |= BigInt(o.deny); allow |= BigInt(o.allow) }
  p = (p & ~deny) | allow
  apply(ow.find(o => o.type === 1 && o.id === me.user.id))
  return { all: false, p }
}
const has = (pp, k) => pp.all || !!(pp.p & P[k])

// ── 1. The list ─────────────────────────────────────────────────────────────────────────────────────────────────────
export async function planRelogo(client, st = {}) {
  const rest = client.rest
  const guildId = env('DISCORD_GUILD_ID')
  const botId = client.user.id
  const appId = client.application?.id || botId
  const [guild, me, channels] = await Promise.all([
    rest.get(`/guilds/${guildId}`), rest.get(`/guilds/${guildId}/members/${botId}`), rest.get(`/guilds/${guildId}/channels`),
  ])
  const missing = {}
  const gp = permsIn(guild, me, { permission_overwrites: [] })
  if (!has(gp, 'ManageGuild')) missing['(server)'] = ['ManageGuild (server icon)']
  const ctx = { botId, appId, winsHookId: hookIdOf(env('DISCORD_WINS_WEBHOOK')), include: st.include || [], exclude: st.exclude || [] }
  const list = []   // { channel, name, thread?, id, author, pinned, first, action }
  const seen = []   // every channel: type, what the bot lacks there, messages read
  const scan = async (ch, parent) => {
    const pp = permsIn(guild, me, parent || ch)
    const lack = NEED_IN_CHANNEL.filter(k => !has(pp, k))
    if (!has(pp, 'PinMessages') && !has(pp, 'ManageMessages')) lack.push('PinMessages')
    if (lack.length) missing[`#${ch.name}`] = lack
    const row = { name: ch.name, type: ch.type, lack, read: null }
    seen.push(row)
    if (!has(pp, 'ViewChannel') || !has(pp, 'ReadMessageHistory')) return
    const msgs = await allMessages(rest, ch.id)
    row.read = msgs.length
    const pins = new Set((await rest.get(`/channels/${ch.id}/pins`).catch(() => [])).map(m => m.id))
    for (const m of msgs) {
      const action = classify({ ...m, guild_id: guildId }, ctx)
      if (action === 'human' || action === 'system') continue
      list.push({ channel: (parent || ch).id, name: (parent || ch).name, thread: parent ? ch.id : undefined, id: m.id,
        author: m.author?.username, webhook: m.webhook_id || null, pinned: pins.has(m.id), first: firstLine(m), action })
    }
  }
  const textChannels = channels.filter(c => TEXT.has(c.type)).sort((a, b) => a.position - b.position)
  for (const c of channels.filter(c => !TEXT.has(c.type))) seen.push({ name: c.name, type: c.type, skipped: true })
  for (const ch of textChannels) await scan(ch).catch(e => { missing[`#${ch.name}`] = [...(missing[`#${ch.name}`] || []), 'read failed: ' + e.message.slice(0, 60)] })
  const active = await rest.get(`/guilds/${guildId}/threads/active`).catch(() => ({ threads: [] }))
  for (const th of active.threads || []) {
    const parent = channels.find(c => c.id === th.parent_id)
    if (parent && TEXT.has(parent.type) && THREADS.has(th.type)) await scan(th, parent).catch(e => note(e, 'relogo thread'))
  }
  const skippedTypes = channels.filter(c => c.type === 15 || c.type === 16).map(c => c.name)   // forum / media: not scanned
  const plan = {
    planned_at: new Date().toISOString(),
    missing, intent_ok: !list.some(x => x.action.startsWith('unreadable')),
    skipped_channel_types: skippedTypes,
    channels: seen,
    repost: list.filter(x => x.action === 'repost').length,
    items: list,
  }
  return plan
}

// ── 2. Re-post, one channel at a time ───────────────────────────────────────────────────────────────────────────────
async function channelHook(rest, channelId, appId, botId) {
  const hooks = await rest.get(`/channels/${channelId}/webhooks`)
  let h = hooks.find(x => x.token && (x.application_id === appId || x.user?.id === botId))
  if (!h) h = await rest.post(`/channels/${channelId}/webhooks`, { body: { name: BRAND.name }, reason: 'P1201 logo re-post' })
  return h
}

async function filesOf(m) {
  const files = []
  for (const a of m.attachments || []) {
    const r = await fetch(a.url, { signal: AbortSignal.timeout(30000) })
    if (!r.ok) throw new Error(`file ${a.filename} ${r.status}`)
    files.push({ name: a.filename, data: Buffer.from(await r.arrayBuffer()), contentType: a.content_type })
  }
  return files
}

export async function runRelogo(client, st) {
  const rest = client.rest
  const appId = client.application?.id || client.user.id
  const done = st.done || {}          // old id → new id
  const checked = st.checked || {}    // channel id → { n, at }
  const save = () => rpc('team_bot_state_put', { p_key: KEY, p_value: { ...st, done, checked } })
  const todo = st.plan.items.filter(x => x.action === 'repost' || (st.include || []).includes(x.id))
  const byChannel = [...new Set(todo.map(x => x.channel))]
  for (const chId of byChannel) {
    if (checked[chId]) continue
    const items = todo.filter(x => x.channel === chId)
    const hook = await channelHook(rest, chId, appId, client.user.id)
    for (const it of items) {
      const where = it.thread || chId
      const old = await rest.get(`/channels/${where}/messages/${it.id}`).catch(e => e.status === 404 ? null : Promise.reject(e))
      if (!done[it.id]) {
        if (!old) { done[it.id] = 'gone'; await save(); continue }
        const body = copyBody(old)
        const files = await filesOf(old)
        if (files.length) body.attachments = files.map((f, i) => ({ id: i, filename: f.name }))
        const q = new URLSearchParams({ wait: 'true', ...(it.thread ? { thread_id: it.thread } : {}) })
        const nu = await rest.post(`/webhooks/${hook.id}/${hook.token}`, { body, files: files.length ? files : undefined, query: q, auth: false })
        done[it.id] = nu.id
        await save()
        if (!sameAs(old, nu)) throw new Error(`#${it.name}: new post ${nu.id} doesn't match ${it.id}`)
      }
      const newId = done[it.id]
      if (newId === 'gone') continue
      if (old && it.pinned) {
        await rest.put(`/channels/${where}/pins/${newId}`).catch(async e => {
          if (e.code !== 30003) throw e                                   // too many pins: free the old one's slot first
          await rest.delete(`/channels/${where}/pins/${it.id}`); await rest.put(`/channels/${where}/pins/${newId}`)
        })
        // the "… pinned a message" line Discord adds: take it out so nobody gets a notice
        const recent = await rest.get(`/channels/${where}/messages`, { query: new URLSearchParams({ limit: '10' }) })
        for (const s of recent.filter(x => x.type === 6 && x.message_reference?.message_id === newId)) await rest.delete(`/channels/${where}/messages/${s.id}`).catch(() => {})
      }
      if (old) await rest.delete(`/channels/${where}/messages/${it.id}`)
    }
    // Check the channel before the next one: every new post there, same words, pinned if the old one was, old gone.
    const pins = new Set((await rest.get(`/channels/${chId}/pins`)).map(m => m.id))
    for (const it of items) {
      const newId = done[it.id]
      if (newId === 'gone') continue
      const where = it.thread || chId
      const nu = await rest.get(`/channels/${where}/messages/${newId}`)
      const oldStill = await rest.get(`/channels/${where}/messages/${it.id}`).then(() => true, e => e.status === 404 ? false : true)
      const bad = []
      if (nu.author?.username !== BRAND.name || !nu.author?.avatar) bad.push('name/avatar')
      if (nu.webhook_id !== hook.id) bad.push('author')
      if (!it.thread && it.pinned !== pins.has(newId)) bad.push('pin')
      if (oldStill) bad.push('old still there')
      if (bad.length) throw new Error(`#${it.name} check failed on ${newId}: ${bad.join(', ')}`)
    }
    checked[chId] = { name: items[0].name, n: items.length, at: new Date().toISOString() }
    await save()
    health.relogo = `re-posting: ${Object.keys(checked).length}/${byChannel.length} channels checked`
  }
  return { done, checked }
}

// ── The switch: list on start / replan, re-post on go ───────────────────────────────────────────────────────────────
let busy = false
export async function relogoTick(client) {
  if (busy || !client?.isReady?.()) return
  busy = true
  try {
    const st = (await rpc('team_bot_state_get', { p_key: KEY })) || {}
    if (st.finished_at && !st.replan) { health.relogo = `done ${st.finished_at}: ${Object.values(st.checked || {}).reduce((a, c) => a + c.n, 0)} re-posted`; return }
    if (st.error && !st.retry) { health.relogo = 'stopped: ' + st.error; return }
    // before go, keep re-listing while something is still missing (so the list updates as settings are fixed)
    const unsettled = st.plan && !st.go && (!st.plan.intent_ok || Object.keys(st.plan.missing || {}).length || !st.plan.channels)
    if (!st.plan || st.replan || unsettled) {
      const plan = await planRelogo(client, st)
      const next = { include: st.include, exclude: st.exclude, plan, done: st.done, checked: st.checked }
      await rpc('team_bot_state_put', { p_key: KEY, p_value: next })
      health.relogo = `listed ${plan.items.length} bot/webhook posts, ${plan.repost} to re-post; missing: ${Object.keys(plan.missing).length ? JSON.stringify(plan.missing) : 'none'}; waiting for go`
      return
    }
    if (!st.go) { health.relogo = `listed ${st.plan.repost} to re-post; waiting for go`; return }
    const brand = (await rpc('team_bot_state_get', { p_key: 'brand' })) || {}
    if (!brand.logo_ok) { health.relogo = 'waiting for the new logo (brand job)'; return }
    const { error, retry, ...clean } = st
    await runRelogo(client, clean)
    const fin = (await rpc('team_bot_state_get', { p_key: KEY })) || {}
    await rpc('team_bot_state_put', { p_key: KEY, p_value: { ...fin, error: null, retry: false, finished_at: new Date().toISOString() } })
    health.relogo = 'done'
  } catch (e) {
    note(e, 'relogo')
    const st = (await rpc('team_bot_state_get', { p_key: KEY }).catch(() => null)) || {}
    await rpc('team_bot_state_put', { p_key: KEY, p_value: { ...st, error: String(e.message).slice(0, 300), retry: false } }).catch(() => {})
    health.relogo = 'stopped: ' + String(e.message).slice(0, 120)
  } finally { busy = false }
}
