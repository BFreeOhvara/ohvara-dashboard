// P1188 — the bot's small pure pieces (tested in test/pure.test.js): the leaderboard message, Discord role changes,
// and reading a WhatsApp message (who sent it, what it says, is it an edit or a delete).
import { money } from './parse.js'

// ── The #🏆-leaderboard message ─────────────────────────────────────────────────────────────────────────────────────
const MEDAL = ['🥇', '🥈', '🥉']
const PERIODS = [['today', 'Today'], ['week', 'This week'], ['month', 'This month']]
export function boardText(board, now = new Date()) {
  const team = board?.team || 'Team'
  const lines = [`🏆 **${team} leaderboard**`]
  for (const [key, label] of PERIODS) {
    lines.push('', `**${label}**`)
    const rows = (board?.[key] || []).slice(0, 10)
    if (rows.length === 0) { lines.push('_No deals yet_'); continue }
    for (const r of rows) {
      const n = Number(r.deals) || 0
      lines.push(`${MEDAL[r.rank - 1] || `${r.rank}.`} ${r.name} — ${money(r.ap)} AP · ${n} ${n === 1 ? 'deal' : 'deals'}`)
    }
  }
  const at = now.toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  lines.push('', `_Updated ${at} CT · deals posted in WhatsApp and marked Sold in Ohvara, counted once_`)
  return lines.join('\n').slice(0, 1990)
}

// ── Discord roles (/role, /leader) ───────────────────────────────────────────────────────────────────────────────────
// Agent, New Agent and Unlicensed are one-of (setting one takes the others off); Leader sits on top of any of them.
export const TIERS = ['Agent', 'New Agent', 'Unlicensed']
export const LEADER = 'Leader'

// What to add and take off. have: the member's role names now. want: 'Agent' | 'New Agent' | 'Unlicensed' | 'Leader' |
// '-Leader' (take Leader off). Names compare case-insensitively; the result uses the server's spelling from `have`/TIERS.
export function planRoles(have, want) {
  const lc = s => String(s).toLowerCase()
  const hasRole = name => have.some(h => lc(h) === lc(name))
  if (want === '-Leader') return hasRole(LEADER) ? { add: [], remove: [LEADER] } : { add: [], remove: [] }
  if (lc(want) === lc(LEADER)) return hasRole(LEADER) ? { add: [], remove: [] } : { add: [LEADER], remove: [] }
  const tier = TIERS.find(t => lc(t) === lc(want))
  if (!tier) throw new Error(`Unknown role: ${want}`)
  return { add: hasRole(tier) ? [] : [tier], remove: TIERS.filter(t => t !== tier && hasRole(t)) }
}

// Who may run the commands, and on whom.
export function roleCheck({ actorRoles, actorId, targetId, targetIsBot, want }) {
  if (!actorRoles.some(r => r.toLowerCase() === LEADER.toLowerCase())) return 'Only Leaders can change roles.'
  if (targetIsBot) return 'Bots keep their roles.'
  if (want === '-Leader' && actorId === targetId) return 'You can’t take Leader off yourself. Ask another Leader.'
  return null
}

// ── Reading a WhatsApp (Baileys) message ─────────────────────────────────────────────────────────────────────────────
// The poster as a key: their number as +E.164 when WhatsApp gives it, else the anonymous id ('lid:…').
export function senderKey(key = {}) {
  const ids = [key.participantPn, key.participantAlt, key.senderPn, key.participant, key.remoteJid].filter(Boolean)
  const pn = ids.find(j => /@s\.whatsapp\.net$/.test(j))
  if (pn) { const d = pn.split('@')[0].split(':')[0].replace(/\D/g, ''); if (d.length >= 8) return '+' + d }
  const lid = ids.find(j => /@lid$/.test(j))
  if (lid) return 'lid:' + lid.split('@')[0].split(':')[0]
  return null
}

function unwrap(m) {
  let x = m
  for (let i = 0; i < 5 && x; i++) {
    const inner = x.ephemeralMessage?.message || x.viewOnceMessage?.message || x.viewOnceMessageV2?.message ||
      x.documentWithCaptionMessage?.message || x.editedMessage?.message
    if (!inner) break
    x = inner
  }
  return x || {}
}
export function textOf(m) {
  const x = unwrap(m)
  return x.conversation || x.extendedTextMessage?.text || x.imageMessage?.caption || x.videoMessage?.caption ||
    x.documentMessage?.caption || ''
}

// { kind: 'post' | 'edit' | 'delete' | 'skip', id, text, at } for one Baileys message. REVOKE = 0, MESSAGE_EDIT = 14.
export function readMessage(msg) {
  const id = msg?.key?.id
  if (!id || msg.key.fromMe) return { kind: 'skip' }
  const at = Number(msg.messageTimestamp?.low ?? msg.messageTimestamp ?? 0) * 1000 || Date.now()
  const m = unwrap(msg.message || {})
  const pm = m.protocolMessage
  if (pm) {
    const t = Number(pm.type)
    if (t === 0 && pm.key?.id) return { kind: 'delete', id: pm.key.id, at }
    if (t === 14 && pm.key?.id) return { kind: 'edit', id: pm.key.id, text: textOf(pm.editedMessage || {}), at }
    return { kind: 'skip' }
  }
  const text = textOf(m)
  if (!text) return { kind: 'skip' }
  return { kind: 'post', id, text, at }
}
