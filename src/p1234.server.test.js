// P1234 — the recruit-path function's rules, with a pretend database: the link, the limits, the emails and their clock.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, mailFor, onWall, originOk, pageLink, sweep, whichMail } from '../supabase/functions/recruit-path/core.js'
import { pathApi, readLink } from './lib/pathApi1234.js'

const T = 'a'.repeat(64), ID = '00000000-0000-4000-8000-000000000001'
const deps = (x = {}) => {
  const calls = [], mails = []
  return { calls, mails, admin: async (fn, a) => { calls.push([fn, a]); return x.answer?.(fn, a) ?? { ok: true } }, leader: async () => x.leader || null, send: 'send' in x ? x.send : async m => { mails.push(m); return true },
    upload: async path => ({ path, url: 'https://up' }), sign: async p => `https://down/${p}`, over: async () => x.over || false, isCron: async () => !!x.cron, site: 'https://saintimperialgroup.com', fn: 'https://fn', log: () => {} }
}
test('a bad link never reaches the database, and says the same thing every time', async () => {
  for (const t of ['', 'abc', `${T}0`, 'g'.repeat(64), null]) { const d = deps(); const r = await handle(d, { action: 'view', t }, 'ip'); assert.equal(r.body.code, 'bad_link'); assert.equal(d.calls.length, 0) }
})
test('too many tries stop before the database', async () => {
  for (const b of [{ action: 'view', t: T }, { action: 'save', t: T, change: {} }, { action: 'stop', code: ID }]) { const d = deps({ over: true }); assert.equal((await handle(d, b, 'ip')).body.code, 'limit'); assert.equal(d.calls.length, 0) }
})
test('leaders only: sending and opening files need a sign-in; the sweep needs the timer', async () => {
  assert.equal((await handle(deps(), { action: 'send', id: ID }, 'ip')).status, 401)
  assert.equal((await handle(deps(), { action: 'leader_file', id: ID }, 'ip')).status, 401)
  assert.equal((await handle(deps(), { action: 'sweep' }, 'ip')).status, 401)
  assert.equal((await handle(deps(), { action: 'drop' }, 'ip')).status, 400)
})
test('send: the page email goes out, then it is marked sent; a failed email says so and is not marked', async () => {
  const me = { name: 'Marcus Reed', leader: 'Nate', team: 'Saint Imperial Group', dates: {}, done: {} }
  const leader = { id: 'l', rpc: async () => ({ person_id: ID, token: T, stop: ID, email: 'm@example.com', me }) }
  const d = deps({ leader }); const r = await handle(d, { action: 'send', id: ID }, 'ip')
  assert.deepEqual(r.body, { ok: true, sent: true, email: 'm@example.com' }); assert.equal(d.calls[0][0], 'team_path_sent')
  assert.ok(d.mails[0].text.includes(`https://saintimperialgroup.com/path#${T}`)); assert.equal(d.mails[0].headers['List-Unsubscribe'], `<https://fn?stop=${ID}>`)
  assert.ok(!JSON.stringify(r.body).includes(T), 'the answer never carries the link')
  const f = deps({ leader, send: async () => false }); assert.equal((await handle(f, { action: 'send', id: ID }, 'ip')).body.sent, false); assert.equal(f.calls.length, 0)
})
test('files: photos and PDFs only', async () => {
  assert.equal((await handle(deps(), { action: 'file_new', t: T, type: 'text/html', name: 'x.html', kind: 'Certificate' }, 'ip')).status, 400)
  const d = deps({ answer: () => ({ id: ID, path: 'p/x.pdf' }) }); assert.equal((await handle(d, { action: 'file_new', t: T, type: 'application/pdf', name: 'x.pdf', kind: 'Certificate' }, 'ip')).body.url, 'https://up')
})
test('an email can’t carry someone’s typed code', () => {
  const m = mailFor('page', { name: '<img src=x>', leader: '"><b>', team: 'T', dates: {}, done: {} }, {}, { to: 'a', token: T, stop: ID, site: 'https://s', fn: 'https://f' })
  assert.doesNotMatch(m.html, /<img|"><b>/)
})
test('only our own sites may call it', () => {
  assert.ok(originOk('https://portal.ohvara.com') && originOk('https://saintimperialgroup.com'))
  for (const o of ['https://saintimperialgroup.com.evil.io', 'https://evil.io', 'http://portal.ohvara.com']) assert.ok(!originOk(o), o)
})

const row = (x = {}) => ({ person_id: ID, token: T, stop: ID, email: 'm@example.com', tz: 'America/Los_Angeles', mails: {}, mail_at: null, rules: {},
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
  assert.deepEqual(await sweep(d, now), { due: 1, sent: 1 }); assert.deepEqual(d.calls.map(c => c[0]), ['my_path_mail_list', 'my_path_mail_take'])
  assert.equal(d.calls[1][1].p_mail, 'exam0:2026-12-26')
  const f = deps({ send: async () => { throw new Error('down') }, answer: fn => (fn === 'my_path_mail_list' ? [row()] : true) })
  assert.deepEqual(await sweep(f, now), { due: 1, sent: 0 }); assert.equal(f.calls.at(-1)[0], 'my_path_mail_back')
  const taken = deps({ answer: fn => (fn === 'my_path_mail_list' ? [row()] : false) }); await sweep(taken, now); assert.equal(taken.mails.length, 0)
})
test('the link: read from after the #, with an optional .stop', async () => {
  assert.deepEqual(readLink(`#${T}`), { t: T, open: null }); assert.deepEqual(readLink(`#${T}.stop`), { t: T, open: 'stop' })
  assert.equal(readLink('#abc'), null); assert.equal(readLink(''), null)
  assert.equal(pageLink('https://s/', T), `https://s/path#${T}`)
  const down = pathApi(T, { url: 'x', fetch: async () => { throw new TypeError('offline') } }); await assert.rejects(down.view(), /Check your signal/)
  await assert.rejects(pathApi(T, { url: 'x' }).addFile('Certificate', { size: 11 * 1024 * 1024 }), /10 MB/)
})
