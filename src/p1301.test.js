// P1301 — the onboarding packet tracks itself: what Eterna shows ticks a step or opens it again, what Eterna wants fixed reaches one person and their
// leaders, and the next door says only what's missing. Made-up people only. The database half: supabase/tests/p1301_packet.sql. That both say the same,
// on thousands of people: node scripts/p1300-fuzz.mjs
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { ETERNA_OK, FORM_OPEN, SIGNED, SIGN_OPEN, checklist, eternaSays, isItemDone, shortDate, statusOf } from './lib/tracker1223.js'
import { CONTRACT_CALL, FIX, FIX_TITLE, ORIENTATION, fixOf, fixWords, howKnown, lookingAt, whyOpen, withFixes } from './lib/packet1301.js'
import { readyOf, readyWord } from './lib/ready1301.js'
import { groupMessage, missingFor, pathView } from './lib/path1234.js'
import { turnDetail, turnLine } from './lib/turns1300.js'
import { waitWord } from './lib/own1245.js'
import { FIX_LINE, MAILS, dueMail, fixDue, mailKey } from './lib/pathMails1234.js'
import { ONBOARD_WORDS, fixIn, planDrop, readDrop } from './lib/door1237.js'
import { botText } from './lib/doorText1237.js'
import { asksFor } from './lib/athena1224.js'
import { fixText, wayOf, wayText } from './lib/way1300.js'
import { mailFor, whichMail } from '../supabase/functions/recruit-path/core.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8').replace(/\r/g, '')
const H = 3600000, ago = h => new Date(Date.now() - h * H).toISOString(), day = n => { const d = new Date(Date.now() - n * 24 * H); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const T = by => ({ at: ago(48), ...(by ? { by } : {}) }), ticks = (...k) => Object.fromEntries(k.map(x => [x, T()]))
const CORE = ['Mutual of Omaha', 'Ethos', 'Americo', 'TransAmerica', 'Aetna'].map(name => ({ name, status: 'Completed', at: day(3) }))
const P = (packet, x = {}) => ({ id: 'p', name: 'Dana Reed', leader: 'Marcus Hale', step: 'contracting', path: 'licensed', npn: '20010044', st: 'TX', states: ['TX'], carriers: [], dates: {}, before: { had: false }, info: { first: 'Dana', last: 'Reed', state: 'Texas' }, done: ticks('info', 'before', 'new_email', 'eo', 'aml', 'profile', 'groups', 'eterna'), packet, ...x })
const step = (p, k, rules) => pathView(p, rules).stages.flatMap(s => s.items).find(i => i.key === k), NONE = { eterna: false }

test('each of Eterna’s words: what it says about the form and the agreement, on their page and on the leader’s list', () => {
  assert.equal(ONBOARD_WORDS.length, 17, 'the same 17 as the door takes')
  for (const st of ONBOARD_WORDS) {
    const p = P({ st, at: day(3), kept: ago(2) }), want = FORM_OPEN.includes(st) ? [false, false] : SIGN_OPEN.includes(st) ? [true, false] : SIGNED.includes(st) ? [true, true] : [null, null]
    assert.deepEqual([eternaSays(p, 'eterna_form'), eternaSays(p, 'eterna_sign')], want, st)
    assert.deepEqual(['eterna_form', 'eterna_sign'].map(k => step(p, k).state === 'done'), want.map(w => w === true), `${st}: their page`)
    const open = [...checklist(p).now, ...checklist(p).later].map(i => i.key); assert.deepEqual(['eterna_form', 'eterna_sign'].map(k => !open.includes(k)), want.map(w => w === true), `${st}: the leader’s list`)
    // what holds them up is never something Eterna shows as done
    const next = pathView(p).next?.key; assert.equal(next, want[0] !== true ? 'eterna_form' : want[1] !== true ? 'eterna_sign' : next, `${st}: next`)
  }
  // a team without Eterna has none of it
  for (const k of ['eterna_form', 'eterna_sign', 'vtr']) assert.equal(step(P(null), k, NONE), undefined)
  assert.ok(!checklist(P(null), NONE).now.some(i => /^eterna_/.test(i.key)) && !missingFor(P(null), NONE).some(i => /^eterna_/.test(i.key)))
})

test('a tick by hand is believed until a newer update that was kept says no, and then one plain line says why', () => {
  const at = (h, kept, x = {}) => P({ st: 'Pending Agent Action', at: day(9), kept, ...x }, { done: { ...ticks('info', 'eterna'), eterna_form: { at: ago(h) } } })
  assert.equal(isItemDone(at(5, ago(1)), 'eterna_form'), 'yes', 'four hours later: Eterna may not show it yet'); assert.equal(whyOpen(at(5, ago(1)), 'eterna_form', {}), '')
  const no = at(30, ago(2)); assert.equal(isItemDone(no, 'eterna_form'), ''); assert.equal(step(no, 'eterna_form').state === 'done', false)
  assert.equal(step(no, 'eterna_form').why, `You said you filled it in. On ${shortDate(ago(2))} Eterna was still waiting for it, so open the link again and go through to the end.`)
  assert.equal(whyOpen(no, 'eterna_form', {}, false), `Dana said they filled it in. On ${shortDate(ago(2))} Eterna was still waiting for it, so go through it together.`)
  assert.equal(isItemDone(at(30, undefined), 'eterna_form'), 'yes', 'no update since, or one that’s held: nothing changes'); assert.equal(isItemDone(at(30, ago(40)), 'eterna_form'), 'yes', 'an older one neither')
  // carriers somewhere else take a week to let go
  const old = (h, n) => P({ st: 'Onboarding Complete', at: day(20), kept: ago(2), read: ago(2), outside: n }, { past_carriers: true, done: { ...ticks('info', 'eterna'), old_contracts: { at: ago(h) } } })
  assert.equal(isItemDone(old(100, 2), 'old_contracts'), 'yes'); assert.equal(isItemDone(old(200, 2), 'old_contracts'), ''); assert.equal(isItemDone(old(200, 0), 'old_contracts'), 'yes')
  assert.match(whyOpen(old(200, 2), 'old_contracts', {}), /^You said you ended them\. On \w+ \d+ Eterna still showed 2 carriers at your last agency\.$/); assert.match(whyOpen(old(200, 1), 'old_contracts', {}, false), /still showed 1 carrier at their last agency/)
  assert.equal(whyOpen(no, 'eterna_form', NONE), '')
})

test('every ticked step says how we know', () => {
  const p = P({ st: 'Onboarding Complete', at: '2026-12-30', kept: '2026-12-31T14:00:00Z', read: '2026-12-31T20:00:00Z', signed: '2026-12-22', outside: 0, mail: true, npn: true, call: '2026-12-29' }, { states: 'AL AZ CO FL GA MD MI MS NV NM'.split(' '), carriers: CORE.map(c => ({ ...c, at: '2026-12-28' })), done: { info: { at: ago(9) }, groups: { at: ago(9), by: 'Dana (their page)' }, mocks: { at: ago(9), by: 'Marcus Hale' } } })
  const say = (k, o) => howKnown(p, k, {}, o), YOU = { you: true }
  assert.deepEqual(['eterna', 'eterna_form', 'eterna_sign', 'old_contracts', 'contracts', 'states', 'new_email', 'crm', 'fingerprints_done'].map(k => say(k, YOU)), ['Dec 30', 'Dec 22', 'Dec 22', 'Dec 31', 'Dec 28', 'Dec 31', 'Dec 31', 'Dec 29', 'Dec 30'].map(d => `From Eterna, ${d}`))
  assert.deepEqual([say('info', YOU), say('groups', YOU), say('mocks', YOU)], ['You said so', 'You said so', 'Marcus said so']); assert.deepEqual([say('info'), say('groups'), say('mocks'), say('mocks', { who: 'Marcus Hale' })], ['Dana said so', 'Dana said so', 'Marcus said so', 'You said so'])
  assert.equal(say('profile', YOU), '', 'only a later step shows it: it says nothing'); assert.equal(howKnown(p, 'eterna_form', NONE, { you: true }), '', 'no Eterna, no word of it')
})

test('what Eterna wants fixed: its own words, "I fixed it", and asked again when it’s still there', () => {
  const f = x => P({ st: FIX, at: day(5), asked: ago(50), kept: ago(2), fix: 'Your voided check is blurry. Upload it again.', ...x })
  const one = f(); assert.deepEqual(fixOf(one), { text: 'Your voided check is blurry. Upload it again.', asked: one.packet.asked, said: null, again: null }); assert.equal(fixWords(f()).title, FIX_TITLE); assert.match(fixWords(f()).how, /Eterna’s page, from the link in their email\. Look in spam too/)
  assert.match(fixWords(f({ fix: undefined })).line, /Marcus Hale can see what they want changed/, 'the note stayed out, so their leader is the one to ask')
  const said = fixWords(f({ fixed: ago(20) })); assert.equal(said.title, 'Eterna is looking at your fix'); assert.match(said.line, /goes away once Eterna says yes/)
  assert.ok(fixWords(f({ asked: ago(99), fixed: ago(80) })).again, 'three days later and still there'); assert.ok(!fixWords(f({ asked: ago(99), fixed: ago(80), kept: ago(60) })).again, 'the bot was out: days nobody looked don’t count')
  assert.equal(fixWords(f({ asked: ago(5), fixed: ago(20) })).said, null, 'they asked for something else after that'); assert.equal(fixWords(f({ st: 'Pending Admin Review' })), null, 'the word changed: gone'); assert.equal(fixWords(f(), NONE), null)
})

test('a fix from the page: no names, no numbers, and one bad one never holds the run', () => {
  const D = '2027-01-02', drop = rows => readDrop({ type: 'onboarding', run: 'run-1', rows }, D), R = (Agent, x) => ({ Agent, Status: FIX, 'Last Updated': '2027-01-01', ...x })
  const ok = drop([R('Dana Reed', { Fix: 'Hi Dana, your voided check is blurry. Upload it again. Thank you, Sam', Upline: 'Hale, Marcus' }), R('Ben Holt', { Fix: 'Call 214-555-0142 about your E&O' }), { Agent: 'Cal Moss', Status: 'Pending Admin Review', 'Last Updated': '2027-01-01', Fix: 'An old note' }])
  assert.equal(ok.error, undefined); assert.equal(ok.rows.length, 3); assert.equal(ok.rows[0].fix, 'Your voided check is blurry. Upload it again.'); assert.equal(ok.rows[0].upline, 'Marcus Hale')
  assert.deepEqual([ok.rows[1].fix, ok.rows[1].noFix, ok.rows[2].fix], [undefined, true, undefined], 'left out, the row stays, and only for that one word'); assert.match(ok.notes.join(' '), /One note about what to fix left out/)
  for (const bad of ['Mail us at help@goeterna.com', 'Call (214) 555-0142', 'Your NPN 20010044 is wrong', 'Use 12 Main Street as your address', 'SSN 123-45-6789 doesn’t match', 'Box: P.O. Box 12']) assert.equal(fixIn(bad), null, bad)
  for (const good of ['The deposit form is missing page 2.', 'Your E&O ends 01/15. Send the new one.', 'AML is older than 2 years.']) assert.equal(fixIn(good), good)
  assert.equal(fixIn('—'), ''); assert.ok(fixIn('Word '.repeat(300)).length <= 601)
  assert.ok(drop([R('Dana Reed', { Email: '123-45-6789' })]).error, 'every other cell still refuses the whole run')
  // the note itself never stands in what a leader looks over before saving
  const plan = planDrop({ ...ok, day: D }, { people: [{ id: 'd', name: 'Dana Reed', as: ['dana reed'], carriers: [], eterna: { status: 'Pending Agent Action' } }], id: () => 'n' }), item = plan.items.find(i => i.p === 'd')
  assert.ok(item.words.includes('What Eterna wants fixed') && item.words.includes('Invited by Marcus Hale') && !JSON.stringify(item.words).includes('blurry')); assert.equal(item.row.fix, 'Your voided check is blurry. Upload it again.')
  const con = readDrop({ type: 'contracting', run: 'run-1', rows: [['Dana Reed', '2'], ['Ben Holt', '0'], ['Cal Moss']].map(([Agent, n]) => ({ Agent, 'Ethos Status': 'Completed', ...(n ? { 'Outside Carriers': n } : {}) })) }, D); assert.deepEqual(con.rows.map(r => r.outside), [2, 0, undefined])
})

test('what’s left before the next door, and only that', () => {
  const at = new Date('2026-12-30T18:00:00Z'), open = P({ st: 'Pending Admin Review', at: '2026-12-26', kept: '2026-12-30T12:00:00Z', signed: '2026-12-26' })
  const r = readyOf(open, {}, { now: at, you: true }); assert.deepEqual([r.door, r.ok, r.title, r.left.map(l => l.key)], ['orientation', false, 'Before orientation', ['eterna', 'contracts', 'academy_exam', 'crm', 'upline']])
  const all = P({ st: 'Onboarding Complete', at: '2026-12-20', kept: '2026-12-30T12:00:00Z', call: '2026-12-29' }, { step: 'academy', carriers: CORE, done: ticks('info', 'eterna', 'academy_exam', 'upline') }), ok = readyOf(all, {}, { now: at, you: true })
  assert.deepEqual([ok.ok, ok.title, ok.line], [true, 'Ready for orientation', `Sign up by ${ORIENTATION.by}.`]); assert.equal(readyOf(all, {}, { now: at }).line, `Dana can sign up by ${ORIENTATION.by}.`); assert.equal(readyWord(ok), 'Ready for orientation')
  const one = readyOf({ ...all, packet: { ...all.packet, call: undefined } }, {}, { now: at, you: true }); assert.equal(one.line, 'Left: Dialpad'); assert.equal(readyWord(one), 'Left for orientation: Dialpad')
  // the last door: four days of orientation have to be over, and "Clear for calls" stays the leader's
  const calls = (x, o) => readyOf({ ...all, step: 'signoff', ...x, done: { ...all.done, ...ticks('orientation', 'roleplay', 'mocks', 'signoff', 'crm'), ...x?.done }, dates: { orientation_at: '2026-12-21T15:00', ...x?.dates } }, {}, { now: at, ...o })
  assert.deepEqual([calls().ok, calls().title, calls().line], [true, 'Ready for calls', 'Everything is done. Clearing them for calls is up to you.']); assert.equal(calls(null, { you: true }).line, 'Marcus clears you for calls.')
  const week = calls({ done: { signoff: undefined }, dates: { orientation_at: '2026-12-28T15:00' } }); assert.deepEqual(week.left.map(l => l.word), ['orientation (from Dec 28)', 'the sign-off'])
  assert.equal(readyOf({ ...all, done: { ...all.done, ...ticks('cleared') } }, {}), null, 'cleared: no door left'); assert.equal(readyOf({ ...all, step: 'selling' }, {}), null); assert.equal(readyOf({ ...all, step: 'studying' }, {}), null); assert.equal(readyOf(all, NONE), null); assert.equal(readyOf({ ...all, packet: null }, {}), null)
})

test('the leader’s three new lines, and the contracting call for a contract that doesn’t move', () => {
  const line = (t, x) => turnLine({ person_id: 'p', name: 'Dana Reed', turns: [{ since: ago(50), ...t }], ...x }, { eterna: true })
  const fix = line({ key: 'fix' }, { fix: 'Your check is blurry.' }); assert.deepEqual([fix.top.text, fix.top.says, fix.top.go], ['Eterna needs something from Dana', 'Your check is blurry.', 'My Requests'])
  assert.equal(line({ key: 'relink' }).top.text, 'Dana’s link may have run out. Resend it in Eterna'); const late = line({ key: 'late', note: '2026-12-29' }); assert.equal(late.top.text, 'Dana signed on Dec 29 and no carrier has moved'); assert.equal(turnDetail(late), CONTRACT_CALL)
  assert.match(waitWord({ waits: { who: 'Marcus', all: fix.all } }), /Eterna needs something from Dana: “Your check is blurry\.” \(since /); assert.doesNotMatch(waitWord({ waits: { who: 'Marcus', all: line({ key: 'fix' }).all } }), /“/)
  assert.equal(turnDetail(line({ key: 'sign', note: 'Americo' })), CONTRACT_CALL); assert.equal(turnDetail(turnLine({ name: 'Dana Reed', turns: [{ key: 'sign', since: ago(50) }] }, NONE)), '', 'a team without Eterna has no such call')
  // the message for the VTR group says whether SureLC's email came, by itself
  assert.match(groupMessage(P({ st: 'DocuSign Signed' })), /SureLC email: Not received/i); assert.match(groupMessage(P({ st: 'DocuSign Signed' }, { carriers: [{ name: 'Ethos', status: 'Sent to Producer', at: day(1) }] })), /SureLC email: Received/i)
  assert.match(lookingAt(P({ st: 'Pending Admin Review' })), /3 to 4 days/)
})

test('one line in that day’s one email: only for who’s in the flow, only what Eterna asked for since, once each time', () => {
  const now = new Date(); now.setHours(11, 0, 0, 0); const me = x => ({ ...P({ st: FIX, at: day(2), asked: ago(30), kept: ago(1), fix: 'Zebra words' }), flow: true, fix_new: true, now, opened_at: ago(200), ...x }), due = (p, sent = {}) => dueMail(p, {}, { now, hour: 11, sent })
  assert.equal(due(me()), 'fix', 'nothing else today: it goes by itself'); assert.equal(due(me({ flow: false })), null, 'somebody from before the start went live hears nothing'); assert.equal(due(me({ fix_new: false })), null, 'there on the day this went live: on their page, in no email')
  assert.equal(due(me(), { [mailKey('fix', me())]: ago(40) }), null, 'once'); const more = me(); more.packet = { ...more.packet, asked: ago(2) }; assert.equal(mailKey('fix', more) === mailKey('fix', me()) || due(more, { [mailKey('fix', me())]: ago(40) }) === 'fix', true, 'they want something else: that one too')
  const fixed = me(); fixed.packet.fixed = ago(3); assert.equal(due(fixed), null, '“I fixed it”: no email about it'); assert.equal(fixDue(me(), NONE, {}), null)
  // with something else due, it goes along: one email, both written down
  const row = { person_id: 'p', tz: 'America/Chicago', rules: {}, mails: {}, me: me({ agent: true, carriers: [{ name: 'Ethos', status: 'Sent to Producer', at: day(4) }], now: undefined }) }, at = new Date(); at.setUTCHours(18, 0, 0, 0)
  const m = whichMail(row, at); assert.equal(m.kind, 'sign'); assert.equal(m.also, FIX_LINE); assert.match(m.key, /^sign:\d{4}-\d\d-\d\d fix:\d{4}-\d\d-\d\d$/)
  const mail = mailFor(m.kind, m.me, {}, { to: 'dana@x.example', site: 'https://ohvara.com', fn: 'https://fn.example', page: 'https://ohvara.com/overview', stop: 's', also: m.also }), words = JSON.stringify(mail); assert.ok(words.includes(FIX_LINE)); assert.ok(mail.text.indexOf('https://ohvara.com/overview') < mail.text.indexOf(FIX_LINE), 'after the link: the line before it ends with “on your page:”'); assert.ok(!words.includes('Zebra'), 'what Eterna wrote is never in an email')
  assert.ok(!JSON.stringify(MAILS.fix(me())).includes('Zebra')); assert.equal(JSON.stringify(mailFor(m.kind, m.me, {}, { to: 'dana@x.example', site: 'https://ohvara.com', fn: 'https://fn.example', page: 'https://ohvara.com/overview', stop: 's' })).includes(FIX_LINE), false)
})

test('orientation’s hours are written in one place, and the bot is told what to bring and where never to look', () => {
  // states1234.js has the test centers' own hours
  const files = readdirSync(new URL('./lib', import.meta.url)).filter(f => f.endsWith('.js') && !/\.test\.js$|^states1234/.test(f)); assert.deepEqual(files.filter(f => /3 to 6 PM/.test(read(`./lib/${f}`).replace(/^\s*\/\/.*$/gm, ''))), ['packet1301.js'])
  const t = botText({ team: 'Saint Imperial' }); for (const w of ['"Upline"', '"Fix"', '"Outside Carriers"', 'Needs Agent Correction', 'driver\'s license number']) assert.ok(t.includes(w), w)
  assert.match(t, /never open a person's own page/i)
})

test('somebody new at Eterna has a real line on Agents, and nobody is asked about carriers that can’t have started', () => {
  const row = (packet, x) => P(packet, { leader: false, ...x }), at = (st, n, x = {}) => row({ st, at: day(n), kept: ago(2) }, x), says = (...a) => { const s = statusOf(at(...a), {}); return [s.status, s.reason] }
  const want = { 'Needs Agent Correction': ['watch', 'Eterna wants something fixed'], 'DocuSign Signed': ['on', 'Eterna is checking their form, day 2'] }
  for (const st of ONBOARD_WORDS) {
    const [status, reason] = says(st, 2); assert.doesNotMatch(reason, /No Eterna data/, st)
    assert.deepEqual([status, reason], want[st] || (FORM_OPEN.includes(st) ? ['on', 'Eterna’s form is open, day 2'] : SIGN_OPEN.includes(st) ? ['on', 'Eterna’s agreement to sign, day 2'] : ETERNA_OK.includes(st) ? ['on', 'In at Eterna, no carrier yet'] : SIGNED.includes(st) ? ['on', 'Eterna is checking their form, day 2'] : ['none', `Eterna says “${st}”`]), st)
    assert.ok(!asksFor(at(st, 2, { step_at: ago(60), confirmed_at: ago(60) }), {}, {}).some(a => a.topic === 'carrier'), `${st}: no question about carriers`)
  }
  assert.deepEqual([says('Pending Agent Action', 9), says('Pending Agent Action', 10), says('Pending Agent Action', 1)], [['on', 'Eterna’s form is open, day 9'], ['watch', 'Eterna’s form open for 10 days'], ['on', 'Eterna’s form is open, day 1']])
  assert.equal(says('DocuSign Sent to Agent', 20)[0], 'watch'); assert.equal(says('Pending Admin Review', 20)[1], 'Eterna still checking after 20 days'); assert.equal(says('Onboarding Complete', 20)[1], 'No carrier has moved in 20 days')
  // once a carrier moved it's about the carriers again, and a team without Eterna is asked like before
  // sent back, and a carrier moved already: that still comes first. Said as fixed: Eterna has it. Three days later it's still there: again
  const sent = { carriers: [{ name: 'Ethos', status: 'Sent to Producer', at: day(1) }] }, back = x => { const s = statusOf(row({ st: 'Needs Agent Correction', at: day(4), asked: ago(96), kept: ago(2), ...x }, sent), {}); return [s.status, s.reason] }
  assert.deepEqual(back(), ['watch', 'Eterna wants something fixed']); assert.deepEqual(back({ fixed: ago(20) }), ['on', 'Eterna is looking at their fix']); assert.deepEqual(back({ fixed: ago(80) }), ['watch', 'Eterna wants something fixed'])
  assert.notEqual(statusOf(row({ st: 'Needs Agent Correction', at: day(4) }, { ...sent, step: 'selling' }), {}).reason, 'Eterna wants something fixed', 'somebody who sells is judged by what they sell'); assert.doesNotMatch(statusOf(row({ st: 'Needs Agent Correction', at: day(4) }, sent), NONE).reason, /Eterna/)
  assert.doesNotMatch(statusOf(at('Onboarding Complete', 20, { step_at: ago(60), carriers: [{ name: 'Ethos', status: 'Sent to Carrier', at: day(2) }] }), {}).reason, /No carrier has moved|In at Eterna/); assert.ok(asksFor(at('Onboarding Complete', 20, { step_at: ago(600), confirmed_at: ago(2), carriers: [{ name: 'Ethos', status: 'Sent to Carrier', at: day(20) }] }), {}, {}).some(a => a.topic === 'carrier'))
  assert.ok(asksFor(row(null, { step_at: ago(60) }), NONE, {}).some(a => a.key === 'nocarriers')); assert.ok(asksFor(row(null, { step_at: ago(60) }), {}, {}).some(a => a.key === 'nocarriers'), 'Eterna has nothing on them: like before')
  // "Is Dana still in?" counts from the day Eterna last moved their start
  const still = n => asksFor(at('Pending Agent Action', n, { confirmed_at: ago(9 * 24) }), {}, {}).find(a => a.topic === 'still')
  assert.equal(still(3), undefined); assert.match(still(20)?.text || '', /^Is Dana still in\? Nobody has said anything in \d+ days\.$/)
})

test('Eterna’s words reach Athena and the leader’s list, and nobody else', () => {
  const p = P({ st: FIX, at: day(2), asked: day(2) }), home = { on: true, rules: {}, me: { ...p, packet: { ...p.packet, fix: 'Your voided check is blurry.' } } }
  assert.deepEqual(withFixes({ people: [p, { ...p, id: 'q' }], fixes: { p: 'Send it again.' } }).people.map(x => x.packet.fix), ['Send it again.', undefined]); assert.deepEqual(withFixes({ people: [p] }).people, [p])
  const t = fixText(home); assert.match(t, /^Eterna needs something from you\. Eterna’s words: “Your voided check is blurry\.”/); assert.doesNotMatch(t, /\.\.|undefined/)
  assert.equal(fixText({ on: false, fix: { me: home.me, rules: {} } }), t, 'somebody who sells already'); assert.equal(fixText({ on: false }), ''); assert.equal(fixText(null), ''); assert.equal(fixText({ ...home, me: P({ st: 'Approved' }) }), '')
  assert.match(wayText({ on: true, rules: {}, me: P({ st: 'Pending Agent Action', at: day(1) }) }), /Before orientation\. Left: /); assert.doesNotMatch(wayText({ on: true, rules: NONE, me: P(null) }), /orientation\. Left|Eterna/)
})

test('contracts are with Eterna until it says yes, and with the carriers after that', () => {
  const join = (packet, x = {}) => wayOf(P(packet, { way: 'new', ...x }), {}).steps.find(s => s.key === 'join')?.line, all = ticks('info', 'before', 'new_email', 'eo', 'aml', 'profile', 'groups', 'eterna', 'discord', 'whatsapp')
  const looking = join({ st: 'Pending Admin Review', at: day(1) }, { done: all }), moved = join({ st: 'Onboarding Complete', at: day(1) }, { done: all, carriers: [{ name: 'Ethos', status: 'Sent to Carrier', at: day(1) }] })
  assert.ok(looking === 'With Eterna' || /done$/.test(looking), looking); assert.notEqual(looking, 'With the carriers'); assert.notEqual(moved, 'With Eterna')
})
