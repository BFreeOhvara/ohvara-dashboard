// P1199 — the leaders' side of the deal bot:
//   * the leaderboard posts in #🏆-leaderboard: daily / weekly (Sunday) / monthly (last day) at 9 PM Central (schedule.js)
//   * "Who is this?" in #🤴-leaders-chat when a deal comes from a number with no name (once per number), with an
//     Add name button (discordBot.js), and a 9 PM line listing numbers that still have none
//   * the logo: the bot's own avatar and the three webhooks' name + picture, set once; old #wins posts re-posted once
import { createHash } from 'node:crypto'
import { rpc, discord, TEAM } from './services.js'
import { health, note } from './deals.js'
import { dueReports, windowOf, reportEmbed, local, unnamedText, lateUnnamedText, stillUnnamedText, REPORTS, BRAND } from './schedule.js'
import { NAME_PAGE } from './pure.js'
import { cardBody } from './cards.js'

const iso = ms => new Date(ms).toISOString()
const env = k => (process.env[k] || '').trim()
export const BRAND_VERSION = 'p1201-1'          // bump to re-send the logo to Discord
// P1201: the full SIG logo (with SAINT IMPERIAL GROUP). The brand job only uses the hosted file once it is this one.
export const LOGO_SHA256 = env('BRAND_AVATAR_SHA256') || '05f34501c041dbaf5e5e9b0a4b227121e428c7c69dc6f05a13aa032f61a63042'

// ── Leaderboard posts ───────────────────────────────────────────────────────────────────────────────────────────────
const boardFor = (kind, from, to) => rpc('team_board_range', {
  p_team: TEAM(), p_from: iso(from), p_to: iso(to), p_limit: kind === 'daily' ? REPORTS.dailyRows : REPORTS.topRows,
})

// One report as a Discord embed. Weekly also reads the week before (for the change line).
export async function buildReport(kind, from, to, { now = Date.now(), preview = false, prev = null, until = to } = {}) {
  const board = await boardFor(kind, from, until)
  let prevBoard = null
  if (kind === 'weekly') {
    const p = prev || windowOf('weekly', from - 3 * 86400000)
    prevBoard = await boardFor('weekly', p.from, p.to)
  }
  return { board, embed: reportEmbed({ kind, board, prev: prevBoard, from, to, now, preview }) }
}

// Every minute (from the sweep): post what's due. A day / week / month with no approved deals is skipped (quiet), but
// still marked done. The daily run also lists numbers that still have no name in leaders-chat.
let running = false
export async function runReports(now = Date.now()) {
  if (running) return
  running = true
  try {
    const last = (await rpc('team_bot_state_get', { p_key: 'board_reports' })) || {}
    for (const r of dueReports(now, last)) {
      const { board, embed } = await buildReport(r.kind, r.from, r.to, { now, prev: r.prev })
      if (Number(board?.total?.deals) > 0) await trackBoard(await discord.postBoard(embed), { kind: r.kind, from: r.from, to: r.to, now, prev: r.prev, desc: embed.description })
      last[r.kind] = r.date
      await rpc('team_bot_state_put', { p_key: 'board_reports', p_value: last })
      if (r.kind === 'daily') await remindUnnamed(now).catch(e => note(e, 'unnamed reminder'))
    }
    health.reports = { time: `${REPORTS.at} CT`, ...last }
  } finally { running = false }
}

// /leaderboard day|week|month: the current period so far. post: also put it in #🏆-leaderboard.
export async function leaderboardNow(kind, post, now = Date.now()) {
  const w = windowOf(kind, now)
  const { embed } = await buildReport(kind, w.from, w.to, { now, preview: true })
  if (post) await trackBoard(await discord.postBoard(embed), { kind, from: w.from, to: w.to, now, preview: true, desc: embed.description })
  return embed
}

// P1205: every leaderboard post is remembered. P1227: a post already out corrects itself (totals, order, medals, names)
// when any sale it covers changes: approved late, edited, deleted, given its draft date, renamed, or changed in the
// portal. Every minute the sweep compares one fingerprint per Central day (team_board_days) with the last one and edits
// only the posts covering a day that changed, in place (Discord never pings for an edit). A sale belongs to the day it
// was posted in WhatsApp. A "so far" post (/leaderboard) keeps to the deals posted by its "as of" time.
const BOARDS = 'board_posts'
const DAYS = 'board_days'
const KEEP_BOARDS = 90
const FIX_DAYS = 62                                              // how long after it went up a post still corrects itself
let boardQueue = Promise.resolve()                               // one writer of the list at a time
const boardTurn = fn => { const run = boardQueue.then(fn, fn); boardQueue = run.catch(() => {}); return run }
const trackBoard = (id, b) => id && boardTurn(async () => {
  const list = (await rpc('team_bot_state_get', { p_key: BOARDS }).catch(() => null)) || []
  list.push({ id, ...b })
  await rpc('team_bot_state_put', { p_key: BOARDS, p_value: list.slice(-KEEP_BOARDS) }).catch(e => note(e, 'board track'))
})
// Does a post's window (or, weekly, the week it's compared with) hold any of these days ('YYYY-MM-DD')?
const covers = (b, days) => [b, b.prev].filter(Boolean).some(w => days.some(d => d >= local(w.from).date && d <= local(w.to - 1).date))
// days: only posts covering these (null = all). → { edited, failed }
export const refreshBoards = (now = Date.now(), days = null) => boardTurn(async () => {
  const list = (await rpc('team_bot_state_get', { p_key: BOARDS })) || []
  let edited = 0; let failed = 0
  for (const b of list) {
    if (now - b.now > FIX_DAYS * 86400000 || (days && !covers(b, days))) continue
    try {
      const { embed } = await buildReport(b.kind, b.from, b.to, { now: b.now, preview: !!b.preview, prev: b.prev, until: b.preview ? Math.min(b.to, b.now) : b.to })
      if (b.desc === embed.description) continue
      await discord.editBoard(b.id, embed)
      b.desc = embed.description; edited++
    } catch (e) {
      if (/^Discord PATCH 404 /.test(e.message)) b.now = 0; else { failed++; note(e, 'board edit') }     // deleted by hand: stop trying
    }
  }
  if (edited || list.some(b => !b.now)) await rpc('team_bot_state_put', { p_key: BOARDS, p_value: list.filter(b => b.now) })
  return { edited, failed }
})
// Which days' sales changed since last time (never looked: check every post). The fingerprints are saved only once
// every edit went through, so a Discord hiccup is tried again the next minute.
export async function correctBoards(now = Date.now()) {
  const from = now - (FIX_DAYS + 48) * 86400000
  const is = (await rpc('team_board_days', { p_team: TEAM(), p_from: iso(from) })) || {}
  const was = await rpc('team_bot_state_get', { p_key: DAYS })
  const start = local(from + 86400000).date                      // the first day is cut short by p_from: never compared
  const changed = was && [...new Set([...Object.keys(is), ...Object.keys(was)])].filter(d => d >= start && is[d] !== was[d])
  if (changed && !changed.length) return 0
  const r = await refreshBoards(now, changed)
  if (!r.failed) await rpc('team_bot_state_put', { p_key: DAYS, p_value: is })
  if (r.edited) { health.boards_corrected = { at: iso(now), posts: r.edited }; console.log(`Leaderboard: ${r.edited} posts corrected`) }
  return r.edited
}

// ── Numbers with no name ────────────────────────────────────────────────────────────────────────────────────────────
// Filled in by discordBot.js once it can post in leaders-chat: send(text, sender) → { channel, id };
// edit(ref, text, withButton, sender). Without it the alert goes by webhook with the /name hint.
export const unnamedUI = { send: null, edit: null }
const ALERTS = 'unnamed_alerts'          // bot state: { '<sender>': { ref, text, open, at, named? } }

// ── P1205: the on/off switch ───────────────────────────────────────────────────────────────────────────────────────
// Bot state 'name_alerts': { on, on_at, by, seen: { '<sender>': first time seen with no name }, cleaned_at }.
// Off (the default, until the WhatsApp name link goes out): no "Who is this?" alerts and no 9 PM "Still no name" line.
// Deal tracking runs the whole time. On: a number still without a name 48 h after both it was first seen and the switch
// went on gets one alert. Leaders flip it with /alerts on|off.
export const SWITCH = 'name_alerts'
export const GRACE_MS = 48 * 3600 * 1000
export const alertsSwitch = async () => (await rpc('team_bot_state_get', { p_key: SWITCH }).catch(() => null)) || {}
export async function setAlerts(on, who, now = Date.now()) {
  const st = await alertsSwitch()
  if (!!st.on === !!on) return { changed: false, st }
  const next = { ...st, on: !!on, by: who || null, ...(on ? { on_at: iso(now) } : { off_at: iso(now) }) }
  await rpc('team_bot_state_put', { p_key: SWITCH, p_value: next })
  return { changed: true, st: next }
}
// Is this number's 48 h up? (pure)
export const graceOver = (st, firstSeen, now) => !!st.on && !!st.on_at &&
  now - Math.max(Date.parse(st.on_at), Date.parse(firstSeen || st.on_at)) >= GRACE_MS
// Unnamed sellers (no real name, not an Ohvara agent, at least one deal).
export const needsName = people => (people || []).filter(p => !p.named && !p.agent && Number(p.deals) > 0)

export async function unnamedAlert(w, { late = false } = {}) {
  const sw = await alertsSwitch()
  if (!sw.on) return false                                         // P1205: paused
  const all = (await rpc('team_bot_state_get', { p_key: ALERTS })) || {}
  if (all[w.sender]) return false                                  // one alert per number, ever
  const text = late ? lateUnnamedText(w) : unnamedText(w)
  all[w.sender] = { ref: null, text, open: true, at: iso(Date.now()) }
  await rpc('team_bot_state_put', { p_key: ALERTS, p_value: all })  // claim it first, so a second deal can't double up
  let ref = null
  if (unnamedUI.send) ref = await unnamedUI.send(text, w.sender).catch(e => { note(e, 'unnamed send'); return null })
  if (!ref) await discord.leaders(`${text}\nName them with /name, or send them ${NAME_PAGE}`)
  all[w.sender].ref = ref
  await rpc('team_bot_state_put', { p_key: ALERTS, p_value: all })
  return true
}

const capWord = w => (w === w.toLowerCase() || w === w.toUpperCase())
  ? w.toLowerCase().replace(/(^|[-'’.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : w
const NAME_PART = /^\p{L}[\p{L}'’.-]{0,29}$/u
export function cleanName(first, last) {
  const f = String(first || '').trim().replace(/\s+/g, ' '), l = String(last || '').trim().replace(/\s+/g, ' ')
  if (!f.split(' ').every(x => NAME_PART.test(x)) || !l.split(' ').every(x => NAME_PART.test(x))) return null
  const name = `${f.split(' ').map(capWord).join(' ')} ${l.split(' ').map(capWord).join(' ')}`
  return name.length >= 3 && name.length <= 60 ? name : null
}

const namedLine = (name, p, who) => `✅ Named **${name}** ${who ? `by ${who}` : p?.named_via === 'leader' ? `by ${p.named_by_name || 'a leader'}` : '(they added it themselves)'}.`

// Is this number still without a name? → { state: 'open' } | { state: 'named', line } | { state: 'gone' }
export async function alertState(sender) {
  const people = (await rpc('team_wa_people', { p_team: TEAM() })) || []
  const p = people.find(x => x.sender_key === sender)
  if (!p) return { state: 'gone' }
  if (p.named || p.agent) return { state: 'named', line: p.agent ? `✅ This number is ${p.agent}'s Ohvara account.` : namedLine(p.real_name, p) }
  return { state: 'open' }
}

// A leader typed a name in the Add name box. → { line } (the alert's new text) or { error } (shown only to them).
export async function nameFromAlert(sender, first, last, who) {
  const all = (await rpc('team_bot_state_get', { p_key: ALERTS })) || {}
  const a = all[sender] || { text: '' }
  const now = await alertState(sender)
  if (now.state === 'gone') return { error: 'That number isn\'t on the team any more.' }
  let line
  if (now.state === 'named') line = now.line
  else {
    const name = cleanName(first, last)
    if (!name) return { error: 'Type a first and last name (letters only).' }
    const r = await rpc('team_wa_leader_name', { p_team: TEAM(), p_sender: sender, p_name: name, p_by: who })
    line = namedLine(r?.name || name, null, who)
  }
  all[sender] = { ...a, open: false, named_at: iso(Date.now()) }
  await rpc('team_bot_state_put', { p_key: ALERTS, p_value: all })
  return { line: `${a.text}\n${line}`.trim() }
}

// Every 5 minutes: note when each unnamed number was first seen, alert the ones whose 48 h are up (switch on only), and
// close alerts whose number got a name another way (the /name page, Discord /name, the Team page).
let lastCheck = 0
export async function checkUnnamed(now = Date.now(), { force = false } = {}) {
  if (!force && now >= lastCheck && now - lastCheck < 5 * 60 * 1000) return
  lastCheck = now
  const sw = await alertsSwitch()
  const people = (await rpc('team_wa_people', { p_team: TEAM() })) || []
  const seen = { ...(sw.seen || {}) }
  const need = needsName(people)
  let seenChanged = false
  for (const p of need) if (!seen[p.sender_key]) { seen[p.sender_key] = iso(now); seenChanged = true }
  if (seenChanged) await rpc('team_bot_state_put', { p_key: SWITCH, p_value: { ...(await alertsSwitch()), seen } })
  if (sw.on) {
    const all = (await rpc('team_bot_state_get', { p_key: ALERTS })) || {}
    for (const p of need) {
      if (all[p.sender_key] || !graceOver(sw, seen[p.sender_key], now)) continue
      await unnamedAlert({ sender: p.sender_key, ends: p.ends, deals: p.deals, ap: p.ap, wa_name: p.wa_name }, { late: true }).catch(e => note(e, 'unnamed alert'))
    }
  }
  const all = (await rpc('team_bot_state_get', { p_key: ALERTS })) || {}
  const open = Object.entries(all).filter(([, a]) => a.open)
  if (!open.length) return
  let changed = false
  for (const [sender, a] of open) {
    const st = await alertState(sender)
    if (st.state === 'open') continue
    if (a.ref && unnamedUI.edit) await unnamedUI.edit(a.ref, `${a.text}\n${st.line || '✅ Done.'}`, false, sender).catch(e => note(e, 'unnamed close'))
    all[sender] = { ...a, open: false, named_at: iso(now) }
    changed = true
  }
  if (changed) await rpc('team_bot_state_put', { p_key: ALERTS, p_value: all })
}

// 9 PM: only while alerts are on, and only numbers whose 48 h are up.
async function remindUnnamed(now = Date.now()) {
  const sw = await alertsSwitch()
  if (!sw.on) return
  const people = (await rpc('team_wa_people', { p_team: TEAM() })) || []
  const text = stillUnnamedText(people.filter(p => graceOver(sw, sw.seen?.[p.sender_key], now)), NAME_PAGE)
  if (text) await discord.leaders(text)
}

// ── The logo ────────────────────────────────────────────────────────────────────────────────────────────────────────
// Once per BRAND_VERSION: the three webhooks get name "Saint Imperial" + the logo, the bot's own avatar is set, and the
// #wins posts already on Discord are re-posted (a webhook post's picture can't change after it's sent).
export async function applyBranding(client) {
  const st = (await rpc('team_bot_state_get', { p_key: 'brand' }).catch(() => null)) || {}
  const done = st.v === BRAND_VERSION ? st : { v: BRAND_VERSION, hooks: {} }
  done.hooks ||= {}
  const hooks = ['DISCORD_WINS_WEBHOOK', 'DISCORD_LEADERBOARD_WEBHOOK', 'DISCORD_LEADERS_WEBHOOK'].filter(env)
  const need = hooks.some(h => !done.hooks[h]) || (client && (!done.bot || !done.icon)) || !done.logo_ok
  if (need) {
    const r = await fetch(BRAND.avatar, { signal: AbortSignal.timeout(15000), cache: 'no-store' })
    if (!r.ok) throw new Error(`logo ${r.status} at ${BRAND.avatar}`)
    const buf = Buffer.from(await r.arrayBuffer())
    // P1201: nothing changes on Discord until the site serves the new logo (it waits for the site deploy)
    const sha = createHash('sha256').update(buf).digest('hex')
    if (LOGO_SHA256 && sha !== LOGO_SHA256) {
      health.brand = `waiting: ${BRAND.avatar} is still the old logo`
      await rpc('team_bot_state_put', { p_key: 'brand', p_value: done })
      return done
    }
    done.logo_ok = true
    const dataUri = `data:${r.headers.get('content-type') || 'image/png'};base64,${buf.toString('base64')}`
    for (const h of hooks) {
      if (done.hooks[h]) continue
      try { await discord.brandHook(h, dataUri); done.hooks[h] = true } catch (e) { note(e, 'logo ' + h) }
    }
    if (client && !done.bot) {
      try { await client.user.setAvatar(buf); done.bot = true } catch (e) { note(e, 'logo bot avatar') }
    }
    if (client && !done.icon) {   // the server icon (needs Manage Server)
      try { await client.rest.patch(`/guilds/${env('DISCORD_GUILD_ID')}`, { body: { icon: dataUri }, reason: 'P1201 logo' }); done.icon = true } catch (e) { note(e, 'logo server icon') }
    }
  }
  if (!done.wins) {
    try { done.wins = await relogoWins() } catch (e) { note(e, 'logo wins re-post') }
  }
  await rpc('team_bot_state_put', { p_key: 'brand', p_value: done })
  health.brand = `${BRAND_VERSION}: ${hooks.filter(h => done.hooks[h]).length}/${hooks.length} webhooks, bot ${done.bot ? 'set' : client ? 'not set' : 'off'}, server icon ${done.icon ? 'set' : 'not set'}, wins ${done.wins ? `re-posted ${done.wins.n}` : 'not re-posted'}`
  return done
}

// Re-post the live #wins posts (last 60 days, oldest first) with the logo: post the new one, point Ohvara at it, then
// delete the old one (only the bot's own messages, by their saved ids).
export async function relogoWins() {
  const wins = (await rpc('team_bot_posted_wins', { p_team: TEAM(), p_days: 60 })) || []
  for (const w of wins) {
    const id = await discord.postWin(cardBody(w, { silent: true }))
    await rpc('team_win_discord', { p_win: w.id, p_message: id, p_state: 'posted', p_name: w.name })
    await discord.deleteWin(w.discord_message_id).catch(e => note(e, 'logo old win delete'))
  }
  return { n: wins.length, at: iso(Date.now()) }
}
