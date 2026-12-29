// P1282 — is the bot really hearing the group? "WhatsApp is open" isn't enough: a linked device can stay connected while
// every message arrives locked (it lost the keys), and before this nothing told the two apart.
// Every group message is one of: read (it opened, words or not), locked (it arrived but couldn't be opened), system (joins,
// renames). Counts and times only, never who or what. Saved in the bot state 'wa_heard', so a restart doesn't forget.
import { rpc } from './services.js'
import { alert } from './deals.js'

const LOCKED = 2                                   // Baileys: messageStubType CIPHERTEXT
const secs = m => Number(m?.messageTimestamp?.low ?? m?.messageTimestamp ?? 0)
const iso = ms => (ms ? new Date(ms).toISOString() : null)
const plain = s => String(s ?? '').replace(/\d[\d@.:_-]{4,}\S*/g, '#').slice(0, 80)      // an error's words, never a number in it

export function hearingOf(msg) {
  if (Number(msg?.messageStubType) === LOCKED) return 'locked'
  if (msg?.messageStubType) return 'system'
  return msg?.message ? 'read' : 'system'
}

// jid / from: the chat we listen to and since when (a new chat starts its own 24 hours). told: the silence already reported.
export const heard = { at: 0, locked: 0, locked_at: 0, why: {}, any_at: 0, log: {}, group: null, jid: null, from: 0, told: 0 }
export const heardHealth = () => ({ group_heard_at: iso(heard.at), locked_since_then: heard.locked, locked_at: iso(heard.locked_at), locked_why: heard.why,
  any_chat_at: iso(heard.any_at), whatsapp_log: heard.log, group_facts: heard.group })

// One message from any chat. inGroup: it's in the group we read.
export function hear(msg, inGroup, now = Date.now()) {
  heard.any_at = now
  if (!inGroup) return null
  const kind = hearingOf(msg); const at = secs(msg) * 1000 || now
  if (kind === 'read' && !msg.key?.fromMe) { if (at > heard.at) heard.at = at; heard.locked = 0; heard.why = {} }
  if (kind === 'locked') {
    heard.locked++; heard.locked_at = at
    const why = plain(msg.messageStubParameters?.[0]) || 'no reason given'
    heard.why[why] = (heard.why[why] || 0) + 1
  }
  if (kind !== 'system') save(now)
  return kind
}

let savedAt = 0; let timer = null
function save(now) {
  if (timer) return
  timer = setTimeout(() => {
    timer = null; savedAt = Date.now()
    rpc('team_bot_state_put', { p_key: 'wa_heard', p_value: { at: heard.at, locked: heard.locked, locked_at: heard.locked_at, why: heard.why, jid: heard.jid, from: heard.from, told: heard.told } }).catch(() => {})
  }, Math.max(1000, 15000 - (now - savedAt)))
  timer.unref?.()
}
export async function loadHeard() {
  const st = await rpc('team_bot_state_get', { p_key: 'wa_heard' }).catch(() => null)
  const at = Number(st?.at) || Number((await rpc('team_bot_state_get', { p_key: 'wa_cursor' }).catch(() => null))?.at) || 0
  if (at > heard.at) Object.assign(heard, { at, locked: Number(st?.locked) || 0, locked_at: Number(st?.locked_at) || 0, why: st?.why || {} })
  Object.assign(heard, { jid: st?.jid || null, from: Number(st?.from) || 0, told: Number(st?.told) || 0 })
}

// The library's own warnings, counted by their words (the only trace of a message it couldn't open or a key it couldn't send).
export const countingLog = { write(line) {
  try {
    const x = JSON.parse(line)
    if (x.level < 40) return
    const k = [plain(x.msg), plain(x.err?.message || x.error?.message)].filter(Boolean).join(': ') || 'no words'
    if (k in heard.log || Object.keys(heard.log).length < 20) heard.log[k] = (heard.log[k] || 0) + 1
    process.stdout.write(`whatsapp ${x.level >= 50 ? 'error' : 'warning'}: ${k}\n`)
  } catch { /* not a log line */ }
} }

// What WhatsApp says about the group itself, from the list we already asked for (asking per group hits its rate limit).
export function groupFacts(g) {
  heard.group = g ? { people: g.participants?.length ?? null, ids: g.addressingMode || null, only_admins_post: !!g.announce, in_community: !!g.linkedParent } : null
}

// Which chat we listen to now (whatsapp.js pickGroup).
export function listeningTo(jid, now = Date.now()) {
  if (!jid || jid === heard.jid) return
  Object.assign(heard, { jid, from: now }); save(now)
}

// ── The alarm: WhatsApp says open, but nobody has been heard for 24 hours of weekdays. Weekend hours don't count (nobody
// sells on Sunday), and it only speaks up on a weekday between 9 AM and 9 PM Central. Once per silence.
const HOUR = 3600000
const ct = ms => { const p = Object.fromEntries(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Chicago', weekday: 'short', hour: 'numeric', hourCycle: 'h23' }).formatToParts(ms).map(x => [x.type, x.value])); return { weekend: /Sat|Sun/.test(p.weekday), hour: Number(p.hour) } }
export function quietHours(since, now) {
  let n = 0
  for (let t = since; t + HOUR <= now && n < 24; t += HOUR) if (!ct(t).weekend) n++
  return n
}
export function quietTooLong({ since, told = 0, now = Date.now() }) {
  if (!since || told === since) return false
  const { weekend, hour } = ct(now)
  return !weekend && hour >= 9 && hour < 21 && quietHours(since, now) >= 24
}
export async function checkHearing({ open, name, now = Date.now(), tell = alert }) {
  const since = Math.max(heard.at, heard.from)
  if (!open || !quietTooLong({ since, told: heard.told, now })) return false
  heard.told = since; save(now)
  const when = heard.at ? `since ${new Date(heard.at).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} Central` : 'yet'
  await tell('whatsapp_quiet', `Deal bot: WhatsApp is connected, but I haven't heard anyone in "${name}" ${when}.${heard.locked ? ` ${heard.locked} messages arrived locked.` : ''} If someone posted a deal since then, I missed it: tell Brayden, and post it again.`)
  return true
}
