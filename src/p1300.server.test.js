// P1300 — the server's side of the start, with a pretend database: the page that goes out by itself, "is this your insurance email?",
// a link that's your own, and the one email somebody gets who just joined.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { handle, mailFor, mailLink, pageLink, pages, sweep } from '../supabase/functions/recruit-path/core.js'
import { confirmEmailContent, confirmWords } from '../supabase/functions/_shared/confirmEmail.ts'

const T = 'a'.repeat(64), ID = '00000000-0000-4000-8000-000000000001', SITE = 'https://portal.ohvara.com'
const deps = (x = {}) => {
  const calls = [], mails = []
  return { calls, mails, admin: async (fn, a) => { calls.push([fn, a]); return x.answer ? x.answer(fn, a) : null }, user: async () => x.user || null, account: { create: async () => 'new', email: async () => 'nora@example.com', setEmail: async () => {}, code: async e => `code for ${e}` },
    send: 'send' in x ? x.send : async m => { mails.push(m); return true }, over: async b => x.over === b, isCron: async () => !!x.cron, site: SITE, fn: 'https://fn', log: m => calls.push(['log', m]) }
}
const names = d => d.calls.map(c => c[0])
const SIGN = { list: [{ name: 'Example Life', at: '2026-12-01' }], n: 0 }
const me = { name: 'Nora Walker', leader: 'Marcus Reed', team: 'Saint Imperial Group', dates: {}, done: {}, auto: true, sign_in: 'nora@example.com' }
const due = (mail, over = {}) => ({ person_id: ID, stop: ID, name: 'Nora Walker', mail, link: T, email: 'nora@example.com', me: { ...me, ...over } })

test('P1300: the page that goes out by itself: one at a time, and what didn\u2019t go is tried again', async () => {
  const list = [{ person_id: ID, kind: 'page' }, { person_id: 'x', kind: 'page' }, { person_id: ID, kind: 'mail' }]
  const d = deps({ answer: (fn, a) => (fn === 'path_due_list' ? list : fn === 'path_due_take' ? (a.p_person === 'x' ? null : due(a.p_kind === 'mail' ? 'confirm' : 'page')) : fn === 'recruit_reply' ? 'marcus@example.com' : null) })
  assert.deepEqual(await pages(d), { due: 2, sent: 2 })
  assert.deepEqual(names(d), ['path_due_list', 'path_due_take', 'recruit_reply', 'path_due_done', 'path_due_take', 'path_due_take', 'path_due_done'])
  assert.deepEqual(d.calls[3][1], { p_person: ID, p_kind: 'page', p_ok: true })
  const [page, confirm] = d.mails
  assert.equal(page.reply, 'marcus@example.com'); assert.ok(page.text.includes(pageLink(SITE, T))); assert.match(page.text, /Stop reminders: https:\/\/portal\.ohvara\.com\/path#stop-/); assert.ok(page.text.includes('nora@example.com'), 'it says which email they sign in with')
  // "Is this your insurance email?" may land at a stranger's: its link opens nothing, and nobody's reminders can be stopped from it
  assert.equal(confirm.reply, null); assert.ok(confirm.text.includes(mailLink(SITE, T))); assert.ok(!confirm.text.includes(pageLink(SITE, T))); assert.doesNotMatch(confirm.text + confirm.html, /stop/i); assert.deepEqual(confirm.headers, {})
  const f = deps({ send: async () => { throw new Error('down') }, answer: fn => (fn === 'path_due_list' ? [list[0]] : fn === 'path_due_take' ? due('page') : null) })
  assert.deepEqual(await pages(f), { due: 1, sent: 0 }); assert.equal(f.calls.at(-1)[1].p_ok, false)
  const bad = deps({ answer: (fn, a) => { if (fn === 'path_due_list') return list; if (fn === 'path_due_take' && a.p_person === ID && a.p_kind === 'page') throw new Error('broken'); return fn === 'path_due_take' && a.p_kind === 'mail' ? due('confirm') : null } })
  assert.deepEqual(await pages(bad), { due: 1, sent: 1 }, 'one person\u2019s trouble never stops the rest')
  assert.deepEqual(await pages(deps({ send: null })), { due: 0, sent: 0 })
})
test('P1300: only the timer sends pages, and every sweep looks for one that\u2019s still waiting', async () => {
  assert.equal((await handle(deps(), { action: 'pages' }, 'ip')).status, 401)
  const d = deps({ cron: true, answer: fn => (fn === 'path_due_list' || fn === 'my_path_mail_list' ? [] : null) })
  assert.deepEqual((await handle(d, { action: 'sweep' }, 'ip')).body, { pages: { due: 0, sent: 0 }, due: 0, sent: 0 }); assert.deepEqual(names(d), ['path_due_list', 'my_path_mail_list'])
})
test('P1300: a tap in the insurance email only says it\u2019s theirs: no sign-in comes back', async () => {
  const d = deps({ answer: () => ({ ok: true, email: 'nora.vtr@example.com' }) })
  assert.deepEqual((await handle(d, { action: 'mail_ok', t: T }, 'ip')).body, { ok: true, email: 'nora.vtr@example.com' }); assert.deepEqual(d.calls, [['path_mail_ok', { p_raw: T }]])
  const bad = deps(); assert.deepEqual((await handle(bad, { action: 'mail_ok', t: 'x' }, 'ip')).body, { ok: false }); assert.equal(bad.calls.length, 0)
  assert.equal((await handle(deps({ over: 'recruit-path-mail' }), { action: 'mail_ok', t: T }, 'ip')).body.code, 'limit')
})
test('P1300: a link that\u2019s your own says so, and a link somebody else has never does', async () => {
  const look = (user, own) => { const d = deps({ user, answer: fn => (fn === 'recruit_link_look' ? { state: 'good', first: 'Nora' } : fn === 'link_own' ? own : null) }); return handle(d, { action: 'look', t: T }, 'ip').then(r => [r.body, names(d)]) }
  assert.deepEqual(await look(null), [{ state: 'good', first: 'Nora' }, ['recruit_link_look']])
  assert.deepEqual(await look({ id: 'u1' }, 'prove'), [{ state: 'good', first: 'Nora', own: 'prove' }, ['recruit_link_look', 'link_own']])
  assert.deepEqual(await look({ id: 'u2' }, null), [{ state: 'good', first: 'Nora' }, ['recruit_link_look', 'link_own']])
})
test('P1300: somebody licensed opens their page: an agent from there on, and the terms they agreed to go with it', async () => {
  const d = deps({ answer: fn => (fn === 'recruit_link_use' ? { person_id: ID, user_id: null, email: 'nora@example.com' } : fn === 'link_opened' ? { agent: true, ask: true } : null) })
  assert.deepEqual((await handle(d, { action: 'enter', t: T, terms: '2026-10-30' }, 'ip')).body, { state: 'in', code: 'code for nora@example.com', agent: true, ask: true })
  assert.deepEqual(d.calls.at(-1), ['link_opened', { p_person: ID, p_user: 'new', p_raw: T, p_terms: '2026-10-30' }])
  for (const terms of [undefined, 7, {}]) { const x = deps({ answer: d.answer, user: null }); x.admin = async (fn, a) => { x.calls.push([fn, a]); return fn === 'recruit_link_use' ? { person_id: ID, user_id: 'u', email: 'e' } : null }; await handle(x, { action: 'enter', t: T, terms }, 'ip'); assert.equal(x.calls.at(-1)[1].p_terms, null) }
})
test('P1300: every email says who it\u2019s from, and from the second one on how to stop them', () => {
  for (const kind of ['page', 'again', 'sign']) { const m = mailFor(kind, { ...me, flow: true, sign: SIGN }, {}, { to: 'a', token: T, stop: ID, site: SITE, fn: 'https://fn' }); assert.equal(m.from, 'Marcus at Saint Imperial Group'); assert.match(m.text, /Stop reminders: /); assert.match(m.html, /Stop reminders/) }
  const from = (leader, team) => mailFor('page', { ...me, leader, team }, {}, { to: 'a', token: T, stop: ID, site: SITE, fn: 'f' }).from
  assert.deepEqual([from('Ann Lee', 'Smith, <Jones> & Co: "A"'), from('Ann Lee', ''), from('', 'Maple Street'), from('Your leader', 'Maple Street')], ['Ann at Smith Jones & Co A', 'Ann', 'Your team at Maple Street', 'Your team at Maple Street'], 'each team’s own name, and nothing that breaks an address')
  assert.deepEqual(mailFor('page', me, {}, { to: 'a', token: T, stop: ID, site: SITE, fn: 'f' }).headers, {}); assert.ok(mailFor('sign', { ...me, sign: SIGN }, {}, { to: 'a', token: T, stop: ID, site: SITE, fn: 'f' }).headers['List-Unsubscribe'])
})
test('P1300: somebody who just joined gets one email: confirm it, and where their page is', () => {
  const team = 'Saint <b>Imperial', plain = confirmEmailContent('https://x/confirm-email?t=1', 'https://x')
  assert.match(plain.html, /Tap the button so this address can reset your Ohvara password\./); assert.doesNotMatch(plain.html + plain.text, /your page/i)
  for (const none of [null, undefined, {}, { team }]) assert.equal(confirmEmailContent('l', 'b', none).text, confirmEmailContent('l', 'b').text)
  const not = confirmWords({ page: true, team: 'Saint Imperial Group', licensed: false }), yes = confirmWords({ page: true, team: 'Saint Imperial Group', licensed: true }), wait = confirmWords({ wait: true, team: 'Saint Imperial Group' })
  assert.match(not.say, /what to do each day until you\u2019re licensed/); assert.match(yes.say, /your contracts, your training and what\u2019s next, up to your first sale/); assert.doesNotMatch(yes.say, /until|course|get(ting)? licensed/); assert.equal(wait.say, 'Tap the button and your page at Saint Imperial Group opens.')
  const m = confirmEmailContent('l', 'b', { page: true, team, licensed: true }); assert.ok(!m.html.includes('<b>Imperial')); assert.match(m.html, /sign in at portal\.ohvara\.com with this email/); assert.match(m.text, /sign in at portal\.ohvara\.com with this email/)
})

test('P1300: an agent gets the email about a contract too, with a plain link to their own page', async () => {
  const now = new Date('2026-12-31T17:00:00Z'), row = { person_id: 'p1', email: 'ivy@example.com', tz: 'America/Chicago', stop: 'code', rules: {}, mails: {}, mail_at: null, me: { name: 'Ivy Vale', leader: 'Marcus Second', agent: true, flow: true, way: 'new', step: 'contracting', dates: {}, done: {}, carriers: [{ name: 'Americo', status: 'Sent to Producer', at: '2026-12-26', src: 'eterna' }] } }
  const d = deps({ answer: n => (n === 'my_path_mail_list' ? [row] : true) })
  assert.deepEqual(await sweep(d, now), { due: 1, sent: 1 }); assert.ok(!names(d).includes('recruit_link_new'), 'nobody gets into an agent’s portal with a link from an email')
  const m = d.mails[0]; assert.equal(m.subject, 'Americo is waiting for you to sign'); assert.match(m.text, /your page:\n\nhttps:\/\/[^/]+\/agent\/overview\n/); assert.match(m.text, /Stop reminders: https:\/\/[^/]+\/path#stop-code/)
  const e = deps({ answer: n => { if (n === 'my_path_mail_list') return [{ ...row, me: { ...row.me, agent: false } }]; if (n === 'recruit_link_new') throw new Error('no link'); return true } })
  assert.deepEqual(await sweep(e, now), { due: 1, sent: 0 }); assert.equal(names(e).at(-1), 'my_path_mail_back', 'one that couldn’t go isn’t counted as sent')
})
