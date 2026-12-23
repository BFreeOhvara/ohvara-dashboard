// P1188 — one WhatsApp post (or edit / delete) → Ohvara wins → Discord #wins, and the leaderboard kept in step.
// Ohvara is the source of truth: a post is sent to team_win_sync, which says per deal new / changed / same / gone /
// deleted, and only then is Discord touched. The same post twice (a restart, a WhatsApp re-send) is 'same': no repost.
import { money, dayOf, draftOf, draftWords } from './parse.js'
import { cardBody } from './cards.js'
import { readPost, aiOn } from './ai.js'
import { findCarrier, aliasKey, aliasesNow, loadAliases, teach, unteach, whichFidelity, WHICH_FIDELITY, RENAMED } from './carriers.js'
import { nameNoteText, recruitText, callText, newsText } from './pure.js'
import { runReports, checkUnnamed, correctBoards } from './leaders.js'
import { rpc, discord, TEAM } from './services.js'
import { runTracker } from './trackerDaily.js'

export const health = { whatsapp: 'starting', discord_bot: 'off', reader: aiOn() ? 'ai + rules' : 'rules only (no ANTHROPIC_API_KEY)', confirm_buttons: 'starting', carriers: null, last_message_at: null, last_deal_at: null, last_sweep_at: null, reports: null, edits: {}, brand: 'starting', errors: 0, last_error: null }

// The leaders' "Needs a draft date" / "Needs a carrier" message with buttons: send(text, msg, ui) → { channel, id };
// edit(ref, text, msg | null, ui) (null = no buttons). ui: see uiOf. discordBot.js fills these in once Discord is ready;
// until then (or if the bot can't post in the leaders channel) a plain message goes by webhook instead.
export const confirmUI = { send: null, edit: null }
export const note = (e, where) => { health.errors++; health.last_error = `${new Date().toISOString()} ${where}: ${String(e?.message || e).slice(0, 200)}`; console.error(where, e?.message || e) }

// P1205: while #wins is being rebuilt (wins.js), new posts wait so the channel stays in order.
export const winsGate = { wait: null }

// Apply what team_win_sync / team_win_revoke returned to Discord.
export async function toDiscord(rows) {
  let touched = false
  for (const w of rows || []) {
    try {
      if (winsGate.wait) await winsGate.wait.catch(() => {})
      if ((w.state === 'new' || (w.state === 'changed' && !w.discord_message_id)) && !w.deleted) {
        const id = await discord.postWin(cardBody(w))
        await rpc('team_win_discord', { p_win: w.id, p_message: id, p_state: 'posted', p_name: w.name })
        touched = true
        // P1205: no alert on the deal itself any more. Numbers still without a name 48 h after name alerts are switched
        // on get the "Who is this?" alert from checkUnnamed (leaders.js).
      } else if (w.state === 'changed' && w.discord_message_id) {
        await discord.editWin(w.discord_message_id, cardBody(w))
        await rpc('team_win_discord', { p_win: w.id, p_message: null, p_state: 'posted', p_name: w.name })
        touched = true
      } else if (w.state === 'gone' && w.discord_message_id && w.discord_state === 'posted') {
        await discord.deleteWin(w.discord_message_id)
        await rpc('team_win_discord', { p_win: w.id, p_message: null, p_state: 'gone', p_name: w.name })
        touched = true
      } else if (w.state === 'gone') touched = true
    } catch (e) { note(e, 'discord win') }
  }
  return touched
}

// One thing at a time per WhatsApp post (an edit and a leader's button, or two leaders at once).
const queues = new Map()
function inTurn(msg, fn) {
  const run = (queues.get(msg) || Promise.resolve()).then(fn, fn)
  const tail = run.catch(() => {})
  queues.set(msg, tail)
  tail.then(() => { if (queues.get(msg) === tail) queues.delete(msg) })
  return run
}

// One WhatsApp post (or its edit / delete) → Ohvara → Discord. Only approved deals with a draft date are counted; an
// approved deal with no date and no IMM waits for a leader ("confirm:<msg id>" in the bot state holds it, no client info).
// P1222: a deal whose carrier can't be read still counts; the leaders get "Needs a carrier" and the card is edited once
// one picks it. Both missing = one message.
export const handle = (item, sender, senderName, opts = {}) => inTurn(item.id, () => handleOne(item, sender, senderName, opts))
async function handleOne(item, sender, senderName, opts) {
  health.last_message_at = new Date(item.at).toISOString()
  if (item.kind === 'delete') {
    const rows = await rpc('team_win_revoke', { p_msg: item.id })
    await saveWords(item, sender, senderName, null)
    await closeConfirm(item.id, '🗑️ The agent deleted this post. Nothing counted.')
    await toDiscord(rows)
    return
  }
  // P1227: an edit keeps the day the post first went up (that's the day it counts for, and what IMM means), and the
  // number the deal is under now (it may have been moved to a new one since)
  const state = () => rpc('team_bot_state_get', { p_key: 'confirm:' + item.id })
  const stored = () => rpc('team_post_get', { p_team: TEAM(), p_msg: item.id })
  let [was, prev] = item.kind === 'edit' ? [await stored(), await state()] : [null, null]
  const at = item.kind === 'edit' ? Date.parse(was?.posted_at || prev?.posted_at) || opts.firstAt || item.at : item.at
  if (was?.sender) sender = was.sender
  const read = await readPost(item.text, { aliases: aliasesNow(), ...opts, postedAt: at, onError: e => note(e, 'ai') })
  // a fresh post that isn't an approved deal is skipped without a call; an edit still syncs (it may take deals away)
  if (item.kind === 'post') {
    if (read.deals.length === 0) return;
    [was, prev] = [await stored().catch(e => note(e, 'post words')), await state()]
    // WhatsApp re-sent a post: the leaders already have it, or it was edited since (the first version never undoes that)
    if (prev || was?.edited) return
  }
  const found = keepFixes(read.deals, prev)
  await saveWords({ ...item, at }, sender, senderName, found.length ? item.text : null)
  const ready = found.filter(d => d.draft)
  const deals = [...ready, ...found.filter(d => !d.draft)] // dated first, so confirming later only adds at the end
  if (ready.length || item.kind === 'edit') await sync(item.id, sender, senderName, at, ready)
  if (ready.length) health.last_deal_at = new Date().toISOString()
  const st = { msg: item.id, sender, sender_name: senderName || null, posted_at: new Date(at).toISOString(), deals, words: item.text }
  if (isOpen(st)) await askLeaders({ ...st, name: await nameOf(sender, senderName) }, prev)
  else if (prev && !prev.open && deals.some(d => d.carrier_by)) await show({ ...prev, deals, closed: false, words: item.text })
  else await closeConfirm(item.id, opts.why ? opts.why(ready) : '✏️ The agent edited the post. ' + (ready.length ? 'Counted with its draft date.' : 'Nothing to count now.'))
}

// P1227: a deal post's own words, kept 60 days (null = forget them). Only posts read as deals ever get here with words.
// Losing them never loses the deal.
const saveWords = (item, sender, senderName, words) => rpc('team_post_save', {
  p_team: TEAM(), p_msg: item.id, p_sender: sender, p_sender_name: senderName || null,
  p_posted_at: new Date(item.at).toISOString(), p_body: words, p_edited: item.kind === 'edit',
}).catch(e => note(e, 'post words'))

// P1227: an edit WhatsApp wouldn't let us open. If it's a deal we have, the leaders hear about it (never silently wrong).
export async function unreadEdit(msg) {
  const p = await rpc('team_post_get', { p_team: TEAM(), p_msg: msg })
  if (!p?.wins?.length && !p?.body) return
  const have = p.wins.map(w => [money(w.ap) + ' AP', w.carrier, draftWords(w.draft)].filter(Boolean).join(' · ')).join(' and ')
  await discord.leaders(`✏️ **${p.wins[0]?.name || await nameOf(p.sender, p.sender_name)} edited a deal post and I couldn't read the edit.** We have ${have || 'it waiting for a draft date'}. Check it in WhatsApp; if it changed, ask them to post it again and delete the old one.`)
}

// An edited post keeps what a leader already filled in for the same deal (same AP, or the post's only deal with its AP
// corrected), unless the post now says it itself.
export function keepFixes(deals, prev) {
  const old = [...(prev?.deals || [])]
  return deals.map(d => {
    const same = old.findIndex(o => o.ap === d.ap)
    const i = same >= 0 ? same : old.length === 1 && deals.length === 1 ? 0 : -1
    if (i < 0) return d
    const [o] = old.splice(i, 1)
    return {
      ...d,
      ...(!d.draft && o.draft_by ? { draft: o.draft, draft_by: o.draft_by } : {}),
      ...(o.carrier_by && (!d.carrier || d.carrier === o.carrier) ? { carrier: o.carrier, carrier_by: o.carrier_by, raw: o.raw } : {}),
      ...(!d.carrier && o.no_carrier && (d.raw || null) === (o.raw || null) ? { no_carrier: true } : {}),
    }
  })
}

async function sync(msg, sender, senderName, at, deals) {
  const rows = await rpc('team_win_sync', {
    p_team: TEAM(), p_msg: msg, p_sender: sender, p_sender_name: senderName || null,
    p_posted_at: new Date(at).toISOString(),
    p_deals: deals.map(d => ({ carrier: d.carrier || null, ap: d.ap, draft: d.draft || null })),
  })
  // before migration 344 the rows don't carry the draft date: take it from what we sent
  const withDraft = (rows || []).map((w, i) => (i < deals.length && !w.draft ? { ...w, draft: deals[i].draft } : w))
  await toDiscord(withDraft)
}

// How the sender shows in Discord: the name Ohvara knows for the number, else their WhatsApp name.
async function nameOf(sender, senderName) {
  const known = await rpc('team_win_label', { p_team: TEAM(), p_sender: sender }).catch(() => null)
  return known || senderName || 'Someone'
}

// ── What a post still needs from the leaders ────────────────────────────────────────────────────────────────────────
// State 'confirm:<msg>': { msg, sender, sender_name, posted_at, name, open, discord, head, log, redo?,
//   deals: [{ ap, carrier, draft, raw?, draft_by?, carrier_by?, no_carrier? }] }. raw = the carrier word nobody could read
// (only that word). `words` = the post itself (P1227), read from team_win_posts and never saved here: the message quotes
// it only while the question is open. head = the question as first asked; log = what the leaders did since.
const needsDraft = st => st.deals.some(d => !d.draft)
const carrierAt = st => (st.redo != null ? st.redo : st.deals.findIndex(d => !d.carrier && !d.no_carrier))
const isOpen = st => needsDraft(st) || carrierAt(st) >= 0
// Which buttons the message shows: draft (with the post day), carrier (which deal), change (a carrier a leader picked).
export function uiOf(st) {
  const carrier = carrierAt(st)
  return { day: dayOf(Date.parse(st.posted_at)), draft: needsDraft(st), carrier: carrier >= 0 ? carrier : null,
    change: carrier >= 0 ? null : (i => (i >= 0 ? i : null))(st.deals.findLastIndex(d => d.carrier_by)) }
}
const quoted = raw => `"${String(raw).replace(/[\\*_~`|>@#]/g, m => '\\' + m)}"`
const wrote = (st, d) => (d.raw ? `they wrote ${quoted(d.raw)}${whichFidelity(d.raw) ? `. Which one: ${WHICH_FIDELITY}?` : ''}` : st.saved && !st.words ? 'the post\'s words aren\'t saved, so check it in WhatsApp' : 'the post doesn\'t name one I can read')

// The post, quoted for Discord (first lines, nothing in it can format, link or ping).
export function quotePost(words) {
  const t = String(words || '').trim()
  if (!t) return null
  const lines = t.split(/\s*\n\s*/).slice(0, 8).map(l => l.replace(/[\\*_~`|>@#<\[\]()-]/g, m => '\\' + m).replace(/:\/\//g, ':/\u200b/'))
  const cut = lines.join('\n').slice(0, 400).replace(/\\$/, '')
  return cut.split('\n').map(l => '> ' + l).join('\n') + (t.split(/\s*\n\s*/).length > 8 || lines.join('\n').length > 400 ? ' …' : '')
}
const putState = ({ words, ...st }) => rpc('team_bot_state_put', { p_key: 'confirm:' + st.msg, p_value: st })

function confirmText(st) {
  const day = new Date(Date.parse(st.posted_at)).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' })
  const at = carrierAt(st); const c = at >= 0 ? st.deals[at] : null
  if (needsDraft(st)) {
    const what = st.deals.filter(d => !d.draft).map(d => [money(d.ap) + ' AP', d.carrier].filter(Boolean).join(' · ')).join(' and ')
    return `🕓 **Needs a draft date${c ? ' and a carrier' : ''}:** ${st.name} posted ${what} on ${day} with no draft date and no IMM. Not counted yet.` +
      (c ? `\nCarrier for ${money(c.ap)} AP: ${wrote(st, c)}.` : '')
  }
  return `🏷️ **Needs a carrier:** ${st.name} posted ${[money(c.ap) + ' AP', draftWords(c.draft)].filter(Boolean).join(' · ')} on ${day}: ${wrote(st, c).replace(/[^?]$/, '$&.')} It's counted; the card shows no carrier until you pick one.`
}
function textOf(st) {
  const at = carrierAt(st); const c = at >= 0 ? st.deals[at] : null
  const left = !st.log?.length ? null : st.redo != null ? `Pick the right carrier for ${money(c.ap)} AP.`
    : [needsDraft(st) ? 'a draft date' : null, c ? `a carrier for ${money(c.ap)} AP (${wrote(st, c)})` : null].filter(Boolean).join(' and ')
  return [st.head, isOpen(st) ? quotePost(st.words) : null, ...(st.log || []), left && (st.redo != null ? left : `Still needs ${left}.`)].filter(Boolean).join('\n')
}
const HOW = 'Ask them to edit the post with what\'s missing: the draft date (like 1/3) or IMM, and the carrier.'

async function askLeaders(st, prev) {
  const next = { ...st, open: true, discord: prev?.discord || null, log: [] }
  next.head = confirmText(next)
  const text = textOf(next)
  try {
    if (prev?.discord && confirmUI.edit) await confirmUI.edit(prev.discord, text, st.msg, uiOf(next))
    else if (!prev?.open && confirmUI.send) next.discord = await confirmUI.send(text, st.msg, uiOf(next))
    else if (!prev?.open) await discord.leaders(`${text}\n${HOW}`)
  } catch (e) {
    note(e, 'confirm ask')
    if (!prev?.open) await discord.leaders(`${text}\n${HOW}`).catch(() => {})
  }
  await putState(next)
}
// Save the state and bring its message in leaders-chat in line.
async function show(st) {
  await putState(st)
  if (st.discord && confirmUI.edit) await confirmUI.edit(st.discord, textOf(st), st.msg, uiOf(st)).catch(e => note(e, 'confirm show'))
}

async function closeConfirm(msg, why) {
  const key = 'confirm:' + msg
  const st = await rpc('team_bot_state_get', { p_key: key }).catch(() => null)
  if (!st || st.closed || (!st.open && !st.deals?.some(d => d.carrier_by))) return   // nothing on it to press
  const next = { ...st, head: st.head || confirmText(st), open: false, closed: true, redo: null }
  await rpc('team_bot_state_put', { p_key: key, p_value: next })
  if (st.discord && confirmUI.edit) await confirmUI.edit(st.discord, [next.head, ...(next.log || []), why].join('\n'), null).catch(e => note(e, 'confirm close'))
}

// After a leader's button: saved, and → { line, ui } for the message.
async function answered(st, line) {
  const next = { ...st, log: [...(st.log || []), line] }
  next.open = isOpen(next)
  await putState(next)
  return { line: textOf(next), ui: uiOf(next) }
}
const wordsOf = msg => rpc('team_post_get', { p_team: TEAM(), p_msg: msg }).then(p => p?.body || null).catch(e => { note(e, 'post words'); return null })
async function stateFor(msg) {
  const st = await rpc('team_bot_state_get', { p_key: 'confirm:' + msg })
  if (!st || st.closed) return null
  const words = await wordsOf(msg)
  return { ...st, words, head: st.head || (isOpen(st) ? confirmText({ ...st, words }) : '') }
}
const counted = st => st.deals.filter(d => d.draft)

// A leader pressed a draft button: 'imm' (drafts the day it was posted), 'date' (with the date they typed) or 'skip'.
// → { line, ui } to show on the message, or { error } to show only to them.
export const confirmDeal = (msg, choice, dateText, who) => inTurn(msg, async () => {
  const st = await stateFor(msg)
  if (!st?.open || !needsDraft(st)) return { error: 'Already handled.' }
  if (choice === 'skip') return answered({ ...st, redo: null, deals: counted(st) }, `🚫 Not counted (${who}).`)
  const draft = choice === 'imm' ? dayOf(Date.parse(st.posted_at)) : draftOf(dateText, Date.parse(st.posted_at))
  if (!draft) return { error: 'I couldn\'t read that date. Type it like 1/3.' }
  const deals = st.deals.map(d => (d.draft ? d : { ...d, draft, draft_by: who }))
  await sync(st.msg, st.sender, st.sender_name, Date.parse(st.posted_at), deals)
  health.last_deal_at = new Date().toISOString()
  return answered({ ...st, deals }, `✅ Counted, ${draftWords(draft)} (${who}).`)
})

// P1222: a leader picked or typed the carrier for deal number `at` of the post (null = leave it blank). The win and its
// card are updated in place, and the word the agent used is remembered for next time.
export const confirmCarrier = (msg, at, typed, who) => inTurn(msg, async () => {
  const st = await stateFor(msg)
  if (!st || carrierAt(st) !== at) return { error: 'Already handled.' }
  const deal = st.deals[at]
  let name = null
  if (typed != null) {
    const t = String(typed).trim().replace(/\s+/g, ' ')
    if ((!/\p{L}{2,}/u.test(t) && !findCarrier(t)) || t.length > 40 || /[<>@`]/.test(t)) return { error: 'Type the carrier\'s name, like Baltimore Life.' }
    if (whichFidelity(t)) return { error: `Which one: ${WHICH_FIDELITY}? Pick it from the list or type it in full.` }
    name = findCarrier(t, aliasesNow())?.name || t
  }
  // the same unread word on another deal in this post gets the same answer
  const same = d => d === deal || (name && deal.raw && !d.carrier && d.raw && aliasKey(d.raw) === aliasKey(deal.raw))
  const deals = st.deals.map(d => {
    if (!same(d)) return d
    const { no_carrier, carrier_by, ...rest } = d
    return name ? { ...rest, carrier: name, carrier_by: who } : { ...rest, carrier: null, no_carrier: true }
  })
  if (deals.some((d, i) => d.draft && d.carrier !== st.deals[i].carrier)) await sync(st.msg, st.sender, st.sender_name, Date.parse(st.posted_at), counted({ deals }))
  let taught = false
  try {
    if (name) { taught = await teach(deal.raw, name, who); if (taught) learnedSomething() }
    else if (st.redo != null && deal.raw) await unteach(deal.raw)
  } catch (e) { note(e, 'carrier word') }                      // the deal is fixed either way
  return answered({ ...st, redo: null, deals }, name
    ? `✅ Carrier: ${name} (${who}).${taught ? ` From now on I read ${quoted(deal.raw)} as ${name}.` : ''}`
    : `➖ Carrier left blank (${who}).`)
})

// "Change carrier" on a message a leader already answered: ask again for that deal.
export const reopenCarrier = (msg, at) => inTurn(msg, async () => {
  const st = await stateFor(msg)
  if (!st?.deals[at]?.carrier_by) return { error: 'This one can\'t be changed here any more.' }
  const next = { ...st, redo: at, open: true }
  await putState(next)
  return { line: textOf(next), ui: uiOf(next) }
})

// P1227: the bot learned a carrier word (a leader's answer, or a new version of its own list): every post still missing
// a carrier is read again, and what it can now answer is filled in and its question closed. Only blank carriers are
// filled; an amount, a date or a leader's own answer is never changed here.
let recheckDue = true                                            // once per start, then whenever something was learned
export const learnedSomething = () => { recheckDue = true }
export async function recheckBlanks() {
  if (!recheckDue || health.confirm_buttons === 'starting') return 0
  recheckDue = false
  let n = 0
  try {
    for (const msg of (await rpc('team_posts_blank', { p_team: TEAM() })) || []) n += await inTurn(msg, () => recheckOne(msg))
  } catch (e) { recheckDue = true; throw e }
  if (n) console.log(`Carriers: ${n} deals filled in after a second look`)
  return n
}
async function recheckOne(msg) {
  const prev = await rpc('team_bot_state_get', { p_key: 'confirm:' + msg })
  if (prev?.redo != null) return 0                               // a leader is changing it right now
  const p = await rpc('team_post_get', { p_team: TEAM(), p_msg: msg })
  const wins = p?.wins || []
  const asked = prev && !prev.closed && prev.deals?.length
  // no question on record: rebuild the deals from the wins, but only when the whole post is still there
  if (!asked && (!wins.length || wins.some((w, i) => w.n !== i + 1 || !w.draft))) return 0
  const deals = asked ? prev.deals : wins.map(w => ({ ap: Number(w.ap), carrier: w.carrier, draft: w.draft }))
  const blank = d => !d.carrier && !d.no_carrier
  if (!deals.some(blank)) return 0
  const opts = { aliases: aliasesNow(), postedAt: Date.parse(p?.posted_at || prev?.posted_at) }
  let next = deals.map(d => (blank(d) && d.raw ? { ...d, carrier: findCarrier(d.raw, opts.aliases)?.name || null } : d))
  if (next.some(blank) && p?.body) {
    const read = (await readPost(p.body, { ...opts, onError: e => note(e, 'ai') })).deals
    const used = new Set()
    next = next.map((d, n) => {
      if (!blank(d)) return d
      let i = read.findIndex((r, k) => !used.has(k) && r.ap === d.ap)
      if (i < 0 && read.length === 1 && next.length === 1) i = n
      if (i < 0) return d
      used.add(i)
      return { ...d, carrier: read[i].carrier || null }
    })
  }
  const got = next.filter((d, i) => blank(deals[i]) && d.carrier)
  if (!got.length) return 0
  if (got.some(d => d.draft)) await sync(msg, p?.sender || prev.sender, null, opts.postedAt, next.filter(d => d.draft))
  if (asked) {
    const st = { ...prev, deals: next, words: p?.body, log: [...(prev.log || []), ...got.map(d => `✅ Carrier for ${money(d.ap)} AP: ${d.carrier} (I read the post again).`)] }
    st.head ||= confirmText({ ...prev, words: p?.body })
    st.open = isOpen(st)
    await show(st)
  }
  return got.length
}

// P1227, once: posts whose words Brayden gave us. Bot state 'p1227_fix' { go, posts: [{ msg, text }] }: each is read again
// as if the agent had just edited it to those words (AP, carrier, date, card, boards; its question closes). The words
// then live in team_win_posts like any other deal post's, and leave this job. Result: { done_at, fixed, skipped }.
let fixed = false
export async function fixPosts() {
  if (fixed || health.confirm_buttons === 'starting') return
  const job = await rpc('team_bot_state_get', { p_key: 'p1227_fix' })
  if (!job?.go || job.done_at) { fixed = true; return }
  const out = { fixed: [], skipped: [] }
  for (const { msg, text } of job.posts || []) {
    const p = await rpc('team_post_get', { p_team: TEAM(), p_msg: msg })
    if (!p?.wins?.length || !text) { out.skipped.push(msg); continue }
    const why = ds => `✅ Read again from the post: ${ds.map(d => [money(d.ap) + ' AP', d.carrier].filter(Boolean).join(' · ')).join(' and ')}.`
    await handle({ kind: 'edit', id: msg, text, at: Date.parse(p.posted_at) }, p.sender, null, { why })
    out.fixed.push(msg)
  }
  await rpc('team_bot_state_put', { p_key: 'p1227_fix', p_value: { go: true, ...out, done_at: new Date().toISOString() } })
  fixed = true
}

// Every hour: forget post words older than 60 days, and take them out of any question still open that long.
let purgedAt = 0
export async function purgeWords(now = Date.now()) {
  if (now - purgedAt < 3600000) return
  purgedAt = now
  for (const msg of (await rpc('team_posts_purge', { p_days: 60 })) || []) {
    await inTurn(msg, async () => {
      const st = await rpc('team_bot_state_get', { p_key: 'confirm:' + msg })
      if (st?.open && !st.closed) await show({ ...st, words: null })
    }).catch(e => note(e, 'post words purge'))
  }
}

// P1222, once: wins already saved without a carrier. Bot state 'p1222_carriers' { go, fixes: { '<msg id>#<n>': carrier } }:
// a deal in fixes gets that carrier and its card is edited; every other blank one is asked in leaders-chat (the bot
// never saved the posts, so it can't read them again). Result: { done_at, fixed, asked, skipped } (win ids).
let backfilled = false
export async function backfillCarriers() {
  if (backfilled || health.confirm_buttons === 'starting') return
  const KEY = 'p1222_carriers'
  const job = await rpc('team_bot_state_get', { p_key: KEY })
  if (!job?.go || job.done_at) { backfilled = true; return }
  const posts = new Map()
  for (const w of (await rpc('team_bot_posted_wins', { p_team: TEAM(), p_days: 365 })) || []) {
    const [, msg, n] = String(w.msg || '').match(/^(.+)#(\d+)$/) || []
    if (msg) posts.set(msg, [...(posts.get(msg) || []), { ...w, n: Number(n) }])
  }
  const out = { fixed: [], asked: [], skipped: [] }
  for (const [msg, wins] of posts) {
    wins.sort((a, b) => a.n - b.n)
    const blank = wins.filter(w => !w.carrier)
    if (!blank.length) continue
    // the whole post is sent back to Ohvara, so it must be all here: every deal of it live, in order, with its draft date
    if (wins.some((w, i) => w.n !== i + 1 || !w.draft)) { out.skipped.push(...blank.map(w => w.id)); continue }
    await inTurn(msg, async () => {
      if (await rpc('team_bot_state_get', { p_key: 'confirm:' + msg }).then(s => s?.open)) return   // already asked
      const deals = wins.map(w => ({ ap: Number(w.ap), carrier: w.carrier || job.fixes?.[w.msg] || null, draft: w.draft }))
      const st = { msg, sender: wins[0].sender, sender_name: null, posted_at: wins[0].posted_at, name: wins[0].name, deals, saved: true }
      if (blank.some(w => job.fixes?.[w.msg])) await sync(msg, st.sender, null, Date.parse(st.posted_at), deals)
      if (isOpen(st)) await askLeaders(st, null)
      for (const w of blank) (job.fixes?.[w.msg] ? out.fixed : out.asked).push(w.id)
    })
  }
  await rpc('team_bot_state_put', { p_key: KEY, p_value: { ...job, ...out, done_at: new Date().toISOString() } })
  backfilled = true
  console.log(`P1222: ${out.fixed.length} blank carriers filled in, ${out.asked.length} asked in leaders-chat, ${out.skipped.length} skipped`)
}

// Once per start: deals saved under a carrier's old name (carriers.js RENAMED) get the new one, card included, so they
// all count as one carrier. Same whole-post rule as above; a leader's saved answer is renamed with it.
let renamed = false
export async function renameCarriers() {
  if (renamed) return 0
  const posts = new Map()
  for (const w of (await rpc('team_bot_posted_wins', { p_team: TEAM(), p_days: 365 })) || []) {
    const [, msg, n] = String(w.msg || '').match(/^(.+)#(\d+)$/) || []
    if (msg) posts.set(msg, [...(posts.get(msg) || []), { ...w, n: Number(n) }])
  }
  let count = 0
  for (const [msg, wins] of posts) {
    wins.sort((a, b) => a.n - b.n)
    if (!wins.some(w => RENAMED[w.carrier]) || wins.some((w, i) => w.n !== i + 1)) continue
    await inTurn(msg, async () => {
      const st = await rpc('team_bot_state_get', { p_key: 'confirm:' + msg })
      if (st?.deals?.some(d => RENAMED[d.carrier])) await putState({ ...st, deals: st.deals.map(d => (RENAMED[d.carrier] ? { ...d, carrier: RENAMED[d.carrier] } : d)) })
      await sync(msg, wins[0].sender, null, Date.parse(wins[0].posted_at), wins.map(w => ({ ap: Number(w.ap), carrier: RENAMED[w.carrier] || w.carrier, draft: w.draft })))
      count += wins.filter(w => RENAMED[w.carrier]).length
    })
  }
  renamed = true
  if (count) console.log(`Carriers: ${count} deals moved to a carrier's new name`)
  return count
}

// P1199: the old edited-in-place #leaderboard message is retired; the board is now posted daily / weekly / monthly
// (leaders.js).
// Once: delete the bot's old pinned board message (only the bot's own, by the id it saved).
export async function retireOldBoard() {
  const st = (await rpc('team_bot_state_get', { p_key: 'discord_board' }).catch(() => null)) || {}
  if (!st.message_id || st.retired_at) return
  await discord.deleteBoard(st.message_id)
  await rpc('team_bot_state_put', { p_key: 'discord_board', p_value: { ...st, retired_at: new Date().toISOString() } })
  console.log('Retired the old #leaderboard message')
}

// Every minute: post anything that missed Discord, take down wins a leader deleted, re-word posts whose name changed
// (a leader set the sender's real name, or the number became an agent), post any leaderboard that's due (9 PM CT), and
// close "Who is this?" alerts for numbers that got a name some other way.
let sweeping = false
export async function sweep() {
  if (sweeping) return                                           // the last one is still going (Discord slow)
  sweeping = true
  try {
    const todo = await rpc('team_bot_todo', { p_team: TEAM() })
    await toDiscord([
      ...(todo?.post || []).map(w => ({ ...w, state: 'new' })),
      ...(todo?.remove || []).map(w => ({ ...w, state: 'gone' })),
      ...(todo?.rename || []).map(w => ({ ...w, state: 'changed' })),
    ])
    await postNameNotes()
    await postRecruits()
    await postCalls()
    await postNews()
    await runReports().catch(e => note(e, 'reports'))
    await runTracker().catch(e => note(e, 'tracker line'))
    await checkUnnamed().catch(e => note(e, 'unnamed check'))
    await loadAliases().then(a => { health.carriers = `${Object.keys(a).length} learned words` }).catch(e => note(e, 'carrier words'))
    await backfillCarriers().catch(e => note(e, 'carrier backfill'))
    await fixPosts().catch(e => note(e, 'post fix'))
    await renameCarriers().catch(e => note(e, 'carrier rename'))
    await recheckBlanks().catch(e => note(e, 'carrier recheck'))
    await purgeWords().catch(e => note(e, 'post words purge'))
    await correctBoards().catch(e => note(e, 'board correct'))     // last: after everything above that can change a deal
    health.last_sweep_at = new Date().toISOString()
    await rpc('team_bot_state_put', { p_key: 'heartbeat', p_value: { at: new Date().toISOString(), whatsapp: health.whatsapp } })
  } catch (e) { note(e, 'sweep') } finally { sweeping = false }
}

// P1210: new applications from saintimperialgroup.com → one line each in leaders-chat. Any that didn't post go back
// for next minute (the portal bell + push already went to every Team Leader).
export async function postRecruits() {
  const rows = await rpc('team_bot_recruits_take', {}).catch(e => { note(e, 'recruits'); return [] })
  const list = Array.isArray(rows) ? rows : []
  for (let i = 0; i < list.length; i++) {
    try { await discord.leaders(recruitText(list[i])) } catch (e) {
      note(e, 'recruit post')
      await rpc('team_bot_recruits_back', { p_ids: list.slice(i).map(a => a.id) }).catch(() => {})
      return
    }
  }
}

// P1211: recruitment calls booked on the site → one line each in leaders-chat. Any that didn't post go back.
export async function postCalls() {
  const rows = await rpc('team_bot_calls_take', {}).catch(e => { note(e, 'calls'); return [] })
  const list = Array.isArray(rows) ? rows : []
  for (let i = 0; i < list.length; i++) {
    try { await discord.leaders(callText(list[i])) } catch (e) {
      note(e, 'call post')
      await rpc('team_bot_calls_back', { p_ids: list.slice(i).map(c => c.id) }).catch(() => {})
      return
    }
  }
}

// P1242: announcements a Team Leader ticked for Discord, once each. Any that didn't post go back.
export async function postNews() {
  if (!discord.newsHook()) return
  const rows = await rpc('team_bot_news_take', { p_team: TEAM() }).catch(e => { note(e, 'news'); return [] })
  const list = Array.isArray(rows) ? rows : []
  for (let i = 0; i < list.length; i++) {
    try { await discord.news(newsText(list[i])) } catch (e) {
      note(e, 'news post')
      await rpc('team_bot_news_back', { p_ids: list.slice(i).map(a => a.id) }).catch(() => {})
      return
    }
  }
}

// P1196: names saved on the /name page → one line each in leaders-chat. Any that didn't post go back for next minute.
export async function postNameNotes() {
  const notes = await rpc('team_bot_name_notes_take', {}).catch(e => { note(e, 'name notes'); return [] })
  const list = Array.isArray(notes) ? notes : []
  for (let i = 0; i < list.length; i++) {
    try { await discord.leaders(nameNoteText(list[i])) } catch (e) {
      note(e, 'name note')
      for (const n of list.slice(i)) await rpc('team_bot_name_note_add', { p_note: n }).catch(() => {})
      return
    }
  }
}

export async function alert(kind, text) {
  await discord.leaders(`⚠️ ${text}`).catch(e => note(e, 'alert discord'))
  await rpc('team_bot_alert', { p_kind: kind, p_detail: text }).catch(e => note(e, 'alert ohvara'))
}
