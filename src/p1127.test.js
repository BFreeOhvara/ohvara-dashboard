// P1127 — VA side final changes. (1) A VA sees only what the real flow collects (template/ful/known.js), and the
// sample clients (VA, and the agent and admin ones they mirror) carry nothing the flow never asks for. (3) An error
// boundary retries a page once, quietly, before it ever shows "This page ran into a problem" (lib/crashGuard.js).
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { clientFacts, placeOf, premiumOf, draftOf } from './template/ful/known.js'
import { onBoundaryCatch, crashRef, RETRY_MS, CALM_MS } from './lib/crashGuard.js'

const src = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('a VA sees only known facts: no product, face amount or effective date, nothing empty', () => {
  const c = { carrier_name: 'Americo', product_name: 'Mortgage Protection 25', face_amount: 250000, effective: 'Jun 1', policy_number: '', monthly_premium: 55.5, draft_day: 4, client_phone: '(813) 555-0165', email: '', city: 'Brandon', state: 'FL', agent: 'Priya Shah' }
  const rows = clientFacts(c)
  assert.deepEqual(rows.map(r => r[0]), ['Carrier', 'Premium', 'Draft day', 'Phone', 'Lives in', 'Agent'])
  assert.equal(premiumOf(c), '$55.50 / month')
  assert.equal(draftOf(c), 'The 4th')
  assert.equal(placeOf({ state: 'TX' }), 'TX') // a Kinward lead has a state, no city
  assert.deepEqual(clientFacts({ ...c, policy_number: 'MO-4471188' }).find(r => r[0] === 'Policy number'), ['Policy number', 'MO-4471188'])
  assert.equal(clientFacts({ carrier_name: 'Foresters', monthly_premium: 0 }).some(r => r[0] === 'Premium'), false)
  assert.equal(clientFacts(c, { skip: ['Premium'] }).some(r => r[0] === 'Premium'), false)
})

test('VA, agent and admin sample clients hold nothing the real flow never collects', () => {
  const va = src('./template/ful/data.js')
  assert.doesNotMatch(va, /product_name|face_amount|effective: '/)
  assert.doesNotMatch(va, /AM-1234567|FF-5520881|maria@example\.com/) // Add a client asks for no policy number or email
  const agent = src('./template/data/index.js')
  assert.doesNotMatch(agent, /SAMPLE-\d|annual_premium|face_amount: \d|effective: '|is_sample_price/)
  assert.doesNotMatch(agent, /Mortgage Protection 25|Strong Foundation|Term Life Express/)
  const adm = src('./adminshell/data.js')
  const clients = adm.slice(adm.indexOf('const mkClient = (id, name, agent, va, o)'))
  assert.doesNotMatch(clients.slice(0, clients.indexOf('\n]')), / product: '/)
})

test('the VA screens show facts only when entered, with no sample tag', () => {
  const clients = src('./template/ful/screens/Clients.jsx')
  assert.doesNotMatch(clients, /month · sample|'Product'|'Not given'/)
  assert.match(clients, /clientFacts\(c/)
  assert.doesNotMatch(src('./template/ful/CallPanel.jsx'), /'Product'|Face amount|'Effective'/)
  assert.doesNotMatch(src('./template/m/va/VSubs.jsx'), /<small>Product<\/small>/)
  assert.doesNotMatch(src('./adminshell/m/AYou.jsx'), /<small>Product<\/small>/)
})

function boundary() {
  const b = { state: { error: null, checking: false, retrying: false }, setState(s) { this.state = { ...this.state, ...s } } }
  return b
}

test('a first error retries quietly; one that comes straight back shows the card and is logged', async () => {
  const b = boundary()
  const timers = []
  const logs = []
  const wait = (fn, ms) => { timers.push({ fn, ms }); return timers.length }
  const err = new Error('Cannot read properties of undefined')
  b.state = { error: err, checking: true }
  assert.equal(onBoundaryCatch(b, err, null, 'page', { now: 1000, wait, log: (...a) => logs.push(a), recover: async () => false }), 'retry')
  assert.equal(b.state.retrying, true)
  assert.equal(timers[0].ms, RETRY_MS)
  timers[0].fn()
  assert.equal(b.state.error, null) // the page renders again
  assert.equal(logs.length, 0)
  const again = new Error('Cannot read properties of undefined')
  b.state = { ...b.state, error: again, checking: true }
  assert.equal(onBoundaryCatch(b, again, { componentStack: '\n at Lesson' }, 'page', { now: 1000 + RETRY_MS + 50, wait, log: (...a) => logs.push(a), recover: async () => false }), 'lasting')
  assert.equal(b.state.retrying, false)
  assert.equal(logs.length, 1)
  await new Promise(r => setTimeout(r, 0))
  assert.equal(b.state.checking, false) // the card shows
  // much later, a new error gets its own quiet retry
  assert.equal(onBoundaryCatch(b, again, null, 'page', { now: 1000 + CALM_MS + 5000, wait, log: () => {}, recover: async () => false }), 'retry')
})

test('the crash card says what to do and gives a short reference', () => {
  assert.equal(crashRef(new Error('x'.repeat(300))).length, 140)
  assert.equal(crashRef(undefined), 'Unknown error')
  const eb = src('./components/shared/ErrorBoundary.jsx')
  assert.match(eb, /Nothing you saved is lost/)
  assert.match(eb, /onBoundaryCatch\(this/)
  assert.match(src('./adminshell/AdminBoundary.js'), /onBoundaryCatch\(this/)
})
