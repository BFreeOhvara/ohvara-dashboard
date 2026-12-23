// P1242 — announcements, contests and the interview questions: the rules.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { standings, awayLine, resultLine, endsWord, isOver, endDays, dayEnd, problem, memberView } from './lib/announce1242.js'
import { newsApi, interviewApi } from './lib/news1242.js'
import { readFileSync } from 'node:fs'
import { START_QUESTIONS, questionProblem, answeredCount, oldAnswers } from './lib/interview1242.js'

const B = [{ id: 'a', name: 'Dev P.', sales: 3, ap: 5400 }, { id: 'b', name: 'Ana R.', sales: 1, ap: 9000 }, { id: 'c', name: 'You', you: true, sales: 1, ap: 2100 }, { id: 'd', name: 'Gus W.', sales: 0, ap: 0 }]
const NOW = Date.parse('2026-11-02T20:14:00Z')

test('contest order: the goal first, the other number breaks a tie, no sales = not ranked', () => {
  assert.deepEqual(standings(B, 'sales').map(p => [p.place, p.id]), [[1, 'a'], [2, 'b'], [3, 'c']])
  assert.deepEqual(standings(B, 'ap').map(p => p.id), ['b', 'a', 'c'])
  assert.deepEqual(standings([{ ...B[0], id: 'x' }, B[0]], 'sales').map(p => p.place), [1, 1])
})
test('where you stand', () => {
  assert.equal(awayLine(B, 'sales'), 'You’re 2 sales away from 1st')
  assert.equal(awayLine(B, 'ap'), 'You’re $6,900 AP away from 1st')
  assert.equal(awayLine(B.filter(p => !p.you), 'sales'), 'You’re 3 sales away from 1st')
  assert.equal(awayLine([], 'sales'), 'No sales yet. The first one takes the lead.')
  assert.equal(awayLine([{ ...B[2], sales: 5 }, B[0]], 'sales'), 'You’re in 1st, 2 sales ahead')
  assert.equal(awayLine([{ ...B[2], sales: 3 }, B[0]], 'sales'), 'Level with Dev on sales. Dev is ahead on AP.')
  assert.equal(awayLine([{ ...B[2], sales: 3, ap: 5400 }, B[0]], 'sales'), 'You’re tied for 1st')
})
test('how it finished', () => {
  assert.equal(resultLine(B, 'sales'), 'Dev P. won with 3 sales')
  assert.equal(resultLine([{ ...B[0], id: 'x', name: 'Cy' }, B[0]], 'sales'), 'Cy and Dev P. tied with 3 sales')
  assert.equal(resultLine([], 'ap'), 'No sales counted')
})
test('it ends by itself at midnight Central, winter and summer', () => {
  assert.deepEqual(endDays(NOW), { today: '2026-11-02', friday: '2026-11-06', sunday: '2026-11-08', month: '2026-11-30' })
  assert.equal(dayEnd('2026-11-06'), '2026-11-07T05:59:59.000Z')
  assert.equal(dayEnd('2026-07-10'), '2026-07-11T04:59:59.000Z')
  const a = { ends_at: dayEnd('2026-11-06') }
  assert.equal(isOver(a, NOW), false); assert.equal(isOver(a, Date.parse('2026-11-07T06:00:00Z')), true)
  assert.equal(endsWord(a, NOW), 'Ends Friday'); assert.equal(endsWord({ ends_at: dayEnd('2026-11-02') }, NOW), 'Ends tonight')
})
test('what stops a post', () => {
  assert.equal(problem({ title: '', body: 'x' }, NOW), 'Add a title.')
  assert.equal(problem({ title: 'Hello', body: '' }, NOW), 'Write what you want to tell them.')
  assert.equal(problem({ title: 'Most sales', goal: 'sales', end: '' }, NOW), 'Pick the day the contest ends.')
  assert.equal(problem({ title: 'Most sales', goal: 'sales', end: '2026-11-01' }, NOW), 'Pick an end day that hasn’t passed.')
  assert.equal(problem({ title: 'Most sales', goal: 'sales', end: '2026-11-02' }, NOW), '')
})
test('one card: newest unread; a read contest stays as one line; an ended one leaves', () => {
  const post = { id: 'p', at: '2026-11-02T18:00:00Z' }; const con = { id: 'c', goal: 'sales', at: '2026-11-02T15:00:00Z', ends_at: dayEnd('2026-11-06') }
  let v = memberView([con, post], NOW); assert.equal(v.card.id, 'p'); assert.equal(v.more, 1); assert.equal(v.line, null)
  v = memberView([{ ...con, read: true }, { ...post, read: true }], NOW); assert.equal(v.card, null); assert.equal(v.line.id, 'c')
  v = memberView([con, post].map(a => ({ ...a, ended_at: '2026-11-02T19:00:00Z' })), NOW); assert.equal(v.card, null); assert.equal(v.line, null)
})
test('Quincy’s six pass the rules; what may never be asked does not', () => {
  assert.equal(START_QUESTIONS.length, 6)
  for (const x of START_QUESTIONS) assert.equal(questionProblem(x.q), '', x.q)
  for (const q of ['How old are you?', 'Do you have kids?', 'Any health problems?', 'What church do you go to?', 'Are you a US citizen?', 'Are you married?']) assert.match(questionProblem(q), /Leave out/, q)
  for (const q of ['Can you commit to 50+ hours a week?', 'Can you be on from 8:45am to 8pm?']) assert.match(questionProblem(q), /set hours/, q)
  assert.equal(questionProblem('Have you managed a team before?'), '')
})
test('answers survive a change to the list', () => {
  const ans = { own: { q: 'Old words', a: 'Yes' }, gone: { q: 'Gone question', a: 'Kept' } }
  assert.equal(answeredCount(START_QUESTIONS, ans), 1)
  assert.deepEqual(oldAnswers(START_QUESTIONS, ans), [{ id: 'gone', q: 'Gone question', a: 'Kept' }])
})

// The real side: what reaches the database, and what happens to a picture.
function fakeDb(replies = {}, uploadError = null) {
  const seen = []
  return { seen, rpc: async (fn, args) => { seen.push([fn, args]); const r = replies[fn]; return r instanceof Error ? { data: null, error: r } : { data: r ?? null, error: null } },
    storage: { from: b => ({
      upload: async path => { seen.push(['upload', b, path]); return { error: uploadError } },
      remove: async paths => { seen.push(['remove', paths]); return {} },
      createSignedUrls: async paths => { seen.push(['sign', paths]); return { data: paths.map(path => ({ path, signedUrl: `https://x.test/${path}` })) } } }) } }
}
const png = { type: 'image/png', size: 10 }
test('a new picture goes to the team’s folder first; the old one is removed only after saving', async () => {
  const db = fakeDb({ team_news_save: { id: 'n1' } })
  await newsApi(db).save({ id: 'n1', title: 'Hello', body: 'x', goal: '', prize: '', end: '', file: png, path: 't/old.png', had: 't/old.png' }, 't')
  const path = db.seen[0][2]
  assert.match(path, /^t\/[0-9a-f-]{36}\.png$/)
  assert.deepEqual(db.seen.map(x => x[0]), ['upload', 'team_news_save', 'remove'])
  assert.equal(db.seen[1][1].p.picture, path); assert.equal(db.seen[1][1].p.discord, false)
  assert.deepEqual(db.seen[2][1], ['t/old.png'])
})
test('a save that fails says why, removes the new picture and keeps the old one', async () => {
  const db = fakeDb({ team_news_save: new Error('Team Leaders only') })
  await assert.rejects(newsApi(db).save({ title: 'Hello', body: 'x', file: png, had: 't/old.png' }, 't'), /Team Leaders only/)
  assert.deepEqual(db.seen.at(-1)[1], [db.seen[0][2]])
  const bad = fakeDb({}, new Error('nope'))
  await assert.rejects(newsApi(bad).save({ title: 'Hello', body: 'x', file: png }, 't'), /picture didn’t upload/)
  assert.deepEqual(bad.seen.map(x => x[0]), ['upload'], 'nothing is posted without its picture')
})
test('pictures come back as short links, asked for once', async () => {
  const db = fakeDb({ team_news_mine: { on: true, rows: [{ id: 'a', picture: 't/p.png' }, { id: 'b', picture: null }] } })
  const api = newsApi(db)
  const d = await api.mine(); await api.mine()
  assert.deepEqual(d.rows.map(r => [r.path, r.picture]), [['t/p.png', 'https://x.test/t/p.png'], [null, null]])
  assert.equal(db.seen.filter(x => x[0] === 'sign').length, 1)
  assert.equal((await newsApi(fakeDb({ team_news_mine: { on: false } })).mine()).on, false)
  await interviewApi(db).list([{ id: 'own', q: 'Q?', extra: 1 }])
  assert.deepEqual(db.seen.at(-1), ['interview_questions_save', { p_list: [{ id: 'own', q: 'Q?' }] }])
})
test('the server starts with the same six questions', () => {
  const sql = readFileSync(new URL('../supabase/migrations/371_p1242_team_news.sql', import.meta.url), 'utf8')
  const list = JSON.parse(sql.match(/select '(\[\{"id":"own"[\s\S]*?\])'::jsonb/)[1].replace(/''/g, "'"))
  assert.deepEqual(list, START_QUESTIONS.map(({ id, q }) => ({ id, q })))
})
