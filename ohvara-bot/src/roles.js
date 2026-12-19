// P1218 — a "Senior Agent" role between Leader and Agent that can help run the server: give/take Agent, New Agent and
// Unlicensed (Manage Roles; Discord's role order stops them at their own level), time people out, and tidy (delete/pin)
// in the agent and unlicensed channels. Never Manage Server / Manage Channels / Administrator / Ban, never the
// leaders' chat. Bot state 'p1218_roles' (team_bot_state):
//   * list   — on start (and {relist:true}): roles, channels with their overwrites, and bot/webhook posts that explain
//              roles. Nothing changes.
//   * go     — {go:{order:[role ids, top → bottom], color, copy_from:<Agent role id>, mm:[channel ids], never:[channel
//              ids]}}: creates (or updates) Senior Agent, copies Agent's overwrites onto it (skipping `never`), adds
//              Manage Messages + Pin Messages in `mm`, and swaps the listed roles' slots into `order` (other roles stay
//              put). Then reads everything back into `check`.
//   * edits  — [{channel, id, content?, embeds?}]: edit our posts in place once each, read back into edits_done.
//   * grant  — {grant:{role:<id>, add:'MANAGE_ROLES'}}: adds that one permission to a role below the bot (once).
//   * undo   — {undo:true}: deletes the Senior Agent role (and so every overwrite of it).
//   Any failure sets paused:true (nothing more is tried until paused is cleared).
import { rpc } from './services.js'
import { health, note } from './deals.js'
import { allMessages } from './relogo.js'
import { textOf, isOurs } from './comp.js'

const KEY = 'p1218_roles'
export const NAME = 'Senior Agent'
const env = k => (process.env[k] || '').trim()
const iso = ms => new Date(ms).toISOString()
const get = () => rpc('team_bot_state_get', { p_key: KEY }).then(v => v || {})
const put = v => rpc('team_bot_state_put', { p_key: KEY, p_value: v })

// ── Pure (tested) ───────────────────────────────────────────────────────────────────────────────────────────────────
export const P = {
  KICK: 1n << 1n, BAN: 1n << 2n, ADMIN: 1n << 3n, MANAGE_CHANNELS: 1n << 4n, MANAGE_GUILD: 1n << 5n,
  VIEW: 1n << 10n, SEND: 1n << 11n, MANAGE_MESSAGES: 1n << 13n, MENTION_EVERYONE: 1n << 17n, MANAGE_NICKS: 1n << 27n,
  MANAGE_ROLES: 1n << 28n, MANAGE_WEBHOOKS: 1n << 29n, MANAGE_EXPRESSIONS: 1n << 30n, MANAGE_EVENTS: 1n << 33n,
  MANAGE_THREADS: 1n << 34n, MODERATE: 1n << 40n, PIN: 1n << 51n,
}
// Never on Senior Agent, at any level.
export const NEVER = P.ADMIN | P.MANAGE_GUILD | P.MANAGE_CHANNELS | P.BAN | P.KICK | P.MANAGE_WEBHOOKS
// Everything Agent has, plus Manage Roles and Timeout (Discord only has timeout server-wide; the role order still
// stops them timing out a Leader or Admin).
export const seniorPerms = agentPerms => (BigInt(agentPerms) | P.MANAGE_ROLES | P.MODERATE) & ~NEVER

// Discord's own rule for what a member with `roleIds` can do in a channel (member overwrites ignored).
export function effective({ roles, guildId, roleIds, overwrites = null }) {
  const byId = new Map(roles.map(r => [r.id, BigInt(r.permissions ?? r.perms)]))
  let base = byId.get(guildId) || 0n
  for (const id of roleIds) base |= byId.get(id) || 0n
  if (base & P.ADMIN) return -1n
  if (!overwrites) return base
  const ev = overwrites.find(o => o.id === guildId)
  if (ev) base = (base & ~BigInt(ev.deny)) | BigInt(ev.allow)
  let allow = 0n, deny = 0n
  for (const o of overwrites) if (o.id !== guildId && roleIds.includes(o.id)) { allow |= BigInt(o.allow); deny |= BigInt(o.deny) }
  base = (base & ~deny) | allow
  return base & P.VIEW ? base : 0n
}
export const has = (bits, p) => bits === -1n || (bits & p) === p

// The listed roles swap slots among themselves into `order` (top → bottom); every other role keeps its slot.
export function planOrder(roles, order) {
  const pos = new Map(roles.map(r => [r.id, r.position]))
  const slots = order.map(id => { if (!pos.has(id)) throw new Error(`no role ${id}`); return pos.get(id) }).sort((a, b) => b - a)
  return order.map((id, i) => ({ id, position: slots[i] })).filter(x => pos.get(x.id) !== x.position)
}

// Overwrites Senior Agent gets: a copy of Agent's in every channel (not `never`), plus View + Manage/Pin Messages in `mm`.
export function planOverwrites(channels, agentId, { mm = [], never = [] } = {}) {
  const out = []
  for (const ch of channels) {
    if (never.includes(ch.id)) continue
    const a = (ch.permission_overwrites || []).find(o => o.id === agentId)
    const extra = mm.includes(ch.id) ? P.VIEW | P.MANAGE_MESSAGES | P.PIN : 0n
    if (!a && !extra) continue
    const allow = ((a ? BigInt(a.allow) : 0n) | extra) & ~NEVER & ~P.MANAGE_ROLES
    const deny = (a ? BigInt(a.deny) : 0n) & ~extra
    out.push({ channel: ch.id, name: ch.name, allow: String(allow), deny: String(deny) })
  }
  return out
}

// Info posts that explain the roles.
export const ROLE_WORDS = /new agent|unlicensed|\broles?\b|leader/i

// ── Discord ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const short = r => ({ id: r.id, name: r.name, position: r.position, color: r.color, hoist: r.hoist, managed: r.managed, permissions: r.permissions })
const shortCh = c => ({ id: c.id, name: c.name, type: c.type, parent: c.parent_id || null, position: c.position,
  ow: (c.permission_overwrites || []).map(o => ({ id: o.id, type: o.type, allow: o.allow, deny: o.deny })) })

async function topPos(client, gid, roles) {
  const me = await client.rest.get(`/guilds/${gid}/members/${client.user.id}`)
  return Math.max(0, ...roles.filter(r => me.roles.includes(r.id)).map(r => r.position))
}

async function listAll(client) {
  const rest = client.rest, gid = env('DISCORD_GUILD_ID'), botId = client.user.id
  const roles = await rest.get(`/guilds/${gid}/roles`)
  const channels = await rest.get(`/guilds/${gid}/channels`)
  const posts = [], skipped = []
  for (const ch of channels.filter(c => c.type === 0 || c.type === 5)) {
    let msgs
    try { msgs = await allMessages(rest, ch.id) } catch (e) { skipped.push(`#${ch.name}: ${e.status || e.message}`); continue }
    const hits = msgs.filter(m => isOurs(m, botId) && ROLE_WORDS.test(textOf(m)))
    if (!hits.length) continue
    const pins = new Set((await rest.get(`/channels/${ch.id}/pins`).catch(() => [])).map(m => m.id))
    for (const m of hits) posts.push({ channel: ch.id, name: ch.name, id: m.id, author: m.author?.username,
      webhook: m.webhook_id || null, pinned: pins.has(m.id), content: m.content || '', embeds: m.embeds || [] })
  }
  let members = null
  try {
    const list = await rest.get(`/guilds/${gid}/members`, { query: new URLSearchParams({ limit: '1000' }) })
    members = list.map(m => ({ id: m.user.id, name: m.nick || m.user.global_name || m.user.username, bot: !!m.user.bot, roles: m.roles }))
  } catch (e) { members = `not readable: ${e.status || e.message}` }
  return { roles: roles.map(short).sort((a, b) => b.position - a.position), channels: channels.map(shortCh),
    bot_top: await topPos(client, gid, roles), posts, skipped, members, at: iso(Date.now()) }
}

async function checkAll(client, seniorId) {
  const rest = client.rest, gid = env('DISCORD_GUILD_ID')
  const roles = await rest.get(`/guilds/${gid}/roles`)
  const channels = await rest.get(`/guilds/${gid}/channels`)
  const senior = roles.find(r => r.id === seniorId)
  if (!senior) return { at: iso(Date.now()), senior: null }
  const base = effective({ roles, guildId: gid, roleIds: [seniorId] })
  const per = channels.filter(c => c.type !== 4).map(c => {
    const b = effective({ roles, guildId: gid, roleIds: [seniorId], overwrites: c.permission_overwrites })
    return { id: c.id, name: c.name, view: has(b, P.VIEW), send: has(b, P.SEND), manage_messages: has(b, P.MANAGE_MESSAGES), pin: has(b, P.PIN) }
  })
  const order = roles.sort((a, b) => b.position - a.position).map(r => `${r.position} ${r.name}${r.managed ? ' (bot)' : ''}`)
  // Discord's rule: a member can give/take a role only if it sits below their own top role.
  const can = roles.filter(r => r.id !== gid && !r.managed).map(r => ({ name: r.name, senior_can_give: r.position < senior.position }))
  const ob = await rest.get(`/guilds/${gid}/onboarding`).catch(e => ({ error: e.status || e.message }))
  const ids = new Set(roles.map(r => r.id))
  const onboarding = ob.error ? ob : { enabled: ob.enabled, prompts: (ob.prompts || []).map(p => ({ title: p.title,
    options: (p.options || []).map(o => ({ title: o.title, roles: (o.role_ids || []).map(id => ids.has(id) ? roles.find(r => r.id === id).name : `missing ${id}`) })) })) }
  return { at: iso(Date.now()), senior: short(senior), base: String(base), onboarding,
    base_has: Object.fromEntries(Object.entries(P).map(([k, v]) => [k, has(base, v)])), order, can, per }
}

async function applyGo(client, st) {
  const rest = client.rest, gid = env('DISCORD_GUILD_ID'), g = st.go
  const roles = await rest.get(`/guilds/${gid}/roles`)
  const agent = roles.find(r => r.id === g.copy_from)
  if (!agent) throw new Error('copy_from role not found')
  const body = { name: NAME, color: g.color, hoist: true, mentionable: false, permissions: String(seniorPerms(agent.permissions)) }
  let senior = roles.find(r => r.name.replace(/[^\w ]/g, '').trim().toLowerCase() === NAME.toLowerCase())
  senior = senior ? await rest.patch(`/guilds/${gid}/roles/${senior.id}`, { body, reason: 'P1218 Senior Agent' })
    : await rest.post(`/guilds/${gid}/roles`, { body, reason: 'P1218 Senior Agent' })
  const done = { at: iso(Date.now()), senior: senior.id, overwrites: [], moved: [] }
  st = { ...(await get()), applied: done }
  await put(st)

  const channels = await rest.get(`/guilds/${gid}/channels`)
  for (const o of planOverwrites(channels, agent.id, { mm: g.mm || [], never: g.never || [] })) {
    await rest.put(`/channels/${o.channel}/permissions/${senior.id}`, { body: { type: 0, allow: o.allow, deny: o.deny }, reason: 'P1218 Senior Agent' })
    done.overwrites.push(o.name)
  }
  const now = await rest.get(`/guilds/${gid}/roles`)
  const top = await topPos(client, gid, now)
  const order = g.order.map(id => id === 'SENIOR' ? senior.id : id)
  const moves = planOrder(now, order)
  if (moves.some(m => now.find(r => r.id === m.id).position >= top || m.position >= top)) throw new Error('order reaches above the bot role')
  if (moves.length) await rest.patch(`/guilds/${gid}/roles`, { body: moves, reason: 'P1218 role order' })
  done.moved = moves
  return done
}

async function applyEdits(client, st) {
  const done = st.edits_done || {}
  for (const e of st.edits || []) {
    if (done[e.id]) continue
    const m = await client.rest.get(`/channels/${e.channel}/messages/${e.id}`)
    const body = { ...(e.content !== undefined ? { content: e.content } : {}), ...(e.embeds ? { embeds: e.embeds } : {}), allowed_mentions: { parse: [] } }
    if (m.webhook_id) {
      const h = (await client.rest.get(`/channels/${e.channel}/webhooks`)).find(x => x.id === m.webhook_id && x.token)
      if (!h) throw new Error(`edit ${e.id}: webhook not reachable`)
      await client.rest.patch(`/webhooks/${h.id}/${h.token}/messages/${e.id}`, { body, auth: false })
    } else if (m.author?.id === client.user.id) await client.rest.patch(`/channels/${e.channel}/messages/${e.id}`, { body })
    else throw new Error(`edit ${e.id}: not ours`)
    const now = await client.rest.get(`/channels/${e.channel}/messages/${e.id}`)
    done[e.id] = { at: iso(Date.now()), text: textOf(now) }
    await put({ ...(await get()), edits_done: done })
  }
  return Object.keys(done).length
}

// ── The tick (every 2 min from discordBot.js) ───────────────────────────────────────────────────────────────────────
let busy = false
export async function rolesTick(client) {
  if (busy || !client?.isReady?.()) return
  busy = true
  try {
    let st = await get()
    if (!st.list || st.relist) { st = { ...(await get()), list: await listAll(client), relist: false }; await put(st) }
    if (st.undo) {
      const gid = env('DISCORD_GUILD_ID'), r = (await client.rest.get(`/guilds/${gid}/roles`)).find(x => x.name === NAME)
      if (r) await client.rest.delete(`/guilds/${gid}/roles/${r.id}`, { reason: 'P1218 undo' })
      st = { ...(await get()), undo: false, go: null, applied: null, undone_at: iso(Date.now()) }; await put(st)
    }
    if (st.go && !st.applied?.done && !st.paused) {
      const applied = { ...(await applyGo(client, st)), done: true }
      st = { ...(await get()), applied, recheck: true }; await put(st)
    }
    if (st.grant && !st.granted) {
      const gid = env('DISCORD_GUILD_ID'), r = (await client.rest.get(`/guilds/${gid}/roles`)).find(x => x.id === st.grant.role)
      const bit = P[st.grant.add]
      if (!r || !bit || bit & NEVER) throw new Error('grant: bad role or permission')
      const after = await client.rest.patch(`/guilds/${gid}/roles/${r.id}`, { body: { permissions: String(BigInt(r.permissions) | bit) }, reason: 'P1218 grant' })
      st = { ...(await get()), granted: { at: iso(Date.now()), role: r.name, before: r.permissions, after: after.permissions }, recheck: true }; await put(st)
    }
    if (st.recheck && st.applied?.senior) { st = { ...(await get()), check: await checkAll(client, st.applied.senior), recheck: false }; await put(st) }
    const edited = st.edits?.length ? await applyEdits(client, st) : 0
    health.roles_job = `listed ${st.list.roles.length} roles (${st.list.at})${st.applied?.done ? `, Senior Agent ${st.applied.senior}` : ''}${edited ? `, edited ${edited}` : ''}`
  } catch (e) { note(e, 'p1218 roles'); health.roles_job = 'failed: ' + String(e.message).slice(0, 80); await put({ ...(await get()), paused: true, error: String(e.message).slice(0, 300), error_at: iso(Date.now()) }).catch(() => {}) }
  finally { busy = false }
}
