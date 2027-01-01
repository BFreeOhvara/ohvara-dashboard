// P1223 — sample people for the Agent Tracker (made up, 555 numbers), one per situation a Team Leader meets. In memory.
import { doorOn, sampleDoorFor, SAMPLE_DOOR } from './doorSample1237.js'
import { SAMPLE_FORMS_ADMIN, formsOn, sampleForms, sampleFormsApi } from './formsSample1239.js'
import { SAMPLE_BOOK } from './handbookSample1229.js'
import { RECRUITS46, WAY46 } from './recruitSample1246.js'
import { DEFAULT_RULES, applyChange, stepIndex, withRules } from '../lib/tracker1223.js'
import { mergeCarriers } from '../lib/trackerImport1223.js'
import { courseOf } from './pathSample1234.js'
import { crowd, crowdSize, onlyNew } from './crowd1230.js'
import { sampleEterna, sampleEternaApi, sampleSame } from './eternaSample1289.js'

const pad = n => String(n).padStart(2, '0')
const day = (n, t = '') => { const d = new Date(); d.setDate(d.getDate() + n); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${t && `T${t}`}` }
const back = n => new Date(Date.now() - n * 86400000).toISOString()
const LEADERS = [{ id: 's-own', name: 'Dana Whitfield' }, { id: 's-marcus', name: 'Marcus Taylor' }]
const LEAD_STATES = DEFAULT_RULES.states
const car = (...list) => list.map(([name, status, ago]) => ({ name, status, at: ago == null ? null : day(-ago) }))
const by = 'Marcus Taylor'
const mark = (keys, n) => Object.fromEntries(keys.map(k => [k, { at: back(n), by }]))
// P1300: somebody who has their own page, opened, with what they shared
const page = (name, ago, x = {}) => { const [first, last] = name.split(' '), email = `${first}.${last}`.toLowerCase(); return { path_link: { sent_at: back(ago), opened_at: back(ago), mailed: true, reminders: true, email: `${email}@example.com` }, agreed_at: back(ago), info: { first, last, email: `${email}.vtr@example.com`, phone: '(512) 555-3100', state: 'Texas', ...x } } }
const FULL = car(['Americo', 'Completed', 60], ['Corebridge', 'Completed', 58], ['Foresters', 'Completed', 55], ['Mutual of Omaha', 'Partial', 60])

// id, name, step, days in step, handler, the rest
const PEOPLE = [
  ['t1', 'Tasha Greene', 'studying', 17, 's-marcus', { course_pct: 35, course: courseOf([16, 14, 10, 4], { src: 'xcel', at: 0.2, mins: [95, 140, 210, 260], quiz: [88, 76, 74, 71] }), path_link: { sent_at: back(17), opened_at: back(4) }, dates: { course_start: day(-17) } }],
  ['t2', 'Malik Osborne', 'contracting', 21, 's-own', { ...page('Malik Osborne', 24, { npn: '20010002' }), path: 'licensed', st: 'TX', before: { had: true, agency: 'Bright Path Life', release: 'yes', at: back(22), carriers: [] }, done: mark(['before', 'info', 'new_email', 'eo', 'aml', 'profile', 'groups', 'eterna'], 20), npn: '20010002', program: 'Spark', states: LEAD_STATES.slice(0, 7), dates: { eterna_at: day(-21), npn_at: day(-24) }, carriers: car(['Mutual of Omaha', 'Partial', 18], ['TransAmerica', 'Sent to Carrier', 16], ['Corebridge', 'Completed', 12], ['Ethos', 'Not Started'], ['Foresters', 'Not Started'], ['North American', 'Rejected', 10]) }],
  ['t3', 'Renee Castillo', 'selling', 64, 's-marcus', { npn: '20010003', program: 'Spark', states: LEAD_STATES.slice(0, 14), carriers: FULL, dates: { live_at: day(-60) }, stats: { close: 11, calls: 72, m3: 71 }, sales: { week: { ap: 0, deals: 0 }, month: { ap: 1880, deals: 2 }, last: back(15) } }],
  ['t4', 'Owen Pratt', 'studying', 12, 's-own', { email: 'owen@example.com', course_pct: 60, course: courseOf([11, 10, 9, 8, 6, 4, 2], { at: 2 }), dates: { course_start: day(-12) } }],
  ['t5', 'Bianca Flores', 'studying', 15, 's-marcus', { course_pct: 90, course: courseOf([14, 13, 12, 10, 7, 6, 5, 4, 3, 2, 1], { src: 'xcel', at: 0.2, mins: [80, 90, 85, 100, 190, 95, 70, 88, 92, 75, 81], quiz: [92, 90, 85, 88, 78, 90, 95, 86, 88, 91, 90] }), dates: { course_start: day(-15) }, blocker: { note: 'no test dates near her until January', at: back(2), by } }],
  ['t6', 'Curtis Yates', 'exam', 6, null, { email: 'curtis.yates@example.com', course_pct: 100, course: courseOf([19, 18, 17, 16, 14, 13, 12, 11, 10, 9, 8, 7]), dates: { course_start: day(-20), exam_at: day(-1, '14:00') } }],
  ['t7', 'Imani Brooks', 'contracting', 9, 's-own', { npn: '20010007', program: 'Limitless', states: LEAD_STATES.slice(0, 11), dates: { eterna_at: day(-9), npn_at: day(-11) }, carriers: car(['Americo', 'Completed', 6], ['Ethos', 'Sent to Producer', 8], ['Foresters', 'Sent to Carrier', 4]) }],
  ['t8', 'Derek Lawson', 'selling', 40, 's-marcus', { npn: '20010008', program: 'Spark', states: LEAD_STATES.slice(0, 12), carriers: FULL, dates: { live_at: day(-38) }, stats: { close: 9, calls: 54, m3: 80 }, sales: { week: { ap: 1140, deals: 1 }, month: { ap: 4260, deals: 4 }, last: back(1) } }],
  ['t9', 'Jasmine Whitmore', 'studying', 4, 's-own', { licensed: { said: false, at: back(4), how: 'invite', email: 'jasmine.whitmore.vtr@example.com', sure: true }, course_pct: 20, course: courseOf([3, 2, 1, 0]), path_link: { sent_at: back(4), opened_at: back(0), mailed: true, reminders: true, email: 'jasmine.whitmore@example.com' }, agreed_at: back(4), done: mark(['info', 'new_email', 'course_start'], 4), info: { first: 'Jasmine', last: 'Whitmore', email: 'jasmine.whitmore.vtr@example.com', phone: '(512) 555-3808', state: 'Texas' }, dates: { course_start: day(-4) } }],
  ['t10', 'Peter Nolan', 'exam', 3, 's-marcus', { course_pct: 100, course: courseOf([8, 7, 7, 6, 5, 4, 4, 3, 3, 2, 2, 1]), dates: { course_start: day(-9), exam_at: day(8, '10:30') } }],
  ['t11', 'Sofia Ramirez', 'passed', 1, 's-own', { dates: { course_start: day(-16), exam_at: day(-1, '09:00'), exam_result: 'passed', fingerprints_at: day(3) }, done: mark(['exam_passed', 'fingerprints_booked'], 1) }],
  ['t12', 'Terrence Hall', 'npn', 5, null, { email: 'terrence.hall@example.com', dates: { npn_applied_at: day(-5), license_at: day(-5) }, done: mark(['fingerprints_done'], 3) }],
  ['t13', 'Grace Kim', 'academy', 6, 's-marcus', { npn: '20010013', program: 'Spark', states: LEAD_STATES.slice(0, 13), carriers: FULL.slice(0, 3), dates: { eterna_at: day(-18), npn_at: day(-20) }, done: mark(['state_proof', 'prework', 'expectations'], 3), training: [day(-3), day(-4), day(-5)] }],
  ['t14', 'Victor Andrade', 'signoff', 3, 's-own', { ...page('Victor Andrade', 40, { npn: '20010014' }), st: 'TX', npn: '20010014', program: 'Spark', states: LEAD_STATES.slice(0, 15), carriers: FULL, dates: { orientation_at: day(7) }, done: mark(['crm', 'state_proof'], 1), training: [day(-3), day(-4), day(-5), day(-6)] }],
  ['t15', 'Vanessa Park', 'selling', 90, 's-marcus', { npn: '20010015', program: 'Spark', states: LEAD_STATES, carriers: FULL, dates: { live_at: day(-88) }, stats: { close: 18, calls: 140, m3: 84 }, sales: { week: { ap: 5567, deals: 3 }, month: { ap: 14820, deals: 11 }, last: back(0.2) } }],
  ['t16', 'Caleb Turner', 'selling', 33, 's-own', { npn: '20010016', program: 'Spark', states: LEAD_STATES.slice(0, 10), carriers: FULL, dates: { live_at: day(-30) }, stats: { close: 21, calls: 22, m3: null }, sales: { week: { ap: 1190, deals: 1 }, month: { ap: 3380, deals: 3 }, last: back(2) } }],
  ['t17', 'Nadia Voss', 'call', 1, null, { email: 'nadia@example.com', dates: {} }],
  ['t18', 'Hector Ruiz', 'contracting', 2, null, { npn: '20010018', dates: {}, guess: true, confirmed_at: null, confirmed_by: null, log: [] }],
  // P1244: the same people as the sample team and its WhatsApp, so everyone is on the one list, once. Ana, a Team Leader
  // who sells, has no steps; Eli and Hana joined with nothing known yet; "Renee 🌸" posts from a number nobody named.
  ['a2', 'Ben Cole', 'selling', 80, 's-own', { agent_id: 's-ben', phone: '+15125550111', sender_keys: ['+15125550111'], npn: '20010102', program: 'Spark', states: LEAD_STATES, carriers: FULL, stats: { close: 17, calls: 96, m3: 82 }, sales: { week: { ap: 2940, deals: 2 }, month: { ap: 8800, deals: 4 }, last: back(0.3) } }],
  ['a3', 'Cara Lin', 'selling', 52, 's-own', { agent_id: 's-cara', npn: '20010103', program: 'Spark', states: LEAD_STATES.slice(0, 14), carriers: FULL, stats: { close: 19, calls: 61, m3: null }, sales: { week: { ap: 2100, deals: 1 }, month: { ap: 6300, deals: 3 }, last: back(2) } }],
  ['a4', 'Dev Shah', 'selling', 120, 's-marcus', { agent_id: 's-dev', npn: '20010104', program: 'Spark', states: LEAD_STATES, carriers: FULL, stats: { close: 24, calls: 188, m3: 88 }, sales: { week: { ap: 5400, deals: 3 }, month: { ap: 14100, deals: 7 }, last: back(0.4) } }],
  ['a5', 'Eli Park', 'studying', 5, null, { agent_id: 's-eli', guess: true, confirmed_at: null, confirmed_by: null, log: [] }],
  ['a6', 'Fay Moss', 'contracting', 6, 's-marcus', { agent_id: 's-fay', npn: '20010106', program: 'Limitless', states: LEAD_STATES.slice(0, 12), dates: { eterna_at: day(-6), npn_at: day(-9) }, carriers: car(['Americo', 'Completed', 4], ['Corebridge', 'Sent to Carrier', 3], ['Foresters', 'Sent to Producer', 5]) }],
  ['a7', 'Gus Hale', 'exam', 2, 's-own', { agent_id: 's-gus', course_pct: 100, course: courseOf([10, 9, 8, 7, 7, 6, 5, 5, 4, 3, 3, 2]), dates: { course_start: day(-11), exam_at: day(4, '13:00') } }],
  ['a8', 'Hana Ito', 'contracting', 2, null, { agent_id: 's-hana', licensed: { said: true, at: back(2), how: 'invite', email: 'hana.ito@example.com', sure: true }, guess: true, confirmed_at: null, confirmed_by: null, log: [] }],
  ['w1', 'Wade Colton', 'selling', 44, 's-marcus', { sender_keys: ['+15125550902'], phone: '+15125550902', npn: '20010111', program: 'Spark', states: LEAD_STATES.slice(0, 13), carriers: FULL, sales: { week: { ap: 2400, deals: 1 }, month: { ap: 4414, deals: 2 }, last: back(0.1) } }],
  ['w2', 'Sadie Lorne', 'selling', 30, null, { sender_keys: ['+15125550903'], phone: '+15125550903', npn: '20010112', carriers: FULL, sales: { week: { ap: 4883, deals: 2 }, month: { ap: 4883, deals: 2 }, last: back(0.2) } }],
  ['w3', 'Renee 🌸', 'selling', 18, null, { sender_keys: ['+15125550906'], phone: '+15125550906', confirmed_at: null, confirmed_by: null, log: [], sales: { week: { ap: 0, deals: 0 }, month: { ap: 1440, deals: 1 }, last: back(8) } }],
]
// P1301 (?eterna=on): what Eterna shows about somebody's start. {} = nothing yet, kept = the last update. Two more people with something open: Eterna
// wants something fixed from Nina, and Hugo never filled in the form. Grace is ready for orientation. ?upline=two or one asks who invited somebody.
const SHOWS = (st, ago, x) => ({ st, at: day(-ago), kept: back(0.1), read: back(0.1), ...x }), IN = (ago, x) => SHOWS('Onboarding Complete', ago, { signed: day(-ago - 4), outside: 0, ...x })
const STARTING = (npn, ago) => ({ path: 'licensed', st: 'TX', npn, before: { had: false, at: back(ago) }, states: ['TX'], dates: { eterna_at: day(-ago) }, done: mark(['before', 'info', 'new_email', 'eo', 'aml', 'profile', 'groups', 'eterna'], ago) })
const OPEN_NOW = [
  ['p1', 'Nina Salcedo', 'contracting', 8, 's-own', { ...page('Nina Salcedo', 9, { npn: '20010021' }), ...STARTING('20010021', 8) }],
  ['p2', 'Hugo Lindqvist', 'contracting', 14, 's-own', { ...page('Hugo Lindqvist', 15, { npn: '20010022' }), ...STARTING('20010022', 13) }],
]
const PACKET = { p1: SHOWS('Needs Agent Correction', 1, { asked: back(1), fix: 'Your voided check is blurry. Upload a clear photo of it, or the deposit form from your bank.' }), p2: SHOWS('Pending Agent Action', 12), t2: IN(19), t7: IN(8), t13: IN(16), t14: IN(30), a6: IN(6) }
const packetOf = (id, p, e) => ({ packet: PACKET[id] || (e ? SHOWS(e.status, 4) : {}), ...(e && PACKET[id] ? { eterna: { ...e, status: PACKET[id].st, at: PACKET[id].at } } : null), ...(id === 't13' ? { done: { ...p.done, ...mark(['carrier_proof', 'academy_exam', 'crm', 'upline'], 1) } } : null) })
const UPLINES = { two: { n: 2, who: ['Nina Salcedo', 'Hugo Lindqvist'], options: [{ id: 's-marcus', name: 'Marcus Taylor', end: '1188' }, { id: 's-marcus2', name: 'Marcus Taylor', end: '4402' }] }, one: { n: 1, who: ['Hugo Lindqvist'], options: [{ id: 's-marcus', name: 'Marcus Taylor' }] } }
const uplines = () => { const k = new URLSearchParams(globalThis.location?.search || '').get('upline'), a = UPLINES[k]; return a ? [{ upline: 'marcustaylor', name: k === 'two' ? 'Marcus Taylor' : 'Mark Taylor', ...a }] : [] }
// P1244: in a crowd the first half has portal accounts, so N on the page is N people.
const AGENT_IDS = ['s-own', 's-ana', 's-ben', 's-cara', 's-dev', 's-eli', 's-fay', 's-gus', 's-hana']
const crowdIds = (list, n) => list.map((p, i) => ({ ...p, sender_keys: [], agent_id: i < Math.ceil(n / 2) ? AGENT_IDS[i] || `crowd${i}` : null }))
// P1246: ?marcus=<day1|day5|behind|license|almost|ready|new> puts Marcus Dunn on the list, with his portal
// P1300: ?newagent=<start|sign|leader|train|call|sale> puts Dana Ortiz on it: licensed, an agent already, and no sale yet
const marcusRow = () => {
  const q = typeof window === 'undefined' ? null : new URLSearchParams(window.location.search), k = q?.get('marcus'), a = WAY46[q?.get('newagent')], m = RECRUITS46[k === 'new' ? 'day1' : k]
  if (a) return { training: [], step_dates: {}, handler: 's-own', handler_name: 'Casey Rivers', step_at: back(3), log: [], out: null, blocker: null, course: null, ...a, leader: undefined, id: 'm1', phone: '+15125550142', agent_id: 's-dana', agent_now: true, agent_pass: true, guess: false, licensed: { said: true, at: back(3), how: 'invite', email: 'dana.ortiz@example.com', sure: true }, portal: false, sample: 'signing', npn: a.info.npn || null, states: a.states || null }
  return m ? { carriers: [], training: [], step_dates: {}, handler: 's-own', handler_name: 'Casey Rivers', step_at: back(1), confirmed_at: back(0), confirmed_by: 'Casey Rivers', log: [], out: null, blocker: null, ...m, leader: undefined, id: 'm1', phone: '+15125550142', portal: true, sample: k === 'new' ? 'day1' : k, npn: m.info.npn || null, ...(m.info.npn && m.done.contracts ? { carriers: FULL } : null), states: m.done.states ? LEAD_STATES.slice(0, 10) : null, ...(k === 'new' ? { path_link: null } : null) } : null
}
let store = null
const subs = new Set()
export const subscribe = f => { subs.add(f); return () => subs.delete(f) }
export const snapshot = () => store
const wait = () => new Promise(r => setTimeout(r, 200))
const get = () => {
  if (!store) {
    const marcus = marcusRow(); if (marcus) LEADERS[0] = { ...LEADERS[0], name: 'Casey Rivers' }
    store = {
      ...(doorOn() ? { door: { stopped: false, uplines: uplines(), asks: [...(/[?&]eterna=lead/.test(globalThis.location?.search || '') ? [{ id: 'da0', name: 'Marcuss Webb', options: [{ id: 's-own', name: 'Marcus Webb' }] }] : []), { id: 'da1', name: 'Vanesa Parks', options: [{ id: 't15', name: 'Vanessa Park', typed: true }] }, { id: 'da2', name: 'Abel Ashby', which: true, pages: ['policies'], options: [{ id: 'et0', name: 'Abel Ashby', end: '1000' }, { id: 'et21', name: 'Abel Ashby', end: '1021' }] }] } } : null), ...(formsOn ? { forms: { on: true, practice: true, seen: back(0.1) } } : null), paths: true, me: LEADERS[0].id, leaders: LEADERS, rules: DEFAULT_RULES, imports: { contracting: { at: back(doorOn() ? 0 : 3), by: 'Brayden', door: doorOn() }, agent360: { at: back(doorOn() ? 0 : 3), by: 'Brayden', door: doorOn() } },
      people: [...PEOPLE, ...(doorOn() ? OPEN_NOW : [])].map(([id, name, step, n, handler, x], i) => ({
        id, name, step, step_at: back(n), step_dates: {}, handler, handler_name: LEADERS.find(l => l.id === handler)?.name || null,
        phone: `+1512555${pad(30 + i)}${pad(i)}`, npn: null, program: null, states: null, carriers: [], done: {}, training: [], out: null, blocker: null, course_pct: null,
        sales: null, stats: null, check_at: null, confirmed_at: back(Math.min(n, 3)), confirmed_by: by, log: [{ at: back(n), by, kind: 'step', text: `Moved here` }], ...x,
        imported_at: x.carriers ? back(3) : null, portal: !x.agent_id, ...(doorOn() ? { ...sampleDoorFor(id, step, x), ...packetOf(id, x, sampleDoorFor(id, step, x).eterna) } : null),
      })).map(sampleForms).concat(marcus || []),
    }
  }
  return store
}
const put = patch => { store = { ...get(), ...patch }; subs.forEach(f => f()) }
const meName = () => LEADERS[0].name

export const SAMPLE_TRACKER = {
  // P1237: ?eterna=on shows the Agents page with Eterna updating it
  door: SAMPLE_DOOR,
  ...(formsOn ? { forms: sampleFormsApi(id => get().people.find(p => p.id === id), (id, p) => putPerson(id, p)), formsAdmin: SAMPLE_FORMS_ADMIN } : null), // P1239: ?forms=1
  book: SAMPLE_BOOK,
  async doorAsk(id, person) { await wait(); const x = get().door, a = x?.asks.find(q => q.id === id); if (x) put({ door: { ...x, asks: x.asks.filter(q => q.id !== id) } }); return { ok: true, new: !person && !a?.which } },
  async uplineAnswer(upline, leader) { await wait(); const x = get().door, a = x?.uplines.find(q => q.upline === upline), l = a?.options.find(q => q.id === leader); if (x) put({ door: { ...x, uplines: x.uplines.filter(q => q !== a) }, people: get().people.map(p => (l && a?.who.includes(p.name) ? { ...p, handler: l.id, handler_name: l.name } : p)) }); return { ok: true } }, // P1301
  // P1289: the people Eterna has who came in by themselves
  ...(doorOn() ? { eterna: sampleEternaApi({ changed: () => put({}), join: p => put({ people: [...get().people, { id: p.id, name: p.name, npn: p.npn, email: p.email, program: p.program, states: p.st, step: p.step, step_at: back(0), step_dates: {}, dates: {}, done: {}, training: [], carriers: p.carriers, stats: p.stats, sales: p.sold ? { week: { ap: 0, deals: 0 }, month: { ap: 0, deals: 0 }, last: p.sold, from: 'eterna' } : null, handler: null, handler_name: null, confirmed_at: back(0), confirmed_by: meName(), out: null, log: [{ at: back(0), by: meName(), kind: 'note', text: 'Follows them now' }] }] }), out: id => put({ people: get().people.filter(p => p.id !== id) }) }) } : null),
  // P1234: the picture of an XCEL report after matching; the reader waits for a real sample file
  xcel: { changed: [{ name: 'Tasha Greene', how: 'Matched by email', from: 'Chapter 5', to: 'Chapter 6' }, { name: 'Owen Pratt', how: 'Matched by name', from: 'Chapter 8', to: 'Chapter 9' }], same: 2, lost: [{ name: 'J. Whitmore', email: 'jw.agent@example.com' }] },
  async load() {
    const d = doorOn() ? { ...get(), eterna: sampleEterna() } : get()
    if (crowdSize() == null) return d
    return { ...d, people: crowdIds(crowd(onlyNew() ? d.people.filter(p => stepIndex(p.step) < stepIndex('contracting')) : d.people, crowdSize(), 'id'), crowdSize()) }
  },
  async change(id, c) { await wait(); put({ people: get().people.map(p => (p.id === id ? { ...applyChange(p, c, meName()), guess: false } : p)) }) },
  // P1244: "Same person?" yes = one row (the one with the account, or the older one, keeps everything); no = never asked again.
  async same(id, other, yes) {
    await wait()
    if (doorOn() && sampleSame(id, other, yes)) return put({})
    const { people } = get(), a = people.find(p => p.id === id), b = people.find(p => p.id === other || p.agent_id === other)
    if (!a) throw new Error('That person is already joined')
    if (!yes) return put({ people: people.map(p => (p.id === id ? { ...p, not_same: [...(p.not_same || []), b?.id || other] } : p)) })
    const add = { sender_keys: [...new Set([...(b?.sender_keys || []), ...(a.sender_keys || [])])], aliases: [...new Set([...(b?.aliases || []), a.name])] }
    put({ people: b ? people.filter(p => p.id !== id).map(p => (p.id === b.id ? { ...p, ...add } : p)) : people.map(p => (p.id === id ? { ...p, ...add, agent_id: other } : p)) })
  },
  async add({ name, phone, step }) {
    await wait()
    const at = new Date().toISOString(), id = `t${Date.now()}`
    put({ people: [...get().people, { id, portal: true, name, phone, step, step_at: at, step_dates: { [step]: at }, dates: step === 'studying' ? { course_start: day(0) } : {}, done: {}, carriers: [], training: [], handler: get().me, handler_name: meName(), confirmed_at: at, confirmed_by: meName(), log: [{ at, by: meName(), kind: 'step', text: 'Added' }] }] })
    return { ok: true, id }
  },
  // P1225: the leader's own sign-up link; Nadia booked a call before she met her.
  async link() { return { leader: true, slug: 'dana', on: true, uses: 3, asks: [{ id: 'lc1', name: 'Nadia Voss', at: new Date(`${day(1)}T14:30:00`).toISOString() }], sources: { t9: 'Dana’s link' }, ...get().link } },
  async linkSet({ on = null, reset = false } = {}) {
    await wait()
    const l = await SAMPLE_TRACKER.link()
    put({ link: { ...l, ...(reset ? { slug: `dana-${Math.random().toString(16).slice(2, 8)}`, on: true, uses: 0 } : null), ...(on == null ? null : { on }) } })
    return SAMPLE_TRACKER.link()
  },
  async linkCall(id) { await wait(); const l = await SAMPLE_TRACKER.link(); put({ link: { ...l, asks: l.asks.filter(a => a.id !== id) } }); return SAMPLE_TRACKER.link() },
  // P1246: the recruit portal, in memory only
  portal: {
    async send(id, email, { replace = false } = {}) { await wait(); const at = new Date().toISOString(); put({ people: get().people.map(p => (p.id === id ? { ...p, path_link: { ...(replace ? null : p.path_link), sent_at: at, mailed: true, reminders: true, email } } : p)) }); return { sent: true, email } },
    async copy(id, email) { await wait(); if (email) await this.send(id, email); put({ people: get().people.map(p => (p.id === id && p.path_link ? { ...p, path_link: { ...p.path_link, copied: true } } : p)) }); return `https://saintimperialgroup.com/path#${'0'.repeat(64)}` },
    async nudge() { await wait(); return { sent: true } },
    async file() { throw new Error('Sample only') },
    async addFile(id, kind) { await wait(); put({ people: get().people.map(p => (p.id === id ? { ...p, files: [{ id: `${kind}${Date.now()}`, kind, by: meName(), at: new Date().toISOString() }, ...(p.files || [])] } : p)) }) },
    async ofApp() { return 't9' },
    async pace(id, pace) { await wait(); put({ people: get().people.map(p => (p.id === id ? { ...p, pace } : p)) }) },
    // ?pays=1 previews a leader who pays for the team's Dialer; ?pays=other, one who doesn't
    async agentLook() { await wait(); const w = new URLSearchParams(globalThis.location?.search).get('pays'); return { missing: [], dialer: w ? { cents: 10900, payer_name: 'Nate', mine: w === '1', paid_to: null } : null } },
    async agent(id, on) { await wait(); put({ people: get().people.map(p => (p.id === id ? { ...p, agent_now: on, agent_pass: false } : p)) }); return { ok: true, sent: true } },
    async agentMail() { await wait(); return { ok: true, sent: true } },
    // P1278: "I already have my license", both ways
    async licensed(id, yes) { await wait(); const at = new Date().toISOString(), step = yes ? 'contracting' : 'studying'; put({ people: get().people.map(p => (p.id === id ? { ...p, path: yes ? 'licensed' : null, step, step_at: at, step_dates: { ...p.step_dates, [step]: at }, licensed: { ...p.licensed, said: yes, at, how: 'leader' } } : p)) }) },
  },
  // P1234: nothing is emailed from the sample
  path: {
    async rules(r) { await wait(); put({ rules: withRules({ ...get().rules, path: { ...get().rules?.path, ...r } }) }) },
  },
  async rules(patch) { await wait(); put({ rules: withRules({ ...get().rules, ...patch }) }) },
  async need(v) { await wait(); put({ rules: withRules({ ...get().rules, need: { ...get().rules?.need, ...v } }) }) }, // P1300
  // items: previewImport's fresh + changed. A sheet fills blanks; an export replaces what it owns.
  async importSave(kind, items) {
    await wait()
    const at = new Date().toISOString()
    const first = { contracting: 'contracting', agent360: 'selling', sheet: 'studying' }[kind]
    let people = [...get().people]
    items.forEach((x, n) => {
      const { dates, as_of, ...patch } = x.patch
      if (patch.carriers) patch.carriers = mergeCarriers(people.find(p => p.id === x.id)?.carriers, patch.carriers, as_of || day(0))
      if (x.id) people = people.map(p => (p.id === x.id ? { ...p, ...patch, dates: { ...p.dates, ...dates }, imported_at: at } : p))
      else { const step = patch.step || first; people.push({ id: `n${Date.now()}${n}`, name: x.row.name, step_at: at, step_dates: { [step]: at }, done: {}, carriers: [], training: [], log: [{ at, by: meName(), kind: 'step', text: 'Added from a file' }], ...patch, step, dates: dates || {}, imported_at: at }) }
    })
    put({ people, imports: kind === 'sheet' ? get().imports : { ...get().imports, [kind]: { at, by: meName() } } })
  },
}
// P1224: Athena saves a whole person at once (her change, or Undo putting the old one back); null = never added.
export const putPerson = (id, p) => { const here = get().people.some(x => x.id === id); put({ people: p === null ? get().people.filter(x => x.id !== id) : here ? get().people.map(x => (x.id === id ? p : x)) : [...get().people, p] }) }
export const sampleTracker = () => get()
// Tests start clean.
export const resetSample = () => { store = null }
