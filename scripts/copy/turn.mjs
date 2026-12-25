// P1259: the copy is one small database and several builders share it, so heavy work and walks through the portal take turns. A turn that
// nobody has renewed for 10 minutes is up for grabs, so a builder that crashed never blocks the rest.
import { spawnSync } from 'node:child_process'
import { change, q } from './db.mjs'

export const me = () => spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim() || 'someone'
const NOW = `select who, what, to_char(at at time zone 'America/Chicago', 'FMHH12:MI AM') as since from copy.turn`

// Takes the turn, or waits for it. Take it again to keep it longer.
export async function turn(what, { who = me(), wait = 10 * 60e3, say = console.log } = {}) {
  for (let end = Date.now() + wait, said = false; ; await new Promise(r => setTimeout(r, 5000))) {
    const [t] = await change(`update copy.turn set who = ${q(who)}, what = ${q(what)}, at = now() where who is null or who = ${q(who)} or at < now() - interval '10 minutes'; ${NOW}`)
    if (t.who === who) return
    if (Date.now() > end) throw new Error(`${t.who} has had the copy since ${t.since} (${t.what}). Nothing ran. Try again later.`)
    if (!said) { said = true; say(`${t.who} is using the copy since ${t.since}: ${t.what}. Waiting for my turn...`) }
  }
}
export const free = (who = me()) => change(`update copy.turn set who = null, what = null, at = null where who = ${q(who)}; ${NOW}`)
export const whose = async () => (await change(NOW))[0]
// Runs something while holding the turn, and gives it back whatever happens.
export async function holding(what, fn) { await turn(what); try { return await fn() } finally { await free().catch(() => {}) } }
