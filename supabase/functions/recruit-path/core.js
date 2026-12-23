// recruit-path rules (P1234). Pure: the database, storage, email and the rate limit come in through deps.
//
// The recruit, with their private link (t). No login; every database call checks the link again:
//   view · save { change } · file_new { kind, name, type } · file_done { id } · file { id }
// The email's own "stop reminders": stop { code }. A Team Leader, with their sign-in: send { id, email?, replace? } · leader_file { id }
// pg_cron only: sweep → the reminder emails that are due (which one, and when, is lib/pathMails1234.js).
// No texts. Nothing here removes anyone, charges anyone, or signs in anywhere else.
import { FOOT, MAILS, dueMail, mailKey } from '../_shared/pathMails1234.js'
import { forState } from '../_shared/path1234.js'

const ALLOWED = [
  /^https:\/\/(www\.)?saintimperialgroup\.com$/, /^https:\/\/portal\.ohvara\.com$/, /^https:\/\/ohvara-dashboard\.vercel\.app$/,
  /^(ohvara|capacitor|https):\/\/localhost$/i, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
]
export const originOk = o => ALLOWED.some(r => r.test(o))
export const TOKEN_RE = /^[0-9a-f]{64}$/
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const TYPES = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/webp': 'webp' }

// The secret sits after the #: browsers never send that part to a server, so it isn't in anyone's logs.
export const pageLink = (site, token, open) => `${site.replace(/\/+$/, '')}/path#${token}${open ? `.${open}` : ''}`

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
export function mailFor(kind, me, rules, { to, token, stop, site, fn }) {
  const [subject, lines, button] = MAILS[kind](me, rules)
  const link = pageLink(site, token), off = pageLink(site, token, 'stop')
  const [why] = FOOT.split(' Stop reminders')
  const p = l => `<p style="margin:0 0 14px;font:16px/1.55 Helvetica,Arial,sans-serif;color:#2b2620">${esc(l)}</p>`
  return {
    to, subject,
    text: [...lines, `${button}: ${link}`, `${why} Stop reminders: ${off}`].join('\n\n'),
    html: `<!doctype html><html><body style="margin:0;background:#f6f1e7"><div style="max-width:520px;margin:0 auto;padding:36px 28px">
<p style="margin:0 0 22px;font:600 12px/1 Helvetica,Arial,sans-serif;letter-spacing:.18em;text-transform:uppercase;color:#8a6d2f">Saint Imperial Group</p>
<h1 style="margin:0 0 18px;font:600 26px/1.25 Helvetica,Arial,sans-serif;color:#1d1a16">${esc(subject)}</h1>${lines.map(p).join('')}
<p style="margin:22px 0 8px"><a href="${esc(link)}" style="display:inline-block;padding:14px 24px;border-radius:999px;background:#1d1a16;color:#f6f1e7;font:600 16px/1 Helvetica,Arial,sans-serif;text-decoration:none">${esc(button)}</a></p>
<p style="margin:28px 0 0;font:13px/1.5 Helvetica,Arial,sans-serif;color:#7a7166">${esc(why)} <a href="${esc(off)}" style="color:#7a7166">Stop reminders</a></p></div></body></html>`,
    headers: { 'List-Unsubscribe': `<${fn}?stop=${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  }
}

// The rules read plain "2026-12-26T10:30" as the clock on the wall. The server's clock isn't the recruit's, so moments are
// moved onto the recruit's wall first; then days, hours and "is it over yet" are all theirs.
export function onWall(iso, tz) {
  const f = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(iso)).map(x => [x.type, x.value]))
  return `${f.year}-${f.month}-${f.day}T${f.hour}:${f.minute}:${f.second}`
}
export function whichMail(row, now) {
  const at = v => (v ? onWall(v, row.tz) : v)
  const me = forState({ ...row.me, course: row.me.course && { ...row.me.course, at: at(row.me.course.at) } })
  const sent = Object.fromEntries(Object.entries({ ...row.mails, last: row.mail_at }).filter(([, v]) => v).map(([k, v]) => [k, at(v)]))
  const wall = new Date(at(now))
  const kind = dueMail(me, row.rules, { now: wall, hour: wall.getHours(), sent })
  return kind && { kind, key: mailKey(kind, me), me }
}

export async function sweep(d, now = new Date()) {
  const n = { due: 0, sent: 0 }
  if (!d.send) return n
  for (const row of (await d.admin('my_path_mail_list')) || []) {
    try {
      const m = whichMail(row, now); if (!m) continue
      if (!await d.admin('my_path_mail_take', { p_person: row.person_id, p_mail: m.key })) continue
      n.due++
      const ok = await d.send(mailFor(m.kind, m.me, row.rules, { to: row.email, token: row.token, stop: row.stop, site: d.site, fn: d.fn })).catch(() => false)
      if (ok) n.sent++; else await d.admin('my_path_mail_back', { p_person: row.person_id, p_mail: m.key })
    } catch (e) { d.log(`sweep: ${e?.raw || e?.message}`) }   // one person's trouble never stops the rest
  }
  return n
}

const no = (error, code, status = 400) => ({ status, body: { error, ...(code ? { code } : {}) } })
const yes = body => ({ status: 200, body })
const BAD = 'This link doesn’t work anymore. Ask your leader for a new one.'

export async function handle(d, b, ip) {
  const action = String(b?.action || '')
  if (action === 'sweep') return await d.isCron() ? yes(await sweep(d)) : no('Not allowed', null, 401)
  if (action === 'stop') {
    if (await d.over('recruit-path-stop', ip, 30, 3600)) return no('Too many tries. Wait a few minutes.', 'limit')
    if (UUID_RE.test(b.code || '')) await d.admin('my_path_stop', { p_code: b.code })
    return yes({ ok: true })   // the same answer whatever the code was
  }
  if (action === 'send' || action === 'leader_file') {
    const leader = await d.leader()
    if (!leader) return no('Sign in again', null, 401)
    if (!UUID_RE.test(b.id || '')) return no('That person is gone')
    if (action === 'leader_file') return yes({ url: await d.sign(await leader.rpc('team_path_file', { p_id: b.id })) })
    if (await d.over('recruit-path-send', leader.id, 60, 3600)) return no('That’s a lot of emails. Wait a few minutes.', 'limit')
    const m = await leader.rpc('team_path_make', { p_id: b.id, p_email: typeof b.email === 'string' ? b.email : null, p_replace: b.replace === true })
    const sent = d.send ? await d.send(mailFor('page', m.me, {}, { to: m.email, token: m.token, stop: m.stop, site: d.site, fn: d.fn })).catch(() => false) : false
    if (sent) await d.admin('team_path_sent', { p_person: m.person_id })
    return yes({ ok: true, sent, email: m.email })
  }
  if (!['view', 'save', 'file_new', 'file_done', 'file'].includes(action)) return no('Unknown action')
  const t = String(b.t || '').trim().toLowerCase()
  if (await d.over(action === 'view' ? 'recruit-path-view' : 'recruit-path-save', ip, action === 'view' ? 240 : 120, 3600)) return no('Too many tries. Wait a few minutes.', 'limit')
  if (!TOKEN_RE.test(t)) return no(BAD, 'bad_link')
  const tz = typeof b.tz === 'string' ? b.tz : null
  if (action === 'view') return yes(await d.admin('my_path_view', { p_token: t, p_tz: tz }))
  if (action === 'save') return yes(await d.admin('my_path_save', { p_token: t, p_change: b.change && typeof b.change === 'object' ? b.change : null, p_tz: tz }))
  if (action === 'file_new') {
    const ext = TYPES[b.type]
    if (!ext) return no('Use a photo or a PDF')
    const f = await d.admin('my_path_file_new', { p_token: t, p_kind: String(b.kind || ''), p_name: String(b.name || ''), p_ext: ext })
    return yes({ id: f.id, ...(await d.upload(f.path)) })
  }
  if (!UUID_RE.test(b.id || '')) return no('That file isn’t here')
  if (action === 'file_done') return yes(await d.admin('my_path_file_done', { p_token: t, p_id: b.id }))
  return yes({ url: await d.sign(await d.admin('my_path_file', { p_token: t, p_id: b.id })) })
}
