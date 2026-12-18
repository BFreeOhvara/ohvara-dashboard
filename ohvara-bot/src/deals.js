// P1188 — one WhatsApp post (or edit / delete) → Ohvara wins → Discord #wins, and the leaderboard kept in step.
// Ohvara is the source of truth: a post is sent to team_win_sync, which says per deal new / changed / same / gone /
// deleted, and only then is Discord touched. The same post twice (a restart, a WhatsApp re-send) is 'same': no repost.
import { winLine, money, dayOf, draftOf, draftWords } from './parse.js'
import { readPost, aiOn } from './ai.js'
import { boardText, nameNoteText } from './pure.js'
import { rpc, discord, TEAM } from './services.js'

export const health = { whatsapp: 'starting', discord_bot: 'off', reader: aiOn() ? 'ai + rules' : 'rules only (no ANTHROPIC_API_KEY)', confirm_buttons: 'starting', last_message_at: null, last_deal_at: null, last_board_at: null, errors: 0, last_error: null }

// The leaders' "Needs a draft date" message with buttons. discordBot.js fills these in once Discord is ready; until then
// (or if the bot can't post in the leaders channel) a plain message goes by webhook instead.
export const confirmUI = { send: null, edit: null }
const note = (e, where) => { health.errors++; health.last_error = `${new Date().toISOString()} ${where}: ${String(e?.message || e).slice(0, 200)}`; console.error(where, e?.message || e) }

// Apply what team_win_sync / team_win_revoke returned to Discord.
export async function toDiscord(rows) {
  let touched = false
  for (const w of rows || []) {
    try {
      if ((w.state === 'new' || (w.state === 'changed' && !w.discord_message_id)) && !w.deleted) {
        const id = await discord.postWin(winLine(w))
        await rpc('team_win_discord', { p_win: w.id, p_message: id, p_state: 'posted', p_name: w.name })
        touched = true
      } else if (w.state === 'changed' && w.discord_message_id) {
        await discord.editWin(w.discord_message_id, winLine(w))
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

// One WhatsApp post (or its edit / delete) → Ohvara → Discord. Only approved deals with a draft date are counted; an
// approved deal with no date and no IMM waits for a leader ("confirm:<msg id>" in the bot state holds it, no client info).
export async function handle(item, sender, senderName, opts = {}) {
  health.last_message_at = new Date(item.at).toISOString()
  if (item.kind === 'delete') {
    const rows = await rpc('team_win_revoke', { p_msg: item.id })
    await closeConfirm(item.id, '🗑️ The agent deleted this post. Nothing counted.')
    if (await toDiscord(rows)) await refreshBoard(true)
    return
  }
  const read = await readPost(item.text, { ...opts, postedAt: item.at, onError: e => note(e, 'ai') })
  // a fresh post that isn't an approved deal is skipped without a call; an edit still syncs (it may take deals away)
  if (item.kind === 'post' && read.deals.length === 0) return
  const ready = read.deals.filter(d => d.draft)
  const waiting = read.deals.filter(d => !d.draft)
  const deals = [...ready, ...waiting]                     // dated first, so confirming later only adds at the end
  if (ready.length || item.kind === 'edit') await sync(item.id, sender, senderName, item.at, ready)
  if (waiting.length) await askLeaders({ msg: item.id, sender, sender_name: senderName || null, posted_at: new Date(item.at).toISOString(), deals, name: await nameOf(sender, senderName) })
  else await closeConfirm(item.id, '✏️ The agent edited the post. ' + (ready.length ? 'Counted with its draft date.' : 'Nothing to count now.'))
  if (ready.length) health.last_deal_at = new Date().toISOString()
}

async function sync(msg, sender, senderName, at, deals) {
  const rows = await rpc('team_win_sync', {
    p_team: TEAM(), p_msg: msg, p_sender: sender, p_sender_name: senderName || null,
    p_posted_at: new Date(at).toISOString(),
    p_deals: deals.map(d => ({ carrier: d.carrier || null, ap: d.ap, draft: d.draft || null })),
  })
  // before migration 344 the rows don't carry the draft date: take it from what we sent
  const withDraft = (rows || []).map((w, i) => (i < deals.length && !w.draft ? { ...w, draft: deals[i].draft } : w))
  if (await toDiscord(withDraft)) await refreshBoard(true)
}

// How the sender shows in Discord: the name Ohvara knows for the number, else their WhatsApp name.
async function nameOf(sender, senderName) {
  const known = await rpc('team_win_label', { p_team: TEAM(), p_sender: sender }).catch(() => null)
  return known || senderName || 'Someone'
}

function confirmText(st) {
  const what = st.deals.filter(d => !d.draft).map(d => [money(d.ap) + ' AP', d.carrier].filter(Boolean).join(' · ')).join(' and ')
  const day = new Date(Date.parse(st.posted_at)).toLocaleDateString('en-US', { timeZone: 'America/Chicago', month: 'short', day: 'numeric' })
  return `🕓 **Needs a draft date:** ${st.name} posted ${what} on ${day} with no draft date and no IMM. Not counted yet.`
}

async function askLeaders(st) {
  const key = 'confirm:' + st.msg
  const prev = (await rpc('team_bot_state_get', { p_key: key }).catch(() => null)) || {}
  const next = { ...st, open: true, discord: prev.discord || null }
  const text = confirmText(next)
  try {
    if (prev.discord && confirmUI.edit) await confirmUI.edit(prev.discord, text, st.msg, dayOf(Date.parse(st.posted_at)))
    else if (!prev.open && confirmUI.send) next.discord = await confirmUI.send(text, st.msg, dayOf(Date.parse(st.posted_at)))
    else if (!prev.open) await discord.leaders(`${text}\nAsk them to edit the post with the draft date (like 1/3) or IMM.`)
  } catch (e) {
    note(e, 'confirm ask')
    if (!prev.open) await discord.leaders(`${text}\nAsk them to edit the post with the draft date (like 1/3) or IMM.`).catch(() => {})
  }
  await rpc('team_bot_state_put', { p_key: key, p_value: next })
}

async function closeConfirm(msg, why) {
  const key = 'confirm:' + msg
  const st = await rpc('team_bot_state_get', { p_key: key }).catch(() => null)
  if (!st?.open) return
  await rpc('team_bot_state_put', { p_key: key, p_value: { ...st, open: false } })
  if (st.discord && confirmUI.edit) await confirmUI.edit(st.discord, `${confirmText(st)}\n${why}`, null).catch(e => note(e, 'confirm close'))
}

// A leader pressed a button: 'imm' (drafts the day it was posted), 'date' (with the date they typed) or 'skip'.
// → the line to show on the message, or { error } to show only to them.
export async function confirmDeal(msg, choice, dateText, who) {
  const key = 'confirm:' + msg
  const st = await rpc('team_bot_state_get', { p_key: key })
  if (!st?.open) return { error: 'Already handled.' }
  if (choice === 'skip') {
    await rpc('team_bot_state_put', { p_key: key, p_value: { ...st, open: false } })
    return { line: `${confirmText(st)}\n🚫 Not counted (${who}).` }
  }
  const draft = choice === 'imm' ? dayOf(Date.parse(st.posted_at)) : draftOf(dateText, Date.parse(st.posted_at))
  if (!draft) return { error: 'I couldn\'t read that date. Type it like 1/3.' }
  const deals = st.deals.map(d => (d.draft ? d : { ...d, draft }))
  await sync(st.msg, st.sender, st.sender_name, Date.parse(st.posted_at), deals)
  await rpc('team_bot_state_put', { p_key: key, p_value: { ...st, deals, open: false } })
  health.last_deal_at = new Date().toISOString()
  return { line: `${confirmText(st)}\n✅ Counted, ${draftWords(draft)} (${who}).` }
}

// The pinned #leaderboard message: post it once (its id kept in Ohvara), then edit it in place when it changes.
let lastBoard = ''
export async function refreshBoard(force = false) {
  try {
    const board = await rpc('team_board', { p_team: TEAM() })
    const body = boardText(board)
    const sameNumbers = body.replace(/_Updated[^\n]*$/, '') === lastBoard.replace(/_Updated[^\n]*$/, '')
    if (sameNumbers && !force) return
    const st = (await rpc('team_bot_state_get', { p_key: 'discord_board' })) || {}
    if (st.message_id) {
      try { await discord.editBoard(st.message_id, body) } catch (e) {
        if (!/ 404 /.test(e.message)) throw e
        st.message_id = null                                   // someone deleted it: post a new one
      }
    }
    if (!st.message_id) {
      const id = await discord.postBoard(body)
      await rpc('team_bot_state_put', { p_key: 'discord_board', p_value: { message_id: id } })
      const link = discord.boardLink(id)
      await discord.leaders(`📌 New leaderboard message${link ? `: ${link}` : ''} — pin it in #🏆-leaderboard (the bot edits it in place).`).catch(() => {})
    }
    lastBoard = body
    health.last_board_at = new Date().toISOString()
  } catch (e) { note(e, 'leaderboard') }
}

// Every minute: post anything that missed Discord, take down wins a leader deleted, re-word posts whose name changed
// (a leader set the sender's real name, or the number became an agent), and refresh the board (portal Sold changes it).
export async function sweep() {
  try {
    const todo = await rpc('team_bot_todo', { p_team: TEAM() })
    const changed = await toDiscord([
      ...(todo?.post || []).map(w => ({ ...w, state: 'new' })),
      ...(todo?.remove || []).map(w => ({ ...w, state: 'gone' })),
      ...(todo?.rename || []).map(w => ({ ...w, state: 'changed' })),
    ])
    await refreshBoard(changed)
    await postNameNotes()
    await rpc('team_bot_state_put', { p_key: 'heartbeat', p_value: { at: new Date().toISOString(), whatsapp: health.whatsapp } })
  } catch (e) { note(e, 'sweep') }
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
