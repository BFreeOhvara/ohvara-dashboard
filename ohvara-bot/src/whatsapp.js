// P1188 — the WhatsApp side. Logs in as the bot's own number (Brayden scans the QR once) and reads the Saint Imperial
// group. No reactions, no read receipts, no "online", and it never answers anyone there. P1282: the one thing it writes in
// the group is a deal somebody submitted in Ohvara (dealPosts.js), only once Brayden's switch for that is on.
// P1192: it also reads one-to-one chats an agent starts with the bot, and replies there only (names.js: "My name is
// John Smith" → saved against their number). Never messages anyone first; rate-limited; quiet in a chat where a person
// answered from the bot phone in the last 12 hours.
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import makeWASocket, { proto, useMultiFileAuthState as loadAuth, DisconnectReason, fetchLatestBaileysVersion, Browsers } from '@whiskeysockets/baileys'
import pino from 'pino'
import { readMessage, senderKey, isDirectChat, chooseGroup, groupLine } from './pure.js'
import { handle, health, alert, unreadEdit } from './deals.js'
import { makeEditKeys } from './edits.js'
import { rpc } from './services.js'
import { nameFromDM } from './names.js'
import { hear, heard, loadHeard, countingLog, groupFacts, listeningTo, checkHearing } from './hearing.js'

const AUTH_DIR = process.env.WA_AUTH_DIR || './wa-auth'
const GROUP_JID = (process.env.WA_GROUP_JID || '').trim()
const GROUP_NAME = (process.env.WA_GROUP_NAME || 'Saint Imperial').trim().toLowerCase()
const BARE = (process.env.BARE_AMOUNT || 'ap').trim()

export const wa = { qr: null, group: null, groupName: null, sock: null, openAt: 0, last: null, onHistory: null }
export const edits = makeEditKeys({ file: join(AUTH_DIR, 'edit-keys.json') })
const ON_DEMAND = proto.HistorySync.HistorySyncType.ON_DEMAND
let cursor = 0                                  // newest message time handled (ms); older re-sends are skipped
let tries = 0
let warnedLogout = false
let warnedBlocked = false
let warnedNoGroup = false

async function loadCursor() {
  const st = await rpc('team_bot_state_get', { p_key: 'wa_cursor' }).catch(() => null)
  cursor = Number(st?.at) || Date.now()        // first run ever: start now, never post the group's old history
  if (!st?.at) await rpc('team_bot_state_put', { p_key: 'wa_cursor', p_value: { at: cursor } }).catch(() => {})
}
async function saveCursor(at) {
  if (at <= cursor) return
  cursor = at
  await rpc('team_bot_state_put', { p_key: 'wa_cursor', p_value: { at } }).catch(() => {})
}

// The group to read (pure.js chooseGroup): WA_GROUP_JID, else the one saved in the bot state 'wa_group', else by name. A
// WhatsApp community has the same name as the chat inside it but nobody writes there, so it's never picked (P1282: from
// Dec 23 the bot sat in the community's shell and heard nothing).
async function pickGroup(sock) {
  try {
    const list = Object.values(await sock.groupFetchAllParticipating())
    const saved = await rpc('team_bot_state_get', { p_key: 'wa_group' }).catch(() => null)
    const g = chooseGroup(list, { jid: GROUP_JID || saved?.jid || '', name: GROUP_NAME })
    wa.group = g?.id || null; wa.groupName = g?.subject || null
    if (health.whatsapp === 'open' || health.whatsapp === 'open_no_group') health.whatsapp = g ? 'open' : 'open_no_group'
    console.log(g ? `WhatsApp: reading "${g.subject}"` : `WhatsApp: not in a group named "${GROUP_NAME}" yet (groups: ${list.length})`)
    await rpc('team_bot_state_put', { p_key: 'wa_groups', p_value: { at: new Date().toISOString(), reading: wa.group, list: list.map(groupLine) } }).catch(() => {})
    groupFacts(g); listeningTo(wa.group)
    // P1282: it was reading a group and isn't in it any more
    if (g) warnedNoGroup = false
    else if (!warnedNoGroup && (saved?.jid || heard.jid)) {
      warnedNoGroup = true
      await alert('whatsapp_no_group', 'Deal bot: I\'m not in the team WhatsApp group any more, so typed deals aren\'t read and nothing is posted there. Deals submitted in Ohvara still count and still go to Discord. Add my number back to the group.')
    }
  } catch (e) { console.error('group list', e.message) }
}

export const checkQuiet = () => checkHearing({ open: health.whatsapp === 'open', name: wa.groupName }).catch(e => console.error('hearing', e.message))

export async function startWhatsApp() {
  if (!cursor) { await loadCursor(); await loadHeard() }
  const { state, saveCreds } = await loadAuth(AUTH_DIR)
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }))
  const sock = makeWASocket({
    version, auth: state, logger: pino({ level: 'warn' }, countingLog), browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: h => h?.syncType === ON_DEMAND,   // P1227: only history the bot itself asked for (history.js)
    getMessage: async () => undefined,
  })
  wa.sock = sock
  sock.ev.on('creds.update', saveCreds)
  sock.ev.on('messaging-history.set', h => { if (h.syncType === ON_DEMAND) wa.onHistory?.(h.messages || []) })

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) { wa.qr = qr; health.whatsapp = 'scan_qr'; console.log('WhatsApp: scan the QR at /qr') }
    if (connection === 'open') {
      wa.qr = null; tries = 0; warnedLogout = false; warnedBlocked = false; health.whatsapp = 'open'
      await pickGroup(sock)
      wa.openAt = Date.now()
    }
    if (connection === 'close') {
      wa.openAt = 0
      const code = lastDisconnect?.error?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        health.whatsapp = 'logged_out'
        if (!warnedLogout) {
          warnedLogout = true
          await alert('whatsapp_logged_out', 'Deal bot: WhatsApp logged out. Deals in the group are NOT being read. Brayden: open the bot\'s /qr page and scan it with the bot phone (WhatsApp → Linked devices).')
        }
        rmSync(AUTH_DIR, { recursive: true, force: true })      // start clean so a new QR shows
        setTimeout(startWhatsApp, 5000)
      } else if (code === DisconnectReason.forbidden) {
        // P1282: WhatsApp blocked the number. Everything else keeps running; look again every 30 minutes, not every minute.
        health.whatsapp = 'blocked'
        if (!warnedBlocked) {
          warnedBlocked = true
          await alert('whatsapp_blocked', 'Deal bot: WhatsApp blocked my number. Deals typed in the group are NOT being read, and nothing is posted there. Deals submitted in Ohvara still count and still go to Discord. Brayden: open WhatsApp on the bot phone and see what it says.')
        }
        setTimeout(startWhatsApp, 30 * 60 * 1000)
      } else {
        health.whatsapp = 'reconnecting'
        tries++
        setTimeout(startWhatsApp, Math.min(60000, 2000 * 2 ** Math.min(tries, 5)))
      }
    }
  })

  // the bot number was added to (or renamed in) a group after it logged in: look again
  sock.ev.on('groups.upsert', () => { if (!wa.group) pickGroup(sock) })
  sock.ev.on('groups.update', () => pickGroup(sock))

  sock.ev.on('messages.upsert', async ({ messages, type }) => {
    for (const msg of messages || []) {
      learnLid(msg.key)
      hear(msg, !!wa.group && msg.key?.remoteJid === wa.group)
      if (isDirectChat(msg.key?.remoteJid)) { await direct(sock, msg, type); continue }
      if (!wa.group || msg.key?.remoteJid !== wa.group) continue
      let item = readMessage(msg)
      if (item.kind === 'skip') continue
      if (item.kind === 'post') { edits.remember(msg); wa.last = { key: msg.key, at: item.at } }
      if (item.kind === 'sealed') item = edits.open(item, msg.key)
      if (item.kind !== 'post') health.edits[item.kind] = (health.edits[item.kind] || 0) + 1
      // only the person who posted it can edit it (deletes may come from a group admin)
      if ((item.kind === 'edit' || item.kind === 'unreadable') && !edits.sameAuthor(item.id, msg.key)) continue
      if (item.kind === 'post' && item.at < cursor - 10 * 60 * 1000) continue     // old re-send from before the cursor
      try {
        if (item.kind === 'unreadable') await unreadEdit(item.id)
        else await handle(item, senderKey(msg.key), msg.pushName || null, { bare: BARE, firstAt: edits.postedAt(item.id) })
        await saveCursor(item.at)
      } catch (e) {
        health.errors++; health.last_error = `${new Date().toISOString()} message: ${e.message}`
        console.error('message', e.message)
      }
    }
  })
  return sock
}

// ── P1192: one-to-one chats (agents sending their name) ──────────────────────────────────────────────────────────────
const botSent = new Set()            // ids of replies the bot sent (so they don't count as a person answering)
const personAt = new Map()           // chat → when someone answered from the bot phone itself
const seen = new Set()               // message ids already handled (WhatsApp can deliver one twice)
const lidPn = new Map()              // WhatsApp's hidden id → +number, learnt from messages that carry both
const cap = (m, n = 2000) => { if (m.size > n) m.delete(m.keys().next().value) }
const QUIET = 12 * 60 * 60 * 1000

function learnLid(key = {}) {
  const lid = [key.participant, key.participantLid, key.senderLid, key.remoteJid].find(j => /@lid$/.test(j || ''))
  const pn = senderKey({ participantPn: key.participantPn, senderPn: key.senderPn })
  if (lid && pn?.startsWith('+')) { lidPn.set(lid.split('@')[0].split(':')[0], pn); cap(lidPn) }
}

async function direct(sock, msg, type) {
  const chat = msg.key.remoteJid
  if (msg.key.fromMe) {                                       // sent from this number: the bot's own reply, or a person
    if (!botSent.has(msg.key.id)) { personAt.set(chat, Date.now()); cap(personAt) }
    return
  }
  if (type !== 'notify') return
  const item = readMessage(msg)
  if (item.kind !== 'post' || Date.now() - item.at > 24 * 60 * 60 * 1000) return
  if (seen.has(msg.key.id)) return
  seen.add(msg.key.id); cap(seen)
  if (Date.now() - (personAt.get(chat) || 0) < QUIET) return
  let sender = senderKey(msg.key)
  if (sender?.startsWith('lid:') && lidPn.has(sender.slice(4))) sender = lidPn.get(sender.slice(4))
  try {
    const reply = await nameFromDM(item.text, sender, msg.pushName || null, chat)
    if (!reply) return
    const sent = await sock.sendMessage(chat, { text: reply })
    if (sent?.key?.id) { botSent.add(sent.key.id); cap(botSent) }
  } catch (e) {
    health.errors++; health.last_error = `${new Date().toISOString()} name chat: ${String(e.message).slice(0, 200)}`
    console.error('name chat', e.message)
  }
}
