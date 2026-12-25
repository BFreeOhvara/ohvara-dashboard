// P1255 — Help on a signed-in account against a pretend server: every switch off, then every switch on. Nothing leaves this computer.
//   VITE_SUPABASE_URL=https://mock.supabase.co VITE_SUPABASE_ANON_KEY=mock-anon-key npx vite build --outDir <dir>   then   node scripts/p1255-real.mjs <dir>
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
const DIST = process.argv[2], PORT = 5256, SB = 'https://mock.supabase.co', ME = '11111111-1111-4111-8111-111111111111', T = 'bd8e5c95-dbef-46df-bc48-4bafbb1ce654', OTHER = '22222222-2222-4222-8222-222222222222'
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const site = createServer((q, s) => { let f = join(DIST, new URL(q.url, SB).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
const nowS = Math.floor(Date.now() / 1000), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const USER = { id: ME, aud: 'authenticated', role: 'authenticated', email: 'help@example.com', app_metadata: {}, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
const SESSION = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ME, role: 'authenticated', aal: 'aal1', exp: nowS + 36000, iat: nowS })}.mock`, refresh_token: 'mock', token_type: 'bearer', expires_in: 36000, expires_at: nowS + 36000, user: USER }
const PROFILE = { id: ME, role: 'agent', full_name: 'Help Tester', email: 'help@example.com', timezone: 'America/Chicago', is_active: true, billing_exempt: true, billing_status: 'active', terms_accepted_at: '2026-01-01T00:00:00Z' }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }
const SAVE = { on: true, leader_days: 3, saved: { n: 0, ap: 0 }, items: [], offers: [], away: [], ours: [] }
const rpcs = (who, on, other) => ({
  get_my_profile: () => PROFILE, my_push_settings: () => ({ push_on: false }), my_money_banner: () => null, my_agency: () => null, my_eterna_calls: () => null, save_team: () => null, team_tracker: () => null, team_page: () => null,
  my_team: () => (who === 'none' ? null : { leader: who === 'leader', team: { id: other ? OTHER : T, name: 'Test team', kind: 'house' }, member: who !== 'leader', teams: [] }),
  team_news_mine: () => (on ? { on: true, leader: who === 'leader', recruits_on: true, team: T, alerts_left: 1, discord: false, rows: [] } : { on: false }),
  athena_home: () => (on ? { on: true, voice_ok: false, voice_on: false, messages: [], actions: {}, todos: [], capped: false } : { on: false }), ideas_mine: () => (on && who === 'leader' ? [] : null),
  my_call_sheets: () => ({ on, servicing: false, sheets: [] }), my_old_policies: () => (on && who !== 'none' ? { on: true, items: [] } : null), save_mine: () => (on && who !== 'none' ? SAVE : null),
  my_next_step: () => ({ on: on && who === 'member' }), team_ai_home: () => ({ on: false }), team_ai_asks: () => null, team_asks_home: () => null,
  team_tracker_home: () => null,
})
const NEW = { none: ['sheet', 'quick', 'health', 'athena', 'athenaundo'], member: ['news', 'sheet', 'quick', 'health', 'athena', 'athenaundo', 'saving', 'oldpolicy', 'step'], leader: ['post', 'questions', 'portal', 'makeagent', 'sheet', 'quick', 'health', 'athena', 'athenaundo', 'ideas', 'savingteam', 'oldpolicy', 'quiet'] }
const EVERY = [...new Set(Object.values(NEW).flat())]
const b = await chromium.launch(); let bad = 0, n = 0; const asked = new Set()
const ok = (what, pass, more = '') => { n++; if (!pass) { bad++; console.log('BAD ', what, more) } }
const jobs = []
// other = any team but the test team: the same answers for the same switches
for (const other of [true, false]) for (const who of other ? ['member', 'leader'] : ['member', 'leader', 'none']) for (const on of [false, true]) for (const w of [1440, 390]) jobs.push(async () => {
  const at = `${who} ${on ? 'all on' : 'all off'} ${w}${other ? ' other team' : ''}`, RPC = rpcs(who, on, other), was = process.env.BEFORE && (other || who === 'none') // P1263: everyone has the new Help; BEFORE=1 checks the undo
  const c = await b.newContext({ viewport: { width: w, height: 860 }, isMobile: w < 800, hasTouch: w < 800 }); await c.addInitScript(v => localStorage.setItem('sb-mock-auth-token', JSON.stringify(v)), SESSION)
  const p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message)); p.setDefaultTimeout(12000)
  await p.route(`${SB}/**`, async r => {
    const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS })
    const u = new URL(q.url()), send = x => r.fulfill({ status: 200, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(x) })
    if (u.pathname.startsWith('/auth/')) return send(u.pathname.endsWith('/user') ? USER : {})
    const fn = u.pathname.split('/rpc/')[1]; if (!fn) return send((q.headers().accept || '').includes('object') ? PROFILE : [])
    asked.add(fn); if (fn === 'team_ask_home' || /ask/.test(fn)) return send(on && who === 'leader' ? { on: true, own: { quiet: [] }, asks: [] } : { on: false })
    return send(fn in RPC ? RPC[fn]() : [])
  })
  await p.goto(`http://127.0.0.1:${PORT}/agent${w < 800 ? '?s=help' : ''}`); if (w > 800) await p.click('.fx-rail [aria-label="Help and support"]')
  await p.waitForSelector('[data-help]'); await p.waitForTimeout(1800)
  const ids = await p.$$eval('[data-help]', l => l.map(e => e.dataset.help)), want = on ? NEW[who] : []
  if (was) {
    ok(`${at}: the seven from before`, ids.join() === [0, 1, 2, 3, 4, 5, 6].map(i => `before-${i}`).join(), ids.join()); ok(`${at}: no box`, await p.locator('[aria-label="Search help"]').count() === 0); ok(`${at}: no page errors`, !errs.length, errs.join(' | ').slice(0, 300))
    if (process.env.SHOTS) await p.screenshot({ path: join(process.env.SHOTS, `was-${who}-${w}.png`) })
    await p.goto(`http://127.0.0.1:${PORT}/agent${w < 800 ? '?s=search' : ''}`); if (w > 800) await p.click('.fx-rail [aria-label^="Search"]'); await p.fill(w > 800 ? '.fx-pal-in input' : 'input[aria-label^="Search pages"]', 'help'); await p.waitForTimeout(700)
    ok(`${at}: search has no answers`, await p.locator('[data-entry^="h-"]').count() === 0 && await p.locator('[data-entry="a-help"]').count() === 1)
    return c.close()
  }
  ok(`${at}: the new Help, none of the old`, await p.locator('[aria-label="Search help"]').count() === 1 && ids.length > 8 && !ids.some(x => x.startsWith('before-')), ids.join())
  ok(at, JSON.stringify(ids.filter(x => EVERY.includes(x)).sort()) === JSON.stringify([...want].sort()), `got ${ids.filter(x => EVERY.includes(x))}`)
  ok(`${at}: no page errors`, !errs.length, errs.join(' | ').slice(0, 300))
  await c.close()
})
await Promise.all(Array.from({ length: 4 }, async () => { while (jobs.length) { try { await jobs.shift()() } catch (e) { ok('step ran', false, e.message.slice(0, 300)) } } }))
console.log(`${n - bad} of ${n}`); if (process.env.SHOW) console.log([...asked].sort().join(' ')); await b.close(); site.close(); process.exit(bad ? 1 : 0)
