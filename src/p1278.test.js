// P1278 — "Are you licensed?" on Create account and agent invites. The database's side: supabase/tests/p1278_licensed.sql. The invite's: claim-invite/licensed.test.ts.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { handle } from '../supabase/functions/recruit-path/core.js'
import { CHOICES, QUESTION, forgetHere, forgetLicensed, heldLicensed, holdLicensed, inviteIn, licensedApi, markHere, saidWord, sure, typedHere } from './lib/licensed1278.js'
import { linkApi } from './lib/recruitApi1246.js'
import { teamPeople } from './lib/team1244.js'
import { faqFor, helpFor } from './template/helpFaq.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const T = 'b'.repeat(64), ID = '00000000-0000-4000-8000-000000000002'
const world = (x = {}) => {
  const did = []
  return { did, over: async () => false, log: () => {}, user: async () => x.user || null, removeFiles: async () => {},
    admin: async (fn, a) => { did.push([fn, a]); const r = x.answer?.(fn, a); if (r instanceof Error) throw r; return r === undefined ? null : r },
    account: { email: async () => 'pat@example.com', setEmail: async () => did.push(['setEmail']), create: async () => { did.push(['create']); return 'new' }, code: async e => `code for ${e}` } }
}
const names = d => d.did.map(x => x[0])

test('P1278: a leader\u2019s link on an account they made themselves: whoever opens it has the inbox, unless this browser is signed in to that account with its password already', async () => {
  const link = user_id => fn => (fn === 'recruit_link_use' ? { person_id: ID, user_id, email: 'pat@example.com' } : fn === 'recruit_unclaimed' ? 'mine' : null)
  for (const [user, session] of [[null, null], [{ id: 'mine', session: 'S1' }, 'S1'], [{ id: 'mine', session: null }, null], [{ id: 'someone else', session: 'S2' }, null]]) {
    const d = world({ user, answer: link(null) })
    assert.deepEqual((await handle(d, { action: 'enter', t: T }, 'ip')).body, { state: 'in', code: 'code for pat@example.com' })
    assert.deepEqual(d.did.at(-2), ['licensed_account', { p_person: ID, p_user: 'mine', p_raw: T, p_session: session }]); assert.equal(d.did.at(-1)[0], 'link_opened'); assert.ok(!names(d).includes('create'))
  }
  // the portal was tied to it before they opened this (their leader moved the email to theirs)
  const tied = world({ answer: link('mine') }); await handle(tied, { action: 'enter', t: T }, 'ip'); assert.deepEqual(names(tied), ['recruit_link_use', 'licensed_account', 'link_opened'])
  // an agent's link stays as it was: their own account, its email is never moved. P1300: the database hears about it too, for somebody licensed whose email nobody had shown to be theirs
  const agent = world({ answer: fn => (fn === 'recruit_link_use' ? { person_id: ID, user_id: 'mine', agent: true, email: 'pat@example.com' } : null) }); await handle(agent, { action: 'enter', t: T }, 'ip'); assert.deepEqual(names(agent), ['recruit_link_use', 'licensed_account', 'link_opened'])
  // a sign-in we can't read is nobody's
  const odd = world({ answer: link(null) }); odd.user = async () => { throw new Error('expired') }; assert.equal((await handle(odd, { action: 'enter', t: T }, 'ip')).body.state, 'in'); assert.equal(odd.did.at(-2)[1].p_session, null)
})
test('P1278: "Not licensed yet?" in an agent\u2019s Settings needs the confirm and answers a sign-in code, because becoming a recruit ends every sign-in', async () => {
  const d = world({ user: { id: 'me' }, answer: () => ({ at: 'placed' }) })
  assert.equal((await handle(d, { action: 'not_licensed' }, 'ip')).status, 400); assert.equal((await handle(d, { action: 'not_licensed', confirm: 'yes' }, 'ip')).status, 400); assert.deepEqual(d.did, [])
  assert.deepEqual((await handle(d, { action: 'not_licensed', confirm: true }, 'ip')).body, { ok: true, at: 'placed', code: 'code for pat@example.com' }); assert.deepEqual(d.did, [['licensed_not_yet', { p_user: 'me' }]])
  assert.equal((await handle(world(), { action: 'not_licensed', confirm: true }, 'ip')).status, 401)
  const late = world({ user: { id: 'me' }, answer: () => new Error('Your first week is over. Ask your leader.') }); await assert.rejects(handle(late, { action: 'not_licensed', confirm: true }, 'ip'), /first week/)
})
test('P1278: a leader makes someone a recruit who joined from an invite and never had a portal: the database checks who asks', async () => {
  const d = world({ user: { id: 'lead', rpc: async () => { throw new Error('They don\u2019t have a portal yet') } }, answer: () => ({ ok: true }) })
  assert.deepEqual((await handle(d, { action: 'agent', id: ID, on: false }, 'ip')).body, { ok: true }); assert.deepEqual(d.did, [['recruit_from_agent', { p_person: ID, p_by: 'lead' }]])
})
test('P1278: an invite can go to someone who made an account before they were licensed and has no portal yet', () => {
  const t = read('../supabase/functions/send-agent-invite/index.ts'); assert.match(t, /if \(who\?\.role !== 'recruit'\) return !!who/); assert.match(t, /from\('team_path'\)\.select\('person_id'\)\.eq\('user_id', who\.id\)/)
})

test('P1278: the question, its two answers and the confirm, in Brayden\u2019s words', () => {
  assert.equal(QUESTION, 'Are you licensed to sell life insurance?')
  assert.deepEqual(CHOICES.map(c => [c.yes, c.title, c.sub]), [[true, 'Yes, I’m licensed', 'You have your state license and an NPN.'], [false, 'Not yet', 'We’ll help you get it.']])
  assert.deepEqual(sure(true), { title: 'You’re licensed, right?', go: 'Yes, I’m licensed' })
  assert.deepEqual(sure(false), { title: 'You’re not licensed yet, right?', go: 'Right, not yet' })
  assert.match(read('./components/auth/Sure.jsx'), /Go back/)
})

test('P1278: a confirmed answer survives the trip to Google or Apple, for one hour, and nothing else does', t => {
  const box = new Map()
  const old = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: k => box.get(k) ?? null, setItem: (k, v) => box.set(k, String(v)), removeItem: k => box.delete(k) } })
  t.after(() => (old ? Object.defineProperty(globalThis, 'localStorage', old) : delete globalThis.localStorage))
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-27T18:00:00Z') })
  assert.equal(heldLicensed(), null)
  holdLicensed(false); assert.equal(heldLicensed(), false)
  t.mock.timers.tick(59 * 60e3); assert.equal(heldLicensed(), false)
  t.mock.timers.tick(60e3); assert.equal(heldLicensed(), null)
  holdLicensed(true); assert.equal(heldLicensed(), true)
  forgetLicensed(); assert.equal(heldLicensed(), null)
  for (const junk of ['yes', '{}', '{"yes":"true"}', 'null', '{"yes":1,"at":9999999999999}']) { box.set('ohvara-licensed', junk); assert.equal(heldLicensed(), null, junk) }
})

test('P1278: "I already have a leader" takes the whole invite, a text\u2019s short link, a team link or a portal link, and nothing else', () => {
  assert.equal(inviteIn(' https://portal.ohvara.com/join?t=abc_DEF-123 '), '/join?t=abc_DEF-123')
  assert.equal(inviteIn('Join me: https://portal.ohvara.com/join/?utm=x&t=abcdef123456 thanks'), '/join?t=abcdef123456')
  assert.equal(inviteIn('https://portal.ohvara.com/join/saint-imperial'), '/join/saint-imperial')
  assert.equal(inviteIn(`https://saintimperialgroup.com/path#${'a1'.repeat(32)}`), `/path#${'a1'.repeat(32)}`)
  for (const no of ['', null, 'hello', 'https://example.com/', '/join', '/join?t=ab', `/path#${'a'.repeat(63)}`, 'javascript:alert(1)']) assert.equal(inviteIn(no), null, String(no))
})

test('P1278: the list says what they told us until it knows better', () => {
  for (const nobody of [undefined, null, {}]) assert.equal(saidWord({ step: 'studying', licensed: nobody }), null)   // {} = not answered, null = the question is off for this team
  assert.equal(saidWord({ step: 'contracting', licensed: { said: true } }), 'Said they’re licensed')
  assert.equal(saidWord({ step: 'contracting', licensed: { said: true, how: 'leader' } }), 'Already licensed')
  assert.equal(saidWord({ step: 'studying', licensed: { said: false } }), 'Not licensed yet')
  assert.equal(saidWord({ step: 'contracting', npn: '1', licensed: { said: true } }), null)
  assert.equal(saidWord({ step: 'selling', licensed: { said: true } }), null)
  assert.match(read('./template/Agents1244.jsx'), /saidWord\(r\)/)
})

test('P1278: Create account and an agent invite ask first, say it back once, and send the answer; a role is never sent', () => {
  for (const f of ['./pages/Signup.jsx', './pages/Join.jsx']) {
    const s = read(f)
    assert.ok(s.indexOf('<LicensedQuestion') > 0 && s.indexOf('<LicensedQuestion') < s.indexOf('name="given-name"'), `${f}: above the form`)
    assert.match(s, /licensed === null\)/); assert.match(s, /await sure\(licensed\)/)
    assert.doesNotMatch(s, /body: \{[^}]*\brole:/)
  }
  // only while the server says so, and only an agent invite is ever asked (claim-invite says it: licensed.test.ts)
  assert.match(read('./pages/Signup.jsx'), /asks = status\?\.askLicensed === true/)
  assert.match(read('./pages/Join.jsx'), /askLicensed: data\.ask_licensed === true/)
})

test('P1278: a portal that waits for a confirmed email: opened from the inbox, it asks for a new password anywhere but where they signed up', () => {
  const mail = read('../supabase/functions/account-email/index.ts').replace(/\r/g, '')
  assert.match(mail, /const session = me\?\.id === id \? passwordSession\([^;]*, body\.here\) : null/)            // only a sign-in to that same account counts, with its password, typed there
  assert.match(mail, /signup_source === 'self' \|\| s\?\.role === 'recruit'/)                                      // "Forgot password" isn't a dead end for them
  assert.match(mail, /return json\(\{ ok: true, \.\.\.\(await portal\(row\.user_id, false\)\) \}\)/)
  assert.match(mail, /catch \(err\) \{ console\.error\('\[account-email\] licensed_confirm:'[^}]*return null \}/)      // trouble there never stops a confirm
  assert.match(read('./pages/ConfirmEmail.jsx'), /data\?\.open\) \{ nav\(`\/path#\$\{data\.open\}`, \{ replace: true \}\)/)   // that page asks before it opens
  const portal = read('./pages/RecruitPortal.jsx'); assert.match(portal, /open=\{pass \|\| \(!!d\.me\.new_pass && !later\)\}/); assert.match(portal, /\{api\.password && <Password/)   // never with a leader looking
  const wait = read('./pages/NotLicensed.jsx'); assert.match(wait, /const out = me\.mailed \|\| sent/); assert.match(wait, /'Email me the link'/)
})
test('P1278: a link that signs a browser in doesn\u2019t make it theirs: only the password typed there does', async () => {
  const kept = new Map(); globalThis.localStorage = { getItem: k => kept.get(k) ?? null, setItem: (k, v) => kept.set(k, String(v)), removeItem: k => kept.delete(k) }
  let who = 'mine'; const sent = [], db = { auth: { getSession: async () => ({ data: { session: who ? { user: { id: who } } : null } }), verifyOtp: async () => ({}) }, functions: { invoke: async (fn, { body }) => { sent.push(body); return { data: { ok: true, state: 'in', code: 'c' } } } } }
  const enter = async () => { await linkApi(db).enter(T); return sent.at(-1).here }, take = async () => { await licensedApi(db).take('tok', {}); return sent.at(-1).here }
  assert.deepEqual([await typedHere(db), await enter(), await take()], [null, undefined, undefined])          // signed in, but not with a password typed here
  markHere('mine'); assert.deepEqual([await enter(), await take()], [true, true])
  who = 'planted'; assert.deepEqual([await enter(), await take()], [undefined, undefined]); who = null; assert.equal(await enter(), undefined)
  who = 'mine'; forgetHere(); assert.equal(await enter(), undefined); delete globalThis.localStorage; assert.equal(await typedHere(db), null)
  const auth = read('./hooks/useAuth.jsx').replace(/\r/g, '')
  assert.match(auth, /markLogin\(st, authData\.user\.id, Date\.now\(\)\)\n {4}markHere\(authData\.user\.id\)/); assert.match(auth, /forgetHere\(\)\n {4}await supabase\.auth\.signOut\(\)/); assert.equal(auth.match(/markHere\(/g).length, 1)
  assert.match(read('./pages/ConfirmEmail.jsx'), /action: 'confirm', token, \.\.\.\(await typedHere\(supabase\)\)/)
})
test('P1278: "Same person?" shows who signs in with which email, and waits for the one nobody confirmed', () => {
  const row = (id, x) => ({ id, name: 'Vera Listed', step: 'studying', step_at: '2026-12-01', sender_keys: [], aliases: [], dates: {}, done: {}, ...x })
  const page = (a, b) => teamPeople({ rows: [row('p1', a), row('p2', b)] }).flatMap(p => p.same.map(q => [p.id, q]))
  const hers = { phone: '+12145550777', email: 'Vera@example.com' }, his = { phone: '+12145550777', path_link: { email: 'other@example.net' }, licensed: { said: false, email: 'other@example.net', sure: false } }
  const [[on, q], ...more] = page(hers, his); assert.equal(more.length, 0); assert.equal(q.why, 'Same phone number')
  assert.deepEqual([on, q.here, q.there, !!q.two], ['p2', { email: 'other@example.net', open: true }, { email: 'vera@example.com', open: false }, false])
  assert.equal(page({ ...hers, path_link: { email: 'vera@example.com' } }, his)[0][1].two, true)
  // it waits: both rows say so, and the link goes to the one with that account
  assert.deepEqual(page(hers, { ...his, licensed: { ...his.licensed, join: 'p1' } }), [['p1', { id: 'p2', name: 'Vera Listed', waits: 'other@example.net', to: 'p2' }], ['p2', { id: 'p1', name: 'Vera Listed', waits: 'other@example.net', to: 'p2' }]].sort((x, y) => x[0].localeCompare(y[0])))
  const list = read('./template/Agents1244.jsx'), card = read('./template/Person1244.jsx')
  assert.match(list, /if \(r\?\.waits\) to = r/); assert.match(list, /tr\.api\.portal\.send\(to\.id\)/); assert.match(card, /if \(q\.waits\) return/); assert.match(card, /They sign in with \$\{p\.licensed\.email\}/)
})
test('P1278: what only works while the question is on for their team isn\u2019t offered when it\u2019s off', () => {
  assert.match(read('./template/RecruitParts1246.jsx'), /if \(!me\.can_say \|\| hasNpn\(me\)/)
  const page = read('./template/Person1244.jsx')
  assert.match(page, /d\?\.paths && p\.licensed && \(a \|\| portal\) && <SaidLicensed/)
  assert.match(page, /if \(portal && p\.licensed\.wait\) return/); assert.match(page, /if \(portal && \(!p\.path_link \|\| p\.npn/)   // no portal yet: nothing to switch
})

test('P1278: the short page and the invites talk to the server the way it answers', async () => {
  const sent = [], db = { functions: { invoke: async (fn, { body }) => { sent.push([fn, body]); return { data: { ok: true, book: { at: null } } } } }, rpc: async fn => ({ data: { can: fn === 'my_licensed' } }) }
  const api = licensedApi(db)
  await api.take('tok', { licensed: false }); await api.answer({ licensed: true }); await api.book('TX', 'Lane')
  assert.deepEqual(sent, [['claim-invite', { action: 'claim_oauth', token: 'tok', licensed: false }], ['claim-invite', { action: 'answer', licensed: true }], ['claim-invite', { action: 'book', state: 'TX', last: 'Lane' }]])
  assert.equal(await api.can(), true)
  const no = licensedApi({ functions: { invoke: async () => ({ error: { context: { json: async () => ({ error: 'This invite was already used.', code: 'gone' }) } } }) }, rpc: async () => ({ error: {} }) })
  await assert.rejects(no.take('tok'), e => e.code === 'gone' && e.message === 'This invite was already used.')
  assert.equal(await no.can(), false)
})

test('P1278: every window that invites an agent says it in one line, the invite itself stays as it was', () => {
  for (const f of ['./template/Team1120.jsx', './template/TeamJoinLink1184.jsx', './adminshell/AdminFrame.jsx', './adminshell/m/AHelpAdm.jsx']) assert.match(read(f), /<TheyTellUs real=\{/, f)
  assert.match(read('./components/shared/TheyTellUs.jsx'), /They’ll tell us if they’re licensed, and get the right portal\./)
})

test('P1278: Help says where to fix a wrong pick, to the one who can', () => {
  const ids = c => helpFor(c).map(h => h.id)
  assert.ok(ids({ known: true, leader: true, house: true, portal: true }).includes('wrongpick') && !ids({ known: true, leader: true, house: true }).includes('wrongpick'))
  assert.ok(ids({ known: true }).includes('notyet') && !ids({ known: true, leader: true }).includes('notyet'))
})

test('P1278: Create account sends people to "/" twice, and the second time still goes on to their portal', () => {
  const app = read('./App.jsx'), home = app.slice(app.indexOf('function RoleRedirect'), app.indexOf('export default function App'))
  assert.match(home, /const \{ key \} = useLocation\(\)/); assert.match(home, /<Navigate key=\{key\} to=\{ROLE_HOME\[profile\?\.role\] \|\| '\/login'\} replace \/>/)
  assert.match(app, /ROLE_HOME = \{ agent: '\/agent', fulfillment: '\/fulfillment', admin: '\/admin', recruit: '\/recruit' \}/)
})

test('P1278: a leader’s Athena knows who gets the recruit portal and how a wrong answer is fixed, only where the portal is on', () => {
  const her = f => faqFor(f).map(([q, a]) => `${q} ${a}`).join('\n'), lead = { products: {}, team: { id: 't' } }
  assert.match(her({ ...lead, portal: true }), /Anyone who signs up with your link or your invite gets it right away/); assert.match(her({ ...lead, portal: true }), /tap Not licensed yet\. Their agent portal closes/)
  for (const f of [lead, { products: {}, on_team: true, portal: true }, { products: {} }]) assert.doesNotMatch(her(f), /A recruit’s own page|Their agent portal closes/)
  assert.match(read('../supabase/functions/athena/core.js'), /f\.portal = !!T\?\.paths/)
})
