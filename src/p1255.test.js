// P1255 — Help says only what a person has, in the words on their screen, and search finds it the way people ask.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { HELP, HELP_GROUPS, helpFor, helpEntries, faqFor } from './template/helpFaq.js'
import { agentIndex } from './template/findIndex.js'
import { HELP_FOR_ALL, HELP_TEAMS, newHelp, OLD_HELP } from './template/helpOld1255.js'
import { rank } from './lib/finder.js'
import { systemText } from '../supabase/functions/athena/core.js'

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8')
const ids = c => helpFor(c).map(h => h.id)
const text = c => helpFor(c).map(h => `${h.q} ${h.a}`).join('\n')
const NONE = { known: true }, FULL = { known: true, leads: true, serve: true }
const MEMBER = { known: true, member: true }, LEAD = { known: true, leader: true, member: true, house: true }
const TEST_LEAD = { ...LEAD, news: true, sheets: true, athena: 'all', ideas: true, saving: true, old: true, own: true, portal: true }
const TEST_AGENT = { ...MEMBER, news: true, sheets: true, athena: 'all', saving: true, old: true, own: true }
const TEST_NEW = { ...TEST_AGENT, way: true, packet: true } // P1300: licensed, on a team, no sale yet. P1301: their team has Eterna
const ALL = [NONE, FULL, MEMBER, LEAD, TEST_LEAD, TEST_AGENT, TEST_NEW, { known: true, leader: true, member: true }].flatMap(c => [c, { ...c, phone: true }, { ...c, phone: true, native: true }])

test('every answer is in a group, has words to find it by, and reads as a sentence for everyone who sees it', () => {
  const groups = HELP_GROUPS.map(([k]) => k)
  assert.equal(new Set(HELP.map(h => h.id)).size, HELP.length)
  for (const h of HELP) assert.ok(groups.includes(h.group) && h.words, h.id)
  for (const c of ALL) for (const h of helpFor(c)) {
    assert.match(h.a, /^[A-Z].*\.$/s, h.id)
    assert.doesNotMatch(h.a, /undefined|null|false| {2}|—|\binbound/, h.id)
    assert.ok(h.a.length < 620, `${h.id} is ${h.a.length} long`)
  }
})

test('nobody reads about something they don’t have', () => {
  const news = ['news', 'post', 'questions'], pilot = ['sheet', 'quick', 'health', 'step', 'saving', 'savingteam', 'eternapeople', 'submitted', 'oldpolicy', 'quiet', 'turns', 'ready', 'need', 'way', 'carriers', 'fix', 'left', 'portal', 'makeagent', 'wrongpick', 'athena', 'athenaundo', 'athenateam', 'ideas']
  for (const c of [NONE, FULL, MEMBER, LEAD]) for (const id of [...news, ...pilot]) assert.ok(!ids(c).includes(id), id)
  assert.doesNotMatch(text(NONE), /live transfer|Fresh leads|Carrier emails|Off Track|contest|call sheet|Athena|Gone quiet/i)
  assert.doesNotMatch(text(MEMBER), /Join our team|Build your own team|Off Track|recruit/i)
  assert.ok(ids(NONE).includes('team') && ids(NONE).includes('build') && ids(NONE).includes('sales') && !ids(NONE).includes('clients'))
  assert.ok(ids(FULL).includes('clients') && ids(FULL).includes('emails') && !ids(FULL).includes('sales'))
  // until we know whether they're on a team, nothing about joining one
  assert.ok(!ids({}).includes('team') && !ids({}).includes('build'))
  // an agency owner's team has no recruiting, steps or recruit portal
  assert.deepEqual(ids({ known: true, leader: true, member: true }).filter(id => ['steps', 'recruitcalls', 'letin', 'portal', 'makeagent', 'wrongpick', 'questions'].includes(id)), [])
  assert.deepEqual(['way', 'carriers', 'step'].filter(id => ids(TEST_NEW).includes(id)), ['way', 'carriers']); assert.deepEqual(['way', 'carriers', 'step'].filter(id => ids(TEST_AGENT).includes(id)), ['step']) // the way is there instead of that one card
  // P1301: a team without Eterna reads nothing about it, and somebody who sells already has only what Eterna wants fixed
  assert.deepEqual(['fix', 'left'].map(id => [TEST_NEW, { ...TEST_NEW, packet: false }, { ...TEST_AGENT, packet: true }, TEST_AGENT].map(c => ids(c).includes(id))), [[true, false, true, false], [true, false, false, false]])
  assert.ok(!ids({ ...TEST_LEAD, saving: false }).includes('ready')); assert.doesNotMatch(helpFor({ ...TEST_LEAD, saving: false }).find(h => h.id === 'turns').a, /Eterna/)
  for (const id of ['turns', 'ready', 'need', 'agents', 'steps', 'quiet', 'add', 'listen', 'post', 'savingteam', 'eternapeople', 'submitted', 'recruitcalls', 'questions', 'letin', 'portal', 'makeagent', 'wrongpick', 'athena', 'ideas']) assert.ok(ids(TEST_LEAD).includes(id), id)
  for (const id of ['news', 'step', 'saving', 'member', 'sheet', 'quick']) assert.ok(ids(TEST_AGENT).includes(id) && (id === 'sheet' || id === 'quick' || !ids(TEST_LEAD).includes(id)), id)
})

test('the phone and the computer each get their own directions', () => {
  const a = (id, c) => helpFor(c).find(h => h.id === id).a
  assert.match(a('book', NONE), /left side of the page/); assert.match(a('book', { ...NONE, phone: true }), /Open Calendar, scroll down/)
  assert.match(a('password', NONE), /Profile, then Change password/); assert.match(a('password', { ...NONE, phone: true }), /Privacy and security, then Password/)
  assert.match(a('post', TEST_LEAD), /On Overview/); assert.match(a('post', { ...TEST_LEAD, phone: true }), /On Home/)
  assert.ok(!ids({ ...NONE, phone: true }).includes('app')) // Get the phone app is a row right above
  assert.match(a('build', { ...NONE, phone: true, native: true }), /website/) // the phone app can't start one
})

test('everyone has the new Help (P1263); the seven answers from before stay as the undo', () => {
  assert.equal(HELP_FOR_ALL, true); assert.equal(OLD_HELP.length, 7)
  assert.ok(newHelp({ team: HELP_TEAMS[0] }) && newHelp({ test: true }) && newHelp({ sample: true }))
  assert.ok(newHelp() && newHelp({ team: null }) && newHelp({ team: '22222222-2222-4222-8222-222222222222' }))
  assert.match(OLD_HELP[1].a, /^Our team does/); assert.match(OLD_HELP[6].a, /usually the same day/)
})

// A button renamed on its screen fails here, so Help is fixed with it.
test('the words Help sends people to are on those screens', () => {
  const on = {
    'template/screens/Leads.jsx': ['Mark result', 'Import leads'], 'template/m/ALeads.jsx': ['How did it go?', 'Import'],
    'template/TemplateFrame.jsx': ['Book a call', 'Live transfers', 'Get the phone app'], 'template/m/ACalendar.jsx': ['Book a call'],
    'template/screens/Settings.jsx': ['Booking hours', 'Carrier emails', 'Notifications', 'Change password'],
    'template/m/ASettings.jsx': ['Calls and calendar', 'Booking hours', 'Carrier emails', 'Privacy and security', 'Password', 'Notifications'],
    'template/CallSheet1241.jsx': ['New call', 'Quick log', 'Call sheets', 'Use the full sheet', 'Delete health answers'],
    'template/Pay1243.jsx': ['How this works'],
    'template/Saving1240.jsx': ['Needs saving', 'Fixed', 'Working on it', 'Can’t reach'],
    'lib/oldPolicy1250.js': ['OK to cancel now'], 'template/OldPolicy1250.jsx': ['It’s cancelled'],
    'template/teamJoin1180.jsx': ['Join our team', 'Apply', 'Join the team'], 'template/TeamCards1232.jsx': ['Build your own team', 'Start your team'],
    'template/Announce1242.jsx': ['Got it', 'Past announcements', 'Team announcements'], 'template/Interview1242.jsx': ['Questions to ask', 'Edit list'],
    'template/addMenu1244.js': ['Invite by email or text', 'My sign-up link', 'Sign-up link', 'Add by hand'],
    'template/Person1244.jsx': ['Not licensed yet', 'Already licensed'], 'template/NotYet1278.jsx': ['Not licensed yet'],
    'template/Agents1244.jsx': ['Getting licensed', 'Licensed'], 'template/EternaPeople1289.jsx': ['Submitted in Eterna', 'By person'], 'template/EternaPerson1289.jsx': ['Put on the list'], 'template/Own1245.jsx': ['Gone quiet', 'Nudge', 'Not in anymore'],
    'template/WayCard1300.jsx': ['Your way to the first sale', 'I’m stuck'], 'template/Parts1300.jsx': ['Your carriers', 'I signed it'], 'template/Packet1301.jsx': ['I fixed it'], 'lib/packet1301.js': ['Eterna needs something from you'], 'lib/ready1301.js': ['Before orientation', 'first call', 'Ready for', 'Left for'], 'template/NeedRules1300.jsx': ['What new people need'], 'template/SendPages1300.jsx': ['Send everybody their page'], 'template/Turns1300.jsx': ['Needs you'],
    'template/Recruiting1210.jsx': ['Your call hours', 'Let them in'], 'template/m/ABilling.jsx': ['Products, card and charges'],
    'template/Athena1235.jsx': ['Undo', 'Your team’s ideas'], 'template/m/AAccount.jsx': ['Submit a policy'], 'template/screens/Clients.jsx': ['Submit a policy'],
  }
  for (const [f, words] of Object.entries(on)) for (const w of words) assert.ok(read(`./${f}`).includes(w), `${f}: ${w}`)
})

test('search finds each one by what people type', () => {
  const find = (c, q) => rank([...agentIndex({ nav: new Set(['overview', 'leads', 'clients', 'calendar', 'activity', 'billing']), has: k => k === 'leads' && !!c.leads, serve: !!c.serve, team: !!c.leader, member: !c.leader && !!c.member, invite: !!c.leader, sheets: !!c.sheets, phone: !!c.phone }), ...helpEntries(helpFor(c))], q)
  const helps = (c, q) => (c.phone ? find(c, q).slice(0, 7) : find(c, q)).filter(e => e.kind === 'help').slice(0, 4).map(e => e.ask)
  const cases = [
    [TEST_LEAD, 'contest', 'post'], [TEST_LEAD, 'announcement', 'post'], [TEST_LEAD, 'tell the team', 'post'], [TEST_AGENT, 'contest', 'news'], [TEST_AGENT, 'prize', 'news'],
    [TEST_LEAD, 'interview questions', 'questions'], [TEST_LEAD, 'what to ask', 'questions'], [TEST_LEAD, 'tracker', 'agents'], [TEST_LEAD, 'off track', 'agents'], [TEST_LEAD, 'agents page', 'agents'],
    [TEST_LEAD, 'athena', 'athena'], [TEST_AGENT, 'ai', 'athena'], [TEST_AGENT, 'undo', 'athenaundo'], [TEST_LEAD, 'suggestion', 'ideas'], [TEST_LEAD, 'idea', 'ideas'],
    [FULL, 'carrier emails', 'emails'], [FULL, 'gmail', 'emails'], [FULL, 'forward', 'emails'], [NONE, 'book a call', 'book'], [NONE, 'how do i book an appointment', 'book'],
    [TEST_NEW, 'contracts', 'carriers'], [TEST_NEW, 'first sale', 'way'], [TEST_NEW, 'i fixed it', 'fix'], [TEST_NEW, 'eterna sent my form back', 'fix'], [TEST_NEW, 'before orientation', 'left'], [TEST_NEW, 'ready for calls', 'left'], [TEST_LEAD, 'ready for orientation', 'ready'], [TEST_LEAD, 'discord', 'need'], [TEST_LEAD, 'course link', 'need'], [TEST_LEAD, 'waiting for me', 'turns'],
    [TEST_LEAD, 'recruit portal', 'portal'], [TEST_LEAD, 'make agent', 'makeagent'], [TEST_LEAD, 'gone quiet', 'quiet'], [TEST_LEAD, 'nudge', 'quiet'], [TEST_LEAD, 'lapsed', 'savingteam'], [TEST_AGENT, 'needs saving', 'saving'], [TEST_AGENT, 'old policy', 'oldpolicy'], [TEST_AGENT, 'replacement', 'oldpolicy'],
    [TEST_AGENT, 'call sheet', 'sheet'], [TEST_AGENT, 'quick log', 'quick'], [TEST_AGENT, 'health', 'health'], [TEST_AGENT, 'exam', 'step'], [LEAD, 'exam', 'steps'], [LEAD, 'recruiting call', 'recruitcalls'],
    [NONE, 'cancel', 'cancel'], [NONE, 'when do i get charged', 'charged'], [NONE, 'join team', 'team'], [LEAD, 'whisper', 'listen'], [LEAD, 'qr code', 'add'], [NONE, 'talk to a person', 'person'], [NONE, 'forgot password', 'password'],
  ]
  const missed = cases.flatMap(([c, q, id]) => [c, { ...c, phone: true }].filter(x => !helps(x, q).includes(id)).map(x => `${q}${x.phone ? ' (phone)' : ''}: wanted ${id}, got ${helps(x, q)} / ${find(x, q).slice(0, 5).map(e => e.id)}`))
  assert.deepEqual(missed, [])
  // the thing itself still comes before the answer about it
  for (const [c, q, id] of [[FULL, 'carrier emails', 'p-set-email'], [NONE, 'book a call', 'a-book'], [NONE, 'change password', 'a-password'], [NONE, 'import leads', 'a-import'], [TEST_AGENT, 'quick log', 'a-quick']]) for (const x of [c, { ...c, phone: true }]) assert.equal(find(x, q)[0].id, id, q)
  // and nothing about what they don't have
  for (const q of ['contest', 'athena', 'recruit portal', 'call sheet', 'needs saving']) assert.deepEqual(helps(MEMBER, q).filter(id => ['news', 'post', 'athena', 'portal', 'sheet', 'saving'].includes(id)), [], q)
})

test('on the phone, a Settings row opens its own screen', () => {
  const rows = agentIndex({ has: () => true, serve: true, phone: true }), to = id => rows.find(e => e.id === id).to
  assert.equal(to('p-set-email'), '/settings?set=email'); assert.equal(to('p-set-calls'), '/settings?set=calls'); assert.equal(to('p-set-alerts'), '/settings?set=notify'); assert.equal(to('a-password'), '/settings?set=password')
  const screens = /const TITLE = \{([\s\S]+?)\n\}/.exec(read('./template/m/ASettings.jsx').replaceAll('\r\n', '\n'))[1]
  for (const e of rows.filter(x => x.to?.includes('?set='))) assert.match(screens, new RegExp(`\\b${e.to.split('=')[1]}:`), e.id)
  assert.equal(agentIndex({ has: () => true, serve: true }).find(e => e.id === 'p-set-email').to, '/settings?tab=email')
})

test('only the agent side shows the answers; Athena is told the ones that are true for this person', () => {
  for (const f of ['./adminshell/AdminFrame.jsx', './template/ful/FulFrame.jsx', './fulshell/FulfillFrame.jsx']) assert.doesNotMatch(read(f), /<Help [^\n]*answers/)
  assert.match(read('./template/TemplateFrame.jsx'), /<Help [^\n]*answers ask=\{helpAsk\}/)
  const her = f => faqFor(f).map(([q, a]) => `${q} ${a}`).join('\n')
  assert.match(her({ products: { servicing: true } }), /Our team does: the review call/); assert.doesNotMatch(her({ products: {} }), /Our team does: the review call|live transfer|4 days/i)
  assert.match(her({ products: { leads: true } }), /4 days ahead/); assert.doesNotMatch(her({ on_team: true }), /Join our team/)
  assert.ok(systemText({ products: {} }).includes('Someone who wants to talk now'))
})
