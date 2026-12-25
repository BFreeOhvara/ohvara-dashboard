// P1243 — the pay door's one job: check its own key, read one message, keep only what payDoor1243.js lets through. No database client and
// no Deno in here, so the tests run the very same code.
import { readPay } from './door.js'

export const MAX_BYTES = 600000
export const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')
const say = (status, body) => ({ status, body })
// deps: { rpc(fn, args), over(bucket, key, max, seconds) }
export async function handle(deps, { auth, raw, ip }) {
  const token = String(auth || '').replace(/^Bearer\s+/i, '').trim()
  if (raw.length > MAX_BYTES) return say(413, { error: 'Too big. Send fewer lines at a time.' })
  const t = /^epay_[0-9a-f]{64}$/.test(token) ? await deps.rpc('pay_open', { p_hash: await sha256(token) }) : null
  if (!t) return await deps.over('eterna-pay-bad', ip, 20, 3600) ? say(429, { error: 'Too many tries. Wait an hour.' }) : say(401, { error: 'That key doesn’t work. Ask for a new one in Ohvara.' })
  if (await deps.over('eterna-pay', t.team, 200, 3600)) return say(429, { error: 'Too many messages this hour. Wait and send once.' })
  if (!t.on) return say(409, { error: 'Real pay numbers are off in Ohvara. Nothing was kept.' })
  let body
  try { body = JSON.parse(raw) } catch { body = null }
  if (!body || typeof body !== 'object') return say(400, { error: 'That isn’t JSON. The format is in the bot’s instructions in Ohvara.' })
  const type = String(body.type || '').trim().toLowerCase()
  if (type === 'who') return say(200, { ok: true, read: t.people.map(p => p.name) })
  if (type === 'stopped') return say(200, await deps.rpc('pay_stop', { p_team: t.team, p_why: String(body.why || '').slice(0, 20) }))
  const r = readPay(body, t.day, t.people)
  if (r.error) return say(r.status, { error: r.error })
  if (r.note) return say(200, { ok: true, result: r.note })
  // the line's own mark holds a policy number, so only its hash is kept
  const slips = await Promise.all(r.slips.map(async s => ({ ...s, same: (await sha256(`${s.agent}|${s.same}`)).slice(0, 40) })))
  // a long page may come in parts under one run name: each part is its own, and the same part again changes nothing
  const part = (await sha256(JSON.stringify([slips.map(s => s.same), r.balances]))).slice(0, 8)
  return say(200, await deps.rpc('pay_take', { p_team: t.team, p_run: `${r.run}:${part}`, p: { slips, balances: r.balances, got: r.got, left_out: r.left_out } }))
}
