// P1234 — the recruit-path function's rules, with a pretend database: the link, the limits, the emails and their clock.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { ensureAccount, handle, mailFor, makeAccount, onWall, originOk, pageLink, sweep, whichMail } from '../supabase/functions/recruit-path/core.js'
import { forState, missingFor } from './lib/path1234.js'
import { GONE, linkApi, myPortal, readLink, theirPortal } from './lib/recruitApi1246.js'

const T = 'a'.repeat(64), ID = '00000000-0000-4000-8000-000000000001'
const deps = (x = {}) => {
  const calls = [], mails = []
  return { calls, mails, admin: async (fn, a) => { calls.push([fn, a]); return x.answer ? x.answer(fn, a) : { ok: true } }, user: async () => x.user || null, account: { create: async e => { calls.push(['create', e]); return 'new' }, email: async () => x.was || 'm@example.com', setEmail: async (id, e) => { calls.push(['setEmail', id, e]) }, code: async e => { if (x.broken) throw new Error('down'); return `code for ${e}` } }, send: 'send' in x ? x.send : async m => { mails.push(m); return true },
    upload: async path => ({ path, url: 'https://up' }), sign: async p => `https://down/${p}`, over: async () => x.over || false, isCron: async () => !!x.cron, site: 'https://saintimperialgroup.com', fn: 'https://fn', log: () => {} }
}
const me = { name: 'Marcus Reed', leader: 'Nate Cole', team: 'Saint Imperial Group', dates: {}, done: {} }
const link = { person_id: ID, user_id: null, link: T, stop: ID, email: 'm@example.com', me, leader: 'Nate' }
const names = d => d.calls.map(c => c[0])
test('a bad link never reaches the database', async () => {
  for (const t of ['', 'abc', `${T}0`, 'g'.repeat(64), null]) for (const action of ['look', 'enter']) { const d = deps(); assert.deepEqual((await handle(d, { action, t }, 'ip')).body, { state: 'bad' }); assert.equal(d.calls.length, 0) }
})
test('too many tries stop before the database', async () => {
  for (const b of [{ action: 'look', t: T }, { action: 'enter', t: T }, { action: 'again', t: T }, { action: 'stop', code: ID }]) { const d = deps({ over: true }); assert.equal((await handle(d, b, 'ip')).body.code, 'limit'); assert.equal(d.calls.length, 0) }
})
test('looking never uses the link; one tap does, and makes the account only the first time', async () => {
  const l = deps({ answer: () => ({ state: 'good', first: 'Marcus' }) }); await handle(l, { action: 'look', t: T }, 'ip'); assert.deepEqual(names(l), ['recruit_link_look'])
  const use = user_id => fn => (fn === 'recruit_link_use' ? { person_id: ID, user_id, email: 'm@example.com' } : null)
  const a = deps({ answer: use(null) }); assert.deepEqual((await handle(a, { action: 'enter', t: T }, 'ip')).body, { state: 'in', code: 'code for m@example.com' })
  assert.deepEqual(names(a), ['recruit_link_use', 'recruit_unclaimed', 'create', 'licensed_account', 'link_opened'])
  const b = deps({ answer: use('u1') }); await handle(b, { action: 'enter', t: T }, 'ip'); assert.deepEqual(names(b), ['recruit_link_use', 'licensed_account', 'link_opened'])
  const old = deps({ answer: () => null }); assert.deepEqual((await handle(old, { action: 'enter', t: T }, 'ip')).body, { state: 'old' })
  const c = deps({ answer: use('u1'), broken: true }); await assert.rejects(handle(c, { action: 'enter', t: T }, 'ip')); assert.equal(names(c).at(-1), 'recruit_link_back', 'our trouble gives the link back')
})
test('another email: their sign-in moves to it', async () => { const d = deps({ was: 'wrong@example.com' }); await ensureAccount(d, { person_id: ID, user_id: 'u1', email: 'm@example.com' }); assert.deepEqual(d.calls, [['setEmail', 'u1', 'm@example.com']]) })
test('Send me a new link says the same thing whoever asks', async () => {
  const good = deps({ answer: () => link }), none = deps({ answer: () => null }), bad = deps()
  for (const [d, t] of [[good, T], [none, T], [bad, 'x']]) assert.deepEqual((await handle(d, { action: 'again', t }, 'ip')).body, { ok: true })
  assert.equal(good.mails.length, 1); assert.equal(good.mails[0].to, 'm@example.com'); assert.equal(none.mails.length + bad.mails.length, 0)
})
test('everything else needs a sign-in; the sweep needs the timer', async () => {
  for (const action of ['send', 'copy', 'nudge', 'leader_file', 'file_new', 'file_done', 'file']) assert.equal((await handle(deps(), { action, id: ID }, 'ip')).status, 401, action)
  assert.equal((await handle(deps(), { action: 'sweep' }, 'ip')).status, 401)
  for (const action of ['drop', 'view', 'save']) assert.equal((await handle(deps(), { action, t: T }, 'ip')).status, 400, action)
})
const leader = { id: 'l', rpc: async () => link }
test('send: from the leader, plain, one link; marked sent only when it went', async () => {
  const d = deps({ user: leader }), r = await handle(d, { action: 'send', id: ID }, 'ip'), m = d.mails[0]
  assert.deepEqual(r.body, { ok: true, sent: true, email: 'm@example.com' }); assert.equal(names(d).at(-1), 'team_path_sent')
  assert.equal(m.from, 'Nate at Saint Imperial Group'); assert.match(m.text, /^Hi Marcus,/); assert.ok(m.text.split('\n\n').includes(`https://saintimperialgroup.com/path#${T}`), 'alone on its line')
  assert.deepEqual(m.headers, {}, 'no list header on the first one'); assert.ok(m.text.includes(`#stop-${ID}`)); assert.doesNotMatch(m.html, /<img|<table|<button|background/)
  assert.ok(!JSON.stringify(r.body).includes(T), 'the answer never carries the link')
  const f = deps({ user: leader, send: async () => false }); assert.equal((await handle(f, { action: 'send', id: ID }, 'ip')).body.sent, false); assert.equal(names(f).at(-1), 'recruit_mail_failed')
})
test('a reply goes to the leader the email is from; no address on file still sends it', async () => {
  const at = (fn, a) => (fn === 'recruit_reply' ? `${a.p_by || 'owner'}@example.com` : link)
  const d = deps({ user: leader, answer: at }); await handle(d, { action: 'send', id: ID }, 'ip'); assert.equal(d.mails[0].reply, 'l@example.com', 'whoever sent it')
  const a = deps({ answer: at }); await handle(a, { action: 'again', t: T }, 'ip'); assert.equal(a.mails[0].reply, 'owner@example.com', 'their own leader')
  const n = deps({ user: leader, answer: fn => (fn === 'recruit_reply' ? null : link) }); await handle(n, { action: 'send', id: ID }, 'ip'); assert.equal(n.mails.length, 1); assert.equal(n.mails[0].reply, null)
})
test('copy gives the leader the link and sends nothing; a nudge that fails can be tried again', async () => {
  const d = deps({ user: leader }); assert.equal((await handle(d, { action: 'copy', id: ID }, 'ip')).body.link, pageLink('https://saintimperialgroup.com', T)); assert.equal(d.mails.length, 0)
  const n = deps({ user: leader, answer: () => T }); assert.equal((await handle(n, { action: 'nudge', id: ID }, 'ip')).body.sent, true); assert.ok(n.mails[0].headers['List-Unsubscribe'])
  const f = deps({ user: leader, answer: () => T, send: async () => false }); await handle(f, { action: 'nudge', id: ID }, 'ip'); assert.deepEqual(names(f).slice(-2), ['my_path_mail_back', 'recruit_mail_failed'])
})
test('files: photos and PDFs only', async () => {
  const user = { id: 'u', rpc: async () => ({ id: ID, path: 'p/x.pdf' }) }
  assert.equal((await handle(deps({ user }), { action: 'file_new', type: 'text/html', name: 'x.html', kind: 'Certificate' }, 'ip')).status, 400)
  assert.equal((await handle(deps({ user }), { action: 'file_new', type: 'application/pdf', name: 'x.pdf', kind: 'Certificate' }, 'ip')).body.url, 'https://up')
})
test('an email can’t carry someone’s typed code', () => {
  const m = mailFor('again', { name: '<img src=x>', leader: '"><b>', team: 'T', dates: {}, done: {} }, {}, { to: 'a', token: T, stop: ID, site: 'https://s', fn: 'https://f' })
  assert.doesNotMatch(m.html, /<img|"><b>/)
})
test('only our own sites may call it', () => {
  assert.ok(originOk('https://portal.ohvara.com') && originOk('https://saintimperialgroup.com'))
  for (const o of ['https://saintimperialgroup.com.evil.io', 'https://evil.io', 'http://portal.ohvara.com']) assert.ok(!originOk(o), o)
})

const row = (x = {}) => ({ person_id: ID, stop: ID, email: 'm@example.com', tz: 'America/Los_Angeles', mails: {}, mail_at: null, rules: {},
  me: { id: 'me', name: 'Marcus Reed', team: 'SIG', leader: 'Nate', st: 'TX', step: 'exam', dates: { exam_at: '2026-12-26T10:30' }, done: {}, info: null, course: null }, ...x })
test('the clock is the recruit’s: Los Angeles, Hawaii and New York, and the hour the clocks change', () => {
  assert.equal(onWall('2026-12-26T07:30:00Z', 'America/Los_Angeles'), '2026-12-25T23:30:00')
  assert.equal(onWall('2027-03-14T10:00:00Z', 'America/Los_Angeles'), '2027-03-14T03:00:00')
  const at = (iso, tz) => whichMail(row({ tz }), new Date(iso))?.kind || null
  assert.equal(at('2026-12-26T14:00:00Z', 'America/New_York'), 'exam0')        // 9 AM there
  assert.equal(at('2026-12-26T14:00:00Z', 'America/Los_Angeles'), null)        // 6 AM there: too early
  assert.equal(at('2026-12-26T17:00:00Z', 'America/Los_Angeles'), 'exam0')     // 9 AM
  assert.equal(at('2026-12-26T05:00:00Z', 'Pacific/Honolulu'), 'exam1')        // still Christmas, 7 PM
  assert.equal(at('2026-12-26T21:00:00Z', 'America/Los_Angeles'), null)        // 1 PM, two and a half hours in: not yet
  assert.equal(at('2026-12-26T22:00:00Z', 'America/Los_Angeles'), 'result')    // 2 PM
})
test('one a day on their clock, whatever it was', () => {
  const now = new Date('2026-12-26T17:00:00Z')
  assert.equal(whichMail(row({ mail_at: '2026-12-26T16:50:00Z' }), now), null)                // earlier today
  assert.equal(whichMail(row({ mail_at: '2026-12-26T03:00:00Z' }), now).kind, 'exam0')         // last night, their time
})
test('the sweep: claims before sending, gives it back if it fails, and one bad row stops nobody', async () => {
  const now = new Date('2026-12-26T17:00:00Z')
  const d = deps({ answer: fn => (fn === 'my_path_mail_list' ? [{ ...row(), tz: 'Mars/Base' }, row()] : true) })
  assert.deepEqual(await sweep(d, now), { due: 1, sent: 1 }); assert.deepEqual(d.calls.map(c => c[0]), ['my_path_mail_list', 'my_path_mail_take', 'recruit_link_new', 'recruit_reply'])
  assert.equal(d.calls[1][1].p_mail, 'exam0:2026-12-26')
  const f = deps({ send: async () => { throw new Error('down') }, answer: fn => (fn === 'my_path_mail_list' ? [row()] : true) })
  assert.deepEqual(await sweep(f, now), { due: 1, sent: 0 }); assert.equal(f.calls.at(-1)[0], 'my_path_mail_back')
  const taken = deps({ answer: fn => (fn === 'my_path_mail_list' ? [row()] : false) }); await sweep(taken, now); assert.equal(taken.mails.length, 0)
})
test('the link: read from after the #; the stop link is its own', async () => {
  assert.deepEqual(readLink(`#${T}`), { t: T }); assert.deepEqual(readLink(`#${T}.stop`), { t: T }, 'an old email still opens'); assert.deepEqual(readLink(`#${T}.passed`), { t: T, pick: 'passed' }, 'P1245: the answer tapped in the email'); assert.deepEqual(readLink(`#stop-${ID}`), { stop: ID })
  assert.equal(readLink('#abc'), null); assert.equal(readLink(''), null); assert.equal(pageLink('https://s/', T), `https://s/path#${T}`)
})
test('the browser side: sign in with the code, big files refused, a lost sign-in is known, a leader’s step goes to the Tracker', async () => {
  const seen = [], db = (x = {}) => ({ rpc: async (fn, a) => { seen.push([fn, a]); return x.rpc || { data: { me: {} } } }, functions: { invoke: async (_, { body }) => ({ data: x.fn?.(body) }) }, auth: { verifyOtp: async a => { seen.push(['otp', a]); return { error: x.otp || null } } } })
  assert.equal(await linkApi(db({ fn: () => ({ state: 'in', code: 'c' }) })).enter(T), true); assert.deepEqual(seen.pop(), ['otp', { token_hash: 'c', type: 'email' }])
  assert.equal(await linkApi(db({ fn: () => ({ state: 'old' }) })).enter(T), false)
  await assert.rejects(myPortal(db()).addFile('Certificate', { size: 11 * 1024 * 1024 }), /10 MB/)
  await assert.rejects(myPortal(db({ rpc: { error: { message: 'Sign in again', hint: GONE } } })).home(), e => e.code === GONE)
  seen.length = 0; await theirPortal(db(), 'p').save({ done: 'eterna' }); assert.deepEqual(seen.map(x => x[0]), ['team_tracker_change', 'recruit_open'])
  seen.length = 0; await theirPortal(db(), 'p').save({ info: { first: 'A' } }); assert.deepEqual(seen.map(x => x[0]), ['recruit_fill'])
  // P1254: a leader adds a file for them, and it opens their portal again; the recruit's own goes the way it did
  const did = [], put = async () => ({ ok: true }), fdb = db({ fn: b => { did.push(b.action); return { id: 'f', url: 'u' } } }), pdf = { size: 9, name: 'a.pdf', type: 'application/pdf' }
  seen.length = 0; await theirPortal(fdb, 'p', { put }).addFile('Certificate', pdf); assert.deepEqual([did, seen.map(x => x[0])], [['lead_file_new', 'lead_file_done'], ['recruit_open']])
  did.length = 0; await myPortal(fdb, { put }).addFile('Other', pdf); assert.deepEqual(did, ['file_new', 'file_done'])
  await assert.rejects(myPortal(fdb, { put: async () => ({ ok: false }) }).addFile('Other', pdf), /didn’t upload/)
})
test('the evening email: 7 PM with no check-in, three evenings at most, never after a check-in', () => {
  const p = { step: 'studying', dates: { course_start: '2026-12-20' }, course: { list: [] } }, at = (d, h, checkins = [], sent, opened_at = '2026-12-20T15:00:00Z') => whichMail(row({ me: { ...row().me, ...p, checkins, opened_at }, tz: 'America/New_York', mails: sent || { day1: '2026-12-20T15:00:00Z' } }), new Date(`2026-12-${d}T${h}:30:00-05:00`))?.kind || null
  assert.equal(at(21, 18), null); assert.equal(at(21, 19), 'quiet'); assert.equal(at(21, 19, [{ on: '2026-12-21' }]), null)
  assert.equal(at(24, 19, [{ on: '2026-12-21' }], { quiet: '2026-12-23T00:30:00Z' }), 'quiet'); assert.equal(at(25, 19, [{ on: '2026-12-21' }]), null)
  // never been in: no "how did today go". First in on day 5, late at night their time: that day is day 0, so the next evening asks
  const sent = { day1: '2026-12-20T15:00:00Z', cutoff4: '2026-12-23T15:00:00Z' }
  assert.equal(at(21, 19, [], undefined, null), null); assert.equal(at(28, 19, [], sent, null), null)
  assert.equal(at(25, 19, [], sent, '2026-12-26T02:00:00Z'), null); assert.equal(at(26, 19, [], sent, '2026-12-26T02:00:00Z'), 'quiet')
})
test('an account: the sign-up check is told first, and nothing is left behind when it fails', async () => {
  const run = async made => { const log = []; const db = { from: t => ({ upsert: async r => { log.push([t, r.email, r.role]); return { error: null } }, delete: () => ({ eq: async (_, e) => { log.push([t, 'clear', e]) } }) }), auth: { admin: { createUser: async u => { log.push(['make', u.email, u.role]); return made } } } }
    return { id: await makeAccount(db, ' M@Example.com ').catch(e => e.message), log } }
  assert.deepEqual(await run({ data: { user: { id: 'u' } }, error: null }), { id: 'u', log: [['pending_signups', 'm@example.com', 'recruit'], ['make', 'm@example.com', 'recruit']] })
  assert.deepEqual(await run({ data: { user: null }, error: new Error('no') }), { id: 'no', log: [['pending_signups', 'm@example.com', 'recruit'], ['make', 'm@example.com', 'recruit'], ['pending_signups', 'clear', 'm@example.com']] })
})
test('a failure never gets the check mark', async () => {
  const { readFileSync } = await import('node:fs'), { execSync } = await import('node:child_process')
  const files = execSync('git ls-files src', { encoding: 'utf8' }).split('\n').filter(f => /\.jsx?$/.test(f) && !/\.test\.|lib\/ota\.js/.test(f)), bad = []
  for (const f of files) for (const m of readFileSync(f, 'utf8').matchAll(/(?<![\w.])note\((?:(?:e|err|error|x)\??\.message\b|failWords\(e\)|err \|\||error\)|['"`](?:Couldn’t|Could not|That did(?:n’t| not)))/g)) bad.push(`${f}: ${m[0]}`)
  assert.deepEqual(bad, [])
  assert.match(readFileSync('src/template/kit.jsx', 'utf8'), /note\.bad \? <AlertCircle/)
})

// ── P1246: make them an agent, and back ──
const ready = { ...me, st: 'TX', path: 'licensed', npn: '20010046' }
const allDone = () => { // every step this person has, done
  const done = {}; let p = { ...ready, step: 'contracting', info: { npn: 'yes' }, files: [], training: [], checkins: [] }
  for (let n = 0; n < 60; n++) { const m = missingFor(forState({ ...p, done }), {}); if (!m.length) break; for (const x of m) done[x.key] = { at: '2026-12-23T10:00:00Z' }; p = { ...p, course: { ended: true, list: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, end: '2026-12-20' })) }, training: Array(6).fill('rec') } }
  return { ...p, done }
}
const ask = (over = {}) => ({ person_id: ID, me: allDone(), rules: {}, account: true, npn: true, dialer: null, ...over })
const switcher = (look, made = { ok: true, person_id: ID, name: 'Marcus Reed', email: 'm@example.com', stop: ID, leader: 'Nate', team: 'Saint Imperial Group', link: T, pass: false, agent: true }) => {
  const asked = [], d = deps({ answer: fn => (fn === 'recruit_reply' ? 'nate@example.com' : made), user: { id: 'l', rpc: async (fn, a) => { asked.push([fn, a]); return look } } })
  return Object.assign(d, { asked })
}
test('a missing step stops it on the server, and the answer says which', async () => {
  const x = allDone(); delete x.done.cleared
  const d = switcher(ask({ me: x })), r = await handle(d, { action: 'agent', id: ID, on: true }, 'ip')
  assert.equal(r.status, 400); assert.equal(r.body.code, 'missing'); assert.match(r.body.error, /Clear them for calls/); assert.ok(!names(d).includes('recruit_to_agent')); assert.equal(d.mails.length, 0)
  const n = switcher(ask({ npn: false, me: { ...allDone(), npn: null } })); assert.match((await handle(n, { action: 'agent', id: ID, on: true }, 'ip')).body.error, /Your license number and states/); assert.ok(!names(n).includes('recruit_to_agent'))
})
test('ready: the exact price they said yes to goes to the database, and the new agent gets one email', async () => {
  const d = switcher(ask({ dialer: { cents: 10900, mine: true } }))
  assert.deepEqual((await handle(d, { action: 'agent_look', id: ID }, 'ip')).body, { missing: [], dialer: { cents: 10900, mine: true } })
  assert.deepEqual((await handle(d, { action: 'agent', id: ID, on: true, cents: 10900 }, 'ip')).body, { ok: true, sent: true })
  assert.deepEqual(d.calls.find(c => c[0] === 'recruit_to_agent')[1], { p_person: ID, p_by: 'l', p_cents: 10900 })
  const m = d.mails[0]; assert.equal(m.to, 'm@example.com'); assert.equal(m.reply, 'nate@example.com'); assert.ok(m.text.includes(`/path#${T}`)); assert.match(m.text, /signs you in and asks you to pick a password/); assert.doesNotMatch(m.text + m.html, /\/login|Forgot|Stop reminders/); assert.deepEqual(m.headers, {})
  for (const cents of ['10900', 1.5, null, undefined]) { const x = switcher(ask()); await handle(x, { action: 'agent', id: ID, on: true, cents }, 'ip'); assert.equal(x.calls.find(c => c[0] === 'recruit_to_agent')[1].p_cents, null) }
})
test('tapped twice sends nothing twice; back emails nobody; only a clear yes or no does anything', async () => {
  const d = switcher(ask(), { ok: true, already: true }); await handle(d, { action: 'agent', id: ID, on: true }, 'ip'); assert.equal(d.mails.length, 0)
  const b = switcher(ask(), { ok: true }); await handle(b, { action: 'agent', id: ID, on: false }, 'ip'); assert.deepEqual(names(b), ['recruit_from_agent']); assert.equal(b.mails.length, 0)
  const w = switcher(ask()); await handle(w, { action: 'agent', id: ID, on: 'yes' }, 'ip'); assert.deepEqual(names(w), [])
  for (const action of ['agent', 'agent_look']) assert.equal((await handle(deps(), { action, id: ID, on: true }, 'ip')).status, 401)
})
test('the new agent’s link: signs them in on their own account, a spent one emails the right kind, and only a leader can resend it', async () => {
  const D = (answer, user) => deps({ answer, user })
  const a = D(fn => (fn === 'recruit_link_use' ? { person_id: ID, user_id: 'u1', agent: true, email: 'm@example.com' } : null)); a.account = { code: async e => `code for ${e}`, email: async () => { throw new Error('looked up') }, setEmail: async () => { throw new Error('moved') }, create: async () => { throw new Error('made one') } }
  assert.deepEqual((await handle(a, { action: 'enter', t: T }, 'ip')).body, { state: 'in', code: 'code for m@example.com' })
  const r = { agent: true, person_id: ID, name: 'Marcus Reed', email: 'm@example.com', stop: ID, leader: 'Nate', team: 'Saint Imperial Group', link: T, pass: true }
  const b = D(fn => (fn === 'recruit_link_again' ? r : null)); assert.deepEqual((await handle(b, { action: 'again', t: T }, 'ip')).body, { ok: true }); assert.equal(b.mails[0].subject, 'You’re in'); assert.match(b.mails[0].text, /After that, use your password/)
  const c = D(fn => (fn === 'recruit_agent_mail' ? { ...r, pass: false } : null), { id: 'l', rpc: async () => null }), x = await handle(c, { action: 'agent_mail', id: ID }, 'ip')
  assert.deepEqual(x.body, { ok: true, sent: true }); assert.ok(!JSON.stringify(x.body).includes(T), 'the leader never sees the link'); assert.equal(c.mails.length, 1)
  assert.equal((await handle(D(() => null), { action: 'agent_mail', id: ID }, 'ip')).status, 401)
})
