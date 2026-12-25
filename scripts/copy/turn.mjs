// P1259: the copy is one small database and several builders share it, so heavy work and walks through the portal take turns. A turn that
// nobody has renewed for 10 minutes is up for grabs, so a builder that crashed never blocks the rest.
import { spawnSync } from 'node:child_process'
import { basename } from 'node:path'
import { change, q } from './db.mjs'

export const me = () => `${spawnSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], { encoding: 'utf8' }).stdout.trim() || 'no branch'} in ${basename(process.cwd())}`
const NOW = `select who, what, to_char(at at time zone 'America/Chicago', 'FMHH12:MI AM') as since from copy.turn`

// Takes the turn, or waits for it. Take it again to keep it longer. True = it was already mine.
export async function turn(what, { who = me(), wait = 10 * 60e3, say = console.log } = {}) {
  for (let end = Date.now() + wait, said = false; ; await new Promise(r => setTimeout(r, 5000))) {
    const [t] = await change(`with was as (select * from copy.turn), got as (update copy.turn set who = ${q(who)}, what = ${q(what)}, at = now() where who is null or who = ${q(who)} or at < now() - interval '10 minutes' returning 1)
      select (select count(*) from got)::int as got, who, what, to_char(at at time zone 'America/Chicago', 'FMHH12:MI AM') as since from was`)
    if (t.got) return t.who === who
    if (Date.now() > end) throw new Error(`${t.who} has had the copy since ${t.since} (${t.what}). Nothing ran. Try again later.`)
    if (!said) { said = true; say(`${t.who} is using the copy since ${t.since}: ${t.what}. Waiting for my turn...`) }
  }
}
export const free = (who = me()) => change(`update copy.turn set who = null, what = null, at = null where who = ${q(who)}; ${NOW}`)
export const whose = async () => (await change(NOW))[0]
// Runs something while holding the turn, renews it while it runs, and gives it back whatever happens. If I had it already, I keep it.
export async function holding(what, fn) {
  const mine = await turn(what), again = setInterval(() => turn(what, { wait: 0 }).catch(() => {}), 4 * 60e3)
  try { return await fn() } finally { clearInterval(again); if (!mine) await free().catch(() => {}) }
}
