// P1226 — #📎-leader-resources: a read-only channel only Leaders and Admin see, with links and ready-to-send texts, one
// per message, and a pinned index on top. Bot state 'p1226_resources' (team_bot_state) holds the words, so a text can
// change (or a new one be added) without a deploy:
//   * posts   — [{key, title, when, text, plain?, files?}] in order. `text` goes in a code block (tap to copy), or as
//               normal text when plain. {invite} in a text = the server's never-expiring invite. files = names in
//               assets/clips, attached when the post first goes up.
//   * go      — true: makes the channel if it's missing, puts up what's missing, edits what changed (in place), keeps
//               the index right and pinned, then reads it all back into `check` (who can see it, by role).
//   * relist  — true: only look (channels, invites). Runs once on start too. Nothing changes.
//   Any failure sets paused:true (nothing more is tried until paused is cleared).
// Leaders change a text with /resource (discordBot.js): pick the post, edit the words, save.
import { readFile } from 'node:fs/promises'
import { rpc } from './services.js'
import { health, note } from './deals.js'
import { P, effective, has } from './roles.js'

const KEY = 'p1226_resources'
export const CHANNEL = '📎-leader-resources'
const env = k => (process.env[k] || '').trim()
const iso = ms => new Date(ms).toISOString()
const get = () => rpc('team_bot_state_get', { p_key: KEY }).then(v => v || {})
const put = v => rpc('team_bot_state_put', { p_key: KEY, p_value: v })
const noPings = { parse: [] }
// The words Brayden approved: copied into the state once. After that the state is what counts.
export const firstPosts = async () => JSON.parse(await readFile(new URL('../assets/leader-resources.json', import.meta.url), 'utf8'))

// ── Pure (tested) ───────────────────────────────────────────────────────────────────────────────────────────────────
const HISTORY = 1n << 16n, THREADS = (1n << 35n) | (1n << 36n) | (1n << 38n)
const SEE = P.VIEW | HISTORY
const LOCK = P.SEND | THREADS | P.MANAGE_MESSAGES   // Leaders have Manage Messages server-wide: off here, so nothing gets deleted by accident

// Everyone out; the roles in `see` can read; nobody types.
export const overwritesFor = (guildId, see) => [
  { id: guildId, type: 0, allow: '0', deny: String(P.VIEW | LOCK) },
  ...see.map(id => ({ id, type: 0, allow: String(SEE), deny: String(LOCK) })),
]

export const fill = (text, vars = {}) => text.replace(/\{(\w+)\}/g, (all, k) => vars[k] ?? all)
export function render(p, vars) {
  const text = fill(p.text, vars)
  return `**${p.title}**\n${p.when}\n${p.plain ? text : '```\n' + text + '\n```'}`
}
export const indexText = (posts, link) => ['# 📎 Leader resources',
  'Links and texts you can copy and send. Tap one to jump to it, then copy the text in the box.', '',
  ...posts.map(p => `• [${p.title}](${link(p.key)})`), '',
  'Need to change one? Type `/resource` in leaders-chat.'].join('\n')

// Why a text can't go up, or null.
export function problem(p, vars) {
  if (!p.text?.trim()) return 'The text is empty.'
  if (p.text.includes('```')) return 'Take the ``` out of the text.'
  if (/discord(app)?\.com\/api\/webhooks/i.test(p.text)) return 'That has a private bot link in it. Leave that out.'
  if (/\bpass(word|code)\s*[:=]/i.test(p.text)) return 'That looks like a password. Leave that out.'
  const n = render(p, vars).length
  return n > 2000 ? `Too long for one Discord message by ${n - 2000} characters.` : null
}

// ── One change at a time (the 2-min tick and /resource share the state) ─────────────────────────────────────────────
let line = Promise.resolve()
const inLine = fn => { const r = line.then(fn, fn); line = r.catch(() => {}); return r }

// ── Discord ─────────────────────────────────────────────────────────────────────────────────────────────────────────
const lasting = i => !i.max_age && !i.max_uses && !i.temporary
async function look(rest) {
  const gid = env('DISCORD_GUILD_ID')
  const channels = await rest.get(`/guilds/${gid}/channels`)
  const invites = await rest.get(`/guilds/${gid}/invites`).catch(e => `not readable: ${e.status || e.message}`)
  return { at: iso(Date.now()), channels: channels.map(c => ({ id: c.id, name: c.name, type: c.type, parent: c.parent_id, position: c.position })),
    invites: Array.isArray(invites) ? invites.map(i => ({ code: i.code, channel: i.channel?.name, by: i.inviter?.username, uses: i.uses, lasting: lasting(i) })) : invites }
}

async function sync(client) {
  const rest = client.rest, gid = env('DISCORD_GUILD_ID')
  let st = await get()
  const save = async patch => { st = { ...(await get()), ...patch }; await put(st) }
  const posts = st.posts || []

  const channels = await rest.get(`/guilds/${gid}/channels`)
  const roles = await rest.get(`/guilds/${gid}/roles`)
  const role = n => { const r = roles.find(x => x.name === n); if (!r) throw new Error(`no ${n} role`); return r.id }
  let ch = channels.find(c => c.id === st.channel) || channels.find(c => c.name === CHANNEL)
  if (!ch) {
    const leaders = channels.find(c => c.type === 0 && /leaders-chat/.test(c.name))
    if (!leaders) throw new Error('leaders-chat not found')
    ch = await rest.post(`/guilds/${gid}/channels`, { reason: 'P1226 leader resources', body: { name: CHANNEL, type: 0,
      parent_id: leaders.parent_id, position: leaders.position + 1, topic: 'Links and texts to copy and send. Leaders only.',
      permission_overwrites: overwritesFor(gid, [role('Leader'), role('Admin')]) } })
  }
  if (st.channel !== ch.id) await save({ channel: ch.id })

  if (!st.invite && posts.some(p => p.text.includes('{invite}'))) {
    const all = await rest.get(`/guilds/${gid}/invites`)
    let inv = all.find(i => lasting(i) && /welcome/.test(i.channel?.name || ''))
    if (!inv) {
      const welcome = channels.find(c => c.type === 0 && /welcome/.test(c.name))
      if (!welcome) throw new Error('welcome channel not found')
      inv = await rest.post(`/channels/${welcome.id}/invites`, { body: { max_age: 0, max_uses: 0, unique: true }, reason: 'P1226 new member invite' })
    }
    await save({ invite: `https://discord.gg/${inv.code}` })
  }
  const vars = { invite: st.invite }
  for (const p of posts) { const why = problem(p, vars); if (why) throw new Error(`${p.key}: ${why}`) }

  const url = id => `https://discord.com/channels/${gid}/${ch.id}/${id}`
  const post = (content, files) => rest.post(`/channels/${ch.id}/messages`, { body: { content, allowed_mentions: noPings }, files })
  // the index goes up first (so it's at the top), then gets its links once the rest are there
  let index = st.index
  if (!index) {
    const m = await post('# 📎 Leader resources')
    index = { id: m.id, text: m.content }
    await save({ index })
    await rest.put(`/channels/${ch.id}/pins/${m.id}`, { reason: 'P1226 index' })
  }
  const up = { ...(st.up || {}) }
  for (const p of posts) {
    const text = render(p, vars)
    if (up[p.key]?.text === text) continue
    if (up[p.key]) await rest.patch(`/channels/${ch.id}/messages/${up[p.key].id}`, { body: { content: text, allowed_mentions: noPings } })
    else {
      const files = await Promise.all((p.files || []).map(async name => ({ name, data: await readFile(new URL(`../assets/clips/${name}`, import.meta.url)) })))
      up[p.key] = { id: (await post(text, files.length ? files : undefined)).id }
    }
    up[p.key] = { id: up[p.key].id, text }
    await save({ up })
  }
  const want = indexText(posts, k => url(up[k].id))
  if (want.length > 2000) throw new Error('index is too long')
  if (index.text !== want) {
    await rest.patch(`/channels/${ch.id}/messages/${index.id}`, { body: { content: want, allowed_mentions: noPings, flags: 4 } })
    await save({ index: { id: index.id, text: want } })
  }

  // Read it back from Discord: who can see it, and what's there.
  const now = (await rest.get(`/guilds/${gid}/channels`)).find(c => c.id === ch.id)
  const who = roles.filter(r => !r.managed).map(r => {
    const b = effective({ roles, guildId: gid, roleIds: r.id === gid ? [] : [r.id], overwrites: now.permission_overwrites })
    return { role: r.name, sees: has(b, P.VIEW), types: has(b, P.SEND), deletes: has(b, P.MANAGE_MESSAGES) }
  })
  const msgs = (await rest.get(`/channels/${ch.id}/messages`, { query: new URLSearchParams({ limit: '100' }) })).reverse()
  const pins = await rest.get(`/channels/${ch.id}/pins`)
  await save({ check: { at: iso(Date.now()), who, pinned: pins.map(m => m.id), index_url: url(index.id),
    messages: msgs.map(m => ({ id: m.id, type: m.type, content: m.content, files: m.attachments.map(a => `${a.filename} ${a.size}`) })) } })
}

// ── The tick (every 2 min from discordBot.js) ───────────────────────────────────────────────────────────────────────
export const resourcesTick = client => inLine(async () => {
  if (!client?.isReady?.()) return
  try {
    let st = await get()
    if (!st.list || st.relist) { const list = await look(client.rest); st = { ...(await get()), list, relist: false }; await put(st) }
    if (!st.posts) { st = { ...(await get()), posts: await firstPosts() }; await put(st) }
    if (st.go && !st.paused) {
      // Only talk to Discord when something is different from what's up there.
      const vars = { invite: st.invite }
      const same = st.check && st.index && (st.posts || []).every(p => st.up?.[p.key]?.text === render(p, vars)) &&
        Object.keys(st.up || {}).length === (st.posts || []).length
      if (!same) await sync(client)
      st = await get()
    }
    health.resources_job = st.paused ? 'paused: ' + String(st.error).slice(0, 80) : st.go ? `${Object.keys(st.up || {}).length} posts up` : 'listed, waiting for go'
  } catch (e) {
    note(e, 'p1226 resources'); health.resources_job = 'failed: ' + String(e.message).slice(0, 80)
    await put({ ...(await get()), paused: true, error: String(e.message).slice(0, 300), error_at: iso(Date.now()) }).catch(() => {})
  }
})

// ── /resource (Leaders) ─────────────────────────────────────────────────────────────────────────────────────────────
// {invite} is shown as the real link, so what a Leader edits is exactly what gets sent.
export const resourcePosts = async () => { const st = await get(); return (st.posts || []).map(p => ({ ...p, text: fill(p.text, { invite: st.invite }) })) }
export const editResource = (client, key, text, by) => inLine(async () => {
  const st = await get()
  const p = (st.posts || []).find(x => x.key === key)
  if (!p || !st.up?.[key]) return { error: 'That one isn\'t up any more. Type /resource again.' }
  const next = { ...p, text: text.replace(/\r/g, '').trim() }
  const why = problem(next, { invite: st.invite })
  if (why) return { error: why }
  if (next.text === fill(p.text, { invite: st.invite }).trim()) return { same: true, title: p.title }
  const content = render(next, { invite: st.invite })
  await client.rest.patch(`/channels/${st.channel}/messages/${st.up[key].id}`, { body: { content, allowed_mentions: noPings } })
  const history = [...(st.history || []), { at: iso(Date.now()), by, key, was: p.text }].slice(-30)
  await put({ ...st, posts: st.posts.map(x => x.key === key ? next : x), up: { ...st.up, [key]: { id: st.up[key].id, text: content } }, history })
  return { title: p.title, url: `https://discord.com/channels/${env('DISCORD_GUILD_ID')}/${st.channel}/${st.up[key].id}` }
})
