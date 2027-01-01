// P1300 — the start works by itself: the rules both sides read (contracts in plain words, whose turn it is, what new people need, the way to
// the first sale, the emails). The database's half is supabase/tests/p1300_start.sql, the server's is p1300.server.test.js.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { CARRIER_WORDS } from './lib/door1237.js'
import { freshOf, whoIs } from './lib/doorPeople1289.js'
import { CONTRACT_WORDS, anyReady, contractOf, contractState, contractsOf, signWords, toSign } from './lib/contracts1300.js'
import { NEEDS, emptyNeeds, emptyWord, needBad, needsFor } from './lib/need1300.js'
import { canRemind, hasIt, sinceWord, turnDetail, turnLine, turnLines, waitingList, waitingWords } from './lib/turns1300.js'
import { MAILS, PORTAL, dueMail, mailKey, signDue } from './lib/pathMails1234.js'
import { openScreens, screenWords, wayOf, wayText } from './lib/way1300.js'
import { PATH, forLeader, messageReady, missingFor, pathItems } from './lib/path1234.js'
import { checklist, statusOf } from './lib/tracker1223.js'
import { todayOf } from './lib/plan1246.js'
import { leaderDay, ownAsks, ownPlan, quietOf, quietText, trackerOwn, waitWord, withTurns } from './lib/own1245.js'
import { pagesToSend } from './lib/team1244.js'
import { WAY46 } from './template/recruitSample1246.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8').replaceAll('\r\n', '\n')
const NOW = new Date('2026-12-31T12:00:00'), ago = n => { const d = new Date(NOW); d.setDate(d.getDate() - n); return d.toISOString() }, day = n => ago(n).slice(0, 10)
const c = (name, status, n = 5, o = {}) => ({ name, status, at: day(n), ...o })

test('every word Eterna has for a contract has plain words, and nobody sees the ones that aren’t theirs', () => {
  assert.deepEqual(Object.keys(CONTRACT_WORDS).sort(), [...CARRIER_WORDS].sort())
  const say = (status, o = {}, name = 'Americo') => { const r = contractOf(c(name, status, 5, o), { leader: 'Marcus', now: NOW }); return r && [r.word, r.line].filter(Boolean).join('. ') }
  assert.equal(say('Completed'), 'Ready to sell')
  assert.equal(say('Sent to Producer'), 'Sign it. They emailed you on Dec 26.')
  assert.equal(say('Sent to Carrier'), 'With the carrier. Since Dec 26.')
  assert.equal(say('Rejected'), 'They said no. Marcus knows.')
  assert.equal(say('Rejected', { note: 'Needs a release' }), 'They said no. Marcus knows. They wrote: Needs a release')
  assert.equal(say('Not Started'), 'Not started yet')
  assert.equal(say('Partial'), 'One part is missing')
  assert.equal(say('Partial', {}, 'Mutual of Omaha'), 'Ready to sell')
  assert.equal(say('Discarded'), null); assert.equal(say('N/A'), null)
  assert.equal(say('completed'), 'Ready to sell', 'however it’s written'); assert.equal(say('Something New'), 'Something New', 'a word nobody has seen comes as it is')
  assert.equal(say('Sent to Producer', { signed: day(1) }), 'You signed it. Eterna will show it soon.')
  assert.match(say('Sent to Producer', { signed: day(8) }), /^Sign it\. You said you signed it on Dec 23\. Eterna still waits for it/)
})

test('what waits for them is on top, what’s ready is at the end', () => {
  const p = { carriers: [c('Aetna', 'Completed'), c('Ethos', 'Not Started'), c('Americo', 'Sent to Producer', 2), c('TransAmerica', 'Sent to Producer', 9), c('Foresters', 'Rejected'), c('Corebridge', 'Discarded'), c('Mutual of Omaha', 'Sent to Carrier')] }
  assert.deepEqual(contractsOf(p, { now: NOW }).map(x => x.name), ['TransAmerica', 'Americo', 'Foresters', 'Mutual of Omaha', 'Ethos', 'Aetna'])
  assert.deepEqual(signWords(toSign(p, NOW)), { title: 'Sign 2 carrier contracts', names: 'Americo and TransAmerica' })
  assert.equal(contractState(p, {}, NOW), 'sign'); assert.equal(contractState({ carriers: [] }, {}, NOW), 'hand'); assert.equal(contractState({ carriers: [c('Ethos', 'Not Started')] }, {}, NOW), 'soon')
  assert.ok(anyReady(p, {}) && anyReady({}, {}) && !anyReady({ carriers: [c('Americo', 'Sent to Carrier')] }, {}), 'nothing read never holds anybody up')
})

test('what new people need: each answer shows on its own step, an empty one asks, and a password never gets in', () => {
  const steps = new Set(['course_start', 'groups', 'message', 'roleplay', 'mocks', 'sign_off', 'headshot'])
  for (const n of NEEDS) assert.ok(steps.has(n.step) && (n.extra || n.ask), n.key)
  const asks = (s, r) => needsFor(s, r).asks.map(a => a.key)
  for (const n of NEEDS.filter(x => !x.extra)) { assert.ok(asks(n.step, {}).includes(n.key), `${n.key}: empty asks`); assert.ok(!asks(n.step, { need: { [n.key]: n.kind === 'link' ? 'https://example.com/a' : 'Marcus' } }).includes(n.key), `${n.key}: filled in doesn’t`) }
  assert.deepEqual(emptyNeeds({}).length, NEEDS.filter(n => !n.extra).length); assert.match(emptyWord({}), /^\d still empty$/)
  const held = needsFor('groups', { held: ['discord', 'whatsapp'] }); assert.ok(held.later && !held.asks.length && !held.links.length, 'filled in, and theirs once their email is confirmed')
  assert.equal(needBad({ discord: 'http://x.com' }), 'Discord link: it starts with https://'); assert.equal(needBad({ course_login: 'password is hello' }), 'Only who gives them the login. Never the login itself.')
  assert.equal(needBad({ discord: 'https://discord.gg/abc', course_login: 'Marcus', training_time: '9 AM Eastern' }), '')
})

test('whose turn it is: one line for each person, stuck first, and the words say who has it', () => {
  const row = (id, name, turns) => ({ person_id: id, name, who: 'Marcus', mine: true, turns: turns.map(([key, n, note, asked]) => ({ key, since: ago(n), note: note || null, asked_at: asked == null ? null : ago(asked) })) })
  const lines = turnLines([row('a', 'Ivy Vale', [['vtr', 3], ['need:discord', 1]]), row('b', 'Ray Stone', [['stuck', 0, 'Can’t get into the course']]), row('c', 'Lena Ott', [['no:Americo', 2, 'Needs a release'], ['sign', 1, 'Ethos']]), row('d', 'Sam Poe', [])], {})
  assert.deepEqual(lines.map(l => `${l.top.text} +${l.more}`), ['Ray is stuck: Can’t get into the course +0', 'Ivy asks for the Discord link +1', 'Americo said no to Lena: Needs a release +1'])
  assert.equal(turnDetail(lines[0]), 'They’re waiting on your answer.'); assert.equal(turnDetail(lines[1]), 'And one more thing for Ivy.')
  assert.equal(waitingWords(lines), '3 people are waiting for you'); assert.equal(waitingWords(lines.slice(0, 1)), 'Ray is waiting for you'); assert.equal(waitingList(lines), 'Ray, Ivy and Lena')
  for (const k of ['eterna', 'vtr', 'upline', 'mocks', 'cleared', 'agent', 'stuck', 'who', 'sign', 'no:Americo', ...NEEDS.filter(n => !n.extra).map(n => `need:${n.key}`)]) { const a = turnLine(row('x', 'Ivy Vale', [[k, 1]]), {})?.top; assert.ok(a?.text.includes('Ivy') && (!a.done || a.was.includes('Ivy')), k) }
  assert.equal(turnLine(row('x', 'Ivy Vale', [['eterna', 1]]), { eterna: false }).top.link, null, 'no Eterna: no form to open')
  const p = { leader: 'Marcus Second', turn_who: 'Marcus', turns: { vtr: { since: ago(3) }, mocks: { since: ago(1) }, upline: { since: ago(6), asked_at: ago(1) } } }
  assert.equal(hasIt(p, 'vtr', NOW), 'Marcus has this one, since Monday.'); assert.equal(hasIt(p, 'cleared', NOW), 'Marcus does this one.'); assert.equal(sinceWord(ago(12), NOW), 'Dec 19')
  assert.deepEqual(['vtr', 'mocks', 'upline', 'cleared'].map(k => canRemind(p, k, NOW)), [true, false, false, false], 'after two days, and not twice in two days')
})

test('a contract that waits for their signature: that day’s email after 2 days, again after 5, never a third', () => {
  const p = { flow: true, agent: true, email: 'a@example.com', carriers: [c('Americo', 'Sent to Producer', 2), c('Ethos', 'Sent to Producer', 1)], now: NOW }
  const due = (x, sent = {}, o = {}) => dueMail({ ...p, ...x }, {}, { now: NOW, hour: 10, sent, ...o })
  assert.equal(due({}), 'sign'); assert.deepEqual(signDue(p, {}, NOW).list.map(x => x.name), ['Americo', 'Ethos'], 'all of them together')
  assert.equal(due({ flow: false }), null, 'nobody who was here before gets it'); assert.equal(due({ reminders: false }), null, 'stopped is stopped')
  assert.equal(due({}, {}, { hour: 8 }), null); assert.equal(due({}, {}, { hour: 20 }), null)
  assert.equal(due({ carriers: [c('Americo', 'Sent to Producer', 1)] }), null, 'not before two days'); assert.equal(due({ carriers: [c('Americo', 'Sent to Producer', 2, { signed: day(0) })] }), null, 'they said they signed it')
  const five = { carriers: [c('Americo', 'Sent to Producer', 5)] }
  assert.equal(due(five, { [`sign:${day(3)}`]: ago(3) }), 'sign'); assert.equal(signDue({ ...p, ...five }, { [`sign:${day(3)}`]: ago(3) }, NOW).n, 1)
  assert.equal(due(five, { [`sign:${day(1)}`]: ago(1) }), null, 'three days between the two'); assert.equal(due({ carriers: [c('Americo', 'Sent to Producer', 30)] }, { a: ago(20), [`sign:${day(25)}`]: ago(25), [`sign:${day(22)}`]: ago(22) }), null, 'twice. After that their leader hears it')
  assert.equal(due({}, { anything: ago(0) }), null, 'one email a day'); assert.match(mailKey('sign', p), /^sign:2026-12-31$/)
})

test('every email: one address, who it’s from, and somebody licensed never reads about the course', () => {
  const base = { first: 'Ivy', team: 'Crew', sign_in: 'ivy@example.com', now: NOW, sign: { list: [c('Americo', 'Sent to Producer')], n: 0 } }
  const text = (k, p, r = {}) => JSON.stringify(MAILS[k]({ ...base, ...p }, r))
  for (const auto of [true, false]) {
    const lic = [text('page', { path: 'licensed', auto }), text('agent', { path: 'licensed', auto }), text('sign', { path: 'licensed' })].join('\n')
    assert.doesNotMatch(lic, /course|\btest|\bexam\b|until you’re licensed|XCEL/i); assert.match(text('page', { path: 'licensed', auto }), /from your contracts to your first sale/)
    assert.match(text('page', { path: 'course', auto }), /what to do each day until you’re licensed/)
  }
  for (const k of ['page', 'agent']) assert.ok(text(k, { auto: true }).includes(`You sign in at ${PORTAL} with ivy@example.com.`), k)
  assert.match(text('sign', { sign: { list: [c('Americo', 'Sent to Producer'), c('Ethos', 'Sent to Producer', 2)], n: 1 } }), /Still waiting for your signature: Americo \(since Dec 26\) and Ethos \(since Dec 29\)\./)
  assert.match(text('confirm', { eterna: true }), /Then your contracts from Eterna find your page/)
  assert.match(text('signoff', { dates: { signoff_session_at: '2027-01-01T12:00' } }, { need: { signoff_link: 'https://example.com/join' } }), /Join here: https:\/\/example\.com\/join/)
  for (const k of Object.keys(MAILS)) assert.doesNotMatch(read('./lib/pathMails1234.js').split(`  ${k}:`)[1]?.split('\n')[0] || '', /social security|bank|password is/i, k)
})

test('a team without Eterna reads nothing about it: not on a step, not in an email, not in what they’re asked', () => {
  const r = { eterna: false }, me = { ...WAY46.sign, path: 'licensed', carriers: [], done: {}, turns: {} }, typed = [c('Americo', 'Sent to Producer', 5, { src: 'leader' }), c('Ethos', 'Sent to Producer', 5, { src: 'leader', signed: day(1) }), c('Aetna', 'Sent to Producer', 20, { src: 'leader', signed: day(9) })]
  assert.deepEqual(contractsOf({ carriers: typed }, { rules: r, leader: 'Marcus', now: NOW }).map(x => x.line), ['You said you signed it on Dec 22. It still shows as waiting, so ask Marcus.', 'They emailed you on Dec 26.', 'It changes here once Marcus updates it.'])
  for (const way of [me, { ...me, carriers: typed }, { ...me, way: null, path: 'course' }]) for (const i of pathItems(way, r)) assert.doesNotMatch(JSON.stringify([i.label, i.does, i.button, i.waits, i.why, i.tip]), /Eterna|VTR|SureLC/i, i.key)
  for (const k of ['contracts', 'confirm', 'page', 'agent']) assert.doesNotMatch(JSON.stringify(MAILS[k]({ first: 'Ivy', team: 'Plain', path: 'licensed', eterna: false }, r)), /Eterna|VTR|SureLC/, k)
  const all = { ...me, done: Object.fromEntries(PATH.map(i => [i.key, { at: day(1) }])) }; assert.ok(!messageReady(all, r), 'no message for the VTR group')
  for (const s of ['groups', 'message', 'sign_off', 'mocks', 'roleplay', 'course_start']) assert.doesNotMatch(JSON.stringify(needsFor(s, r)), /Eterna|VTR|sign off/, s)
  // their leader: the steps of somebody with a page, the Tracker's own list for somebody without one, and the row on Agents
  const leaders = x => JSON.stringify([forLeader(me, x), missingFor(me, x).map(m => m.label), checklist({ step: 'contracting', done: {}, dates: {}, carriers: [] }, x), statusOf({ step: 'contracting', done: {}, dates: {}, carriers: [] }, x, NOW).reason])
  assert.doesNotMatch(leaders(r), /Eterna|eternaops|VTR|Academy/); assert.match(leaders(r), /Start their carrier contracts.*No carriers yet/); assert.match(leaders({}), /Onboard in Eterna.*No Eterna data yet/)
})

test('the way to the first sale: five steps, one of them is next, and it’s done with the first sale', () => {
  const at = k => wayOf(WAY46[k], {}, new Date('2026-11-02T14:14:00')), states = k => at(k).steps.map(s => s.state).join(' ')
  assert.deepEqual(at('start').steps.map(s => s.label), ['Your info', 'Contracts', 'Training', 'First call', 'First sale'])
  assert.match(states('start'), /^now later later later later$/); assert.match(states('call'), /^done done done now later$/); assert.match(states('sale'), /^done done done done now$/)
  assert.equal(at('call').words.title, 'Take your first call'); assert.equal(at('sale').words.title, 'Get your first sale'); assert.match(at('sign').words.title, /^Sign 2 carrier contracts$/)
  assert.ok(openScreens(WAY46.start).length >= 3); assert.equal(screenWords(4), 'Four short screens. You only do this once.'); assert.equal(screenWords(1), 'One short screen. You only do this once.')
  for (const k of Object.keys(WAY46)) assert.doesNotMatch(JSON.stringify([at(k).words, at(k).steps.map(s => [s.label, s.line])]), /course|licens(ed|ing) (course|test)|XCEL/i, `${k}: nobody licensed reads about getting licensed`)
})

test('the order of the steps is written once: path1234.js', () => {
  const keys = PATH.map(i => i.key); assert.equal(new Set(keys).size, keys.length)
  for (const f of ['./lib/way1300.js', './template/WayCard1300.jsx', './template/shape/FirstSale.jsx', './template/RecruitLead1246.jsx']) assert.doesNotMatch(read(f), /\[\s*'info',\s*'new_email'/, f)
})

test('somebody who never opened their page counts from the day it was sent', () => {
  const p = { id: 'a', name: 'Ivy Vale', step: 'contracting', dates: {} }, o = x => ({ how: 'mail', ask: null, seen: null, opened_at: null, sent_at: ago(4), ...x })
  assert.equal(quietText(quietOf(p, o(), {}, NOW)), 'Hasn’t opened their page in 4 days')
  assert.equal(quietOf(p, o({ sent_at: ago(1) }), {}, NOW), null, 'not on the first day'); assert.equal(quietOf(p, o({ opened_at: ago(3) }), {}, NOW), null, 'opened: the other rules'); assert.equal(quietOf(p, o({ sent_at: null }), {}, NOW), null, 'nothing was sent')
  assert.equal(quietOf({ ...p, step: 'selling' }, o(), {}, NOW), null); assert.equal(quietOf(p, o({ how: 'unsent' }), {}, NOW), null)
})

test('a leader’s one message a day: what still waits, on the next day and on the third, never again after that', () => {
  const l = { id: 'm', name: 'Marcus Second', tz: 'America/Chicago', prefs: { on: true, hour: 9, days: [0, 1, 2, 3, 4, 5, 6] }, muted: [], told: {}, checked_on: null }
  const t = { team_id: 't', rules: {}, cfg: {}, leaders: [l], people: [{ id: 'a', name: 'Ivy Vale', step: 'contracting', dates: {}, carriers: [], done: {} }], news: [], asks: [] }
  const from = new Date('2026-12-28T18:00:00Z')
  const own = (o = {}) => ({ people: {}, asks: [], done: {}, turns: [{ person_id: 'a', leader_id: 'm', name: 'Ivy Vale', turns: [{ key: 'vtr', since: from.toISOString(), note: null, asked_at: null }], ...o }] })
  const notes = (n, told = {}, o) => leaderDay({ ...t, leaders: [{ ...l, told }] }, own(o), new Date(+from + n * 864e5)).flatMap(x => x.notes)
  assert.equal(notes(0).length, 0, 'the moment it became their turn rang already')
  const one = notes(1)[0]; assert.equal(one.title, 'Ivy is waiting for you'); assert.equal(one.detail, 'Fill out VTR’s form for Ivy.')
  const keys = Object.fromEntries(one.keys.map(k => [k, 'then'])); assert.equal(notes(1, keys).length, 0, 'once')
  assert.equal(notes(2, keys).length, 0); assert.equal(notes(3, keys).length, 1); const all = { ...keys, ...Object.fromEntries(notes(3, keys)[0].keys.map(k => [k, 'then'])) }; assert.equal(notes(9, all).length, 0)
  assert.equal(notes(1, {}, { leader_id: 'x' }).length, 0, 'somebody else’s')
})

test('Athena knows whose turn it is, and where somebody stands on the way', () => {
  const t = withTurns(trackerOwn({ people: [{ id: 'a', name: 'Ivy Vale', step: 'contracting' }, { id: 'b', name: 'Ray Stone', step: 'npn' }], rules: {} }, NOW), { on: true, rows: [{ person_id: 'a', name: 'Ivy Vale', who: 'Marcus', mine: true, turns: [{ key: 'vtr', since: ago(1) }] }] })
  assert.equal(waitWord(t.people[0], NOW), 'WAITS FOR Marcus: Fill out VTR’s form for Ivy (since yesterday)'); assert.equal(waitWord(t.people[1], NOW), null)
  const s = wayText({ on: true, me: WAY46.sign, rules: {} }, new Date('2026-11-02T14:14:00')); assert.match(s, /^Next: Sign 2 carrier contracts\./); assert.match(s, /\nSteps: Your info \(Done\); Contracts/); assert.match(s, /Americo: Sign it\. They emailed you on \w+ \d+\./)
  assert.equal(wayText({ on: false }), ''); assert.equal(wayText(null), '')
})

test('Send everybody their page: only people without one, and only a leader’s own tap sends it', () => {
  const p = (id, o = {}) => ({ id, name: `P ${id}`, step: 'studying', email: `${id}@example.com`, ...o })
  const l = [p('1'), p('2', { step: 'applied' }), p('3', { path_link: { sent_at: ago(1), opened_at: null } }), p('4', { agent_id: 'x' }), p('5', { out: 'left' }), p('6', { leader: true }), p('7', { path_link: { mailed: false, copied: false, opened_at: null } }), p('8', { step: 'selling' }), p('9', { step: 'contracting', path: 'team' })]
  assert.deepEqual(pagesToSend(l).map(x => `${x.id}${x.early ? ' early' : ''}`), ['1', '7', '2 early', '9 early'], 'who only applied, or leads a team and talks first, starts without a tick')
  const all = ['./template/SendPages1300.jsx', './template/Agents1244.jsx'].map(read).join('\n'); assert.match(all, /data-pages-open/); assert.doesNotMatch(read('./template/SendPages1300.jsx'), /useEffect\([^)]*send\(/, 'nothing sends by opening the page')
})

test('while their leader has a step there’s something to do, and practice calls stay with the leader', () => {
  const marks = l => Object.fromEntries(l.split(' ').map(k => [k, { at: ago(1) }]))
  const at = (more, o = {}) => ({ name: 'Nora Walker', leader: 'Marcus Second', path: 'licensed', way: 'new', step: 'academy', npn: '5550077', dates: {}, files: [], info: { npn: '5550077' }, carriers: [c('Americo', 'Completed')], done: marks(`info new_email npn_issued eo aml profile groups before eterna vtr prework expectations carrier_proof ${more}`), ...o })
  const now = p => { const t = todayOf(p, {}, NOW); return [t.next?.key, ...(t.meanwhile || []).map(i => i.key)] }
  assert.deepEqual(now(at('academy_exam crm')), ['upline', 'states']); assert.deepEqual(now(at('academy_exam crm states state_proof')), ['upline', 'recordings'], 'their states are done already: the recordings')
  const early = 'crm states state_proof', waiting = at(early, { carriers: [c('Americo', 'Sent to Carrier')] }); delete waiting.done.carrier_proof
  assert.deepEqual(forLeader(waiting, {}).map(i => i.key), ['mocks'], 'the carrier still looks at it, so the practice calls come now')
  const yes = { ...waiting, carriers: [c('Americo', 'Completed')] }
  assert.deepEqual(forLeader(yes, {}), [], 'somebody new at that point does the Academy exam first'); assert.deepEqual(forLeader({ ...yes, turns: { mocks: { since: ago(1) } } }, {}).map(i => i.key), ['mocks'], 'what their leader has already doesn’t vanish')
})
test('Eterna finds somebody by the insurance email they confirmed, and only then', () => {
  const nora = { id: 'n', name: 'Nora Walker', email: 'nora@example.com', mails: ['nora.vtr@example.com'] }, row = { name: 'Nora W Walker', email: 'nora.vtr@example.com' }
  assert.deepEqual(whoIs(row, [nora]), { id: 'n', by: 'email' }); assert.deepEqual(whoIs({ ...row, email: 'nora@example.com' }, [nora]), { id: 'n', by: 'email' }, 'and still by the one they sign in with')
  assert.equal(whoIs(row, [{ ...nora, mails: undefined }])?.by === 'email', false, 'typed and never confirmed says nothing')
  // licensed people type their number first thing. With the email they confirmed that's sure; a number alone anybody can look up
  const num = { ...row, npn: '21113002' }, lee = { ...nora, npn: '21113002', typed: true }
  assert.deepEqual(whoIs(num, [lee]), { id: 'n', by: 'email' }, 'typed, and Eterna has it with their email: nobody is asked')
  assert.deepEqual(whoIs(num, [{ ...lee, mails: undefined }]), { ask: ['n'] }, 'the same number with another email: their leader is asked')
  assert.deepEqual(whoIs(num, [{ ...lee, name: 'Paul Otherman' }]), { ask: ['n'] }, 'a couple can share an email: another first name is asked')
  assert.deepEqual(whoIs(num, [lee, { id: 'o', name: 'Nora Walker', email: 'o@example.com', npn: '21113002', seen: { npn: 'x' } }]), { id: 'o', by: 'npn' }, 'somebody Eterna itself gave that number stays first')
  assert.ok(whoIs({ name: 'Paul Otherman', email: 'nora.vtr@example.com' }, [nora]).ask, 'another first name on it: their leader is asked')
  assert.equal(freshOf({ name: 'Paul Otherman', email: 'nora.vtr@example.com' }, { people: [nora] }).email, null, 'somebody new never gets an email that’s hers')
})

test('a question on their phone is about the same step as their page, and never a contract a third time', () => {
  const at = ago(8), d = (...k) => Object.fromEntries(k.map(x => [x, { at }]))
  const q = x => ownAsks({ id: 'p', name: 'Ivy Vale', step: 'contracting', step_at: at, flow: true, way: 'new', path: 'licensed', past_carriers: false, npn: '1', dates: {}, done: {}, carriers: [], ...x }, {}, {}, NOW, 'America/Chicago').map(a => a.key.split(':').slice(0, 2).join(':'))
  const start = ['npn_issued', 'before', 'info', 'new_email', 'profile', 'eo', 'aml', 'groups'], sent = { carriers: [c('Americo', 'Sent to Producer', 5)] }
  assert.deepEqual(q({ npn: null }), ['still:npn_issued']); assert.deepEqual(q({ done: d(...start.slice(0, 5)) }), ['still:eo'])
  assert.deepEqual(q({ done: d(...start) }), [], 'their leader has to start the contracts: nobody asks them about it')
  assert.deepEqual(q({ done: d(...start, 'eterna', 'vtr'), ...sent }), [], 'it’s on top of their page, and it has an email')
  assert.deepEqual(q({ done: d(...start, 'eterna', 'vtr'), ...sent, flow: undefined }), ['carriers:Americo'], 'for everybody from before it stays like it was')
  assert.deepEqual(q({ done: d(...start, 'eterna', 'vtr'), carriers: [c('Americo', 'Sent to Carrier', 5)] }), ['still:prework'], 'while the carrier takes its time they’re asked about the training')
  const own = { people: { p: { how: 'bell', tz: 'America/Chicago' } }, asks: [], done: { p: d(...start, 'eterna', 'vtr') } }, t = { people: [{ id: 'p', name: 'Ivy Vale', step: 'contracting', step_at: at, npn: '1', dates: {}, done: {}, ...sent }], rules: {}, cfg: {}, asks: [] }
  assert.equal(ownPlan(t, own, NOW).send.length, 1); assert.equal(ownPlan(t, { ...own, extra: { p: { flow: true, way: 'new', path: 'licensed' } } }, NOW).send.length, 0, 'the server says who came in since then')
})
