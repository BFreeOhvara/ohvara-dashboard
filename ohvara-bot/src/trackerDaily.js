// P1223 — the Agent Tracker's one quiet line in leaders-chat: "3 agents need a look" with a link. Off until an admin turns
// it on in the Tracker's settings (team_bot_tracker answers null until then). Once a day, in the 9 AM Central hour; nothing
// to say = no post. Never names anyone, never writes to agents. tracker1223.js is a copy of the page's rules file
// (src/lib/tracker1223.js; src/p1223.test.js fails if they differ), so the line and the page always agree.
import { rpc, discord, TEAM } from './services.js'
import { local, REPORTS } from './schedule.js'
import { buildRows, dailyLine, setZone } from './tracker1223.js'

export const TRACKER_LINK = 'https://portal.ohvara.com/agent/team?tab=tracker'
export const TRACKER_HOUR = 9
export const trackerDue = (ms, last) => { const l = local(ms); return l.h === TRACKER_HOUR && last !== l.date ? l.date : null }
export function trackerText(d, now = new Date()) {
  setZone(REPORTS.tz)
  const line = dailyLine(buildRows(d?.people || [], d?.rules, now))
  return line ? `${line}: ${TRACKER_LINK}` : null
}

let running = false
export async function runTracker(now = Date.now(), io = { rpc, post: t => discord.leaders(t), team: TEAM }) {
  if (local(now).h !== TRACKER_HOUR || running) return
  running = true
  try {
    const last = (await io.rpc('team_bot_state_get', { p_key: 'tracker_daily' }))?.date
    const date = trackerDue(now, last)
    if (!date) return
    const d = await io.rpc('team_bot_tracker', { p_team: io.team() })
    if (!d) return                                                  // switched off
    const text = trackerText(d, new Date(now))
    if (text) await io.post(text)
    await io.rpc('team_bot_state_put', { p_key: 'tracker_daily', p_value: { date } })
  } finally { running = false }
}
