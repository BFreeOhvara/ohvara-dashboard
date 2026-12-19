// P1188 — one WhatsApp post (or edit / delete) → Ohvara wins → Discord #wins, and the leaderboard kept in step.
// Ohvara is the source of truth: a post is sent to team_win_sync, which says per deal new / changed / same / gone /
// deleted, and only then is Discord touched. The same post twice (a restart, a WhatsApp re-send) is 'same': no repost.
import { money, dayOf, draftOf, draftWords } from './parse.js'
import { cardBody } from './cards.js'
import { readPost, aiOn } from './ai.js'
import { nameNoteText, recruitText, callText } from './pure.js'
import { runReports, checkUnnamed, refreshBoards } from './leaders.js'
import { rpc, discord, TEAM } from './services.js'

export const health = { whatsapp: 'starting', discord_bot: 'off', reader: aiOn() ? 'ai + rules' : 'rules only (no ANTHROPIC_API_KEY)', confirm_buttons: 'starting', last_message_at: null, last_deal_at: null, last_sweep_at: null, reports: null, brand: 'starting', errors: 0, last_error: null }

// The leaders' "Needs a draft date" message with buttons. discordBot.js fills these in once Discord is ready; until then
// (or if the bot can't post in the leaders channel) a plain message goes by webhook instead.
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

// One WhatsApp post (or its edit / delete) → Ohvara → Discord. Only approved deals with a draft date are counted; an
// approved deal with no date and no IMM waits for a leader ("confirm:<msg id>" in the bot state holds it, no client info).
export async function handle(item, sender, senderName, opts = {}) {
  health.last_message_at = new Date(item.at).toISOString()
  if (item.kind === 'delete') {
    const rows = await rpc('team_win_revoke', { p_msg: item.id })
    await closeConfirm(item.id, '🗑️ The agent deleted this post. Nothing counted.')
    await toDiscord(rows)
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
  await toDiscord(withDraft)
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
export async function sweep() {
  try {
    const todo = await rpc('team_bot_todo', { p_team: TEAM() })
    const renamed = (todo?.rename || []).length > 0
    await toDiscord([
      ...(todo?.post || []).map(w => ({ ...w, state: 'new' })),
      ...(todo?.remove || []).map(w => ({ ...w, state: 'gone' })),
      ...(todo?.rename || []).map(w => ({ ...w, state: 'changed' })),
    ])
    // P1205: a name changed → the leaderboard posts already out get the new name too (edited in place)
    if (renamed) await refreshBoards().catch(e => note(e, 'board rename'))
    await postNameNotes()
    await postRecruits()
    await postCalls()
    await runReports().catch(e => note(e, 'reports'))
    await checkUnnamed().catch(e => note(e, 'unnamed check'))
    health.last_sweep_at = new Date().toISOString()
    await rpc('team_bot_state_put', { p_key: 'heartbeat', p_value: { at: new Date().toISOString(), whatsapp: health.whatsapp } })
  } catch (e) { note(e, 'sweep') }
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
