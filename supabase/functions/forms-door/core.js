// P1239 — the forms bot's door: what to fill in next, and what happened. It never sees a list of people, only the one form it's on.
// No database client and no Deno in here, so the tests run the very same code. The rules are forms1239.js, the same file the portal reads.
import { withPaths } from '../_shared/path1234.js'
import { jobFor, orientationDay, planForms, settle, staleForms } from '../_shared/forms1239.js'

export const sha256 = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('')
const say = (status, body) => ({ status, body })
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/, RAW = /^[0-9a-f]{64}$/
export const MAX_JSON = 60000, MAX_PIC = 6 * 1024 * 1024
export const picType = b => (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 ? ['image/png', 'png'] : b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff ? ['image/jpeg', 'jpg'] : null)

// deps: { rpc(fn, args), over(bucket, key, max, seconds), get(path) → { bytes, type }, put(path, bytes, type), drop(paths), url, now() }
async function next(deps, t) {
  // Work out whose turn it is with the same rules the screens use, then hand out one.
  const c = await deps.rpc('forms_ctx', { p_team: t.team })
  const people = withPaths(c).people || []
  await deps.rpc('forms_plan', { p_team: t.team, p_new: planForms(people, c.rules), p_stale: staleForms(people, c.rules) })
  const job = await deps.rpc('forms_take', { p_team: t.team })
  if (!job) return say(200, { job: null, result: 'Nothing to fill in. Stop here.' })
  const links = {}
  for (const a of job.answers) if (a.how === 'file') {
    const raw = job.files[a.k] && await deps.rpc('forms_link', { p_job: job.id, p_way: 'down', p_path: job.files[a.k] })
    if (!raw) { await deps.rpc('forms_settle', { p_team: t.team, p_job: job.id, p_was: job.status, r: { to: 'hand', why: 'failed' } }); return say(200, { job: null, again: true, result: 'That one can’t go. Ask for the next one.' }) }
    links[a.k] = `${deps.url}?file=${raw}`
  }
  const pic = await deps.rpc('forms_link', { p_job: job.id, p_way: 'up', p_path: null })
  return say(200, { ...jobFor(job, { base: 'https://portal.ohvara.com', today: t.today, links, pic: `${deps.url}?picture=${pic}` }), more: job.more })
}
async function done(deps, t, b) {
  const job = UUID.test(String(b.job || '')) ? await deps.rpc('forms_job', { p_team: t.team, p_job: b.job }) : null
  if (!job) return say(404, { error: 'No such job. Ask for the next one.' })
  const r = settle(job, b, { today: t.today, auto: t.auto?.[job.form] === true })
  if (!r) return say(200, { ok: true, result: 'This one changed while you had it. Press nothing. Ask for the next one.' })
  if (r.to === 'sent') r.when = job.form === 'orientation' ? orientationDay(deps.now(), job.tz) : null
  const old = r.to === 'sent' || r.to === 'fill' || r.to === 'hand' ? job.pic : null
  const to = await deps.rpc('forms_settle', { p_team: t.team, p_job: job.id, p_was: job.status, r })
  if (!to) return say(200, { ok: true, result: 'This one changed while you had it. Press nothing. Ask for the next one.' })
  if (old && to !== 'sent' && job.status === 'filling' && to === 'fill') await deps.rpc('forms_pic_in', { p_job: job.id, p_path: null }).then(() => deps.drop([old])).catch(() => {})
  return say(200, { ok: true, ...(r.off ? { did_not_match: r.off } : null),
    result: { check: 'Saved. A leader looks at it first. Press nothing. Ask for the next one.', send: 'Saved. It’s approved, so you’ll get it again to send. Ask for the next one.', fill: 'Not right yet. You’ll get it again. Ask for the next one.', hand: 'Saved. A person takes it from here. Never try it again yourself. Ask for the next one.', sent: 'Saved. It’s sent. Ask for the next one.' }[to] })
}

export async function handle(deps, { method, auth, params, bytes, ip }) {
  const bad = async () => (await deps.over('forms-door-bad', ip, 20, 3600) ? say(429, { error: 'Too many tries. Wait an hour.' }) : null)
  // A link: one file down, or one picture up. The link is the key, and it works once.
  const down = params.get('file'), up = params.get('picture')
  if (down != null || up != null) {
    const raw = String(down ?? up), way = down != null ? 'down' : 'up', gone = async () => (await bad()) || say(410, { error: 'That link was used already, or it ran out. Ask for the job again.' })
    if (!RAW.test(raw) || (way === 'down') !== (method === 'GET')) return await gone()
    let pic = null, kind = null
    if (way === 'up') {
      if (!bytes.length || bytes.length > MAX_PIC) return say(413, { error: 'Send one PNG or JPEG, up to 6 MB.' })
      pic = bytes; kind = picType(pic)
      if (!kind) { try { const j = JSON.parse(new TextDecoder().decode(bytes)); pic = Uint8Array.from(atob(String(j.data || '').replace(/^data:image\/\w+;base64,/, '').replace(/\s/g, '')), c => c.charCodeAt(0)); kind = picType(pic) } catch { kind = null } }
      if (!kind) return say(415, { error: 'Send one PNG or JPEG.' })
    }
    const l = await deps.rpc('forms_link_use', { p_raw: raw, p_way: way })
    if (!l) return await gone()
    try {
      if (way === 'down') { const x = await deps.get(l.path); return { status: 200, file: x.bytes, type: x.type, name: `document.${l.path.split('.').pop()}` } }
      const path = `${l.path}.${kind[1]}`
      await deps.put(path, pic, kind[0])
      const was = await deps.rpc('forms_pic_in', { p_job: l.job, p_path: path })
      if (was) await deps.drop([was]).catch(() => {})
      return say(200, { ok: true, result: 'Picture saved.' })
    } catch (e) { await deps.rpc('forms_link_back', { p_raw: raw }); throw e }   // our trouble: the link still works
  }

  if (method !== 'POST') return say(405, { error: 'POST only' })
  if (bytes.length > MAX_JSON) return say(413, { error: 'Too big.' })
  const token = String(auth || '').replace(/^Bearer\s+/i, '').trim()
  const t = /^fdoor_[0-9a-f]{64}$/.test(token) ? await deps.rpc('forms_open', { p_hash: await sha256(token) }) : null
  if (!t) return (await bad()) || say(401, { error: 'That key doesn’t work. Ask for a new one in Ohvara.' })
  if (await deps.over('forms-door', t.team, 240, 3600)) return say(429, { error: 'Too many this hour. Stop and come back next time.' })
  if (!t.on) return say(409, { error: 'Forms are off in Ohvara. Stop here.' })
  let b
  try { b = JSON.parse(new TextDecoder().decode(bytes)) } catch { b = null }
  const type = String(b?.type || '').trim().toLowerCase()
  if (type === 'next') return await next(deps, t)
  if (type === 'done') return await done(deps, t, b)
  return say(400, { error: 'type is next or done.' })
}

