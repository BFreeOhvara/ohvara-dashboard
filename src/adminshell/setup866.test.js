import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { admSnapshot, pipelineOf } from './data.js'
import { ADM, ADM_TABS, ADM_LABELS, admPageOf, admTitleOf } from './paths.js'
import { SETUP_STAGES, SETUP_STEPS, OWNERS, setupOf, stepsFor, isPaid } from './setup.js'

// P866: Setup is a top tab (everything to get a new client live); Money reads Revenue. P1099: Connect is gone.
const src = p => readFileSync(new URL(p, import.meta.url), 'utf8').replace(/\r\n/g, '\n')

test('the top tabs (P913): Overview · Agents · Fulfillment · Leads · Clients · Setup · Revenue', () => {
  assert.deepEqual(ADM_TABS.map(t => t[1]), ['Overview', 'Agents', 'Fulfillment', 'Leads', 'Clients', 'Setup', 'Revenue'])
  assert.equal(ADM.setup, '/admin/setup')
  assert.equal(admPageOf('/admin/setup'), 'setup')
  assert.equal(admPageOf('/admin/setup/ob-carl'), 'setup') // a client's checklist drawer has its own address
  assert.equal(admPageOf('/preview/admin/setup/inv-1'), 'setup')
  assert.equal(admTitleOf('setup')[1], 'Setup')
  assert.equal(ADM_LABELS.billing, 'Revenue')
  assert.match(src('./routes.jsx'), /setup: Setup/)
})

test('Revenue is the word everywhere an admin reads it (tab, title, menu, links)', () => {
  const frame = src('./AdminFrame.jsx')
  assert.match(frame, /\['billing', 'Revenue', Landmark\]/)
  assert.doesNotMatch(frame, /'Money'/)
  assert.match(src('./screens/Overview.jsx'), /label="Open Revenue"/)
  const b = src('./screens/Billing.jsx')
  assert.match(b, /aria-label="Revenue for the period"/)
  assert.match(b, /label="Revenue details"/)
  for (const f of ['./paths.js', './screens/Billing.jsx', './screens/Overview.jsx', './AdminFrame.jsx']) {
    // no rendered "Money" left: only code names (useAdmMoney, MoneyTop, moneyFor) and comments
    const code = src(f).replace(/\/\/.*$/gm, '').replace(/\b(useAdmMoney|MoneyTop|moneyFor|money)\b/g, '')
    assert.doesNotMatch(code, /\bMoney\b/, f)
  }
})

test('the Setup page (P906, P1099): tickets for paying agents only, no adding by hand, an admin marks the campaign made', () => {
  const s = src('./screens/Setup.jsx')
  assert.doesNotMatch(s, /Nothing connected yet|Go to Connect|ap\('connect'\)|GoHighLevel|EngineSlot|engineState|useGhlRow|System readiness/)
  assert.doesNotMatch(s, /Add a new client|AddSomeone|Send invite again|Mark launched/)
  for (const a of ['Mark campaign made', 'Mark done', 'Open Meta Ads Manager']) assert.ok(s.includes(a), a)
  assert.match(s, /target="_blank" rel="noopener noreferrer"/)
  // P913: the test lead moved into the launch checks; Campaign on is the locked Turn campaign on button.
  assert.deepEqual(SETUP_STAGES.map(x => x.label), ['New ticket', 'Launch checks', 'Done this week'])
  assert.deepEqual(SETUP_STEPS.map(x => x.key), ['signup', 'campaign', 'checks', 'on', 'live']) // P941: the sign-up, not a states tick
  assert.ok(SETUP_STEPS.filter(x => x.key !== 'signup').every(x => x.who === 'ohvara'), 'every step after sign-up is Ohvara\'s')
  assert.deepEqual(Object.keys(OWNERS), ['agent', 'ohvara'])
  assert.match(s, /Turn campaign on/)
  assert.doesNotMatch(s, /\['states', 'on', 'test'\]\.includes/) // Campaign on is never a switch
})

test('the sample tickets: only paid agents, someone at every step, every % matches its ticks', () => {
  const snap = admSnapshot()
  const list = pipelineOf(snap)
  assert.ok(list.length > 0)
  assert.ok(list.every(isPaid), 'an unpaid agent is on the board')
  const unpaid = snap.onboard.filter(c => !isPaid(c))
  assert.ok(unpaid.length > 0, 'the sample keeps an unpaid sign-up to prove it stays off the board')
  for (const c of unpaid) assert.ok(!list.some(x => x.id === c.id), c.name)
  for (const st of SETUP_STAGES) assert.ok(list.some(c => c.stage === st.key), `nobody in ${st.label}`)
  for (const c of list) {
    const ticked = c.steps.filter(x => x.done).length
    assert.equal(c.count, ticked, c.name)
    assert.equal(c.pct, Math.round((ticked / c.steps.length) * 100), c.name)
    if (c.stage === 'live') { assert.equal(c.pct, 100, c.name); assert.equal(c.owner, null) } else { assert.ok(c.blocker, c.name); assert.equal(c.owner, 'ohvara', c.name) }
  }
})

test('stage, blocker and the campaign step follow the checklist (P1099: an admin makes the campaign)', () => {
  assert.equal(setupOf({ done: ['paid'] }).stage, 'new')
  assert.equal(setupOf({ done: ['paid'] }).owner, 'ohvara')
  assert.equal(setupOf({ done: ['paid'] }).req, 'none')
  assert.equal(setupOf({ done: ['paid'] }).blocker, 'Create their campaign')
  assert.equal(setupOf({ done: ['paid'] }).warn, false)
  // P913: made → launch checks; on/live count only while every check passes (see launch913.test.js)
  assert.equal(setupOf({ done: ['paid', 'campaign'] }).req, 'created')
  assert.equal(setupOf({ done: ['paid', 'campaign'] }).stage, 'checks')
  assert.equal(setupOf({ done: ['paid', 'campaign', 'on'] }).stage, 'checks')
  assert.equal(setupOf({ done: ['paid', 'campaign', 'on'] }).canLive, false)
  assert.equal(stepsFor({ lead: 'appointment' }).length, stepsFor({ lead: 'live' }).length)
})

test('P1099: the Connect rail link and its sync dot are gone', () => {
  const frame = src('./AdminFrame.jsx')
  assert.doesNotMatch(frame, /syncFailed|ghlRow|adm-warndot|useGhlRow/)
})
