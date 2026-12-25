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
export const athenaApi = db => ({
  // P1238: a Team Leader's ideas come beside the chat; none (not on for them, or it didn't load) = no light bulb
  home: async () => { const [ideas, thumbs, h] = await Promise.all([rpc(db, 'ideas_mine').catch(() => null), rpc(db, 'handbook_thumbs').catch(() => null), rpc(db, 'athena_home')]); return { ...h, ...(ideas ? { ideas } : {}), ...(thumbs ? { thumbs } : {}) } },
  thumb: (id, on) => rpc(db, 'handbook_thumb', { p_message: id, p_on: on }), // P1229: only where the team has a handbook
  ideaWant: (id, on) => rpc(db, 'idea_want', { p_idea: id, p_on: on }),
  say: (text, page, pick) => invoke(db, { action: 'say', text, page, ...(pick ? { pick } : {}) }),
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
