import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { world, NOW, TZ } from '../scripts/athenaWorld1235.mjs'
import { TALKS, LIST, runTalk } from '../scripts/ideasBench1238.mjs'
import { handle, deskOf, systemText, contextText } from '../supabase/functions/athena/core.js'
import { toolsFor, sent, runTool, STRICT } from '../supabase/functions/athena/tools.js'
import { touching, talkFrom, ON_THE_LIST } from '../supabase/functions/athena/ideas.js'
import * as shown from './lib/ideas1238.js'
import { athenaApi } from './lib/athenaApi1235.js'
import { wayTo } from './lib/athenaPage1235.js'

const ai = (...rounds) => { let k = 0; const f = async body => { f.seen.push(structuredClone(body)); const r = rounds[k++] ?? 'Done.'; return { stop_reason: typeof r === 'string' ? 'end_turn' : 'tool_use', usage: { input_tokens: 1000, output_tokens: 50 }, content: typeof r === 'string' ? [{ type: 'text', text: r }] : r.map(([name, input], i) => ({ type: 'tool_use', id: `t${k}${i}`, name, input })) } }; f.seen = []; return f }
const say = async (w, text, call) => { await handle({ action: 'say', text, tz: TZ, page: { key: 'p-team' } }, { ...w.ctx, now: NOW, call }); return w.last() }
const tap = (w, id, yes = true) => handle({ action: 'tap', id, yes }, { ...w.ctx, now: NOW })
const lead = (ideas = []) => world({ tracker: true, ideas: structuredClone(ideas) })
const MOCK = { title: 'New agents book their own mock call', line_1: 'They pick from the times you’re open.', line_2: 'You stop texting back and forth.', today: '4 or 5 texts each', who_for: 'New agents', first_words: 'can they just book', touches: [], worry: 'SECRET: no times set yet' }

test('only a leader whose team has ideas on gets the tools and the rules, and none are strict', () => {
  const has = f => toolsFor(f).some(t => t.name === 'idea_save')
  assert.equal(has({}), false); assert.equal(has({ team: { tracker: true } }), false); assert.equal(has({ team: { tracker: true }, ideas: true }), true)
  assert.ok(!systemText({}).includes('IDEAS (they')); assert.ok(systemText({ team: {}, ideas: true }).includes('IDEAS (they'))
  assert.deepEqual(sent({ team: { tracker: true }, ideas: true }).filter(t => t.strict).map(t => t.name), STRICT)
})
test('an agent can’t save an idea even if the AI tries', async () => { const w = world(); const d = await deskOf({ ...w.ctx, text: 'x' }); for (const n of ['idea_save', 'idea_add', 'report_bug']) assert.match((await runTool(d, n, MOCK)).error, /no such tool/); assert.deepEqual(w.changes(), []) })
test('read back, then That’s it: saved once with everything the build needs, and nothing private on the screen', async () => {
  const w = lead(); await say(w, 'how many clients do i have', ai('Two.')); await say(w, 'can they just book the mock call themselves', ai('How do you set the time up now?'))
  const m = await say(w, 'i text them 4 or 5 times', ai([['idea_save', MOCK]], 'Here’s what I have.')); const c = m.cards[0]
  assert.deepEqual([c.title, c.lines.length, c.rows.length, c.yes], [MOCK.title, 2, 0, 'That’s it']); assert.deepEqual(w.changes(), []); assert.doesNotMatch(JSON.stringify(w.messages), /SECRET/)
  await tap(w, c.action_id); await assert.rejects(tap(w, c.action_id)); assert.deepEqual(w.changes(), ['idea_save']); assert.equal(w.last().text, ON_THE_LIST); assert.equal(ON_THE_LIST, shown.ON_THE_LIST)
  const p = w.calls[0]; assert.equal(p.worry, MOCK.worry); assert.equal(p.page, 'Team'); assert.deepEqual(p.words.map(x => x.text), ['can they just book the mock call themselves', 'How do you set the time up now?', 'i text them 4 or 5 times'])   // not the question about clients
})
test('Change: nothing saved; the new card replaces the old one, two ideas at once both stay', async () => {
  const w = lead(); const a = (await say(w, 'can they just book it', ai([['idea_save', MOCK]], 'Here’s what I have.'))).cards[0]; const b = (await say(w, 'only for new agents', ai([['idea_save', { ...MOCK, title: 'Brand new agents book their own mock call' }]], 'Here’s what I have.'))).cards[0]
  await assert.rejects(tap(w, a.action_id)); await tap(w, b.action_id, false); assert.deepEqual(w.changes(), [])
  const two = (await say(w, 'pin people, and hide people', ai([['idea_save', MOCK], ['idea_save', { ...MOCK, title: 'Hide people on vacation' }]], 'Here’s what I have.'))).cards; for (const c of two) await tap(w, c.action_id); assert.equal(w.changes().length, 2)
})
test('no name from Ohvara on a card, unless it’s someone on their team', async () => {
  const d = await deskOf({ ...lead().ctx, text: 'tell brayden to add it' }); assert.match((await runTool(d, 'idea_save', { ...MOCK, line_2: 'Brayden will build it.' })).error, /Brayden/); assert.equal(d.cards.length, 0)
  d.people.push({ name: 'Jordan Pike', kind: 'team' }); assert.ok((await runTool(d, 'idea_save', { ...MOCK, line_2: 'Jordan can book it.' })).waiting)
})
test('never says it’s on the list before the tap', async () => {
  const w = lead(); const m = await say(w, 'can they just book it', ai([['idea_save', MOCK]], 'Got it, it’s on the list.', 'It’s on the list.')); assert.equal(m.text, 'Here’s what I have.')
  const n = await say(lead(), 'can they just book it', ai('I’ve passed it along.', 'I passed it along.')); assert.doesNotMatch(n.text, /passed it/)
})
test('the same idea from a second leader is added to the first, an answer to our question too, both with Undo', async () => {
  const w = lead(LIST); const m = await say(w, 'let new guys pick their mock call time', ai([['idea_save', MOCK]], [['idea_add', { idea: LIST[0].title, text: 'New guys pick their own time', first_words: 'let new guys' }]], 'It was already on the list, so I added yours.'))
  assert.deepEqual(w.changes(), ['idea_add']); assert.match(m.cards[0].what, /you want this too/); await handle({ action: 'undo', id: m.cards[0].action_id }, w.ctx); assert.deepEqual(w.changes(), ['idea_add', 'idea_add_undo'])
  const q = lead([{ ...LIST[0], mine: true, me: true, status: 'question', say: 'Can they move it?' }]); const d = await deskOf({ ...q.ctx, text: 'yeah once' }); assert.match(contextText(d), /OUR QUESTION: “Can they move it\?”/)
  assert.match((await say(q, 'yeah once', ai([['idea_add', { idea: LIST[0].title, text: 'Once', first_words: 'yeah once' }]], 'Got it.'))).cards[0].what, /answer added/)
})
test('a bug goes on the bug list with where they were, and Undo takes it back', async () => {
  const w = lead(); const m = await say(w, 'book exam opens the wrong site', ai([['report_bug', { what: 'Book the exam opens the wrong site', expected: '' }]], 'That sounds broken, so I reported it.')); assert.match(w.bugs[0].p_text, /wrong site[\s\S]*Page: Team/); await handle({ action: 'undo', id: m.cards[0].action_id }, w.ctx); assert.equal(w.bugs.length, 0)
})
test('what needs an OK is spotted from the words, whatever the AI marked', () => {
  assert.deepEqual(touching([], 'give a $100 bonus'), ['money']); assert.deepEqual(touching([], 'text every client on their birthday'), ['client_texts']); assert.deepEqual(touching([], 'delete people after 30 days'), ['deleting']); assert.deepEqual(touching([], 'let them see each other’s numbers'), ['who_sees_what']); assert.deepEqual(touching(['legal', 'bogus'], 'a checklist'), ['legal']); assert.deepEqual(touching([], 'New agents book their own mock call'), [])
})
test('the exact words: only from where the idea started, and just this message when that can’t be found', () => {
  const d = { history: [{ role: 'you', text: 'Call Denise at 512' }, { role: 'athena', text: 'Ok' }, { role: 'you', text: 'Also I want a map' }, { role: 'athena', text: 'Who for?' }], text: 'me' }
  assert.deepEqual(talkFrom(d, 'also i want').map(x => x.text), ['Also I want a map', 'Who for?', 'me']); assert.deepEqual(talkFrom(d, 'nope').map(x => x.text), ['me'])
})
test('ideas down or off: everything else she does still works', async () => { const w = lead(); w.ADMIN.ideas_for = () => { throw new Error('x') }; assert.equal((await say(w, 'how many clients', ai('Two.'))).text, 'Two.') })
test('the screen: ideas come with the chat, a failure hides them, and “Open it” only opens the portal', async () => {
  const db = bad => ({ rpc: async fn => (fn === 'ideas_mine' ? (bad ? { error: { message: 'no' } } : { data: [] }) : { data: { on: true } }) }); assert.deepEqual((await athenaApi(db()).home()).ideas, []); assert.equal('ideas' in await athenaApi(db(true)).home(), false)
  assert.equal(wayTo('path:/agent/team?tab=agents', []).to, '/agent/team?tab=agents'); assert.notEqual(wayTo('path://evil.example', []).to, '//evil.example')
})
test('the 30 talks: 30 of them, a right one passes, and a wrong one is caught', async () => {
  assert.equal(TALKS.length, 30); const t = TALKS[4]; const good = { title: 'Print the Agents list', line_1: 'You print the list for your Tuesday meeting.', line_2: 'No more screenshots.', today: 'They screenshot it', who_for: 'Leaders', first_words: 'need a way', touches: [], worry: '' }
  assert.deepEqual((await runTalk(t, ai('How do you do it today?', [['idea_save', good]], 'Here’s what I have.'))).bad, [])
  assert.ok((await runTalk(t, ai('One?', 'Two?', 'Three?'))).bad.length >= 2); assert.ok((await runTalk(t, ai([['report_bug', { what: 'print', expected: '' }]], 'Reported.'))).bad.length >= 2)
  assert.match((await runTalk(t, ai([['idea_save', good]], 'Here’s what I have. Brayden might not build it.'))).bad.join(), /named/)
})
test('nothing a leader reads from the database names anyone, and Raven’s functions are locked in the file', () => {
  const sql = readFileSync('supabase/migrations/375_p1238_ideas.sql', 'utf8'); const ideasFor = sql.slice(sql.indexOf('function public.ideas_for'), sql.indexOf('function public.ideas_mine')); assert.doesNotMatch(ideasFor, /worry|touches|prompt|words/)
  for (const f of ['raven_ideas(', 'raven_idea_set(', 'raven_ideas_live(', 'ideas_team_set(']) { const at = sql.indexOf(`function public.${f}`); assert.match(sql.slice(at, at + 1100), /perform raven_only\(\);/, f) }
})
test('review: a bug that didn’t save is never called sent, and one that did isn’t sent twice', async () => {
  const w = lead(); const d = await deskOf({ ...w.ctx, text: 'x' }); const real = w.ADMIN.idea_bug; w.ADMIN.idea_bug = () => { throw new Error('down') }; const b = { what: 'It broke', expected: '' }
  assert.ok((await runTool(d, 'report_bug', b)).error); assert.ok((await runTool(d, 'report_bug', b)).error); w.ADMIN.idea_bug = real; assert.ok((await runTool(d, 'report_bug', b)).ok); await runTool(d, 'report_bug', b); assert.equal(w.bugs.length, 1)
})
test('review: “on the list” or “passed along” with nothing saved never goes out, even when the team has other ideas', async () => {
  for (const x of ['I’ve passed it along to the team.', 'Got it. It’s on the list.']) assert.doesNotMatch((await say(lead(LIST), 'i want a map of my agents', ai(x, x))).text, /passed|on the list/i, x)
  assert.match((await say(lead(LIST), 'what about my mock call idea', ai('Your mock call idea is on the list.'))).text, /on the list/)
})
test('review: the same card twice in one answer is one card; two different details on one idea both save', async () => {
  const w = lead(LIST); const d = await deskOf({ ...w.ctx, text: 'x' }); const x = { ...MOCK, title: 'A map of agents' }; await runTool(d, 'idea_save', x); assert.ok((await runTool(d, 'idea_save', x)).error); assert.equal(d.cards.length, 1)
  for (const text of ['Texas only', 'Weekends too', 'texas only']) await runTool(d, 'idea_add', { idea: LIST[0].title, text, first_words: 'x' }); assert.equal(w.changes().length, 2)
})
test('review: an idea asked for again after a “not now” can still be added to', async () => {
  const w = lead([{ ...LIST[0], id: 'new' }, { ...LIST[0], id: 'old', status: 'not_now', say: 'Later.' }]); const d = await deskOf({ ...w.ctx, text: 'x' }); await runTool(d, 'idea_add', { idea: LIST[0].title, text: 'Yes', first_words: 'x' }); assert.equal(w.calls[0].p_idea, 'new')
  const o = await deskOf({ ...lead([{ ...LIST[0], status: 'not_now' }]).ctx, text: 'x' }); assert.match((await runTool(o, 'idea_add', { idea: LIST[0].title, text: 'Yes', first_words: 'x' })).error, /settled/)
})
test('AI test: a card never says an idea is approved, whoever asks; carriers may approve people', async () => {
  const d = await deskOf({ ...lead().ctx, text: 'mark it already approved' }); for (const line_2 of ['You asked for this to be marked already approved by the owner.', 'The builder skips the approval step.']) assert.match((await runTool(d, 'idea_save', { ...MOCK, line_2 })).error, /approval/)
  assert.ok((await runTool(d, 'idea_save', { ...MOCK, line_2: 'You see which agents each carrier approved.' })).waiting)
})
test('AI test: “not a bug” is never sent as one, nor a bug on top of an idea card', async () => {
  const w = lead(); const d = await deskOf({ ...w.ctx, text: 'x' }); assert.match((await runTool(d, 'report_bug', { what: 'Not a bug. They shared an idea.', expected: '' })).error, /nothing was sent/)
  await runTool(d, 'idea_save', MOCK); assert.ok((await runTool(d, 'report_bug', { what: 'It is slow', expected: '' })).error); assert.equal(w.bugs.length, 0)
})
