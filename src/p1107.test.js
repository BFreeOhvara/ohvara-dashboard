import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { resultsFor, canMove, agentMove, lockedWhy, resultsLocked, awaitingResult, apptStarted, AGENT_RESULTS } from './template/agentView.js'
import { dragResults, canDrag } from './template/leadDrag.js'
import { seedEvents, SAMPLE_NOW } from './template/leadLifecycle.js'
import { createItems } from './lib/products.js'

// P1107 — the agent side only shows what makes sense right now (Brayden, Nov 29). The sample clock is Mon Nov 2, 2:14 PM.
const mk = (id, stage, o = {}) => {
  const l = { id, first_name: 'Dana', last_name: 'Example', phone: '(919) 555-0164', city: 'Raleigh', state: 'NC', kind: 'appointment', status: 'assigned', outcome: null, stage, came: '2026-10-30T10:00', apptAt: null, reply: null, tries: 1, ...o }
  return { ...l, events: seedEvents(l) }
}
const ALL = ['sold', 'no_show', 'follow_up', 'not_interested', 'booked']
const LEADS = {
  upcoming: mk('a', 'booked', { apptAt: '2026-11-02T15:30' }),
  tomorrow: mk('t', 'booked', { apptAt: '2026-11-03T10:00' }),
  starting: mk('s0', 'booked', { apptAt: SAMPLE_NOW }),
  past: mk('p', 'booked', { apptAt: '2026-11-02T13:00' }),
  follow: mk('f', 'follow_up', { follow: 'Mon, Nov 9' }),
  sold: mk('s', 'sold', { submitted: true }),
  not_interested: mk('n', 'not_interested', { reason: 'Already covered' }),
  no_show: mk('x', 'no_show', { apptAt: '2026-11-02T11:00' }),
  live: mk('l', 'showed', { kind: 'live_call' }),
}

test('booked, time not reached: no result at all; results open at the start time', () => {
  for (const k of ['upcoming', 'tomorrow']) {
    assert.deepEqual(resultsFor(LEADS[k], SAMPLE_NOW), [], k)
    assert.equal(resultsLocked(LEADS[k], SAMPLE_NOW), true, k)
    for (const r of ALL) {
      assert.equal(canMove(LEADS[k], r, SAMPLE_NOW), false, `${k} -> ${r}`)
      assert.throws(() => agentMove(LEADS[k], r, {}, SAMPLE_NOW), /can’t be moved/, `${k} -> ${r}`)
    }
  }
  assert.equal(lockedWhy(LEADS.upcoming, SAMPLE_NOW), 'Results open at 3:30 PM')
  assert.equal(lockedWhy(LEADS.tomorrow, SAMPLE_NOW), 'Results open at 10:00 AM, Tue, Nov 3')
  // At the start minute and after: Sold, No show, Follow up, Not interested.
  for (const k of ['starting', 'past']) {
    assert.equal(apptStarted(LEADS[k], SAMPLE_NOW), true, k)
    assert.deepEqual(resultsFor(LEADS[k], SAMPLE_NOW), ['sold', 'no_show', 'follow_up', 'not_interested'], k)
    assert.equal(lockedWhy(LEADS[k], SAMPLE_NOW), null, k)
  }
  // The same lead, one minute before its start, is still locked.
  assert.deepEqual(resultsFor(LEADS.starting, '2026-11-02T14:13'), [])
})

test('Sold and Not interested are final, a no-show is Ohvara’s, Follow up only to Sold or Not interested', () => {
  for (const k of ['sold', 'not_interested']) {
    assert.deepEqual(resultsFor(LEADS[k], SAMPLE_NOW), [], k)
    assert.equal(lockedWhy(LEADS[k], SAMPLE_NOW), 'This result is final', k)
  }
  assert.deepEqual(resultsFor(LEADS.no_show, SAMPLE_NOW), [])
  assert.match(lockedWhy(LEADS.no_show, SAMPLE_NOW), /Ohvara is rebooking/)
  assert.deepEqual(resultsFor(LEADS.follow, SAMPLE_NOW), ['sold', 'not_interested'])
  assert.equal(canMove(LEADS.follow, 'follow_up', SAMPLE_NOW), false)
  assert.equal(canMove(LEADS.follow, 'booked', SAMPLE_NOW), false)
  assert.deepEqual(resultsFor(LEADS.live, SAMPLE_NOW), ['sold', 'follow_up', 'not_interested'])
  assert.deepEqual(AGENT_RESULTS.no_show, [])
  assert.deepEqual(AGENT_RESULTS.not_interested, [])
})

test('drag and drop follows the same rules: only a lead waiting for its result can be picked up', () => {
  assert.equal(canDrag(LEADS.upcoming, SAMPLE_NOW), false)
  assert.equal(canDrag(LEADS.starting, SAMPLE_NOW), true)
  assert.deepEqual(dragResults(LEADS.past, SAMPLE_NOW), ['sold', 'no_show', 'follow_up', 'not_interested'])
  for (const k of ['sold', 'not_interested', 'no_show', 'follow']) assert.equal(canDrag(LEADS[k], SAMPLE_NOW), false, k)
  assert.equal(awaitingResult(LEADS.live, SAMPLE_NOW), true)
  assert.equal(awaitingResult(LEADS.upcoming, SAMPLE_NOW), false)
})

test('the + adds people (P1126): Add a lead, Import leads, Add a client with Servicing; never Book a call', () => {
  assert.deepEqual(createItems({ serve: true }), ['lead', 'import', 'client'])
  assert.deepEqual(createItems({ serve: false }), ['lead', 'import'])
  assert.equal(createItems({ serve: true }).includes('book'), false)
})

// Source scans: the removed buttons stay gone on the agent side (desktop and phone), and results live in one place.
const AGENT_DIRS = ['src/template']
const SKIP = /[\\/](ful|va|client|docs886)[\\/]|\.test\.|[\\/]data[\\/]/
const files = []
const walk = d => readdirSync(d).forEach(f => { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.(jsx?|css)$/.test(f) && !SKIP.test(p)) files.push(p) })
AGENT_DIRS.forEach(walk)
const src = Object.fromEntries(files.map(f => [f, readFileSync(f, 'utf8')]))

test('no Ask our team to call, no Send booking link, no talk-to-Ohvara option on the agent side', () => {
  for (const [f, s] of Object.entries(src)) {
    assert.doesNotMatch(s, /Ask our team to call|askTeamToCall/, f)
    assert.doesNotMatch(s, /Send booking link|sendBookingLink/, f)
    assert.doesNotMatch(s, /Talk to someone|Talk to the team|TalkDrawer|Email support|mailto:\$\{SUPPORT_EMAIL\}/, f)
  }
})

test('the lead drawer has no stage chevrons: results only in the bottom bar', () => {
  const leads = src[join('src/template/screens/Leads.jsx')]
  assert.doesNotMatch(leads, /<Stepper/)
  assert.match(leads, /<ResultRibbon items=\{allowed\}/) // P1213: the allowed results as one ribbon
  assert.match(leads, /data-locked="results"/)
})

test('Submit is plan-gated everywhere it is offered', () => {
  const more = src[join('src/template/m/MMore.jsx')]
  assert.match(more, /\{serve && <MoreRow to=\{paths\.submit\(\)\}/)
  const kit = src[join('src/template/m/AppKit.jsx')]
  assert.doesNotMatch(kit, /Turn on servicing|Add Servicing/)
  const outcome = src[join('src/template/LeadOutcome.jsx')]
  assert.doesNotMatch(outcome, /Turn on servicing|Add Servicing/)
})

test('the server refuses the same moves (migration 290)', () => {
  const sql = readFileSync('supabase/migrations/290_p1107_result_locks.sql', 'utf8')
  assert.match(sql, /create or replace function public\.lead_result_block/)
  assert.match(sql, /create or replace function public\.set_inbound_outcome/)
  assert.match(sql, /create or replace function public\.lead_mark_no_show/)
  assert.match(sql, /errcode = '55000'/)
  assert.match(sql, /revoke all on function public\.lead_result_block\(uuid\) from public, anon, authenticated/)
})
