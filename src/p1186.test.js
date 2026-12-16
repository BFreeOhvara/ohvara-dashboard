// P1186 — Hot leads "No answer": the toast's words (what went out, when, and Undo's answer), and the wiring: every hot
// list (desktop/phone Hot leads page, Reactivate's hot cards) uses the one No answer hook, and the real side calls the
// undo RPC. The database side is supabase/tests/p1186_hot_no_answer_text.sql; the toast itself noAnswer1186.test.jsx.
// Run: node --test src/p1186.test.js
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { noAnswerWords, undoWords, sendWhen, firstOf } from './template/hotList1181.js'

const read = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const NOW = new Date(2026, 11, 15, 17, 49) // Tue Dec 15, 5:49 PM local

test('texted now: what went out and where they are now', () => {
  const at = new Date(NOW.getTime() + 30_000).toISOString()
  assert.equal(noAnswerWords({ next: 'texts', texted: true, text_at: at, first: 'Brayden' }, 'Brayden Freeman', NOW),
    'Texted Brayden: “Is now a bad time?” They’re back on your follow-up texts.')
  assert.equal(noAnswerWords({ next: 'done', texted: true, text_at: at }, 'Sam Hill', NOW),
    'Texted Sam: “Is now a bad time?” If they reply wanting to talk, they’re hot again.')
})

test('after hours: the toast says when it goes', () => {
  const t = new Date(2026, 11, 16, 9, 0)
  assert.equal(sendWhen(t.toISOString(), NOW), 'tomorrow at 9 AM')
  assert.equal(noAnswerWords({ next: 'texts', texted: true, text_at: t.toISOString(), first: 'Sam' }, 'Sam', NOW),
    'We’ll text Sam tomorrow at 9 AM (their texting hours): “Is now a bad time?” They’re back on your follow-up texts.')
  assert.equal(sendWhen(new Date(2026, 11, 15, 20, 30).toISOString(), NOW), 'today at 8:30 PM')
  assert.equal(sendWhen(new Date(2026, 11, 18, 9, 0).toISOString(), NOW), 'Friday at 9 AM')
  assert.equal(sendWhen(null, NOW), 'now')
})

test('no text: do not text, or a number we can’t text', () => {
  assert.equal(noAnswerWords({ next: 'stopped', texted: false }, 'Sam Hill', NOW), 'Sam is off Hot leads. They asked not to be texted, so no text went.')
  assert.equal(noAnswerWords({ next: 'texts', texted: false }, 'Sam Hill', NOW), 'Sam is off Hot leads. We can’t text this number, so no text went.')
})

test('a text in the last hour (the booking link): no second text, and the toast says so', () => {
  const at = new Date(2026, 11, 15, 17, 48).toISOString()
  assert.equal(noAnswerWords({ next: 'texts', texted: false, recent_at: at, first: 'Brayden' }, 'Brayden', NOW),
    'Brayden is off Hot leads. We texted them at 5:48 PM already, so no second text. They’re back on your follow-up texts.')
})

test('undo says whether the text had gone', () => {
  assert.equal(undoWords({ text_went: false }, 'Sam Hill'), 'Sam is back in Hot leads. No text went out.')
  assert.equal(undoWords({ text_went: true }, 'Sam Hill'), 'Sam is back in Hot leads. The text had already gone.')
  assert.equal(firstOf(''), 'They')
})

test('every hot list uses the one No answer hook; the real side has undo', () => {
  const hot = read('./template/Hot1181.jsx')
  assert.match(hot, /useNoAnswer\(rx\)/)
  assert.match(hot, /\{na\.toast\}/, 'the page (always mounted) renders the toast, so it stays when the last row leaves')
  assert.doesNotMatch(hot, /back to the follow-up texts\. If they reply/, 'the old silent note is gone')
  const rx = read('./template/Reactivate.jsx')
  assert.match(rx, /useNoAnswer\(rx\)/)
  assert.match(rx, /!na\.gone\(h\.lead_id\)/)
  const real = read('./hooks/reactivationReal.js')
  assert.match(real, /rpc\('reactivation_hot_no_answer_undo'/)
  assert.match(real, /return data \|\| \{\}/)
  const sample = read('./template/reactivation.js')
  assert.match(sample, /async undoNoAnswer\(leadId\)/)
})
