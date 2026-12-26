// P1248: the robot reads its own test emails. On the test copy no email leaves: each one is in the caught list (P1259), so nothing has to be
// delivered and no inbox is needed. The links in them sign someone in: use them, never print or save them.
import { db, scrub, sleep } from './lib.mjs'

const ADDRESS = /^robot\.[a-z]{6}\.[a-z]{2,20}@notices\.ohvara\.com$/

// Every email to one robot since a time, newest first: [{ to, from, subject, at, text, links }].
export async function readMail(to, { since } = {}) {
  if (!ADDRESS.test(to)) throw new Error('Only a robot\'s own address can be read')
  let q = db.schema('copy').from('caught').select('at, to_whom, said, body').eq('kind', 'email').ilike('to_whom', `%${to}%`).order('id', { ascending: false }).limit(20)
  if (since) q = q.gte('at', new Date(since).toISOString())
  const { data, error } = await q
  if (error) throw Object.assign(new Error(`The caught list could not be read: ${scrub(error.message)}`), { again: true })
  return data.map(({ at, said, body: b }) => ({ to, at, from: b?.from, subject: b?.subject ?? '', text: b?.text ?? said ?? '', links: [...new Set(`${b?.html ?? ''} ${b?.text ?? ''}`.match(/https?:\/\/[^\s"'<>)]+/g) ?? [])].map(l => l.replaceAll('&amp;', '&')) }))
}

// Waits for one email. subject: a pattern it must match. since: only mail after this moment (take it just before the send).
// Throws after ms, saying what did arrive.
export async function waitForMail(to, { since = Date.now() - 60e3, subject = /./, ms = 45e3, every = 2000 } = {}) {
  let last = null, seen = []
  for (const end = Date.now() + ms; ; await sleep(every)) {
    try { last = null; seen = await readMail(to, { since }); const m = seen.find(x => subject.test(x.subject)); if (m) return m }
    catch (e) { if (!e.again) throw e; last = e }
    if (Date.now() + every > end) break
  }
  if (last) throw last
  throw new Error(seen.length ? `The email didn't come in ${Math.round(ms / 1000)} seconds, only: ${seen.map(m => scrub(m.subject)).join(', ')}` : `No email came in ${Math.round(ms / 1000)} seconds`)
}
