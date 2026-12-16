// P1188 — one WhatsApp post (or edit / delete) → Ohvara wins → Discord #wins, and the leaderboard kept in step.
// Ohvara is the source of truth: a post is sent to team_win_sync, which says per deal new / changed / same / gone /
// deleted, and only then is Discord touched. The same post twice (a restart, a WhatsApp re-send) is 'same': no repost.
import { parseDeals, winLine } from './parse.js'
import { boardText } from './pure.js'
import { rpc, discord, TEAM } from './services.js'

export const health = { whatsapp: 'starting', discord_bot: 'off', last_message_at: null, last_deal_at: null, last_board_at: null, errors: 0, last_error: null }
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

export async function handle(item, sender, senderName, opts = {}) {
  health.last_message_at = new Date(item.at).toISOString()
  let rows
  if (item.kind === 'delete') rows = await rpc('team_win_revoke', { p_msg: item.id })
  else {
    const deals = parseDeals(item.text, opts)
    // an edit can turn chatter into a deal or a deal into chatter; a fresh post with no deal is skipped without a call
    if (item.kind === 'post' && deals.length === 0) return
    rows = await rpc('team_win_sync', {
      p_team: TEAM(), p_msg: item.id, p_sender: sender, p_sender_name: senderName || null,
      p_posted_at: new Date(item.at).toISOString(), p_deals: deals,
    })
    if (deals.length) health.last_deal_at = new Date().toISOString()
  }
  if (await toDiscord(rows)) await refreshBoard(true)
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
    await rpc('team_bot_state_put', { p_key: 'heartbeat', p_value: { at: new Date().toISOString(), whatsapp: health.whatsapp } })
  } catch (e) { note(e, 'sweep') }
}

export async function alert(kind, text) {
  await discord.leaders(`⚠️ ${text}`).catch(e => note(e, 'alert discord'))
  await rpc('team_bot_alert', { p_kind: kind, p_detail: text }).catch(e => note(e, 'alert ohvara'))
}
