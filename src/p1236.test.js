// P1236 — inside the portal no page says "Loading…": the page is already there (lib/keep.js, hooks/useWarmTabs.js) or
// the logo sits in the middle of the open space (components/shared/Loader.jsx LogoWait). Standing design rule: DESIGN.md.
import { test, beforeEach } from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { keptSnap, readKept, putKept, apiKey, isHiccup, watchKept, _resetKeepForTests } from './lib/keep.js'
import { switchAccount, _resetScopeForTests } from './lib/accountScope.js'

const SRC = dirname(fileURLToPath(import.meta.url))
const read = p => readFileSync(resolve(SRC, p), 'utf8')

// Every file the app really uses, from main.jsx (a page added later is in here as soon as it is imported).
function appFiles() {
  const seen = new Set(), todo = [resolve(SRC, 'main.jsx')]
  const find = (from, spec) => ['', '.js', '.jsx', '/index.js', '/index.jsx'].map(e => resolve(dirname(from), spec) + e).find(p => existsSync(p) && statSync(p).isFile())
  while (todo.length) {
    const f = todo.pop()
    if (seen.has(f)) continue
    seen.add(f)
    if (!/\.jsx?$/.test(f)) continue
    for (const m of readFileSync(f, 'utf8').matchAll(/(?:from|import)\s*\(?\s*['"](\.[^'"]+)['"]/g)) { const p = find(f, m[1]); if (p) todo.push(p) }
  }
  return [...seen].filter(f => /\.jsx?$/.test(f))
}
// "Loading…", "Loading your clients…", "Loading..." as words on the screen (comments don't count).
const PLAIN = /Loading(?: [\w'’ ]+)?(?:…|\.\.\.|&hellip;)/
const bare = s => s.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '').replace(/\s\/\/ .*$/gm, '')

test('no page prints plain "Loading…": use <LogoWait /> (or <SoftLine /> for one number)', () => {
  const files = appFiles()
  assert.ok(files.length > 400, 'the walk found the app')
  const bad = files.flatMap(f => bare(readFileSync(f, 'utf8')).split('\n').filter(l => PLAIN.test(l)).map(l => `${relative(SRC, f)}: ${l.trim().slice(0, 120)}`))
  assert.deepEqual(bad, [])
})

test('the check itself catches the old ways of writing it', () => {
  for (const s of ['<p>Loading…</p>', "busy ? 'Loading your clients…' : x", 'Loading...', 'Loading Stripe\'s secure form…']) assert.match(s, PLAIN)
  assert.doesNotMatch('<span className="lw-sr">Loading</span>', PLAIN)
})

test('one mark, drawn from loader.js, with no ground, box or word; 300 ms, 10 s, one at a time', () => {
  const jsx = read('components/shared/Loader.jsx'), lib = read('lib/loader.js'), css = read('../index.html')
  assert.match(jsx, /d=\{MARK_BODY\}[\s\S]*d=\{MARK_WING\}/)
  assert.doesNotMatch(jsx, /M54 352|M73 296/)
  assert.match(jsx, /<span className="lw-sr">Loading<\/span>/)
  assert.match(lib, /WAIT_MS = 300/)
  assert.match(lib, /GIVE_UP_MS = 10000/)
  assert.match(lib, /w\.shown = w === win/)
  const lw = css.split('\n').filter(l => /^\s*(:root\[data-theme="light"\] )?\.lw\{/.test(l)).join('\n')
  assert.ok(lw)
  assert.doesNotMatch(lw, /background|border|box-shadow|backdrop/)
  assert.match(css, /prefers-reduced-motion:reduce\)\{[^\n]*:is\(#lw,\.lw\):is\(\.is-on,\.lw-ghost\) \.olw\{animation:none!important\}/)
  assert.doesNotMatch(css, /reduce\)\{[^\n]*\.lw [^}]*ol-track/)
})

const tick = () => new Promise(r => setTimeout(r, 0))
beforeEach(() => { _resetKeepForTests(); _resetScopeForTests() })
const as = uid => switchAccount(uid, { local: null, session: null })

test('kept data: there at once on the way back, refreshed in place', async () => {
  as('nate')
  await readKept('team', async () => ({ n: 1 }))
  assert.deepEqual(keptSnap('team').data, { n: 1 })
  let go
  const p = readKept('team', () => new Promise(r => { go = r }))
  assert.deepEqual(keptSnap('team').data, { n: 1 }, 'the page stays while it asks again')
  await tick(); go({ n: 2 }); await p
  assert.deepEqual(keptSnap('team').data, { n: 2 })
})

test('kept data never crosses users, even for a read that finishes after the switch', async () => {
  as('nate')
  await readKept('team', async () => 'nate’s team')
  let go
  const late = readKept('team', () => new Promise(r => { go = r }))
  await tick()
  let told = 0
  watchKept('team', () => { told++ })
  as('test-agent')
  assert.equal(keptSnap('team').data, null)
  assert.ok(told > 0, 'a page still open hears about it')
  go('nate’s team, late'); await late
  assert.equal(keptSnap('team').data, null)
  await readKept('team', async () => 'test agent’s team')
  assert.equal(keptSnap('team').data, 'test agent’s team')
  as(null)
  assert.equal(keptSnap('team').data, null, 'signed out: gone')
})

test('two askers share one read; a change asks again and the newest answer wins', async () => {
  as('nate')
  let asked = 0
  await Promise.all([readKept('mine', async () => ++asked), readKept('mine', async () => ++asked)])
  assert.equal(asked, 1)
  let slow
  const old = readKept('mine', () => new Promise(r => { slow = r }))
  await tick()
  await readKept('mine', async () => 'after the change', { fresh: true })
  slow('before the change'); await old
  assert.equal(keptSnap('mine').data, 'after the change')
  putKept('mine', 'saved')
  assert.equal(keptSnap('mine').data, 'saved')
})

test('a dropped connection keeps the page; the server saying no takes it away', async () => {
  as('nate')
  await readKept('page', async () => 'team')
  await readKept('page', async () => { throw new Error('TypeError: Failed to fetch') })
  assert.equal(keptSnap('page').data, 'team')
  await readKept('page', async () => { throw new Error('Only a Team Leader can see this.') })
  assert.equal(keptSnap('page').data, null)
  assert.equal(keptSnap('page').error, 'Only a Team Leader can see this.')
  assert.ok(isHiccup('NetworkError when attempting to fetch resource.') && isHiccup('canceling statement due to statement timeout'))
  assert.ok(!isHiccup('Your team is off right now'))
})

test('the sample api and the real one never share an answer', () => {
  const real = {}, sample = {}
  assert.notEqual(apiKey(real, 'recruits'), apiKey(sample, 'recruits'))
  assert.equal(apiKey(real, 'recruits'), apiKey(real, 'recruits'))
})

test('every role loads its other tabs quietly once the portal is open', () => {
  for (const [f, w] of [['template/TemplateFrame.jsx', 'WarmAgent'], ['template/m/MobileFrame.jsx', 'WarmAgent'], ['template/ful/FulFrame.jsx', 'WarmFul'], ['template/m/va/VaApp.jsx', 'WarmFul'], ['adminshell/AdminShell.jsx', 'WarmAdmin']]) assert.match(read(f), new RegExp(`<${w}\\b`))
})
