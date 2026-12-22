// P1100 — our own texting engine + aged leads by text. The SQL side (cap, priority, quiet hours, STOP → DNC, routing,
// charge-once) is tested in supabase/tests/p1100_texting.sql. Here: the reply sorter (keywords + the classifier's
// answer), the SMS webhook routing a reply to reactivation_text_reply, the outbox sender, and the portal words.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { keywordSort, sortReply, readAi, localToUtc, claudeAi } from '../supabase/functions/_shared/replySort.ts'
import { handle } from '../supabase/functions/twilio-sms-webhook/core.ts'
import { twilioSignature } from '../supabase/functions/_shared/twilio.ts'
import { outboxRun } from '../supabase/functions/reactivation/core.ts'
import {
  TEXT_DAYS, HOT_WAIT_MINS, REACT_ATTEST, REACT_ATTEST_VERSION, REACT_PRICE_LINE, deliveryLine,
} from './lib/reactivation.js'
import { SAMPLE_REACTIVATION, resetSampleReactivation } from './template/reactivation.js'

const kind = (b, o) => { const k = keywordSort(b, o); return 'kind' in k ? k.kind : k.time ? 'ask:time' : 'ask' }

test('keywords: STOP, wrong number and no are sure; times and unclear ones go to the classifier', () => {
  for (const b of ['STOP', 'stop', 'Unsubscribe', 'cancel']) assert.equal(kind(b), 'stop', b)
  assert.equal(kind('hi', 'STOP'), 'stop')                          // Twilio's own opt-out flag wins
  for (const b of ['wrong number', 'You have the wrong person', 'No one here by that name']) assert.equal(kind(b), 'wrong_number', b)
  for (const b of ['No', 'no thanks', 'Not interested', 'remove me', 'please don’t text me again'.replace('’', "'"), 'already have coverage']) assert.equal(kind(b), 'no', b)
  for (const b of ['Yes', 'yes please', 'Call me', 'how much?', "I'm interested", 'Sure']) assert.equal(kind(b), 'interested', b)
  for (const b of ['not right now', 'maybe later', 'busy', 'next month']) assert.equal(kind(b), 'not_now', b)
  for (const b of ['tomorrow at 3pm', 'Tuesday', 'after 5 pm works', 'this afternoon']) assert.equal(kind(b), 'ask:time', b)
  assert.equal(kind('call me later'), 'ask')                        // "call me" + "later": not sure, ask
  assert.equal(kind('Is this the one through my bank?'), 'ask')
  assert.equal(kind(''), 'question')
})

const NOW = new Date('2026-12-01T16:00:00Z')            // Tue 10:00 in Chicago
test('the classifier answer: a future time is booked, a past or bad one becomes interested, junk is null', () => {
  assert.equal(localToUtc('2026-12-02T15:00', 'America/Chicago'), '2026-12-02T21:00:00.000Z')
  assert.equal(localToUtc('2026-07-02T15:00', 'America/Chicago'), '2026-07-02T20:00:00.000Z')   // summer time
  assert.deepEqual(readAi('{"kind":"time","at":"2026-12-02T15:00"}', 'America/Chicago', NOW), { kind: 'time', at: '2026-12-02T21:00:00.000Z' })
  assert.deepEqual(readAi('{"kind":"time","at":"2026-11-30T15:00"}', 'America/Chicago', NOW), { kind: 'interested', at: null })
  assert.deepEqual(readAi('Sure: {"kind":"not_now","at":null}', 'America/Chicago', NOW), { kind: 'not_now', at: null })
  assert.equal(readAi('{"kind":"maybe"}', 'America/Chicago', NOW), null)
  assert.equal(readAi('nope', 'America/Chicago', NOW), null)
})

test('sortReply: keywords skip the classifier; no classifier or a failure never loses the reply', async () => {
  let asked = 0
  const ai = async () => { asked++; return '{"kind":"time","at":"2026-12-02T15:00"}' }
  assert.deepEqual(await sortReply('STOP', { tz: 'America/Chicago', now: NOW, ai }), { kind: 'stop', at: null, method: 'keyword' })
  assert.equal(asked, 0)
  assert.deepEqual(await sortReply('tomorrow at 3', { tz: 'America/Chicago', now: NOW, ai }), { kind: 'time', at: '2026-12-02T21:00:00.000Z', method: 'ai' })
  assert.equal(asked, 1)
  assert.equal((await sortReply('tomorrow at 3', { tz: 'America/Chicago', now: NOW })).kind, 'interested')       // no classifier
  assert.equal((await sortReply('Is this my bank?', { tz: 'America/Chicago', now: NOW })).kind, 'question')
  const broken = async () => { throw new Error('claude 529') }
  const r = await sortReply('Is this my bank?', { tz: 'America/Chicago', now: NOW, ai: broken })
  assert.equal(r.kind, 'question'); assert.equal(r.method, 'fallback'); assert.match(r.note, /claude 529/)
  assert.equal(claudeAi('', fetch), null)                         // no key = no classifier
})

test('claudeAi: small model, low effort, room to think, reads the text block', async () => {
  let sent
  const f = async (url, init) => { sent = { url, body: JSON.parse(init.body), key: init.headers['x-api-key'] }; return { ok: true, json: async () => ({ content: [{ type: 'text', text: '{"kind":"no"}' }] }) } }
  const ai = claudeAi('k-test', f)
  assert.equal(await ai('sys', 'user'), '{"kind":"no"}')
  assert.equal(sent.url, 'https://api.anthropic.com/v1/messages')
  assert.equal(sent.body.model, 'claude-haiku-5-5')
  // Thinking is on by default and counts toward max_tokens: leave room for it, and keep it short.
  assert.ok(sent.body.max_tokens >= 1024)
  assert.deepEqual(sent.body.output_config, { effort: 'low' })
})

// The webhook, signed like Twilio signs it.
const TOKEN = 'test-token', URL0 = 'https://example.test/functions/v1/twilio-sms-webhook'
async function post(form) {
  const sig = await twilioSignature(TOKEN, URL0, form)
  return new Request(URL0, { method: 'POST', body: new URLSearchParams(form).toString(), headers: { 'X-Twilio-Signature': sig, 'content-type': 'application/x-www-form-urlencoded' } })
}
function fakeDb(o = {}) {
  const calls = []
  return {
    calls,
    deps: {
      token: TOKEN, publicUrl: URL0, log: () => {},
      rpc: async (fn, args) => {
        calls.push([fn, args])
        if (fn === 'reactivation_reply_target') return o.target ?? { data: { contact_id: 'c1', tz: 'America/Chicago' }, error: null }
        if (fn === 'reactivation_text_reply') return o.reply ?? { data: { handled: true, action: 'hot' }, error: null }
        if (fn === 'lead_sms_match') return { data: null, error: null }
        return { data: null, error: null }
      },
      insertReply: async row => { calls.push(['insertReply', row]); return { error: null } },
      sort: o.sort ?? (async () => ({ kind: 'interested', at: null, method: 'keyword' })),
    },
  }
}

test('webhook: a reply from someone we texted is sorted and routed, never put in the VA queue', async () => {
  const db = fakeDb()
  const r = await handle(await post({ From: '+15125550101', Body: 'yes call me', MessageSid: 'SM1' }), db.deps)
  assert.equal(r.status, 200)
  const call = db.calls.find(c => c[0] === 'reactivation_text_reply')
  assert.equal(call[1].p_kind, 'interested'); assert.equal(call[1].p_sid, 'SM1'); assert.equal(call[1].p_body, 'yes call me')
  assert.ok(!db.calls.some(c => c[0] === 'insertReply'))
})

test('webhook: STOP sets the opt-out first, then the campaign is told (stop, no classifier)', async () => {
  let sorted = 0
  const db = fakeDb({ sort: async () => { sorted++; return { kind: 'interested', at: null, method: 'ai' } } })
  await handle(await post({ From: '+15125550101', Body: 'STOP', MessageSid: 'SM2' }), db.deps)
  assert.deepEqual(db.calls.map(c => c[0]).slice(0, 3), ['sms_set_opt', 'reactivation_reply_target', 'reactivation_text_reply'])
  assert.equal(db.calls.find(c => c[0] === 'reactivation_text_reply')[1].p_kind, 'stop')
  assert.equal(sorted, 0)
})

test('webhook: someone we never texted, or 286 not applied, takes the old path; a db error makes Twilio retry', async () => {
  const none = fakeDb({ target: { data: null, error: null } })
  await handle(await post({ From: '+15125550199', Body: 'hello', MessageSid: 'SM3' }), none.deps)
  assert.ok(none.calls.some(c => c[0] === 'insertReply'))
  const missing = fakeDb({ target: { data: null, error: { message: 'function reactivation_reply_target does not exist' } } })
  await handle(await post({ From: '+15125550199', Body: 'hello', MessageSid: 'SM4' }), missing.deps)
  assert.ok(missing.calls.some(c => c[0] === 'insertReply'))
  const down = fakeDb({ reply: { data: null, error: { message: 'boom' } } })
  assert.equal((await handle(await post({ From: '+15125550101', Body: 'sure', MessageSid: 'SM5' }), down.deps)).status, 500)
})

test('webhook: "Yes" is Twilio’s opt-in word but still an interested reply to the campaign; START and HELP are not', async () => {
  const yes = fakeDb({ sort: async b => ({ kind: /yes/i.test(b) ? 'interested' : 'question', at: null, method: 'keyword' }) })
  await handle(await post({ From: '+15125550101', Body: 'Yes', MessageSid: 'SM6' }), yes.deps)
  assert.deepEqual(yes.calls.map(c => c[0]).slice(0, 3), ['sms_set_opt', 'reactivation_reply_target', 'reactivation_text_reply'])
  assert.equal(yes.calls.find(c => c[0] === 'reactivation_text_reply')[1].p_kind, 'interested')
  for (const b of ['START', 'HELP']) {
    const db = fakeDb()
    await handle(await post({ From: '+15125550101', Body: b, MessageSid: `SM-${b}` }), db.deps)
    assert.ok(!db.calls.some(c => c[0] === 'reactivation_text_reply'), b)
  }
})

test('outbox: sends what the claim hands out and reports each result; no Twilio = nothing sent', async () => {
  const seen = []
  const store = { rpc: async (fn, a) => { seen.push([fn, a]); return fn === 'sms_outbox_claim' ? [{ id: 'o1', to: '+1', from: '+2', body: 'a' }, { id: 'o2', to: '+3', from: '+2', body: 'b' }] : null } }
  const send = async to => (to === '+1' ? { ok: true, id: 'SMx' } : { ok: false, error: '21610 opted out' })
  assert.deepEqual(await outboxRun(store, send, 10), { sent: 1, failed: 1, claimed: 2 })
  assert.deepEqual(seen[0], ['sms_outbox_claim', { p_limit: 10 }])
  assert.deepEqual(seen[1][1], { p_id: 'o1', p_ok: true, p_provider_id: 'SMx', p_failure: null })
  assert.equal(seen[2][1].p_failure, '21610 opted out')
  assert.deepEqual(await outboxRun(store, null), { sent: 0, failed: 0, skipped: 'no_twilio' })
})

test('portal words: texting, a lead type per imported list (P1123), hot lead price, the attestation is a draft', () => {
  assert.deepEqual(TEXT_DAYS, [0, 1, 3, 7, 14, 21])
  assert.equal(HOT_WAIT_MINS, 15)
  assert.match(REACT_ATTEST, /text/)
  assert.equal(REACT_ATTEST_VERSION, 'p1132-v1')
  assert.match(REACT_ATTEST, /call and text them for me/)
  assert.match(REACT_PRICE_LINE, /hot lead/)
  assert.equal(deliveryLine({ kind: 'hot_lead', amount_cents: 2000 }), 'Your own leads · hot lead · $20')
  const ui = readFileSync(new URL('./template/Reactivate.jsx', import.meta.url), 'utf8')
  assert.doesNotMatch(ui, /we’ll call every one|people ready to call|Each appointment or live call/)
  // P1126: Hot leads take four results after Call (No answer, Follow up, Not interested, Sold); no Mark called.
  assert.match(ui, /Hot leads/); assert.doesNotMatch(ui, /Mark called|Couldn’t reach/)
  for (const w of ['No answer', 'Follow up', 'Not interested', 'Sold', 'How did it go?']) assert.ok(ui.includes(w), w)
  assert.match(ui, /label="Lead type"/) // P1123: one type per imported list (P1108 had removed it)
  for (const f of ['./template/Reactivate.jsx', './pages/BookLink.jsx', './adminshell/screens/Texting1100.jsx']) {
    assert.doesNotMatch(readFileSync(new URL(f, import.meta.url), 'utf8'), /GoHighLevel|\bGHL\b|\bMeta\b/, f)
  }
})

test('sample hot leads: Call, then No answer (back to texts) or a result takes them off Hot leads (P1126)', async () => {
  resetSampleReactivation()
  await SAMPLE_REACTIVATION.called('hot-1')
  await SAMPLE_REACTIVATION.noAnswer('hot-1')
  await SAMPLE_REACTIVATION.resolved('hot-2', 'follow_up')
  resetSampleReactivation()
})
