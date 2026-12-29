// P1282 — is the bot really hearing the group? "WhatsApp is open" isn't enough: a linked device can stay connected while
// every message arrives locked (it lost the keys), and before this nothing told the two apart.
// Every group message is one of: read (it opened, words or not), locked (it arrived but couldn't be opened), system (joins,
// renames). Counts and times only, never who or what. Saved in the bot state 'wa_heard', so a restart doesn't forget.
import { rpc } from './services.js'

const LOCKED = 2                                   // Baileys: messageStubType CIPHERTEXT
const secs = m => Number(m?.messageTimestamp?.low ?? m?.messageTimestamp ?? 0)
const iso = ms => (ms ? new Date(ms).toISOString() : null)
const plain = s => String(s ?? '').replace(/\d[\d@.:_-]{4,}\S*/g, '#').slice(0, 80)      // an error's words, never a number in it

export function hearingOf(msg) {
  if (Number(msg?.messageStubType) === LOCKED) return 'locked'
  if (msg?.messageStubType) return 'system'
  return msg?.message ? 'read' : 'system'
}

export const heard = { at: 0, locked: 0, locked_at: 0, why: {}, any_at: 0, log: {}, group: null }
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
    rpc('team_bot_state_put', { p_key: 'wa_heard', p_value: { at: heard.at, locked: heard.locked, locked_at: heard.locked_at, why: heard.why } }).catch(() => {})
  }, Math.max(1000, 15000 - (now - savedAt)))
  timer.unref?.()
}
export async function loadHeard() {
  const st = await rpc('team_bot_state_get', { p_key: 'wa_heard' }).catch(() => null)
  const at = Number(st?.at) || Number((await rpc('team_bot_state_get', { p_key: 'wa_cursor' }).catch(() => null))?.at) || 0
  if (at > heard.at) Object.assign(heard, { at, locked: Number(st?.locked) || 0, locked_at: Number(st?.locked_at) || 0, why: st?.why || {} })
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

// What WhatsApp says about the group itself. Counts only.
export async function groupFacts(sock, jid) {
  try {
    const g = await sock.groupMetadata(jid)
    const me = [sock.user?.id, sock.user?.lid].filter(Boolean).map(j => j.split('@')[0].split(':')[0])
    const mine = g.participants.find(p => [p.id, p.lid, p.jid, p.phoneNumber].some(j => j && me.includes(j.split('@')[0].split(':')[0])))
    heard.group = { people: g.participants.length, bot_in_it: !!mine, bot_admin: !!mine?.admin, ids: g.addressingMode || null, only_admins_post: !!g.announce,
      disappearing: g.ephemeralDuration || 0, community: !!(g.isCommunity || g.linkedParent) }
  } catch (e) { heard.group = { error: plain(e.message) } }
}
