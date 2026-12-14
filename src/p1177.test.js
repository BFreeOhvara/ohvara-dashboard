// P1177 — the app is offered inside the portal only, and a computer's pop-up switches between two QR codes.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { STORES } from './lib/appStores.js'

const read = p => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8')

test('the sign-in and invite frame has no app link', () => {
  const f = read('src/components/auth/SignInFrame.jsx')
  assert.doesNotMatch(f, /ohvara\.com\/app|lg-getapp|Get the phone app<\/a>/)
})

test('the pop-up: iPhone first, one scan line each, no store button on a computer', () => {
  assert.deepEqual(STORES.map(s => [s.key, s.sub]), [['ios', 'iPhone'], ['android', 'Android']])
  assert.match(STORES[0].scan, /iPhone camera to open the App Store/)
  assert.match(STORES[1].scan, /Android camera to join and install/)
  const f = read('src/template/TemplateFrame.jsx')
  const app = f.slice(f.indexOf('export function GetApp('), f.indexOf('// Help and support: where to ask'))
  assert.equal(app.match(/openExternal\(/g).length, 1, 'the phone button is the only one that opens a link')
  assert.match(app, /phone \? \(\s*<button[^\n]*openExternal/)
  assert.match(app, /<Seg label="Your phone"/)
})

test('each code has its own target: the App Store listing and the join-and-install page', () => {
  const cfg = JSON.parse(read('public/app/config.json'))
  assert.match(cfg.ios, /^https:\/\/apps\.apple\.com\/.+id6824336893$/)
  assert.equal(cfg.android, 'https://ohvara.com/app?os=android')
})
