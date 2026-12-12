// P1152 — the old portal's service worker (/sw.js, vite-plugin-pwa until P662) must always get a
// real kill switch at /sw.js, and the new app must never register a worker again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'

const read = (p) => readFileSync(p, 'utf8')

test('public/sw.js is the kill switch: takes over, clears caches, unregisters, reloads tabs, no fetch handler', () => {
  const sw = read('public/sw.js')
  assert.match(sw, /skipWaiting\(\)/)
  assert.match(sw, /caches\.keys\(\)/)
  assert.match(sw, /caches\.delete\(/)
  assert.match(sw, /registration\.unregister\(\)/)
  assert.match(sw, /clients\.matchAll\(\{ type: 'window'/)
  assert.match(sw, /\.navigate\(tab\.url\)/)
  assert.doesNotMatch(sw, /addEventListener\(\s*['"]fetch['"]/)
  const code = sw.split('\n').filter((l) => !l.trim().startsWith('//')).join('\n')
  assert.doesNotMatch(code, /importScripts|precache|workbox/i)
})

test('vercel.json serves /sw.js as JavaScript that is never cached', () => {
  const v = JSON.parse(read('vercel.json'))
  const rule = v.headers.find((h) => h.source === '/sw.js')
  assert.ok(rule, 'no /sw.js header rule')
  const get = (k) => rule.headers.find((h) => h.key.toLowerCase() === k)?.value || ''
  assert.match(get('content-type'), /^application\/javascript/)
  assert.match(get('cache-control'), /no-store/)
  // index.html and app routes stay no-cache; built JS stays content-hashed under /assets/.
  assert.ok(v.headers.some((h) => h.source === '/index.html' && h.headers.some((x) => /no-cache/.test(x.value))))
})

test('the app never registers a service worker or brings back the PWA plugin', () => {
  const pkg = read('package.json')
  assert.doesNotMatch(pkg, /vite-plugin-pwa|workbox/)
  assert.doesNotMatch(read('vite.config.js'), /VitePWA|vite-plugin-pwa/)
  for (const f of ['index.html']) assert.doesNotMatch(read(f), /serviceWorker\.register|registerSW/)
  const walk = (d) => readdirSync(d).flatMap((n) => {
    const p = join(d, n)
    return statSync(p).isDirectory() ? walk(p) : [p]
  })
  const hits = walk('src')
    .filter((p) => /\.(jsx?|tsx?)$/.test(p) && !p.endsWith('p1152.test.js'))
    .filter((p) => /serviceWorker\.register|virtual:pwa-register/.test(read(p)))
  assert.deepEqual(hits, [])
})
