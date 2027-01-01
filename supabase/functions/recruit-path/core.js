// recruit-path rules (P1234, P1246). Pure: the database, sign-in, storage, email and the rate limit come in through deps.
//
// With a link (t), before any sign-in: look (never uses it up) · enter (once: makes the account if it's new, answers a one-time code the
// browser trades for a sign-in) · again (emails a new link to the address on file; always the same answer). From an email: stop { code }.
// A signed-in recruit: file_new { kind, name, type } · file_done { id } · file { id } · delete { confirm: 'DELETE' } (their account, for good). Everything else they do is recruit_save, direct.
// A Team Leader, with their sign-in: send { id, email?, replace? } · copy { id, email? } · nudge { id } · leader_file { id }
//   lead_file_new { id, kind, name, type } · lead_file_done { id } → a file they add for someone, marked with their name
//   form_pic { id } → a filled-in form's picture, for ten minutes · forms_wake → tells the forms bot there's one to send (P1239)
//   agent_look { id } → what's missing, and the Dialer's price if the leader pays for it · agent { id, on, cents? } → makes them an agent, or a recruit again
//   agent_mail { id } → emails a new agent their sign-in link again, until they've picked a password. A leader never sees that link.
// P1278: an agent in their first week: not_licensed → "Not licensed yet?" in Settings: they're a recruit from now on. Becoming one ends every sign-in, so it
// answers a one-time code, like enter. And agent { id, on: false } also works for someone who joined from an invite and never had a portal.
// pg_cron only: sweep → the reminder emails that are due (which one, and when, is lib/pathMails1234.js).
// P1300: pages → what goes out by itself right after somebody signed up: their page, and "Is this your insurance email?". The database asks for it in the same
// moment (path_post), and sweep looks again every ten minutes. From that second email: mail_ok { t } → it's theirs. It never signs anybody in.
// No texts. Nothing here removes anyone. Making someone an agent is $0, unless the leader pays for their team's Dialer and says yes to that price.
import { FIX_LINE, LINK, MAILS, dueMail, fixDue, mailFrom, mailKey, signDue, writer } from '../_shared/pathMails1234.js'
import { firstName, forState, missingFor } from '../_shared/path1234.js'

const ALLOWED = [
  /^https:\/\/(www\.)?saintimperialgroup\.com$/, /^https:\/\/portal\.ohvara\.com$/, /^https:\/\/ohvara-dashboard\.vercel\.app$/,
  /^(ohvara|capacitor|https):\/\/localhost$/i, /^http:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/,
]
export const originOk = o => ALLOWED.some(r => r.test(o))
export const TOKEN_RE = /^[0-9a-f]{64}$/
const UUID_RE = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i
const TYPES = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/heic': 'heic', 'image/webp': 'webp' }

// The secret sits after the #: browsers never send that part to a server, so it isn't in anyone's logs.
export const pageLink = (site, token) => `${site.replace(/\/+$/, '')}/path#${token}`
export const stopLink = (site, code) => `${site.replace(/\/+$/, '')}/path#stop-${code}`
export const mailLink = (site, token) => `${site.replace(/\/+$/, '')}/path#mail-${token}`
export const homeLink = site => `${site.replace(/\/+$/, '')}/agent/overview` // an agent has a password of their own: a plain link, nobody gets in with it

const esc = s => String(s).replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]))
// Reads like a person wrote it: no banner, no button, one plain link on its own line, signed by the leader.
export function mailFor(kind, me, rules, { to, token, stop, site, fn, leader = me.leader, reply = null, page = null, also = null }) {
  const [subject, words] = MAILS[kind](me, rules)
  const own = words.includes(LINK) || words.some(l => l.id) ? words : [...words, LINK] // P1245: { id, label } = an answer, its own link
  // P1301: one line more, right before the link to their page. An email with only answers in it gets that link too.
  const lines = !also ? own : own.includes(LINK) ? own.flatMap(l => (l === LINK ? [LINK, also] : [l])) : [...own, also, LINK]
  // P1300: somebody who came with a license gets the one about a contract too, so theirs can be stopped like a recruit's. "Is this your email?" may have gone to a stranger: no link to anybody's reminders.
  const mail = kind !== 'confirm' && (kind !== 'agent' || !!me.auto), link = page || (kind === 'confirm' ? mailLink : pageLink)(site, token), off = stopLink(site, stop), by = writer(leader)
  const to_ = l => `${link}.${l.id}`
  const p = l => `<p style="margin:0 0 14px">${l.id ? `<a href="${esc(to_(l))}">${esc(l.label)}</a>` : l === LINK ? `<a href="${esc(link)}">${esc(link)}</a>` : esc(l)}</p>`
  return {
    to, subject, from: mailFrom(leader, me.team), reply, // a reply goes to that leader's own email
    text: [`Hi ${firstName(me.name)},`, ...lines.map(l => (l.id ? `${l.label}: ${to_(l)}` : l === LINK ? link : l)), by, ...(mail ? [`Stop reminders: ${off}`] : [])].join('\n\n'),
    html: `<!doctype html><html><body style="font:15px/1.5 Arial,Helvetica,sans-serif;color:#222222">${p(`Hi ${firstName(me.name)},`)}${lines.map(p).join('')}${p(by)}${mail ? `<p style="margin:24px 0 0;font-size:12px;color:#777777"><a href="${esc(off)}" style="color:#777777">Stop reminders</a></p>` : ''}</body></html>`,
    // not on the first one: that header is how mailing lists look, and it's from one person to one person
    headers: kind === 'page' || kind === 'agent' || !mail ? {} : { 'List-Unsubscribe': `<${fn}?stop=${stop}>`, 'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click' },
  }
}

// The rules read plain "2026-12-26T10:30" as the clock on the wall. The server's clock isn't the recruit's, so moments are
// moved onto the recruit's wall first; then days, hours and "is it over yet" are all theirs.
export function onWall(iso, tz) {
  const f = Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' }).formatToParts(new Date(iso)).map(x => [x.type, x.value]))
  return `${f.year}-${f.month}-${f.day}T${f.hour}:${f.minute}:${f.second}`
}
// No address found: the email still goes, without one.
const replyTo = (d, p_person, p_by = null) => d.admin('recruit_reply', { p_person, p_by }).catch(() => null)
export function whichMail(row, now) {
  const at = v => (v ? onWall(v, row.tz) : v)
  const me = forState({ ...row.me, ...(row.own?.ask ? { ask: row.own.ask, n: row.own.n } : null), opened_at: at(row.me.opened_at), course: row.me.course && { ...row.me.course, at: at(row.me.course.at) } })
  const sent = Object.fromEntries(Object.entries({ ...row.mails, last: row.mail_at }).filter(([, v]) => v).map(([k, v]) => [k, at(v)]))
  const wall = new Date(at(now)); me.now = wall
  me.sign = me.flow ? signDue(me, sent, wall) : null // P1300: the contracts that wait for their signature
  const kind = dueMail(me, row.rules, { now: wall, hour: wall.getHours(), sent, own: row.own || null })
  // P1301: what Eterna wants fixed goes along with whatever is due today. Both are marked as sent.
  const fix = kind && kind !== 'fix' ? fixDue(me, row.rules, sent) : null
  return kind && { kind, key: [mailKey(kind, me), fix].filter(Boolean).join(' '), me, also: fix ? FIX_LINE : null }
}

export async function sweep(d, now = new Date()) {
  const n = { due: 0, sent: 0 }
  if (!d.send) return n
  for (const row of (await d.admin('my_path_mail_list')) || []) {
    try {
      const m = whichMail(row, now); if (!m) continue
      if (!await d.admin('my_path_mail_take', { p_person: row.person_id, p_mail: m.key })) continue
      n.due++
      const page = m.me.agent ? homeLink(d.site) : null; let ok = false
      try {
        const token = page ? null : await d.admin('recruit_link_new', { p_person: row.person_id, p_how: 'mail', p_by: null })
        ok = await d.send(mailFor(m.kind, m.me, row.rules, { to: row.email, page, token, stop: row.stop, site: d.site, fn: d.fn, reply: await replyTo(d, row.person_id), also: m.also }))
      } catch (e) { d.log(`sweep: ${e?.raw || e?.message}`) }
      // one that didn't go, for whatever reason, doesn't count as sent: it's tried again
      if (ok) { n.sent++; if (m.kind === 'ask') await d.admin('team_own_told', { p_person: row.person_id, p_key: m.me.ask.key }) } else await d.admin('my_path_mail_back', { p_person: row.person_id, p_mail: m.key })
    } catch (e) { d.log(`sweep: ${e?.raw || e?.message}`) }   // one person's trouble never stops the rest
  }
  return n
}

// P1300: what goes out by itself, one at a time. A page that didn't go is tried again for a day (path_due_done).
export async function pages(d) {
  const n = { due: 0, sent: 0 }
  if (!d.send) return n
  for (const row of (await d.admin('path_due_list')) || []) {
    try {
      const m = await d.admin('path_due_take', { p_person: row.person_id, p_kind: row.kind }); if (!m) continue
      n.due++
      const ok = await d.send(mailFor(m.mail, m.me, {}, { to: m.email, token: m.link, stop: m.stop, site: d.site, fn: d.fn, reply: m.mail === 'confirm' ? null : await replyTo(d, row.person_id) })).catch(() => false)
      await d.admin('path_due_done', { p_person: row.person_id, p_kind: row.kind, p_ok: !!ok })
      if (ok) n.sent++
    } catch (e) { d.log(`pages: ${e?.raw || e?.message}`) }   // one person's trouble never stops the rest
  }
  return n
}

const no = (error, code, status = 400) => ({ status, body: { error, ...(code ? { code } : {}) } })
const yes = body => ({ status: 200, body })

// The role comes from pending_signups, like every other account maker (claim-invite, app-review-logins): what's passed in app_metadata
// isn't on the row yet when handle_new_user runs, and it refuses anyone without a role. service = the server's own Supabase client.
export async function makeAccount(service, email) {
  const clean = email.trim().toLowerCase()
  const { error: pending } = await service.from('pending_signups').upsert({ email: clean, role: 'recruit', created_at: new Date().toISOString() })
  if (pending) throw new Error(`pending_signups: ${pending.message}`)
  const { data, error } = await service.auth.admin.createUser({ email: clean, email_confirm: true, role: 'recruit', app_metadata: { role: 'recruit' } })
  if (!error && data?.user) return data.user.id
  await service.from('pending_signups').delete().eq('email', clean)
  throw error ?? new Error('createUser failed')
}
// The sign-in behind a person: made once, theirs only. The email on file is the one that signs in.
export async function ensureAccount(d, { person_id, user_id, email }, attach = id => d.admin('recruit_account', { p_person: person_id, p_user: id })) {
  if (user_id) { if ((await d.account.email(user_id)) !== email) await d.account.setEmail(user_id, email); return user_id }
  const id = (await d.admin('recruit_unclaimed', { p_person: person_id })) || await d.account.create(email)
  await attach(id)
  return id
}
async function enter(d, t, terms = null) {
  const x = await d.admin('recruit_link_use', { p_raw: t })
  if (!x) return { state: 'old' }
  try {
    // P1278: somebody who made their account themselves may have typed an email that isn't theirs. Whoever opens this has the inbox, so it's theirs from
    // here on: a new password, signed out everywhere else. Unless this browser is signed in to that account with its password already: then it's them.
    const here = await d.user().catch(() => null)
    const theirs = id => d.admin('licensed_account', { p_person: x.person_id, p_user: id, p_raw: t, p_session: here?.id === id ? here.session ?? null : null })
    // an agent's account is theirs: its email is never moved from here
    const id = x.agent ? x.user_id : await ensureAccount(d, x, theirs)
    if (x.user_id) await theirs(id)
    // P1300: somebody licensed who signed up on a leader's link is an agent from here on, with their way to the first sale
    const o = await d.admin('link_opened', { p_person: x.person_id, p_user: id, p_raw: t, p_terms: terms })
    return { state: 'in', code: await d.account.code(x.email), ...(o?.agent ? { agent: true, ask: !!o.ask } : null) }
  } catch (e) { await d.admin('recruit_link_back', { p_raw: t }); throw e }   // our trouble, not theirs: the link still works
}

// ── A recruit becomes an agent ──
// The steps are counted here, by the same rules both of them see, never by the page that asks.
export async function agentLook(leader, id) {
  const x = await leader.rpc('recruit_agent_look', { p_id: id })
  if (x.me?.out) throw Object.assign(new Error('They aren’t on your list anymore'), { shown: true })
  const missing = missingFor(forState({ ...x.me, info: { ...x.me.info, npn: x.npn ? 'yes' : '' } }), x.rules)
  if (!x.account) missing.unshift({ key: 'portal', label: 'Their portal, sent', who: 'leader' })
  return { missing, dialer: x.dialer || null }
}
// The agent's link goes to their own email and nowhere else.
const mailAgent = async (d, r, by = null) => (d.send ? await d.send(mailFor('agent', { name: r.name, team: r.team, pass: r.pass }, {}, { to: r.email, token: r.link, stop: r.stop, site: d.site, fn: d.fn, leader: r.leader, reply: await replyTo(d, r.person_id, by) })).catch(() => false) : false)
async function makeAgent(d, leader, b) {
  if (typeof b.on !== 'boolean') return no('Unknown action')
  if (!b.on) return yes(await d.admin('recruit_from_agent', { p_person: b.id, p_by: leader.id }))   // checks who's asking itself: someone who joined from an invite has no portal to look at (P1278)
  const { missing } = await agentLook(leader, b.id)
  if (missing.length) return no(`Not yet. Still to do: ${missing.slice(0, 3).map(m => m.label).join(', ')}${missing.length > 3 ? ` and ${missing.length - 3} more` : ''}`, 'missing')
  const r = await d.admin('recruit_to_agent', { p_person: b.id, p_by: leader.id, p_cents: Number.isInteger(b.cents) ? b.cents : null })
  if (r.already) return yes({ ok: true, sent: null })
  return yes({ ok: true, sent: await mailAgent(d, r, leader.id) })
}

export async function handle(d, b, ip) {
  const action = String(b?.action || '')
  if (action === 'pages') return await d.isCron() ? yes(await pages(d)) : no('Not allowed', null, 401)
  if (action === 'sweep') return await d.isCron() ? yes({ pages: await pages(d), ...(await sweep(d)) }) : no('Not allowed', null, 401)
  if (action === 'mail_ok') {
    if (await d.over('recruit-path-mail', ip, 30, 3600)) return no('Too many tries. Wait a few minutes.', 'limit')
    const t = String(b.t || '').trim().toLowerCase()
    return yes(TOKEN_RE.test(t) ? await d.admin('path_mail_ok', { p_raw: t }) : { ok: false })
  }
  if (action === 'stop') {
    if (await d.over('recruit-path-stop', ip, 30, 3600)) return no('Too many tries. Wait a few minutes.', 'limit')
    if (UUID_RE.test(b.code || '')) await d.admin('my_path_stop', { p_code: b.code })
    return yes({ ok: true })   // the same answer whatever the code was
  }
  if (['look', 'enter', 'again'].includes(action)) {
    if (await d.over(`recruit-path-${action}`, ip, action === 'look' ? 60 : 20, 3600)) return no('Too many tries. Wait a few minutes.', 'limit')
    const t = String(b.t || '').trim().toLowerCase()
    if (action === 'again') {
      const m = TOKEN_RE.test(t) ? await d.admin('recruit_link_again', { p_raw: t }) : null
      if (m?.agent) await mailAgent(d, m)
      else if (m && d.send) await d.send(mailFor('again', m.me, {}, { to: m.email, token: m.link, stop: m.stop, site: d.site, fn: d.fn, reply: await replyTo(d, m.person_id) })).catch(() => false)
      return yes({ ok: true })   // never says whether the link was anyone's
    }
    if (!TOKEN_RE.test(t)) return yes({ state: 'bad' })
    if (action === 'enter') return yes(await enter(d, t, typeof b.terms === 'string' ? b.terms.slice(0, 20) : null))
    const r = await d.admin('recruit_link_look', { p_raw: t }), here = await d.user().catch(() => null)
    // P1300: signed in already, and it's their own link. prove = opening it still does something: it shows the email is theirs
    const own = here ? await d.admin('link_own', { p_raw: t, p_user: here.id }) : null
    return yes(own ? { ...r, own } : r)
  }
  if (action === 'form_pic' || action === 'forms_wake') { // P1239
    const leader = await d.user()
    if (!leader) return no('Sign in again', null, 401)
    if (action === 'form_pic') return UUID_RE.test(b.id || '') ? yes({ url: await d.sign(await leader.rpc('forms_pic', { p_job: b.id })) }) : no('That picture isn’t here anymore')
    const team = await leader.rpc('forms_wake_team', {}), h = team && await d.admin('forms_wake', { p_team: team })
    return yes({ ok: true, woke: !!h && !!d.wake && await d.wake(h).catch(() => false) })
  }
  if (['send', 'copy', 'nudge', 'leader_file', 'agent_look', 'agent', 'agent_mail'].includes(action)) {
    const leader = await d.user()
    if (!leader) return no('Sign in again', null, 401)
    if (!UUID_RE.test(b.id || '')) return no('That person is gone')
    if (action === 'leader_file') return yes({ url: await d.sign(await leader.rpc('team_path_file', { p_id: b.id })) })
    if (action === 'agent_look') return yes(await agentLook(leader, b.id))
    if (action === 'agent') return await makeAgent(d, leader, b)
    if (await d.over('recruit-path-send', leader.id, 60, 3600)) return no('That’s a lot of emails. Wait a few minutes.', 'limit')
    if (action === 'agent_mail') return yes({ ok: true, sent: await mailAgent(d, await d.admin('recruit_agent_mail', { p_person: b.id, p_by: leader.id }), leader.id) })
    if (action === 'nudge') {
      const m = await leader.rpc('recruit_nudge', { p_id: b.id })
      const token = await d.admin('recruit_link_new', { p_person: m.person_id, p_how: 'mail', p_by: leader.id })
      const sent = d.send ? await d.send(mailFor('nudge', m.me, {}, { to: m.email, token, stop: m.stop, site: d.site, fn: d.fn, leader: m.leader, reply: await replyTo(d, m.person_id, leader.id) })).catch(() => false) : false
      if (!sent) { await d.admin('my_path_mail_back', { p_person: m.person_id, p_mail: 'nudge' }); await d.admin('recruit_mail_failed', { p_person: m.person_id }) }
      return yes({ ok: true, sent })
    }
    const m = await leader.rpc('recruit_link', { p_id: b.id, p_email: typeof b.email === 'string' ? b.email : null, p_how: action === 'copy' ? 'copy' : 'email', p_replace: b.replace === true })
    await ensureAccount(d, m)
    if (action === 'copy') return yes({ ok: true, link: pageLink(d.site, m.link) })
    const sent = d.send ? await d.send(mailFor('page', m.me, {}, { to: m.email, token: m.link, stop: m.stop, site: d.site, fn: d.fn, leader: m.leader, reply: await replyTo(d, m.person_id, leader.id) })).catch(() => false) : false
    await d.admin(sent ? 'team_path_sent' : 'recruit_mail_failed', { p_person: m.person_id })
    return yes({ ok: true, sent, email: m.email })
  }
  if (!['file_new', 'file_done', 'file', 'back_file', 'lead_file_new', 'lead_file_done', 'next_file_new', 'next_file_done', 'delete', 'not_licensed'].includes(action)) return no('Unknown action')
  const me = await d.user()
  if (!me) return no('Sign in again', 'sign_in_again', 401)
  if (await d.over('recruit-path-file', me.id, 120, 3600)) return no('Too many tries. Wait a few minutes.', 'limit')
  if (action === 'delete') {
    if (b.confirm !== 'DELETE') return no('Type DELETE to confirm.')
    // Files first: once the rows are gone nobody would know what to remove. Trouble there stops it, and they can try again.
    const files = (await d.admin('recruit_delete_files', { p_uid: me.id })) || []
    if (files.length) await d.removeFiles(files)
    // P1260: and the rest of what's theirs: a photo, papers from when they were an agent, an upload that never finished. Empty while it's off for their team.
    const more = await d.admin('account_files', { p_uid: me.id })
    if (Array.isArray(more)) for (const b of new Set(more.map(f => f.bucket))) await d.removeFiles(more.filter(f => f.bucket === b).map(f => f.path), b)
    const gone = await d.admin('recruit_delete', { p_uid: me.id })
    // The sign-in itself. Their data is gone and they're signed out either way, so trouble here is logged, not shown; twice, because it frees their email.
    try { await d.account.remove(me.id) } catch { try { await d.account.remove(me.id) } catch (e) { d.log(`delete login: ${e?.message}`) } }
    for (const id of gone?.also || []) try { await d.account.remove(id) } catch (e) { d.log(`delete other login: ${e?.message}`) }   // P1264: two portals became one, and this was the other's
    return yes({ ok: true })
  }
  if (action === 'not_licensed') {
    if (b.confirm !== true) return no('Confirm it first')
    const email = await d.account.email(me.id)
    const x = await d.admin('licensed_not_yet', { p_user: me.id })   // says no after the first week, or once they have leads, sales or a plan
    return yes({ ok: true, at: x?.at, code: await d.account.code(email) })
  }
  if (action === 'next_file_new') {   // P1245: an agent's receipt for the step they're on
    const ext = TYPES[b.type]
    if (!ext) return no('Use a photo or a PDF')
    const f = await me.rpc('my_next_file_new', { p_kind: String(b.kind || ''), p_name: String(b.name || ''), p_ext: ext })
    return yes({ id: f.id, ...(await d.upload(f.path)) })
  }
  if (action === 'lead_file_new') {
    const ext = TYPES[b.type]
    if (!ext) return no('Use a photo or a PDF')
    if (!UUID_RE.test(b.id || '')) return no('That person is gone')
    const f = await me.rpc('recruit_lead_file_new', { p_id: b.id, p_kind: String(b.kind || ''), p_name: String(b.name || ''), p_ext: ext })
    return yes({ id: f.id, ...(await d.upload(f.path)) })
  }
  if (action === 'file_new') {
    const ext = TYPES[b.type]
    if (!ext) return no('Use a photo or a PDF')
    const f = await me.rpc('recruit_file_new', { p_kind: String(b.kind || ''), p_name: String(b.name || ''), p_ext: ext })
    return yes({ id: f.id, ...(await d.upload(f.path)) })
  }
  if (!UUID_RE.test(b.id || '')) return no('That file isn’t here')
  if (action === 'back_file') return yes({ url: await d.sign(await me.rpc('recruit_back_file', { p_id: b.id })) })   // an agent's own old files
  if (action === 'next_file_done') { await me.rpc('my_next_file_done', { p_id: b.id }); return yes({ ok: true }) }
  if (action === 'lead_file_done') { await me.rpc('recruit_lead_file_done', { p_id: b.id }); return yes({ ok: true }) }
  if (action === 'file_done') return yes(await me.rpc('recruit_file_done', { p_id: b.id }))
  return yes({ url: await d.sign(await me.rpc('recruit_file', { p_id: b.id })) })
}
