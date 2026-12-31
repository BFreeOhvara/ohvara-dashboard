// P1288 — what the walks on the TEST COPY share: signed-in people, their own web server for dist-copy, and pages.
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { change, keys, onlyOnCopy } from './copy/db.mjs'
import { signIn } from './copy/load.mjs'
import { NAME, SECRET, U, mail } from './p1288-seed.mjs'

export const k = await keys(); onlyOnCopy('This walk', k.url, k.service)
export const S = {}, sleep = ms => new Promise(r => setTimeout(r, ms))
let n = 0, bad = 0
export const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m)?.slice(0, 1200)) } return p }
export const score = () => `${n} checks, ${bad} bad`
const MAIL = { ta: 'test.agent@ohvara.internal', va: 'va@ohvara.internal', ada: 'admin@ohvara.internal', casey: 'test-leader-2@ohvara.internal' }
export async function signAll(who) { for (const w of who) S[w] = await signIn(MAIL[w] || mail(w)) }
export const ask = async (w, path, { method = 'POST', body = {}, more = 2 } = {}) => {
  const r = await fetch(`${k.url}/${path}`, { method, headers: { apikey: k.anon, ...(w ? { Authorization: `Bearer ${S[w].access_token}` } : {}), 'Content-Type': 'application/json' }, ...(method === 'GET' ? {} : { body: JSON.stringify(body) }) }), t = await r.text()
  let j; try { j = JSON.parse(t) } catch { j = t }
  if (j?.code === '57014' && more) { await sleep(3000); return ask(w, path, { method, body, more: more - 1 }) }
  return { status: r.status, j }
}
export const rpc = (w, fn, a) => ask(w, `rest/v1/rpc/${fn}`, { body: a || {} })
// the same words whoever asked: their own id, name and address read as "me"
export const plain = (w, t) => [[U[w], 'ME'], [mail(w), 'MY EMAIL'], [NAME[w], 'MY NAME'], [NAME[w].split(' ')[0], 'MY NAME']].reduce((s, [a, b]) => s.replaceAll(a, b), t)
export { NAME, SECRET, U, change, mail }

const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.json': 'application/json' }
export function serve(DIST, PORT) {
  const WEB = `http://127.0.0.1:${PORT}`
  const s = createServer((q, r) => { let f = join(DIST, new URL(q.url, WEB).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); r.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f)) }).listen(PORT)
  return { WEB, stop: () => s.close() }
}
export async function open(b, WEB, w, W, theme, path, before) {
  const phone = W < 768, c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, timezoneId: 'America/Chicago', permissions: ['clipboard-read', 'clipboard-write'] })
  await c.addInitScript(([a, v, t]) => { if (top === window && !localStorage.getItem(a)) { localStorage.setItem('ohvara-keep-signed-in', '1'); localStorage.setItem(a, v) } localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) }, [`sb-${new URL(k.url).hostname.split('.')[0]}-auth-token`, JSON.stringify(S[w]), theme])
  await before?.(c); const p = await c.newPage(); p.setDefaultTimeout(30000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.asked = []
  const ours = r => /\/(rest|functions)\/v1\//.test(r.url()) && !/presence_ping|agents_live|team_live|client_error_log/.test(r.url()); p.open_ = 0; p.on('request', r => { if (ours(r)) p.open_++ }); for (const e of ['requestfinished', 'requestfailed']) p.on(e, r => { if (ours(r)) p.open_-- })
  p.on('response', async r => { const u = r.url(); if (!/\/(rest|functions|storage|auth)\/v1\//.test(u) || r.request().method() === 'OPTIONS') return; const x = { m: r.request().method(), u: u.split('/v1/')[1].split('?')[0], s: r.status() }; if (x.s >= 400) x.t = (await r.text().catch(() => '')).slice(0, 220); p.asked.push(x) })
  await p.goto(WEB + path); return p
}
export async function settle(p, ms = 25000) {   // the copy is one small database: wait for the page, not for the clock
  const end = Date.now() + ms, still = () => { const t = document.body.innerText.trim(); return !t || /^Loading$/.test(t) || [...document.querySelectorAll('.lw, [aria-busy="true"], .sk, .skeleton, .fx-skel')].some(e => e.getClientRects().length) }
  let calm = 0; while (Date.now() < end) { calm = (await p.evaluate(still).catch(() => true)) || p.open_ > 0 ? 0 : calm + 1; if (calm > 2) return true; await p.waitForTimeout(150) }
  return false
}
export const lines = p => p.evaluate(() => document.body.innerText.split('\n').map(x => x.replace(/\s+/g, ' ').trim()).filter(Boolean))
// what one has and the other doesn't, counted
export const apart = (a, b) => { const m = new Map(); a.forEach(x => m.set(x, (m.get(x) || 0) + 1)); const more = []; b.forEach(x => { const c = m.get(x) || 0; if (c) m.set(x, c - 1); else more.push(x) }); return { gone: [...m].flatMap(([x, c]) => Array(c).fill(x)), more } }
