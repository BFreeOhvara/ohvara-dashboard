// P1208 — Roos: comp is 55%–120%. Finds every bot/webhook post in the Saint Imperial Group server that talks about comp,
// so it can be edited in place to say 55%–120%.
// Bot state 'p1208_comp' (team_bot_state):
//   * list  — on start (and {relist:true}) the bot only LISTS posts by our bot or any webhook whose words or embeds
//             mention 55%, comp or commission: channel, id, author, pinned, the full text and embeds. Nothing changes.
//   * edits — [{channel, id, content?, embeds?}]: edit those posts in place (once each), then read each back and save
//             what it says now (edits_done[id] = {at, text}).
import { rpc } from './services.js'
import { health, note } from './deals.js'
import { allMessages } from './relogo.js'

const KEY = 'p1208_comp'
const env = k => (process.env[k] || '').trim()
const iso = ms => new Date(ms).toISOString()
const get = () => rpc('team_bot_state_get', { p_key: KEY }).then(v => v || {})
const put = v => rpc('team_bot_state_put', { p_key: KEY, p_value: v })

// ── Pure (tested) ───────────────────────────────────────────────────────────────────────────────────────────────────
export const COMP = /\b\d{2,3}\s*%|\bcomp\b|\bcompensation\b|commission/i
export const textOf = m => [m.content || '', ...(m.embeds || []).flatMap(e =>
  [e.title, e.description, ...(e.fields || []).flatMap(f => [f.name, f.value]), e.footer?.text])].filter(Boolean).join('\n')
// Ours = posted by our bot or by a webhook (every info post was sent by a webhook). People's messages are never touched.
export const isOurs = (m, botId) => m.author?.id === botId || !!m.webhook_id
export const pickComp = (msgs, botId) => msgs.filter(m => isOurs(m, botId) && COMP.test(textOf(m)))

// ── Discord ─────────────────────────────────────────────────────────────────────────────────────────────────────────
async function listComp(client) {
  const rest = client.rest, guildId = env('DISCORD_GUILD_ID'), botId = client.user.id
  const channels = (await rest.get(`/guilds/${guildId}/channels`)).filter(c => c.type === 0 || c.type === 5)
  const threads = ((await rest.get(`/guilds/${guildId}/threads/active`).catch(() => ({}))).threads || [])
  const items = [], skipped = []
  for (const ch of [...channels, ...threads]) {
    let msgs
    try { msgs = await allMessages(rest, ch.id) } catch (e) { skipped.push(`#${ch.name}: ${e.status || e.message}`); continue }
    const hits = pickComp(msgs, botId)
    if (!hits.length) continue
    const pins = new Set((await rest.get(`/channels/${ch.id}/pins`).catch(() => [])).map(m => m.id))
    for (const m of hits) items.push({ channel: ch.id, name: ch.name, id: m.id, author: m.author?.username,
      webhook: m.webhook_id || null, pinned: pins.has(m.id), content: m.content || '', embeds: m.embeds || [] })
  }
  return { items, skipped, channels: channels.length + threads.length, at: iso(Date.now()) }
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
    st = { ...(await get()), edits_done: done }
    await put(st)
  }
  return Object.keys(done).length
}

// ── The tick (every 2 min from discordBot.js) ───────────────────────────────────────────────────────────────────────
let busy = false
export async function compTick(client) {
  if (busy || !client?.isReady?.()) return
  busy = true
  try {
    let st = await get()
    if (!st.list || st.relist) {
      const list = await listComp(client)
      st = { ...(await get()), list, relist: false }
      await put(st)
    }
    const edited = st.edits?.length ? await applyEdits(client, st) : 0
    health.comp_job = `listed ${st.list.items.length} comp posts (${st.list.at})${edited ? `, edited ${edited}` : ''}`
  } catch (e) { note(e, 'p1208 comp'); health.comp_job = 'failed: ' + String(e.message).slice(0, 80) }
  finally { busy = false }
}
