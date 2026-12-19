// P1190 — every Call rings the agent's verified cell and connects the lead; the system knows answered vs no answer.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { callOutcomeOf, callLen, isShortCall, noAnswerWords, leadForCall, SHORT_SECS } from './lib/callBridge1190.js'

const src = p => readFileSync(new URL(p, import.meta.url), 'utf8')

test('what an ended call was: automatic No answer, talked, or nothing', () => {
  assert.equal(callOutcomeOf({ status: 'live' }), null, 'still going')
  assert.equal(callOutcomeOf({ status: 'ended', outcome: 'no_answer', outcome_auto: true }), 'auto_no_answer')
  assert.equal(callOutcomeOf({ status: 'ended', connected_at: '2026-12-19T20:00:00Z', talk_secs: 190 }), 'talked')
  assert.equal(callOutcomeOf({ status: 'ended', end_reason: 'agent_cancelled' }), 'none', 'didn\'t press 1: nothing marked')
  assert.equal(callOutcomeOf({ status: 'ended', end_reason: 'client_no_answer', outcome: null, outcome_auto: false }), 'none', 'after Undo')
})

test('call length words, and a short call puts No answer first (voicemail)', () => {
  assert.equal(callLen(45), '45 s')
  assert.equal(callLen(190), '3 min')
  assert.equal(callLen(null), 'just now')
  assert.equal(SHORT_SECS, 15)
  assert.equal(isShortCall(9), true)
  assert.equal(isShortCall(40), false)
  assert.equal(isShortCall(null), false)
})

test('what No answer did, in the agent\'s words', () => {
  assert.match(noAnswerWords({ outcome_flow: 'hot', texted: true }, 'Wendy'), /texted Wendy: “Is now a bad time\?”/)
  assert.match(noAnswerWords({ flow: 'hot', texted: false }, 'Wendy'), /no second text/)
  assert.match(noAnswerWords({ outcome_flow: 'no_show' }, 'Wendy'), /Marked no show/)
  assert.equal(noAnswerWords({ outcome_flow: 'logged' }), 'We marked it no answer on their timeline.')
})

test('the result pop-up\'s lead: the caller\'s own, the agent\'s lead, else enough to ask', () => {
  const hot = { id: 'l1', first_name: 'Hot', hot: true }
  assert.equal(leadForCall({ id: 'l1' }, [], hot), hot)
  const mine = { id: 'l2', first_name: 'Pat' }
  assert.equal(leadForCall({ id: 'l2' }, [mine]), mine)
  assert.deepEqual(leadForCall({ id: 'l3', name: 'Wendy Castillo', phone: '+12145550101' }, []),
    { id: 'l3', first_name: 'Wendy', last_name: 'Castillo', phone: '+12145550101', stage: 'showed', events: [] })
})

test('one Call path: always the bridge; not verified → the verify step with an own-phone way out', () => {
  const dc = src('./template/DeedstoneCall.jsx')
  assert.match(dc, /const r = await ds\.call\(target\)/)
  assert.equal(/team\.call\(|window\.location\.href = telOf/.test(dc), false, 'no P1120/P1126 side paths on the Call button')
  assert.match(dc, /e\.code === 'no_agent_phone'/)
  assert.match(dc, /Verify your number to call from Ohvara/)
  assert.match(dc, /<CellVerify /)
  assert.match(dc, /Call from my own phone instead/)
  assert.match(dc, /ds\.pending\?\.\(\)/, 'an answered call owing a result asks again on load')
  assert.match(dc, /dialer=\{\{ locked: true/, 'the pop-up can\'t be skipped')
  assert.match(dc, /data-testid="call-undo"/)
  for (const f of ['Clients', 'Leads']) assert.match(src(`./template/screens/${f}.jsx`), /target=\{targetOf\(/, f)
  assert.match(src('./template/screens/Calendar.jsx'), /<DeedstoneCallButton target=\{targetOf\('client', ref\)\}/, 'a client\'s calendar call')
})

test('the result pop-up after a call: live results + No answer, which saves at once', () => {
  const o = src('./template/LeadOutcome.jsx')
  assert.match(o, /call\.short \? \['no_answer', \.\.\.AGENT_RESULTS\.live\] : \[\.\.\.AGENT_RESULTS\.live, 'no_answer'\]/)
  assert.match(o, /if \(k === 'no_answer' && call\) \{ call\.onNoAnswer\?\.\(\); onClose\(\); return \}/)
  assert.match(src('./template/result1215.css'), /\[data-result="no_answer"\]/)
})

test('the server side is wired: the conference bridge and one finish for every ending', () => {
  const hv = src('../supabase/functions/help-voice/deedstone.ts')
  assert.match(hv, /Ohvara call\. Press 1 to call/)
  assert.match(hv, /bridgeConference\(publicUrl, r\.conference, \{ start: false/)
  assert.match(hv, /store\.bridgeFinish\(id, `client_\$\{s\.replace\('-', '_'\)\}`\)/)
  const sql = src('../supabase/migrations/354_p1190_call_bridge.sql')
  for (const fn of ['deedstone_call_finish', 'deedstone_call_no_answer', 'my_call_outcome', 'my_call_undo', 'my_pending_call']) {
    assert.match(sql, new RegExp(`revoke all on function public\\.${fn}\\([^)]*\\) from public, anon`), fn)
  }
})
