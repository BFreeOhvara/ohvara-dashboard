// P1248: the robot reads its own test emails (sent to robot.*@notices.ohvara.com) through the robot-inbox server function.
// The links in them sign someone in: use them, never print or save them.
import { db, scrub, sleep } from './lib.mjs'

export const NOT_DEPLOYED = 'the robot-inbox server function is not deployed yet, so test emails can\'t be read'
const ADDRESS = /^robot\.[a-z]{6}\.[a-z]{2,20}@notices\.ohvara\.com$/

// Every email to one robot since a time, newest first: [{ to, from, subject, at, text, links }].
export async function readMail(to, { since } = {}, call = body => db.functions.invoke('robot-inbox', { body })) {
  if (!ADDRESS.test(to)) throw new Error('Only a robot\'s own address can be read')
  const { data, error } = await call({ to, ...(since && { since: new Date(since).toISOString() }) })
  if (!error) return data.mails
  const status = error.context?.status, said = await error.context?.json?.().catch(() => null)
  if (status === 404) throw Object.assign(new Error(NOT_DEPLOYED), { notDeployed: true })
  throw Object.assign(new Error(`The test inbox could not be read: ${scrub(said?.error || said?.message || error.message)}`), { again: !status || status === 429 || status >= 500 })
}

// Waits for one email. subject: a pattern it must match. since: only mail after this moment (take it just before the send).
// Throws at once, with e.notDeployed, when the function isn't there; otherwise after ms, saying what did arrive.
export async function waitForMail(to, { since = Date.now() - 60e3, subject = /./, ms = 90e3, every = 4000 } = {}, call) {
  let last = null, seen = []
  for (const end = Date.now() + ms; ; await sleep(every)) {
    try { last = null; seen = await readMail(to, { since }, call); const m = seen.find(x => subject.test(x.subject)); if (m) return m }
    catch (e) { if (!e.again) throw e; last = e }
    if (Date.now() + every > end) break
  }
  if (last) throw last
  throw new Error(seen.length ? `The email didn't come in ${Math.round(ms / 1000)} seconds, only: ${seen.map(m => scrub(m.subject)).join(', ')}` : `No email came in ${Math.round(ms / 1000)} seconds`)
}
