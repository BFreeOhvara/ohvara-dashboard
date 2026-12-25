// P1248: the bug list keeps itself right: nothing twice, Raven's ticks stay, fixed ones move, and one that comes back is a new line. Only files.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

const dir = mkdtempSync(join(tmpdir(), 'robot-list-')); process.env.ROBOT_VAULT = dir
const { LIST, add, closeNight, known } = await import('./list.mjs')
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
  assert.equal(closeNight('100 pages.', new Set(['blank /agent'])), 1)
  assert.ok(!broken().includes('job sold')); assert.match(read().split('## Fixed')[1], /- \[x\] Fixed \w+ \d+\. Found Dec 26: one %%job sold%% → 1270/)
  assert.equal(known('job sold'), 'back'); add(['- [ ] Dec 30: It came back. one %%job sold%%']); assert.match(broken(), /It came back/)
})
test('the last 14 runs stay, newest first', () => {
  for (let i = 0; i < 20; i++) closeNight(`run ${i}.`)
  const l = read().split('## Last runs')[1].trim().split('\n'); assert.equal(l.length, 14); assert.match(l[0], /: run 19\.$/)
})
test('a note somebody changed the headings of is left alone', () => {
  const was = read().replace('## Fixed', '## Done'); writeFileSync(LIST, was)
  assert.throws(() => closeNight('x', new Set()), /has no "Fixed" part/); assert.equal(read(), was)
})
