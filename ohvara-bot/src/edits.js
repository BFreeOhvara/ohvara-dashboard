// P1227 — edited WhatsApp messages. WhatsApp now sends an edit sealed (secretEncryptedMessage): the new words are
// encrypted with a key made from the ORIGINAL message's secret, and Baileys 6 hands it over unopened, so every edit was
// dropped. This keeps the secret, sender and time of the group's recent messages (never their words) and opens edits.
// Kept in memory and in a small file next to the WhatsApp login, so an edit right after a restart opens too.
import { createDecipheriv, hkdfSync } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { proto } from '@whiskeysockets/baileys'
import { readMessage } from './pure.js'

const KEEP_MS = 2 * 86400000          // an edit is allowed for 15 minutes; a phone that was offline sends it later
const MAX = 1500
const bareJid = j => { const [u, s] = String(j || '').split('@'); return u && s ? `${u.split(':')[0]}@${s === 'c.us' ? 's.whatsapp.net' : s}` : null }
const jidsOf = (key = {}) => [...new Set([key.participant, key.participantPn, key.participantLid, key.participantAlt, key.senderPn, key.senderLid].map(bareJid).filter(Boolean))]

// The new content of a sealed edit, or null. Tries each way WhatsApp may have written the two people's ids (number / lid).
export function openSealed({ secret, id, from, by, payload, iv }) {
  const data = Buffer.from(payload); const tag = data.subarray(-16); const body = data.subarray(0, -16)
  for (const f of from) for (const b of by) {
    try {
      const key = Buffer.from(hkdfSync('sha256', secret, Buffer.alloc(32), Buffer.from(`${id}${f}${b}Message Edit`), 32))
      const d = createDecipheriv('aes-256-gcm', key, Buffer.from(iv)); d.setAuthTag(tag)
      return proto.Message.decode(Buffer.concat([d.update(body), d.final()]))
    } catch { /* not this pair */ }
  }
  return null
}

export function makeEditKeys({ file = null, now = Date.now } = {}) {
  const seen = new Map()               // message id → { s: secret (base64) | null, j: [who], at }
  try { for (const [id, v] of JSON.parse(readFileSync(file, 'utf8'))) seen.set(id, v) } catch { /* first start */ }
  let timer = null
  const save = () => {
    if (!file || timer) return
    timer = setTimeout(() => { timer = null; try { writeFileSync(file, JSON.stringify([...seen])) } catch (e) { console.error('edit keys', e.message) } }, 1000)
    timer.unref?.()
  }
  return {
    // A message in the group: remember what's needed to open an edit of it.
    remember(msg) {
      const id = msg?.key?.id
      if (!id || seen.has(id)) return
      const m = msg.message || {}
      const inner = m.ephemeralMessage?.message || {}
      const s = m.messageContextInfo?.messageSecret || inner.messageContextInfo?.messageSecret || msg.messageSecret
      const at = Number(msg.messageTimestamp?.low ?? msg.messageTimestamp ?? 0) * 1000 || now()
      seen.set(id, { s: s?.length ? Buffer.from(s).toString('base64') : null, j: jidsOf(msg.key), at })
      for (const [k, v] of seen) { if (seen.size <= MAX && now() - v.at < KEEP_MS) break; seen.delete(k) }
      save()
    },
    // When a message was first posted (ms), if it's a recent one.
    postedAt: id => seen.get(id)?.at ?? null,
    // Did the same person send both? true when we can't tell.
    sameAuthor(id, key) {
      const was = seen.get(id)?.j; const is = jidsOf(key)
      if (!was?.length || !is.length || was.some(j => is.includes(j))) return true
      const kind = j => j.split('@')[1]
      return !was.some(j => is.some(k => kind(j) === kind(k)))      // one as a number, one as a lid: can't compare
    },
    // readMessage's { kind: 'sealed' } → { kind: 'edit', id, text, at }, or { kind: 'unreadable', id, at }.
    open(item, key) {
      const was = seen.get(item.id)
      const by = jidsOf(key)
      const from = [...new Set([bareJid(item.author), ...(was?.j || []), ...by].filter(Boolean))]
      const m = was?.s && openSealed({ secret: Buffer.from(was.s, 'base64'), id: item.id, from, by: [...new Set([...by, ...from])], payload: item.payload, iv: item.iv })
      const out = m ? readMessage({ key: { id: item.id }, message: m, messageTimestamp: item.at / 1000 }) : null
      // the opened edit must be about the same message
      return out?.kind === 'edit' && out.id === item.id && out.text ? { ...out, at: item.at } : { kind: 'unreadable', id: item.id, at: item.at }
    },
  }
}
