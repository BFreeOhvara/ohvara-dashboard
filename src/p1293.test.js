import { test } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, globSync, readFileSync, statSync } from 'node:fs'
import { dirname, posix } from 'node:path'
import { KEEP, PEOPLE, asPerson, carry, changes, personAt, swap } from './template/shape/look.js'
import { BOOK_TABS, bookOf, bookTab, payDays, payOf, slipOf } from './template/shape/book.js'
import { CALL, LEAD_TABS, TABS, leadsPlace, lineOf, nameOf, outreachFrom, outreachPlace, pageOf, teamPlace } from './template/shape/where.js'
import { ASKS, CALLS, CONTEST, NEWS, ORDERS, TRAININGS, answerTo, carriersOf, trainingIn } from './template/shape/agency.js'
import { RINGS, ringsFor } from './template/shape/rings.js'
import { SERVICING } from './template/shape/switches.js'
import { todayOf } from './template/shape/today.js'
import { SAMPLE_CLIENTS } from './template/data/index.js'
import { sampleDeals } from './template/dealsSample1282.js'

// P1293 — the sample portal's new version (/template?look=new). Everything it's made of is in src/template/shape.
const slash = f => f.replaceAll('\\', '/')
const SHAPE = globSync('src/template/shape/*').map(slash)
// places.js and numbers.js are lists of what today's portal has and where numbers come from: they name today's words and places, that's what they're for.
const LISTS_OF = f => /\/(places|numbers)\.js$/.test(f)
const words = f => readFileSync(f, 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '')   // without the comments

// ── Nobody's real portal ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
const isFile = f => existsSync(f) && statSync(f).isFile()
const find = (from, to) => { const at = posix.normalize(`${dirname(from)}/${to.split('?')[0]}`); return ['', '.js', '.jsx', '/index.js', '/index.jsx', '.mjs'].map(e => at + e).find(isFile) || null }
function reach(root, stop = () => false) {
  const seen = new Set(), todo = [root]
  while (todo.length) {
    const f = todo.pop()
    if (seen.has(f)) continue
    seen.add(f)
    if (stop(f) || !/\.(jsx?|mjs)$/.test(f)) continue
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:\bfrom|\bimport)\s*\(?\s*['"](\.[^'"]+)['"]/g)) { const x = find(f, m[1]); if (x) todo.push(x) }
  }
  return seen
}
test('the real portal never loads the new version: only the sample does', () => {
  const real = reach('src/main.jsx', f => f.endsWith('/TemplateApp.jsx'))
  assert.ok(real.has('src/template/AgentShell.jsx'), 'the walk reaches the real portal')
  assert.ok(real.has('src/template/TemplateApp.jsx'), 'and the door to the sample')
  assert.ok(real.size > 300, `walked only ${real.size} files`)
  assert.deepEqual([...real].filter(f => f.startsWith('src/template/shape/')), [])
  assert.ok(![...reach('src/template/AgentShell.jsx')].some(f => f.includes('/shape/') || f.endsWith('/TemplateApp.jsx')))
  assert.ok([...reach('src/template/TemplateApp.jsx')].some(f => f.endsWith('/shape/ShapeApp.jsx')), 'the sample does load it')
})
test('the new version stays in its own folder and saves nothing', () => {
  assert.ok(SHAPE.length > 50)
  for (const f of SHAPE.filter(x => /\.jsx?$/.test(x))) assert.doesNotMatch(words(f), /localStorage|sessionStorage|indexedDB|XMLHttpRequest|sendBeacon/, f)
})
test('what isn’t in the new shape: the question about their agency, sending anybody there, and the old name for a deal', () => {
  for (const f of SHAPE.filter(x => /\.jsx?$/.test(x) && !LISTS_OF(x))) {
    assert.doesNotMatch(words(f), /HandbookAsk|Something changed at your agency/, f)
    // a leader's list says who came in from there, like today's (P1289). Nobody else reads the name, and nothing sends them there.
    if (!/\/(Agents\.jsx|rings\.js|useNames\.js)$/.test(f)) assert.doesNotMatch(words(f).replace(/import .*|<EternaCalls|by: 'eterna'|eterna: FROM/g, ''), /\bEterna\b/, `${f}: their agency’s portal isn’t a place to look something up`)
    if (!/(Reused\.jsx|helpPlaces\.js)$/.test(f)) assert.doesNotMatch(words(f), /Submit a policy/, f)
  }
})
test('Servicing is off until somebody turns it on', () => assert.equal(SERVICING, false))

// ── Old and New ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('look=new and who it is stay on every link', () => {
  const on = '?look=new&teammember=house'
  assert.equal(carry('', on), '?look=new&teammember=house')
  assert.equal(carry('?tab=hot', on), '?look=new&teammember=house&tab=hot')
  assert.equal(carry('?tab=hot', `${on}&servicing=on&x=1`), '?look=new&teammember=house&servicing=on&tab=hot')
  assert.equal(carry('?agency=house', on), '?look=new&agency=house', 'a link that names a person keeps that person')
  assert.equal(carry('?tab=hot', ''), '?tab=hot', 'nothing is added on the plain sample')
  assert.deepEqual(KEEP, ['look', 'teammember', 'agency', 'eterna', 'servicing', 'products', 'bar'])
  assert.equal(changes('?look=new&teammember=house', on), false)
  assert.equal(changes('?look=new&agency=house', on), true)
})
test('Old / New goes to the same page', () => {
  const q = u => new URL(u, 'http://x')
  for (const [from, s] of [['/', ''], ['/leads', '?tab=hot'], ['/clients/sample-client-7', ''], ['/calendar', '?day=2026-11-05'], ['/pay', ''], ['/team', '?tab=recruiting'], ['/billing', ''], ['/messages', '?t=thread-1']]) {
    const there = q(swap(from, `${s || '?'}${s ? '&' : ''}look=new&agency=house`, 'old')), back = q(swap(there.pathname.replace('/template', '') || '/', there.search, 'new'))
    assert.equal(back.pathname, `/template${from === '/' ? '' : from}`)
    assert.equal(back.searchParams.get('look'), 'new'); assert.equal(back.searchParams.get('agency'), 'house')
    for (const [k, v] of new URLSearchParams(s)) assert.equal(back.searchParams.get(k), v)
  }
  assert.equal(q(swap('/carriers', '?look=new', 'old')).pathname, '/template', 'only the new one has it')
  assert.equal(q(swap('/clients/sd-2', '?look=new', 'old')).pathname, '/template')
  assert.equal(q(swap('/clients', '?look=new&show=needs', 'old')).searchParams.get('stage'), 'needs_attention')
  assert.equal(q(swap('/more', '?look=old', 'new')).pathname, '/template')
  assert.match(asPerson('leader', '/leads', '?tab=hot&look=new&teammember=house', 'new'), /^\/template\/leads\?look=new&agency=house&tab=hot$/)
  assert.match(asPerson('recruit', '/leads', '?look=new', 'new'), /^\/template\/recruit\/day5\/today\?look=new/)
  assert.deepEqual(PEOPLE.map(p => p.label), ['Agent', 'New agent', 'Team Leader', 'Recruit'])
  assert.deepEqual([personAt('/', '?look=new&teammember=house'), personAt('/', '?look=new&agency=house'), personAt('/recruit/day5/today', '')], ['agent', 'leader', 'recruit'])
})

// ── The map ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
test('today’s addresses open the page that has the same thing now', () => {
  assert.deepEqual(TABS.map(t => t.label), ['Overview', 'Leads', 'Clients', 'Calendar', 'Pay', 'Outreach', 'Team', 'Activity', 'Settings'])
  assert.deepEqual(['/team', '/activity', '/billing', '/calls', '/clients/sample-client-7', '/leads/abc', '/', '/settings'].map(lineOf), ['team', 'activity', null, 'outreach', 'clients', 'leads', 'overview', 'settings'])
  assert.deepEqual(['/', '/clients/sample-client-7', '/messages', '/calls', '/pay', '/settings'].map(nameOf), ['Overview', 'Clients', 'Messages', 'Calls', 'Pay', 'Settings'])
  assert.deepEqual([pageOf('/leads/abc'), pageOf('/clients'), pageOf('/clients/abc'), pageOf('/billing/')], ['leads', 'clients', 'client', 'billing'])
  assert.equal(outreachPlace(new URL(CALL, 'http://x').search).call, true)
  assert.match(outreachFrom('?tab=outreach&show=calls'), /^\/outreach\?.*show=calls/); assert.match(outreachFrom('?tab=outreach&show=texts'), /^\/outreach/); assert.match(outreachFrom('?list=rl-1'), /^\/outreach\?.*list=rl-1/); assert.equal(outreachFrom('?tab=hot'), null)
  assert.equal(leadsPlace('?tab=hot').tab, 'hot')
  assert.deepEqual(['?tab=booked', '?tab=list', ''].map(s => [leadsPlace(s).tab, leadsPlace(s).stand]), [['list', 'booked'], ['list', 'all'], ['all', 'all']])
  assert.equal(leadsPlace('?type=final_expense').type, 'final_expense')
  assert.deepEqual(['?stage=needs_attention', '?stage=working', '?stage=protected', '?closed=1&stage=closed', '?old=1', '?show=waiting', ''].map(bookTab), ['needs', 'waiting', 'force', 'closed', 'needs', 'waiting', 'all'])
  assert.deepEqual(['?tab=agents', '?tab=recruiting', '?tab=leaderboard', '?tab=board', ''].map(s => teamPlace(s).tab), ['agents', 'recruit', 'board', 'board', 'agents'])
  assert.equal(LEAD_TABS.length, 3)
})

// ── The same person says the same thing everywhere ────────────────────────────────────────────────────────────────────────────────────
const store = sampleDeals(); await store.load()
const NOW = '2026-11-02', book = bookOf({ clients: SAMPLE_CLIENTS, deals: store.get().deals }, NOW)
test('every policy has all five answers and is in one tab', () => {
  assert.ok(book.length > 20)
  assert.equal(new Set(book.map(r => r.id)).size, book.length)
  const tabs = BOOK_TABS.map(t => t.key).filter(k => k !== 'all')
  for (const r of book) {
    assert.ok(tabs.includes(r.tab), r.name)
    assert.ok(r.force.line && r.next.line && r.pays.line && r.old.line, r.name)
    assert.ok(r.tab === 'closed' || r.need?.line, `${r.name}: what the carrier needs`)
    if (r.tab === 'needs') assert.ok(r.why, `${r.name}: says why it needs them`)
  }
  assert.equal(tabs.reduce((n, k) => n + book.filter(r => r.tab === k).length, 0), book.length)
  assert.deepEqual(book.map(r => r.tab), [...book.map(r => r.tab)].sort((a, b) => tabs.indexOf(a) - tabs.indexOf(b)), 'who needs them comes first')
})
test('money comes in 4 working days after a payment, and never on a weekend or a bank holiday', () => {
  assert.deepEqual([slipOf('2026-11-05'), payOf('2026-11-05')], ['2026-11-10', '2026-11-12'], 'Nov 11 is a bank holiday')
  assert.equal(payOf('2026-11-07'), payOf('2026-11-09'), 'a Saturday counts from Monday')
  const days = payDays(book, NOW)
  assert.ok(days.length >= 3)
  assert.deepEqual(days.map(d => d.on), days.map(d => d.on).sort())
  for (const d of days) assert.equal(d.n, Math.round(d.rows.reduce((t, r) => t + r.pays.amt, 0) * 100) / 100)
})
test('the bell names people who are in the sample, and opens exactly them', () => {
  const ids = new Set(book.map(r => r.id))
  for (const r of RINGS.filter(x => x.to?.startsWith('/clients/'))) {
    const row = book.find(b => `/clients/${b.id}` === r.to)
    assert.ok(row && ids.has(row.id), r.title); assert.ok(r.title.includes(row.name), `${r.title} opens ${row.name}`)
  }
  assert.ok(RINGS.every(r => r.to || r.news), 'every line opens something')
  const mine = ringsFor({ agency: true, team: true }), alone = ringsFor({})
  assert.deepEqual(mine.map(r => r.at), mine.map(r => r.at).sort().reverse())
  assert.ok(mine.some(r => r.news) && !alone.some(r => r.news || r.to === '/carriers'), 'only their own team gets the agency’s news')
  assert.equal(ringsFor({ agency: true }, new Set(['r-need'])).find(r => r.id === 'r-need').unread, false)
})
test('people from Eterna: one line in a leader’s bell that opens only them, and nobody else’s', () => {
  const l = ringsFor({ agency: true, team: true, came: 47 }).find(r => r.id === 'r-came')
  assert.deepEqual([l.title, l.to, l.unread], ['47 people came in from Eterna', '/team?show=eterna', true])
  assert.ok(!ringsFor({ agency: true, team: true }).some(r => r.id === 'r-came'))
  const css = readFileSync('src/template/shape/team.css', 'utf8').match(/\.nw-old-agents :is\(([^)]+)\) \{ display: none; \}/)[1]
  for (const c of ['.t30t-card', '.e89-card', '.e89-came', '.e37-ask', '.h29-ask']) assert.ok(css.includes(c), `${c}: today’s own copy is hidden, it has a new home`)
})
test('today’s list: who to call, then how it went, then later, and nobody twice', () => {
  const lead = (id, x) => ({ id, first_name: id, last_name: 'X', phone: '1', city: 'Mesa', state: 'AZ', stage: 'booked', dbStage: 'booked', events: [], ...x })
  const t = todayOf({ leads: [lead('late', { apptAt: '2026-11-02T16:30' }), lead('now', { apptAt: '2026-11-02T14:10' }), lead('ring', { stage: 'ringing' })], hot: [{ kind: 'reply', key: 'h', id: 'h', name: 'Hot', phone: '2', at: '2026-11-02T13:00', line: 'Yes' }] }, '2026-11-02T14:14')
  assert.equal(t.call[0].id, 'ring', 'a ringing call is first')
  const all = [...t.call, ...t.result, ...t.later].map(r => r.key)
  assert.equal(new Set(all).size, all.length); assert.equal(all.length, 4)
  assert.equal(t.waiting, t.call.length + t.result.length)
})

// ── What they used to look up at their agency ─────────────────────────────────────────────────────────────────────────────────────────
test('carriers, calls, trainings, news and orders add up', () => {
  const c = carriersOf()
  assert.equal(c.you.length + c.wait.length + c.ready.length, c.all.length)
  assert.equal(c.line, `${c.ready.length} ready, 1 needs you`)
  assert.ok(c.ready.every(x => x.number && x.states && x.pays.length), 'a carrier they can sell has their number, their states and what it pays')
  assert.equal(carriersOf([c.you[0].name]).you.length, 0, 'signed is off their list')
  assert.equal(CALLS.taken + CALLS.left, CALLS.cap)
  assert.equal(CALLS.taken, CALLS.today.length)
  assert.equal(CALLS.past.days.at(-1).calls, CALLS.taken)
  for (const t of TRAININGS) { assert.equal(trainingIn(`9:00 AM, ${t.who}, Training`)?.id, t.id); assert.ok(![0, 6].includes(new Date(t.iso).getUTCDay())) }
  assert.equal(trainingIn('9:00 AM, Owen Price, Appointment'), null)
  assert.ok(ORDERS.every(o => o.total === o.n * o.each && o.got <= o.n))
  assert.ok(NEWS.length && CONTEST.place <= CONTEST.of)
})
test('Athena answers her own questions, from the same facts as the pages', () => {
  const days = payDays(book, NOW)
  for (const q of ASKS) assert.ok(answerTo(q, { days, rows: book, today: NOW }), q)
  assert.match(answerTo('When do I get paid next?', { days, rows: book, today: NOW })[0], new RegExp(`\\$${days[0].n.toFixed(2)}`))
  assert.match(answerTo('What’s holding up Robert Chen?', { days, rows: book, today: NOW })[0], /phone interview/)
  assert.equal(answerTo('what’s the weather', { days, rows: book, today: NOW }), null)
})
