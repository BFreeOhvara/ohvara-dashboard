// P1269: what goes on the web is the copy, says so on every page, and can't reach live. No network, no database.
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { COPY, COPY_URL, LIVE } from './db.mjs'
import { dress, readNews } from './web.mjs'

const jwt = ref => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ iss: 'supabase', ref, role: 'anon' })).toString('base64url')}.x`
const site = html => { const d = mkdtempSync(join(tmpdir(), 'web-test-')); writeFileSync(join(d, 'index.html'), html); return d }
const page = '<!doctype html><html><head><title>x</title></head><body class="a"><div id="root"></div></body></html>'

test('the site carries the bar, stays out of search and can only talk to the copy', () => {
  const d = site(page)
  try {
    for (let i = 0; i < 2; i++) dress(d, { url: COPY_URL, anon: jwt(COPY), code: 'abc123' })   // twice: the bar is there once
    const html = readFileSync(join(d, 'index.html'), 'utf8'), front = readFileSync(join(d, 'copy.html'), 'utf8'), conf = JSON.parse(readFileSync(join(d, 'vercel.json'), 'utf8'))
    assert.equal(html.split('id="copy-bar"').length, 2); assert.match(html, /<body class="a"><style>.*Test copy, made-up people/s); assert.match(html, /noindex/)
    assert.ok(front.includes(`'${COPY_URL}'`) && front.includes("'abc123'") && !/__[A-Z]+__/.test(front) && !front.includes(LIVE))
    const last = conf.headers.at(-1), h = Object.fromEntries(last.headers.map(x => [x.key, x.value]))
    assert.equal(last.source, '/(.*)'); assert.match(h['X-Robots-Tag'], /noindex/)
    const to = /connect-src ([^;]*)/.exec(h['Content-Security-Policy'])[1]
    assert.equal(to, `'self' data: blob: https://${COPY}.supabase.co wss://${COPY}.supabase.co`)
    assert.equal(conf.rewrites[0].source, '/copy'); assert.equal(conf.buildCommand, null)
  } finally { rmSync(d, { recursive: true, force: true }) }
})
test('a build or key that points at live never goes up', () => {
  const d = site(page), bad = site(page.replace('x</title>', `${LIVE}</title>`))
  try {
    assert.throws(() => dress(d, { url: `https://${LIVE}.supabase.co`, anon: jwt(COPY), code: 'a' }), /LIVE Ohvara/)
    assert.throws(() => dress(d, { url: COPY_URL, anon: jwt(LIVE), code: 'a' }), /LIVE Ohvara/)
    assert.throws(() => dress(bad, { url: COPY_URL, anon: jwt(COPY), code: 'a' }), /still points at live/)
  } finally { for (const x of [d, bad]) rmSync(x, { recursive: true, force: true }) }
})
test("the front door refuses any database but the copy's, and stays out of the folder live is deployed from", async () => {
  const { existsSync } = await import('node:fs'), s = readFileSync(new URL('./front/index.ts', import.meta.url), 'utf8')
  assert.ok(s.includes(`const COPY = '${COPY}'`)); assert.ok(s.indexOf('if (!isCopy) return') < s.indexOf('createClient(url')); assert.ok(!s.includes(LIVE)); assert.ok(!/'test\.agent/.test(s))   // it sees sample info, so a bot would be testing nothing
  assert.ok(!existsSync(new URL('../../supabase/functions/copy-front', import.meta.url)))
})
test("what's new needs every part, and a link to the change", () => {
  const n = { prompt: '1300', title: 'A', changed: 'B', who: 'Agent', steps: 'C', should: 'D', link: 'https://github.com/BFreeOhvara/ohvara-dashboard/commit/abc' }
  assert.equal(readNews(JSON.stringify(n)).length, 1); assert.equal(readNews(JSON.stringify([n, n])).length, 2)
  assert.throws(() => readNews(JSON.stringify({ ...n, should: ' ' })), /has no should/); assert.throws(() => readNews(JSON.stringify({ ...n, link: 'https://evil.com/x' })), /change in the code/)
})
test('a bot that wakes while a builder has the copy is told to come back, but only when there is something to do', () => {
  const s = readFileSync(new URL('./front/index.ts', import.meta.url), 'utf8'), at = t => { const i = s.indexOf(t); assert.ok(i > 0, t); return i }
  assert.ok(at("say('Nothing new.") < at("copy.from('turn')")); assert.ok(at('say(`Busy.') < at('new. Do the first one')); assert.match(s, /< 600e3/); assert.match(s, /grok bots/i)   // the same 10 minutes as turn.mjs
})
