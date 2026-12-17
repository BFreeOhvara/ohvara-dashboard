// P1188 — the read-only WhatsApp side. Logs in as the bot's own number (Brayden scans the QR once), listens to the
// Saint Imperial group only, and never sends anything: no messages, no reactions, no read receipts, no "online".
import { rmSync } from 'node:fs'
import makeWASocket, { useMultiFileAuthState as loadAuth, DisconnectReason, fetchLatestBaileysVersion, Browsers } from '@whiskeysockets/baileys'
import pino from 'pino'
import { readMessage, senderKey } from './pure.js'
import { handle, health, alert } from './deals.js'
import { rpc } from './services.js'

const AUTH_DIR = process.env.WA_AUTH_DIR || './wa-auth'
const GROUP_JID = (process.env.WA_GROUP_JID || '').trim()
const GROUP_NAME = (process.env.WA_GROUP_NAME || 'Saint Imperial').trim().toLowerCase()
const BARE = (process.env.BARE_AMOUNT || 'ap').trim()

export const wa = { qr: null, group: null, groupName: null }
let cursor = 0                                  // newest message time handled (ms); older re-sends are skipped
let tries = 0
let warnedLogout = false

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

// The group to read: WA_GROUP_JID if set, else the group named WA_GROUP_NAME (exact, then any name containing it:
// "Saint Imperial" finds "Saint Imperial Group").
async function pickGroup(sock) {
  try {
    const list = Object.values(await sock.groupFetchAllParticipating())
    const g = list.find(x => x.id === GROUP_JID) || list.find(x => (x.subject || '').trim().toLowerCase() === GROUP_NAME) ||
      list.find(x => (x.subject || '').toLowerCase().includes(GROUP_NAME))
    wa.group = g?.id || null; wa.groupName = g?.subject || null
    if (health.whatsapp === 'open' || health.whatsapp === 'open_no_group') health.whatsapp = g ? 'open' : 'open_no_group'
    console.log(g ? `WhatsApp: reading "${g.subject}"` : `WhatsApp: not in a group named "${GROUP_NAME}" yet (groups: ${list.length})`)
  } catch (e) { console.error('group list', e.message) }
}

export async function startWhatsApp() {
  if (!cursor) await loadCursor()
  const { state, saveCreds } = await loadAuth(AUTH_DIR)
  const { version } = await fetchLatestBaileysVersion().catch(() => ({ version: undefined }))
  const sock = makeWASocket({
    version, auth: state, logger: pino({ level: 'warn' }), browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: false, syncFullHistory: false, shouldSyncHistoryMessage: () => false,
    getMessage: async () => undefined,
  })
  sock.ev.on('creds.update', saveCreds)

  sock.ev.on('connection.update', async ({ connection, lastDisconnect, qr }) => {
    if (qr) { wa.qr = qr; health.whatsapp = 'scan_qr'; console.log('WhatsApp: scan the QR at /qr') }
    if (connection === 'open') {
      wa.qr = null; tries = 0; warnedLogout = false; health.whatsapp = 'open'
      await pickGroup(sock)
    }
    if (connection === 'close') {
      const code = lastDisconnect?.error?.output?.statusCode
      if (code === DisconnectReason.loggedOut) {
        health.whatsapp = 'logged_out'
        if (!warnedLogout) {
          warnedLogout = true
          await alert('whatsapp_logged_out', 'Deal bot: WhatsApp logged out. Deals in the group are NOT being read. Brayden: open the bot\'s /qr page and scan it with the bot phone (WhatsApp → Linked devices).')
        }
        rmSync(AUTH_DIR, { recursive: true, force: true })      // start clean so a new QR shows
        setTimeout(startWhatsApp, 5000)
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

  sock.ev.on('messages.upsert', async ({ messages }) => {
    for (const msg of messages || []) {
      if (!wa.group || msg.key?.remoteJid !== wa.group) continue
      const item = readMessage(msg)
      if (item.kind === 'skip') continue
      if (item.kind === 'post' && item.at < cursor - 10 * 60 * 1000) continue     // old re-send from before the cursor
      try {
        await handle(item, senderKey(msg.key), msg.pushName || null, { bare: BARE })
        await saveCursor(item.at)
      } catch (e) {
        health.errors++; health.last_error = `${new Date().toISOString()} message: ${e.message}`
        console.error('message', e.message)
      }
    }
  })
  return sock
}
