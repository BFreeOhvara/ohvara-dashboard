// P1188 — the bot's small pure pieces (tested in test/pure.test.js): Discord role changes,
// and reading a WhatsApp message (who sent it, what it says, is it an edit or a delete).

// ── Discord roles (/role, /leader) ───────────────────────────────────────────────────────────────────────────────────
// Agent, New Agent and Unlicensed are one-of (setting one takes the others off); Leader sits on top of any of them.
export const TIERS = ['Senior Agent', 'Agent', 'New Agent', 'Unlicensed']   // P1218: Senior Agent (one tier at a time)
export const LEADER = 'Leader'

// What to add and take off. have: the member's role names now. want: 'Senior Agent' | 'Agent' | 'New Agent' | 'Unlicensed' | 'Leader' |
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
// P1227: { kind: 'sealed', id, author, payload, iv, at } = an edit WhatsApp sent encrypted (secretEncType 2 =
// MESSAGE_EDIT); edits.js opens it.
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
  const sealed = m.secretEncryptedMessage
  if (sealed) {
    const id = sealed.targetMessageKey?.id
    return Number(sealed.secretEncType) === 2 && id && sealed.encPayload?.length > 16 && sealed.encIv?.length
      ? { kind: 'sealed', id, author: sealed.targetMessageKey.participant || null, payload: sealed.encPayload, iv: sealed.encIv, at }
      : { kind: 'skip' }
  }
  const text = textOf(m)
  if (!text) return { kind: 'skip' }
  return { kind: 'post', id, text, at }
}

// ── P1192: an agent sends the bot their name ─────────────────────────────────────────────────────────────────────────
// "My name is John Smith", "john smith", "Hi, I'm John Smith!" → { name: 'John Smith' }. Anything else → { unclear: true }.
// Two to four words of letters (' - . allowed), first and last at least 2 letters, no digits. Without a "my name is"
// lead-in, common chat words ("thank you", "ok cool") aren't taken for a name.
const CHAT_WORDS = new Set(('thanks thank you ok okay yes yeah yep no nope sure cool great nice good got it the is a an and for so much ' +
  'deal deals ap name my who what why how when where this that sent send test testing lol hello hi hey bro sir please here ' +
  'done do did i im me we us our your to of on in at be am are was not just will can its it all set up welcome morning night ' +
  'afternoon evening love wow awesome perfect alright right sounds bet word appreciate appreciated').split(' '))
const LEAD_IN = /^(?:my\s+(?:full\s+)?name\s+is|my\s+name'?s|name'?s|name\s*[:\-]|i\s+am|i'?m|im|this\s+is|it'?s|its)\s*[:\-]?\s*/i
const GREETING = /^(?:hi|hey|hello|yo|hiya|good\s+(?:morning|afternoon|evening))\b[\s,!.\-]*/i
const capWord = w => (w === w.toLowerCase() || w === w.toUpperCase())
  ? w.toLowerCase().replace(/(^|[-'’.])(\p{L})/gu, (_, a, b) => a + b.toUpperCase()) : w
export function readName(text) {
  let t = String(text || '').normalize('NFKC')
    .replace(/[\p{Extended_Pictographic}\u{1F1E6}-\u{1F1FF}\u{1F3FB}-\u{1F3FF}️‍]/gu, ' ')
    .replace(/\s+/g, ' ').trim()
  if (!t || t.length > 80) return { unclear: true }
  t = t.replace(GREETING, '')
  const led = LEAD_IN.test(t)
  t = t.replace(LEAD_IN, '').replace(/^[\s,:\-]+|[\s.!,;:~]+$/g, '').trim()
  const words = t.split(' ').filter(Boolean)
  if (words.length < 2 || words.length > 4) return { unclear: true }
  const letters = w => w.replace(/[^\p{L}]/gu, '').length
  if (!words.every(w => /^\p{L}[\p{L}'’.\-]*$/u.test(w))) return { unclear: true }
  if (letters(words[0]) < 2 || letters(words[words.length - 1]) < 2) return { unclear: true }
  if (!led && words.some(w => CHAT_WORDS.has(w.toLowerCase().replace(/[^\p{L}]/gu, '')))) return { unclear: true }
  if (led && words.some(w => ['deal', 'deals', 'ap', 'not', 'is', 'my'].includes(w.toLowerCase()))) return { unclear: true }
  const name = words.map(capWord).join(' ')
  return name.length >= 5 && name.length <= 60 ? { name } : { unclear: true }
}

// The bot's replies (it only ever replies inside a chat the agent started).
export const NAME_LINK = 'https://wa.me/17755999847?text=My%20name%20is%20'   // P1192 backup (still works, no longer sent out)
// P1196: the link we send agents now: a page where they type their name + WhatsApp number once.
export const NAME_PAGE = 'https://saintimperialgroup.com/name'
// The leaders' heads-up for the /name page (US numbers, last 4 only, never the whole number):
//   saved   → New name saved: John Smith, (•••) •••-1234
//   moved   → John Smith updated their number: (•••) •••-1234 → (•••) •••-5678   (a refile, or an Edit of the number)
//   renamed → Jon Smith changed their name to John Smith, (•••) •••-1234         (an Edit right after saving)
export function nameNoteText(n = {}) {
  const last4 = v => (/^\d{4}$/.test(String(v)) ? v : '????')
  const num = v => `(•••) •••-${last4(v)}`
  const name = String(n.name || '').trim() || 'someone'
  if (n.kind === 'moved') return `${name} updated their number: ${num(n.from_ends)} → ${num(n.ends)}`
  if (n.kind === 'renamed') return `${String(n.old_name || '').trim() || 'someone'} changed their name to ${name}, ${num(n.ends)}`
  return `New name saved: ${name}, ${num(n.ends)}`
}

// P1210: a new application from saintimperialgroup.com → one line in #leaders-chat. Name, state, path, licensed, ad
// source only: never the phone or email (those stay in the portal's Recruiting tab).
const PATH_WORD = { licensed: 'Licensed', getting_licensed: 'Getting licensed', team: 'Leads a team' }
const md = v => String(v ?? '').replace(/[\\*_~`|>#[\]()]/g, ' ').replace(/\s+/g, ' ').trim()
export function recruitText(a = {}) {
  const name = md(a.name).slice(0, 80) || 'Someone'
  const st = /^[A-Z]{2}$/.test(String(a.state || '')) ? ` (${a.state})` : ''
  const path = PATH_WORD[a.path] || (a.licensed ? 'Licensed' : 'Getting licensed')
  const lic = a.path === 'team' ? (a.licensed ? ' · licensed' : '') : ''
  const src = md(a.source).slice(0, 60)
  const camp = md(a.campaign).slice(0, 60)
  const from = src ? ` · from ${src}${camp ? ` (${camp})` : ''}` : ''
  return `📥 **New applicant:** ${name}${st} · ${path}${lic}${from}. In the portal: Team › Recruiting.`
}

// P1211: a recruitment call booked on saintimperialgroup.com → one line in leaders-chat (no phone / email).
export function newsText(a = {}) {
  const body = String(a.body ?? '').split(/\r?\n/).map(l => l.split(' ').map(w => (/^https:\/\/[^\s<>()]+$/.test(w) ? w : md(w))).filter(Boolean).join(' ')).filter(Boolean).join('\n').slice(0, 1200)
  const by = md(a.by).slice(0, 60) || 'Your Team Leader'
  const prize = md(a.prize).slice(0, 240)
  return [`${a.goal ? '🏆' : '📣'} **${md(a.title).slice(0, 160)}**`, body, prize && `Prize from ${by}: ${prize}`,
    a.goal && `Counts ${a.goal === 'ap' ? 'AP' : 'sales'} on the team leaderboard.`, a.ends && `Ends ${md(a.ends)}.`, `From ${by}`].filter(Boolean).join('\n')
}

export function callText(c = {}) {
  const name = md(c.name).slice(0, 80) || 'Someone'
  const st = /^[A-Z]{2}$/.test(String(c.state || '')) ? ` (${c.state})` : ''
  const path = PATH_WORD[c.path] || (c.licensed ? 'Licensed' : 'Getting licensed')
  const when = md(c.when).slice(0, 60)
  return `📅 **Recruitment call booked:** ${name}${st} · ${path}${when ? ` · ${when}` : ''}. First leader to accept it in the portal gets it: Calendar › Recruiting.`
}

export function nameReply(r) {
  if (!r) return null
  if (r.state === 'saved') {
    if (r.agent_name && r.agent_name.trim().toLowerCase() !== String(r.name).toLowerCase())
      return `Got it ✅ This number is on your Ohvara account, so your deals show as ${r.agent_name.trim()}.`
    return `Got it, ${r.name} ✅ Your deals will show under this name.`
  }
  if (r.state === 'locked') return `Your name is already set as ${r.name}. Ask a leader to change it.`
  if (r.state === 'unnamed') return 'Hi! Send your first and last name so your deals count, like: My name is John Smith'
  return null                                          // 'same' (a re-send) and 'named' (chat after naming): stay quiet
}

// Reply limits: per chat (max per window, and the same kind of reply at most once per its own gap) and for the whole bot.
export function makeLimiter({ perChat = 3, chatWindow = 60 * 60 * 1000, perMinute = 20, perDay = 300, gaps = {} } = {}) {
  const chats = new Map()       // chat → { at: [times], last: { kind: time } }
  const all = []
  return {
    ok(chat, kind, now = Date.now()) {
      const c = chats.get(chat) || { at: [], last: {} }
      c.at = c.at.filter(t => now - t < chatWindow)
      while (all.length && now - all[0] > 24 * 60 * 60 * 1000) all.shift()
      if (c.at.length >= perChat) return false
      if (gaps[kind] && c.last[kind] && now - c.last[kind] < gaps[kind]) return false
      if (all.filter(t => now - t < 60 * 1000).length >= perMinute || all.length >= perDay) return false
      c.at.push(now); c.last[kind] = now; all.push(now); chats.set(chat, c)
      if (chats.size > 5000) chats.delete(chats.keys().next().value)
      return true
    },
  }
}

// Is this Baileys message a one-to-one chat with a person (not a group, status, channel or broadcast)?
export const isDirectChat = jid => /@(s\.whatsapp\.net|lid)$/.test(String(jid || ''))

// ── P1282: which WhatsApp group ─────────────────────────────────────────────────────────────────────────────────────
// What we keep about a group the bot is in: its id, name, size and kind. Never who is in it.
export const groupLine = g => ({ jid: g.id, name: g.subject || null, people: g.participants?.length ?? g.size ?? null, made: Number(g.creation) || null,
  kind: g.isCommunity ? 'community' : g.isCommunityAnnounce ? 'announcements' : g.linkedParent ? 'group in a community' : 'group' })
// By id when we know it (then only that one, never a guess by name). By name: a chat people can write in, the exact name
// first, then the most people.
export function chooseGroup(list, { jid = '', name = '' } = {}) {
  if (jid) return list.find(g => g.id === jid) || null
  const want = name.trim().toLowerCase(); const nm = g => String(g.subject || '').trim().toLowerCase()
  const rank = g => (nm(g) === want ? 1e6 : 0) - (g.isCommunityAnnounce ? 1e7 : 0) + (g.participants?.length || g.size || 0)
  return list.filter(g => !g.isCommunity && want && nm(g).includes(want)).sort((a, b) => rank(b) - rank(a))[0] || null
}
