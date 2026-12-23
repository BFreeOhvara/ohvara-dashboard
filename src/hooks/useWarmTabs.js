import { useEffect } from 'react'
import { scopeUser } from '../lib/accountScope.js'
import { apiKey, keptSnap, readKept } from '../lib/keep.js'
import { showsTeamTab } from '../lib/team1120.js'
import { isTeamMember } from '../lib/team1183.js'

// P1236 — once the portal is open and on screen, the other main tabs' data loads quietly, one read after another, so
// opening a tab shows the page and not a wait. Real accounts only. A read that fails is simply asked again by its page.
const quiet = (key, fn) => (keptSnap(key).done ? Promise.resolve() : readKept(key, fn))
export const idle = fn => {
  if (typeof window.requestIdleCallback === 'function') { const id = window.requestIdleCallback(fn, { timeout: 1500 }); return () => window.cancelIdleCallback(id) }
  const t = setTimeout(fn, 400)
  return () => clearTimeout(t)
}

async function inTurn(steps, on) {
  const uid = scopeUser()
  for (const s of steps) {
    if (!on() || uid !== scopeUser()) return
    await s()
  }
}

// The Team tab first (the slowest one): the page itself, then what its tabs show. Same keys as the pages use.
export async function warmTeam(team, agency, on = () => true) {
  await quiet('my-team', team.mine)
  const mine = keptSnap('my-team').data
  if (!showsTeamTab(mine)) { if (isTeamMember(mine) && on()) await quiet('team-member-page', team.memberPage); return }
  const house = mine?.team?.kind === 'house'
  const of = (name, fn) => () => quiet(apiKey(team, name), fn)
  await inTurn([
    () => quiet('team-page', team.page),
    of('invites', () => team.invites()),
    ...(house ? [of('wa-roster', () => team.waRoster().then(r => r || [])), of('tracker', () => team.tracker.load()), of('recruits', () => team.recruits())] : []),
    () => quiet('my-agency', agency.mine),
    ...(house ? [of('recruit-calls', () => team.recruitCalls().then(d => ({ d, at: Date.now() })))] : []),
  ], on)
}
// [[key, read], …], one after another.
export const warmKept = (list, on = () => true) => inTurn(list.map(([key, fn]) => () => quiet(key, fn)), on)

// `ready` = this portal's page is on screen with real data. `run(on)` does the reads.
export function useWarmTabs(ready, run) {
  useEffect(() => {
    if (!ready) return undefined
    let on = true
    const stop = idle(() => { Promise.resolve(run(() => on)).catch(() => {}) })
    return () => { on = false; stop() }
  }, [ready]) // eslint-disable-line react-hooks/exhaustive-deps
}
