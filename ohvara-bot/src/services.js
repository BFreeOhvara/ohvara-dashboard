// P1188 — the bot's outside connections: Ohvara (Supabase RPCs, service role) and Discord (webhooks for #wins,
// #leaderboard and #leaders-chat). Every secret comes from the environment and is never logged.
import { BRAND } from './schedule.js'
const env = k => (process.env[k] || '').trim()

// ── Ohvara ───────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function rpc(name, args = {}) {
  const url = env('SUPABASE_URL').replace(/\/+$/, '')
  const key = env('SUPABASE_SERVICE_ROLE_KEY')
  if (!url || !key) throw new Error('SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY not set')
  const r = await fetch(`${url}/rest/v1/rpc/${name}`, {
    method: 'POST',
    // New Supabase secret keys (sb_secret_…, the only kind this project accepts since Jun 14) go in apikey alone; only
    // an old JWT key also goes in Authorization.
    headers: { apikey: key, ...(key.startsWith('eyJ') ? { Authorization: `Bearer ${key}` } : {}), 'Content-Type': 'application/json', 'User-Agent': 'ohvara-deal-bot' },
    body: JSON.stringify(args),
    signal: AbortSignal.timeout(15000),
  })
  const text = await r.text()
  if (!r.ok) throw new Error(`${name}: ${r.status} ${text.slice(0, 200)}`)
  return text ? JSON.parse(text) : null
}
export const TEAM = () => env('TEAM_ID') || null   // empty = our house team (Saint Imperial)

// ── Discord webhooks ────────────────────────────────────────────────────────────────────────────────────────────────
// A webhook URL is https://discord.com/api/webhooks/<id>/<token>. ?wait=true makes Discord return the message (its id).
async function hook(envName, method, path = '', body) {
  const base = env(envName)
  if (!base) throw new Error(`${envName} not set`)
  const r = await fetch(`${base.replace(/\/+$/, '')}${path}${method === 'POST' ? '?wait=true' : ''}`, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000),
  })
  if (r.status === 429) {
    const wait = Number((await r.json().catch(() => ({}))).retry_after || 2)
    await new Promise(res => setTimeout(res, Math.min(30, wait) * 1000 + 250))
    return hook(envName, method, path, body)
  }
  if (method === 'DELETE' && r.status === 404) return null          // already gone
  if (!r.ok) throw new Error(`Discord ${method} ${r.status} ${(await r.text()).slice(0, 160)}`)
  return r.status === 204 ? null : r.json()
}
// P1199: every webhook post goes out as "Saint Imperial" with the logo.
const noPings = { parse: [] }
const as = () => ({ username: BRAND.name, avatar_url: BRAND.avatar, allowed_mentions: noPings })

export const discord = {
  // P1205: a win is a card (cards.js cardBody / infoBody): { content, embeds, flags? }. A plain string still works.
  postWin: async body => (await hook('DISCORD_WINS_WEBHOOK', 'POST', '', { ...(typeof body === 'string' ? { content: body } : body), ...as() }))?.id,
  editWin: (id, body) => hook('DISCORD_WINS_WEBHOOK', 'PATCH', `/messages/${id}`, { ...(typeof body === 'string' ? { content: body } : { content: body.content ?? '', embeds: body.embeds }), allowed_mentions: noPings }),
  winsHook: () => env('DISCORD_WINS_WEBHOOK'),
  deleteWin: id => hook('DISCORD_WINS_WEBHOOK', 'DELETE', `/messages/${id}`),
  postBoard: async embed => (await hook('DISCORD_LEADERBOARD_WEBHOOK', 'POST', '', { embeds: [embed], ...as() }))?.id,
  deleteBoard: id => hook('DISCORD_LEADERBOARD_WEBHOOK', 'DELETE', `/messages/${id}`),
  editBoard: (id, embed) => hook('DISCORD_LEADERBOARD_WEBHOOK', 'PATCH', `/messages/${id}`, { embeds: [embed], allowed_mentions: noPings }),
  // P1242: a Team Leader's announcement, only when they ticked Discord. No webhook set = nothing is taken or posted.
  newsHook: () => env('DISCORD_NEWS_WEBHOOK'),
  news: content => hook('DISCORD_NEWS_WEBHOOK', 'POST', '', { content, ...as() }),
  leaders: content => hook('DISCORD_LEADERS_WEBHOOK', 'POST', '', { content, ...as() }),
  // P1205: a full body (embeds) to leaders-chat, and taking it down again (the test card)
  leadersPost: async body => (await hook('DISCORD_LEADERS_WEBHOOK', 'POST', '', { ...body, ...as() }))?.id,
  leadersDelete: id => hook('DISCORD_LEADERS_WEBHOOK', 'DELETE', `/messages/${id}`),
  // The webhook's own name + picture (what Discord shows for it everywhere). avatar: a data: URI.
  brandHook: (envName, avatar) => hook(envName, 'PATCH', '', { name: BRAND.name, avatar }),
  boardLink: id => {
    const g = env('DISCORD_GUILD_ID'); const c = env('DISCORD_LEADERBOARD_CHANNEL_ID')
    return g && c && id ? `https://discord.com/channels/${g}/${c}/${id}` : null
  },
}
