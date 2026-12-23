// P1235 — Athena's calls to the server (migration 370 and the athena function). The network only goes through the `db` handed in,
// so node --test can fake it. The app's own copy is hooks/athenaReal1235.js.
async function invoke(db, body) {
  const { data, error } = await db.functions.invoke('athena', { body })
  if (!error) return data
  let said = null
  try { said = await error.context?.json() } catch { /* not JSON */ }
  throw Object.assign(new Error(said?.error || 'That didn’t reach me. Check your connection and try again.'), { code: said?.code })
}
async function rpc(db, fn, args) {
  const { data, error } = await db.rpc(fn, args)
  if (error) throw Object.assign(new Error(error.message || 'Something went wrong. Try again.'), { code: error.hint || error.code })
  return data
}
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export const athenaApi = db => ({
  home: () => rpc(db, 'athena_home', { p_tz: zone() }),
  say: (text, page, pick) => invoke(db, { action: 'say', text, page, tz: zone(), ...(pick ? { pick } : {}) }),
  tap: (id, yes) => invoke(db, { action: 'tap', id, yes }),
  undo: id => invoke(db, { action: 'undo', id }),
  // a Team Leader's Tracker cards are the Tracker's own
  teamTap: (id, yes) => rpc(db, 'team_ai_confirm', { p_action: id, p_yes: yes }),
  teamUndo: id => rpc(db, 'team_ai_undo', { p_action: id }),
  todoAdd: text => rpc(db, 'athena_todo_add', { p_text: text }),
  todoDone: (id, on) => rpc(db, 'athena_todo_done', { p_id: id, p_on: on }),
  todoDrop: id => rpc(db, 'athena_todo_drop', { p_id: id }),
  voiceSet: on => rpc(db, 'athena_voice_set', { p_on: on }),
  talk: page => invoke(db, { action: 'talk', page }),
  hangUp: id => invoke(db, { action: 'hang_up', id }),
})
