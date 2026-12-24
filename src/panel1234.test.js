import { test, before, after } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { JSDOM } from 'jsdom'

// P1234: after a leader sent someone's page, opening that person crashed the whole page: the server answers info: null until
// they agree, and the sample never had. So this opens the real page with the server's own answers, word for word from the
// database test (supabase/tests/p1234_my_path.sql, "shape:"), which fails if the server ever answers differently.
const sql = readFileSync(new URL('../supabase/tests/p1234_my_path.sql', import.meta.url), 'utf8')
const shape = k => JSON.parse(new RegExp(`'(\\{.*\\})'::jsonb, .*-- shape:${k}\\b`).exec(sql)[1].replaceAll("''", "'"))
const SHAPES = ['sent', 'opened', 'agreed', 'expired', 'unsent']

let vite, React, root, act, Agents, Router, withPaths, dom, sent, loads
const keep = {}
before(async () => {
  dom = new JSDOM('<!doctype html><div id="root"></div>', { url: 'https://portal.test/agent/team?tab=agents', pretendToBeVisual: true })
  const w = dom.window
  w.matchMedia = () => ({ matches: true, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
  w.HTMLElement.prototype.scrollIntoView = () => {}
  const none = class { observe() {} unobserve() {} disconnect() {} }
  for (const [k, v] of Object.entries({ window: w, document: w.document, navigator: w.navigator, localStorage: w.localStorage, sessionStorage: w.sessionStorage, location: w.location, history: w.history, HTMLElement: w.HTMLElement, Element: w.Element, Node: w.Node, Event: w.Event, CustomEvent: w.CustomEvent, MutationObserver: w.MutationObserver, getComputedStyle: w.getComputedStyle, matchMedia: w.matchMedia, requestAnimationFrame: w.requestAnimationFrame, cancelAnimationFrame: w.cancelAnimationFrame, ResizeObserver: none, IntersectionObserver: none, BroadcastChannel: undefined, IS_REACT_ACT_ENVIRONMENT: true })) {
    keep[k] = Object.getOwnPropertyDescriptor(globalThis, k); Object.defineProperty(globalThis, k, { value: v, configurable: true, writable: true })
  }
  React = await import('react'); act = React.act
  const { createServer } = await import('vite')
  const react = (await import('@vitejs/plugin-react')).default
  vite = await createServer({ configFile: false, plugins: [react()], server: { middlewareMode: true, hmr: false, ws: false, watch: null }, appType: 'custom', logLevel: 'error', optimizeDeps: { noDiscovery: true }, define: { __APP_BUILD__: '"test"', 'import.meta.env.VITE_SUPABASE_URL': '"https://db.test"', 'import.meta.env.VITE_SUPABASE_ANON_KEY': '"test"' } })
  Agents = (await vite.ssrLoadModule('/src/template/Agents1244.jsx')).default
  withPaths = (await vite.ssrLoadModule('/src/lib/path1234.js')).withPaths
  Router = (await import('react-router-dom')).MemoryRouter
})
after(async () => { if (root) await act(async () => root.unmount()); await vite?.close(); dom?.window.close(); for (const [k, d] of Object.entries(keep)) { if (d) Object.defineProperty(globalThis, k, d); else delete globalThis[k] } })

const DB = () => ({ me: 'l1', leaders: [{ id: 'l1', name: 'Tess Leader' }], rules: {}, imports: {}, people: [{ id: 'p1', name: 'Kay Test', step: 'studying', step_at: '2026-12-20T15:00:00Z', email: 'saved@example.invalid', phone: null, dates: {}, done: {}, carriers: null, training: [], log: null, sales: null, stats: null, npn: null, out: null, blocker: null }] })
// Opens the list the way the Agents page does, then taps the person.
async function open(paths, people) {
  const { buildRows, countRows } = await vite.ssrLoadModule('/src/lib/tracker1223.js')
  const { createRoot } = await import('react-dom/client')
  const data = withPaths({ ...DB(), ...(people && { people }), paths })
  const rows = buildRows(data.people, data.rules)
  sent = []; loads = 0
  const tr = { on: true, data, rows, counts: countRows(rows), error: null, reload: async () => { loads++ }, api: { change: async () => {}, path: { send: async (id, o) => { sent.push([id, o]); return { sent: true, email: o.email } } } } }
  const el = document.getElementById('root'); if (root) await act(async () => root.unmount())
  root = createRoot(el, { onCaughtError: () => {} })
  await act(async () => root.render(React.createElement(Router, { initialEntries: ['/agent/team?tab=agents'] }, React.createElement(Agents, { tr, real: true, house: true }))))
  await act(async () => document.querySelector('[data-person="p1"]').click())
  return document.querySelector('[data-tracker-person="p1"]')
}
const click = async q => { const b = typeof q === 'string' ? document.querySelector(q) : q; assert.ok(b, `no ${q}`); await act(async () => b.click()) }
const words = { sent: /not opened yet/, opened: /Opened/, agreed: /Fill out the Eterna invite/, expired: /The link ran out/, unsent: /The email didn’t go out.*We tried k@example\.invalid/ }

for (const k of SHAPES) test(`the page opens: ${k}`, async () => {
  const panel = await open({ p1: shape(k) })
  assert.ok(panel, 'the person’s page is open')
  assert.equal(document.querySelectorAll('[data-part-failed], [role="alert"]').length, 0)
  const own = panel.querySelector('[data-their-path="sent"]')
  assert.match(own.textContent, words[k])
  assert.equal(/hasn’t agreed/.test(own.textContent), false)
  assert.equal(!!own.querySelector('[data-copy-info]'), k === 'agreed')
  assert.equal(/Copy link/.test(own.textContent), k !== 'expired')
  assert.equal(/Sent /.test(own.textContent), k === 'sent')
  if (k === 'unsent') { await click('[data-path-again]'); assert.deepEqual(sent, []); assert.equal(document.querySelector('[data-path-email]').value, 'k@example.invalid') }
  if (k === 'agreed') { await click('[data-copy-info]'); assert.match(own.textContent, /Kay hasn’t added it/) }
  if (k === 'expired') { await click('[data-path-again]'); assert.deepEqual(sent, [['p1', { email: 'k@example.invalid', replace: false }]]) }
})

test('every field the server can leave empty, one at a time and all at once', async () => {
  const full = { ...shape('agreed'), said: 'passed', course: { src: 'self', at: '2026-12-23T22:00:00Z', list: [{ n: 1, start: '2026-12-22', end: null }] }, files: [{ id: 'f1', kind: 'License receipt', at: '2026-12-23T22:00:00Z' }] }
  const none = [...Object.keys(full).filter(k => k !== 'path_link').map(k => ({ ...full, [k]: null })), ...['opened_at', 'mailed', 'token', 'email', 'reminders', 'sent_at'].map(k => ({ ...full, path_link: { ...full.path_link, [k]: null } }))]
  for (const x of [full, ...none, Object.fromEntries(Object.keys(full).map(k => [k, null]))]) {
    const panel = await open({ p1: x })
    assert.ok(panel?.querySelector('[data-their-path]'), JSON.stringify(x))
    assert.equal(document.querySelector('[data-part-failed]'), null, JSON.stringify(x))
  }
})

test('the first send stops at the email box and sends what the leader left in it', async () => {
  await open({})
  await click('[data-path-send]')
  assert.deepEqual(sent, [], 'nothing sent on the first tap')
  const box = document.querySelector('[data-path-email]')
  assert.equal(box.value, 'saved@example.invalid')
  await act(async () => { Object.getOwnPropertyDescriptor(dom.window.HTMLInputElement.prototype, 'value').set.call(box, 'right@example.invalid'); box.dispatchEvent(new dom.window.Event('input', { bubbles: true })) })
  await click('.c34-ask button[type="submit"]')
  assert.deepEqual(sent, [['p1', { email: 'right@example.invalid', replace: false }]])
  assert.equal(loads, 1)
})

test('one part that fails says so in its own place; the rest of the page and the list stay', async () => {
  const say = console.error; console.error = () => {}
  try {
    const panel = await open({ p1: { ...shape('sent'), files: [null] } })
    assert.deepEqual([...document.querySelectorAll('[data-part-failed]')].map(e => e.dataset.partFailed), ['their own page'])
    assert.match(panel.querySelector('[data-part-failed]').textContent, /We couldn’t load this part/)
    for (const s of ['#t23-needs', '#t23-hand', '#t23-notes', '.t23-path']) assert.ok(panel.querySelector(s), s)
    assert.ok(document.querySelector('[data-tab="agents"] [data-person="p1"]'), 'the Agents list is still there')
    // and when the whole person can’t be read: only their drawer says so
    await open({}, [{ ...DB().people[0], phone: { toString: null } }])
    assert.deepEqual(document.querySelectorAll('[data-tracker-person]').length, 0)
    assert.match(document.querySelector('.tp-layer').textContent, /Kay Test.*We couldn’t load this part/s)
    assert.ok(document.querySelector('[data-tab="agents"] [data-person="p1"]'))
  } finally { console.error = say }
})
