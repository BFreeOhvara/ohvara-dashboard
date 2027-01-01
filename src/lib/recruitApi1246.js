// P1246 — how the recruit portal talks to the server. Pure: the supabase client is handed in, so node --test can fake it.
//   linkApi     the private link, before any sign-in (look, enter, again, stop), and "Is this your insurance email?" (mailOk, P1300)
//   myPortal    a signed-in recruit's own portal (the only five calls their account can make)
//   theirPortal a leader has it open: the same page; the steps that are the leader's go through the Tracker
//   portalApi   the leader's buttons on the Agents page
import { PATH } from './path1234.js'
import { typedHere } from './licensed1278.js'

const WAIT = 'That didn’t go through. Check your signal and try again.'
const zone = () => Intl.DateTimeFormat().resolvedOptions().timeZone
export const GONE = 'sign_in_again'
const fail = (message, code) => Object.assign(new Error(message || WAIT), { code: code || null })

export async function rpc(db, fn, args) {
  const { data, error } = await db.rpc(fn, args)
  // P1300: only a recruit's sign-in may ask for these. "permission denied" = they're an agent by now and this browser doesn't know it yet: same as GONE.
  if (error) throw error.hint === GONE || error.message === GONE || (error.code === '42501' && /^permission denied for function recruit_/.test(error.message || '')) ? fail('Sign in again', GONE) : fail(/fetch|network/i.test(error.message || '') ? WAIT : error.message, error.hint)
  return data
}
async function call(db, body) {
  const { data, error } = await db.functions.invoke('recruit-path', { body })
  if (!error) return data
  let d = null
  try { d = await error.context?.json() } catch { /* not JSON */ }
  throw fail(d?.error, d?.code)
}

// "/path#<64 letters>" opens the portal; "/path#stop-<code>" is the small link at the bottom of every email; "/path#mail-<64 letters>" says an insurance
// email is theirs (P1300).
export function readLink(hash) {
  const h = String(hash || '').trim().toLowerCase()
  const mail = /^#?mail-([0-9a-f]{64})$/.exec(h); if (mail) return { mail: mail[1] }
  const stop = /^#?stop-([0-9a-f-]{36})$/.exec(h), t = /^#?([0-9a-f]{64})(?:\.([a-z_]+))?$/.exec(h)
  return stop ? { stop: stop[1] } : t ? { t: t[1], ...(t[2] && t[2] !== 'stop' ? { pick: t[2] } : null) } : null // P1245: pick = the answer they tapped in the email
}
export const linkApi = db => ({
  look: t => call(db, { action: 'look', t }),
  // One tap: the link is used up here, and this browser is signed in. terms (P1300) = the version somebody licensed agreed to with their new password.
  // → false (the link ran out) · true (a recruit) · { agent, ask } (ask = they still have to pick a password)
  async enter(t, terms = null) {
    const r = await call(db, { action: 'enter', t, ...(terms ? { terms } : null), ...(await typedHere(db)) })
    if (r.state !== 'in') return false
    const { error } = await db.auth.verifyOtp({ token_hash: r.code, type: 'email' })
    if (error) throw fail('That didn’t go through. Ask for a new link below.', 'used')
    return r.agent ? { agent: true, ask: !!r.ask } : true
  },
  again: t => call(db, { action: 'again', t }),
  stop: code => call(db, { action: 'stop', code }),
  mailOk: t => call(db, { action: 'mail_ok', t }),
})

const MAX = 10 * 1024 * 1024
export async function sendFile(db, put, body, file, done) {
  if (file.size > MAX) throw fail('That file is over 10 MB. Try a smaller photo.')
  const up = await call(db, { ...body, name: file.name, type: file.type })
  let ok = false
  try { ok = (await put(up.url, { method: 'PUT', headers: { 'Content-Type': file.type }, body: file })).ok } catch { /* said below */ }
  if (!ok) throw fail('That file didn’t upload. Try again.')
  return call(db, { action: done, id: up.id })
}
const leadFile = (db, put, id, kind, file) => sendFile(db, put, { action: 'lead_file_new', id, kind }, file, 'lead_file_done')
export const myPortal = (db, { put = (...a) => fetch(...a) } = {}) => ({
  home: () => rpc(db, 'recruit_home', { p_tz: zone() }),
  save: change => rpc(db, 'recruit_save', { p_change: change, p_tz: zone() }),
  addFile: (kind, file) => sendFile(db, put, { action: 'file_new', kind }, file, 'file_done'),
  openFile: id => call(db, { action: 'file', id }).then(d => d.url),
  deleteMe: confirm => call(db, { action: 'delete', confirm }),
  password: async next => { const { error } = await db.auth.updateUser({ password: next }); if (error) throw fail(error.message) },
})

// Someone who started as a recruit and is an agent now: their seven steps and their files, to look at.
export const myOldPath = db => ({ home: () => rpc(db, 'recruit_back'), openFile: id => call(db, { action: 'back_file', id }).then(d => d.url) })

const LEADERS = new Set(PATH.filter(i => i.who === 'leader').flatMap(i => [i.key, i.tk]).filter(Boolean))
export const theirPortal = (db, id, { put = (...a) => fetch(...a) } = {}) => ({
  home: () => rpc(db, 'recruit_open', { p_id: id }),
  async save(change) {
    if (!LEADERS.has(change.done)) return rpc(db, 'recruit_fill', { p_id: id, p_change: change })
    await rpc(db, 'team_tracker_change', { p_id: id, p_change: { done: change.done } })
    return rpc(db, 'recruit_open', { p_id: id })
  },
  addFile: async (kind, file) => { await leadFile(db, put, id, kind, file); return rpc(db, 'recruit_open', { p_id: id }) }, // it says who added it
  openFile: file => call(db, { action: 'leader_file', id: file }).then(d => d.url),
})

export const portalApi = (db, { put = (...a) => fetch(...a) } = {}) => ({
  send: (id, email = null, { replace = false } = {}) => call(db, { action: 'send', id, email, replace }),
  copy: (id, email = null) => call(db, { action: 'copy', id, email }).then(d => d.link),
  nudge: id => call(db, { action: 'nudge', id }),
  pace: (id, pace) => rpc(db, 'recruit_pace', { p_id: id, p_fast: pace === 'fast' }),
  file: id => call(db, { action: 'leader_file', id }).then(d => d.url),
  addFile: (id, kind, file) => leadFile(db, put, id, kind, file),
  ofApp: app => rpc(db, 'recruit_of_app', { p_app: app }),
  // What's missing, and what the Dialer costs when this leader pays for the team's. cents = the price they said yes to.
  agentLook: id => call(db, { action: 'agent_look', id }),
  agent: (id, on, cents = null) => call(db, { action: 'agent', id, on, ...(cents ? { cents } : null) }),
  agentMail: id => call(db, { action: 'agent_mail', id }),
  // P1278: they picked the wrong one. Same as "I already have my license" in their own portal, and back.
  licensed: (id, yes) => rpc(db, 'recruit_fill', { p_id: id, p_change: { licensed: yes } }),
})
