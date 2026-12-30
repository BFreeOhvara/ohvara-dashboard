// P1227, once: check the deals saved so far against WhatsApp itself. The bot asks its own phone (never the group) for the
// group's recent messages, reads the deal posts again and LISTS what doesn't match for Brayden. It changes no deal; the
// only thing it saves is the words of posts that are deals already saved (kept 60 days like any other deal post).
// Bot state 'p1227_history' { go, since?: 'YYYY-MM-DD' } → { done_at, pages, messages, checked, same, different, missing,
// deleted, not_found, error? }. missing = reads as an approved deal but was never saved.
import { proto, jidNormalizedUser } from '@whiskeysockets/baileys'
import { rpc, TEAM } from './services.js'
import { note, health } from './deals.js'
import { readPost } from './ai.js'
import { aliasesNow } from './carriers.js'
import { readMessage, senderKey } from './pure.js'
import { makeEditKeys } from './edits.js'

const KEY = 'p1227_history'
const PAGE = 50
const MAX_PAGES = 40

// Baileys addresses our own phone by its number; WhatsApp may refuse that ("bad-request") for an account it has moved to
// a hidden id (lid). Then ask the same phone by its lid. Only ever sent to the bot's own phone.
export async function askPhone(sock, count, key, at) {
  try { return await sock.fetchMessageHistory(count, key, at) } catch (e) {
    const lid = sock.authState?.creds?.me?.lid
    if (!lid || !/bad-request/.test(e.message)) throw e
    const T = proto.Message
    return sock.relayMessage(jidNormalizedUser(lid), { protocolMessage: {
      type: T.ProtocolMessage.Type.PEER_DATA_OPERATION_REQUEST_MESSAGE,
      peerDataOperationRequestMessage: {
        peerDataOperationRequestType: T.PeerDataOperationRequestType.HISTORY_SYNC_ON_DEMAND,
        historySyncOnDemandRequest: { chatJid: key.remoteJid, oldestMsgFromMe: !!key.fromMe, oldestMsgId: key.id, oldestMsgTimestampMs: at, onDemandMsgCount: count } } } },
    { additionalAttributes: { category: 'peer', push_priority: 'high_force' } })
  }
}

// One page of messages older than `anchor`, from the bot's phone ([] when it doesn't answer).
function page(wa, anchor, wait) {
  return new Promise((resolve, reject) => {
    const done = v => { clearTimeout(t); wa.onHistory = null; resolve(v) }
    const t = setTimeout(() => done([]), wait)
    wa.onHistory = list => done(list.filter(m => m?.key?.remoteJid === wa.group))
    askPhone(wa.sock, PAGE, anchor.key, anchor.at).catch(e => { clearTimeout(t); wa.onHistory = null; reject(e) })
  })
}

// The messages as they stand now: { id: { text, at, sender, deleted? } } (edits applied, whatever order they came in).
export function settle(messages) {
  const keys = makeEditKeys()
  const posts = {}; const edits = {}
  const time = m => Number(m.messageTimestamp?.low ?? m.messageTimestamp ?? 0)
  for (const m of [...messages].sort((a, b) => time(a) - time(b))) {
    let it = readMessage(m)
    if (it.kind === 'post') { keys.remember(m); posts[it.id] = { text: it.text, at: it.at, sender: senderKey(m.key) } }
    if (it.kind === 'sealed') it = keys.open(it, m.key)
    if (it.kind === 'edit') {
      edits[it.id] = it
      if (it.id === m.key.id) posts[it.id] ||= { at: it.at, sender: senderKey(m.key) }        // history kept only the edited version
    }
    if (it.kind === 'delete') edits[it.id] = it
  }
  for (const [id, e] of Object.entries(edits)) if (posts[id]) posts[id] = e.kind === 'delete' ? { ...posts[id], deleted: true } : { ...posts[id], text: e.text, edited: true }
  return posts
}

const brief = d => ({ ap: Number(d.ap), carrier: d.carrier || null, draft: d.draft || null })
export const sameDeals = (a, b) => {
  const k = l => l.map(brief).map(d => `${d.ap}|${d.carrier}|${d.draft}`).sort().join('\n')
  return k(a) === k(b)
}

// posts: settle()'s; saved: { msg: { name, wins } } → the list for Brayden. read(text, at) → deals.
export async function compare(posts, saved, read) {
  const out = { checked: 0, same: 0, different: [], missing: [], deleted: [], not_found: [] }
  const day = at => new Date(at).toLocaleString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
  for (const [msg, s] of Object.entries(saved)) {
    const p = posts[msg]
    if (!p) { out.not_found.push({ msg, name: s.name, at: day(Date.parse(s.wins[0].posted_at)), saved: s.wins.map(brief) }); continue }
    out.checked++
    if (p.deleted) { out.deleted.push({ msg, name: s.name, at: day(p.at), saved: s.wins.map(brief) }); continue }
    const deals = await read(p.text, p.at)
    if (sameDeals(deals, s.wins)) out.same++
    else out.different.push({ msg, name: s.name, at: day(p.at), saved: s.wins.map(brief), post: deals.map(brief) })
  }
  for (const [msg, p] of Object.entries(posts)) {
    if (saved[msg] || p.deleted || !p.text || !/\d/.test(p.text)) continue
    const deals = await read(p.text, p.at)
    if (deals.length) out.missing.push({ msg, ends: String(p.sender || '').slice(-4), at: day(p.at), post: deals.map(brief) })
  }
  return out
}

let over = false; let busy = false
export async function checkHistory(wa, { wait = 60000, settleMs = 60000 } = {}) {
  if (over || busy || health.whatsapp !== 'open' || !wa.group || !wa.openAt || Date.now() - wa.openAt < settleMs) return
  busy = true
  let job
  try {
    job = await rpc('team_bot_state_get', { p_key: KEY })
    if (!job?.go || job.done_at) { over = true; return }
    const since = Date.parse(`${job.since || '2026-12-01'}T06:00:00Z`)
    const saved = {}
    for (const w of (await rpc('team_bot_posted_wins', { p_team: TEAM(), p_days: 60 })) || []) {
      const msg = String(w.msg).replace(/#\d{1,3}$/, '')
      if (Date.parse(w.posted_at) >= since) (saved[msg] ||= { name: w.name, wins: [] }).wins.push(w)
    }
    // start from the newest group message seen, else the newest saved deal (that one itself then can't be checked)
    const newest = Object.entries(saved).sort((a, b) => Date.parse(b[1].wins[0].posted_at) - Date.parse(a[1].wins[0].posted_at))[0]
    let anchor = wa.last || (newest && { key: { remoteJid: wa.group, fromMe: false, id: newest[0] }, at: Date.parse(newest[1].wins[0].posted_at) })
    // P1282: history only goes back from a message we hold. wait = look back from the next one heard in the group, not from the last saved deal.
    if (job.wait && !wa.last) return
    const all = new Map(); let pages = 0
    while (anchor && pages < MAX_PAGES && anchor.at > since) {
      const got = (await page(wa, anchor, wait)).filter(m => m.key.id && !all.has(m.key.id))
      if (!got.length) break
      pages++
      for (const m of got) all.set(m.key.id, m)
      const old = got.reduce((a, b) => (Number(a.messageTimestamp) <= Number(b.messageTimestamp) ? a : b))
      const at = Number(old.messageTimestamp) * 1000
      if (!(at < anchor.at)) break
      anchor = { key: old.key, at }
    }
    const posts = settle(all.values())
    const readDeals = async (text, at) => (await readPost(text, { aliases: aliasesNow(), postedAt: at, onError: e => note(e, 'ai') })).deals
    const list = all.size ? await compare(posts, saved, readDeals) : { error: 'The bot phone sent no history back.' }
    for (const [msg, s] of Object.entries(all.size ? saved : {})) {
      const p = posts[msg]
      if (!p?.text || p.deleted) continue
      const have = await rpc('team_post_get', { p_team: TEAM(), p_msg: msg })
      if (!have?.body) await rpc('team_post_save', { p_team: TEAM(), p_msg: msg, p_sender: s.wins[0].sender, p_sender_name: null, p_posted_at: s.wins[0].posted_at, p_body: p.text, p_edited: !!p.edited })
    }
    await rpc('team_bot_state_put', { p_key: KEY, p_value: { ...job, ...list, pages, messages: all.size, done_at: new Date().toISOString() } })
    over = true
    health.history_job = list.error || `${list.checked} deal posts checked, ${list.different.length} different, ${list.missing.length} never saved`
  } catch (e) {
    note(e, 'history check'); over = true                        // one try per start; the reason is on record
    if (job?.go) await rpc('team_bot_state_put', { p_key: KEY, p_value: { ...job, error: String(e.message).slice(0, 200) } }).catch(() => {})
  } finally { busy = false }
}
