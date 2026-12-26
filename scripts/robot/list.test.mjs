// P1248: the bug list keeps itself right: nothing twice, Raven's ticks stay, fixed ones move, and one that comes back is a new line. And the same
// trouble is known again the next night. Only files and words.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'robot-list-')); process.env.ROBOT_VAULT = dir
const { LIST, add, closeNight, known } = await import('./list.mjs')
const { crashKey, gist, merge, plain, sentence } = await import('./words.mjs')
const read = () => readFileSync(LIST, 'utf8'), broken = () => read().split('## Broken')[1].split('## Fixed')[0]
test.after(() => rmSync(dir, { recursive: true, force: true }))

test('the same trouble is on it once', () => {
  assert.equal(known('job sold'), 'new')
  add(['- [ ] Dec 26: one %%job sold%%', '- [ ] Dec 26: two %%blank /agent%%']); add(['- [ ] Dec 27: one again %%job sold%%'])
  assert.equal(known('job sold'), 'known'); assert.equal(broken().match(/job sold/g).length, 1)
})
test('a line Raven ticked and wrote on stays quiet and keeps their words', () => {
  writeFileSync(LIST, read().replace('- [ ] Dec 26: one %%job sold%%', '- [x] Dec 26: one %%job sold%% → 1270'))
  assert.equal(known('job sold'), 'known'); add(['- [ ] Dec 28: one %%job sold%%']); closeNight('A quick run.')   // not a full night: nothing counts as fixed
  assert.match(broken(), /- \[x\] Dec 26: one %%job sold%% → 1270/); assert.equal(broken().match(/job sold/g).length, 1)
})
test('a full night moves what it no longer finds to Fixed, and a comeback is a new line', () => {
  assert.equal(closeNight('100 pages.', { bad: new Set(['blank /agent']) }), 1)
  assert.ok(!broken().includes('job sold')); assert.match(read().split('## Fixed')[1], /- \[x\] Fixed \w+ \d+\. Found Dec 26: one %%job sold%% → 1270/)
  assert.equal(known('job sold'), 'back'); add(['- [ ] Dec 30: It came back. one %%job sold%%']); assert.match(broken(), /It came back/)
})
test('the last 14 runs stay, newest first', () => {
  for (let i = 0; i < 20; i++) closeNight(`run ${i}.`)
  const l = read().split('## Last runs')[1].trim().split('\n'); assert.equal(l.length, 14); assert.match(l[0], /: run 19\.$/)
})
test('a note somebody changed the headings of is left alone', () => {
  const was = read().replace('## Fixed', '## Done'); writeFileSync(LIST, was)
  assert.throws(() => closeNight('x', { bad: new Set() }), /has no "Fixed" part/); assert.equal(read(), was); writeFileSync(LIST, was.replace('## Done', '## Fixed'))
})
test('one line can stand for several pages, and is only fixed when none of them has it', () => {
  add(['- [ ] Dec 26: same crash %%crash /a x%% %%crash /b x%%']); assert.equal(known('crash /b x'), 'known')
  closeNight('n', { bad: new Set(['crash /b x']) }); assert.ok(broken().includes('same crash'))
  closeNight('n', { bad: new Set() }); assert.ok(!broken().includes('same crash')); assert.equal(known('crash /a x'), 'back')
})
test("what couldn't be checked, and what is meant to be that way, stays on the list", () => {
  add(['- [ ] Dec 26: late %%job sold looked%%', '- [ ] Dec 26: fine %%sideways /agent/a%%']); writeFileSync(LIST, read().replace('- [ ] Dec 26: fine', '- [x] Dec 26: fine, meant to slide'))
  closeNight('n', { bad: new Set(['job sold filled']), unseen: k => k.startsWith('job sold ') }); assert.match(broken(), /late/); assert.match(broken(), /meant to slide/)
  closeNight('n', { bad: new Set() }); assert.ok(!broken().includes('late')); assert.match(broken(), /meant to slide/)
})
test('the same crash has the same key wherever it is read', () => {
  const says = "Cannot read properties of null (reading 'agreed')", key = crashKey('http://localhost:4248/recruits/0b0b0b0b-0000-4000-8000-000000000001/today', says)
  assert.equal(key, 'crash /recruits/:id/today cannot-read-properties-null-reading-agreed')
  for (const s of [`[ErrorBoundary] /recruits/1/today: ${says}`, `[Part] Policies that need saving: ${says}`, `[admin shell crash] /admin: ${says}`, `Uncaught TypeError: ${says}`]) assert.equal(crashKey('/recruits/:id/today', s), key)
})
test('a key keeps what makes it a different trouble, and drops what changes by itself', () => {
  assert.notEqual(plain('POST rpc/x answered 403'), plain('POST rpc/x answered 500')); assert.notEqual(plain('Minified React error #418; visit'), plain('Minified React error #310; visit'))
  assert.equal(plain('e.filter is not a function'), plain('t.filter is not a function')); assert.equal(plain('Robot Bossb Xkqztb owes $120 on 12/26'), plain('Robot Worker owes $95 on 1/3'))
  assert.equal(gist('under them it says "Today, 3 PM" and not what they tapped'), gist('under them it says "Friday, 9 AM" and not what they tapped')); assert.match(gist('"Pick a time at least 15 minutes ahead"'), /^pick-time-least/)
})
test('one trouble on two pages is one line that names both', () => {
  const p = (did, key, more) => ({ kind: 'crash', why: 'x is broken', key, who: 'leader', size: 'phone', theme: 'dark', did, saw: 'a crash', ...more })
  const all = merge([p('opened Team', 'crash /team'), p('opened Team', 'crash /team', { size: 'computer', theme: '' }), p('opened Clients', 'crash /clients'), { key: 'blank /x', kind: 'blank', who: 'va', size: 'phone', did: 'opened Pay', saw: 'a blank page' }])
  assert.equal(all.length, 2)
  assert.equal(sentence(all[0]), 'A Team Leader on a phone in dark mode opened Team and saw: a crash. Also: a Team Leader on a computer; a Team Leader on a phone in dark mode opened Clients.')
})
