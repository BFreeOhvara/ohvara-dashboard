// P1231 — Activity on real data, signed in, against a pretend server on this computer (nothing leaves it):
// what the page asks for, paging, folds, filters, person, Undo, links, a failed load. node scripts/p1231-real.mjs [outDir]
import { mkdirSync } from 'node:fs'
import { createServer } from 'vite'
import { chromium } from 'playwright'
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 100000).unref()
const OUT = process.argv[2]; if (OUT) mkdirSync(OUT, { recursive: true })
const SB = 'https://mock.supabase.co', PORT = 5390
process.env.VITE_SUPABASE_URL = SB; process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const ME = '11111111-1111-4111-8111-111111111111', ANA = '22222222-2222-4222-8222-222222222222', L = 'a0000001-0000-4000-8000-000000000001', ACT = 'a0000001-0000-4000-8000-0000000000a1'
const now = Math.floor(Date.now() / 1000), b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url')
const JWT = `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ME, role: 'authenticated', aal: 'aal1', exp: now + 36000, iat: now })}.mock`
const SESSION = { access_token: JWT, refresh_token: 'r', token_type: 'bearer', expires_in: 36000, expires_at: now + 36000, user: { id: ME, aud: 'authenticated', role: 'authenticated', email: 't@example.com', app_metadata: {}, user_metadata: {}, created_at: new Date(0).toISOString() } }
const H = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*', 'content-type': 'application/json' }
const GROUP = { lead_in: 'leads', booked: 'leads', dialer: 'calls', text_auto: 'texts', athena: 'athena', deal: 'team', tracker_step: 'recruiting', plan: 'billing' }

function rowsFor(role) {
  const r = [], at = m => new Date(Date.now() - m * 60000).toISOString()
  const add = (m, kind, who, what, x = {}) => r.push({ id: 9000 - r.length, at: at(m), kind, who, what, by: ME, by_name: 'Test Person', agent: ME, ...x })
  add(1, 'booked', 'Dana Example', 'Appointment booked', { lead: L, meta: { when: at(-1500) } })
  add(2, 'dialer', 'Dialer', '', { meta: { calls: 48, connected: 6, booked: 1, secs: 4320, link: 'dialer' } })
  add(3, 'text_auto', 'Dana Example', 'Welcome text sent', { n: 9, x: 4 })
  if (role !== 'agent') {
    add(4, 'athena', 'Jasmine Example', 'Exam booked → Passed', { agent: undefined, undo: ACT, said_name: 'Test Person', meta: { said: 'She passed', link: 'team:tracker' } })
    add(5, 'booked', 'Sam Client', 'Appointment booked', { agent: ANA, by: ANA, by_name: 'Ana Agent', ...(role === 'admin' ? { lead: L } : {}) })
    add(6, 'deal', 'Ana Agent', 'Deal posted on WhatsApp · Americo, Term · $1,284 AP', { agent: undefined, by: undefined, by_name: undefined, meta: { link: 'team:agents' } })
  }
  add(7, 'plan', 'Your plan', 'Changed to Growth', { meta: { link: 'billing' } })
  for (let i = 0; i < 110; i++) add(60 * 26 + i * 45, 'lead_in', `Person ${i}`, 'New lead', { lead: L })
  return r
}
const server = await createServer({ server: { port: PORT, strictPort: true, fs: { strict: false } }, logLevel: 'error', cacheDir: 'node_modules/.vite-p1231r' })
await server.listen()
const b = await chromium.launch(); let bad = 0
const ok = (n, p, i = '') => { if (!p) bad++; console.log(`${p ? 'ok  ' : 'BAD '} ${n} ${i}`) }
async function run(role, phone) {
  const n = `${role}-${phone ? 'phone' : 'desktop'}`, all = rowsFor(role); let undone = false, fail = 0; const calls = [], other = new Set(), errs = []
  const c = await b.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: phone, hasTouch: phone, timezoneId: 'Europe/London' })
  await c.addInitScript(s => { localStorage.setItem('sb-mock-auth-token', JSON.stringify(s)); localStorage.setItem('ohvara-theme', 'dark') }, SESSION)
  const p = await c.newPage(); p.setDefaultTimeout(25000); p.on('pageerror', e => errs.push(e.message))
  const profile = { id: ME, role: role === 'admin' ? 'admin' : 'agent', full_name: 'Test Person', email: 't@example.com', timezone: 'America/Chicago', is_active: true, billing_exempt: true, billing_status: 'active', is_test: false, app_arrived_at: new Date(0).toISOString(), onboarded_at: new Date(0).toISOString() }
  await p.route('**/*', r => { const u = new URL(r.request().url()); return u.host === `localhost:${PORT}` || u.host === 'mock.supabase.co' || !u.protocol.startsWith('http') ? r.fallback() : r.abort() })
  await p.route(`${SB}/**`, async r => {
    const q = r.request(), path = new URL(q.url()).pathname, send = (v, status = 200) => r.fulfill({ status, headers: H, body: JSON.stringify(v) })
    if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: H })
    const fn = path.match(/^\/rest\/v1\/rpc\/(.+)/)?.[1], a = fn ? q.postDataJSON() || {} : null
    if (fn === 'get_my_profile') return send(profile)
    if (fn === 'my_team') return send(role === 'leader' ? { team: { id: 't1', name: 'House', kind: 'house', leader: 'Test' }, leader: true, owner: true, led_team: 't1' } : { team: null, leader: false })
    if (fn?.startsWith('activity_') || fn === 'team_ai_undo') calls.push([fn, a])
    if (fn === 'activity_view') return send({ scope: role, me: ME, people: role === 'agent' ? [] : [{ id: ANA, name: 'Ana Agent' }], athena: role !== 'agent', ai: role === 'leader' ? 'Athena' : null, first: new Date(Date.now() - 6 * 864e5).toISOString().slice(0, 10) })
    if (fn === 'activity_day') return send({ leads: 2, calls: 1, texts: 9, billing: 1, ...(role !== 'agent' ? { team: 1, athena: 1 } : {}) })
    if (fn === 'activity_roll') return send(Array.from({ length: 9 }, (_, i) => ({ id: 100 + i, at: all[2].at, kind: 'text_auto', who: `Person ${i % 4}`, what: 'Reminder text sent', by: ME, by_name: 'Test Person', agent: ME, lead: L })))
    if (fn === 'team_ai_undo') { undone = true; return send({ ok: true, say: 'Undone' }) }
    if (fn === 'activity_feed') {
      if (fail-- > 0) return send({ message: 'boom', code: 'XX000' }, 500)
      const l = all.map(x => (undone && x.undo ? { ...x, undo: undefined, meta: { ...x.meta, undone: true } } : x)).filter(x => (!a.p_group || GROUP[x.kind] === a.p_group) && (!a.p_who || x.by === a.p_who) && (!a.p_before_id || x.id < a.p_before_id))
      return send({ rows: l.slice(0, a.p_limit), more: l.length > a.p_limit })
    }
    if (fn) { other.add(fn); return send(null) }
    return send((q.headers().accept || '').includes('pgrst.object') ? null : path.startsWith('/rest/') ? [] : {})
  })
  await p.goto(`http://localhost:${PORT}${role === 'admin' ? '/admin/activity' : '/agent/activity'}`)
  try { await p.waitForSelector('[data-activity] .a31-li') } catch { ok(`${n} opens`, false, `${p.url()} ${(await p.innerText('body')).slice(0, 300)} ${errs.join(' | ')}`); return c.close() }
  await p.waitForTimeout(900); if (OUT) await p.screenshot({ path: `${OUT}/real-${n}.png` })
  const text = await p.locator('[data-activity]').innerText()
  ok(`${n} right view`, await p.locator(`[data-activity="${role}"]`).count() === 1)
  ok(`${n} Dialer row`, text.includes('48 calls, 6 connected, 1 booked · 1 h 12 min')); ok(`${n} fold`, text.includes('9 automatic texts') && text.includes('sent to 4 people'))
  const mine = new Date(all[0].at).toLocaleTimeString('en-US', { timeZone: 'America/Chicago', hour: 'numeric', minute: '2-digit' })
  ok(`${n} their own time zone, not the browser's`, text.replace(/\u202f/g, ' ').includes(mine), mine)
  ok(`${n} team filters`, (await p.locator('[data-filter="recruiting"], .a31-pills :text("Recruiting")').count() > 0 || phone) === (role !== 'agent' || phone))
  await p.locator('[data-roll]').first().click(); await p.waitForSelector('.a31-more .a31-li'); ok(`${n} fold opens`, await p.locator('.a31-more .a31-li').count() === 9); await p.locator('[data-roll]').first().click()
  if (role !== 'agent') {
    ok(`${n} Athena, for whom, what they said`, /Athena for/.test(text) && text.includes('You said “She passed”'))
    const links = await p.locator('.a31-li', { hasText: 'Sam Client' }).locator('a').count(); ok(`${n} teammate's lead ${role === 'admin' ? 'opens for an admin' : 'has no link'}`, links === (role === 'admin' ? 1 : 0))
    await p.locator('.a31-undo').click(); await p.waitForSelector('.a31-undone'); ok(`${n} Undo calls the server and stays undone`, calls.some(([f, a]) => f === 'team_ai_undo' && a.p_action === ACT))
  }
  const href = await p.locator('.a31-li', { hasText: 'Dana Example' }).first().locator('a').getAttribute('href'); ok(`${n} link`, href === (role === 'admin' ? `/admin/inbounds/${L}` : `/agent/inbounds/${L}`), href)
  fail = 4; const end = () => p.evaluate(() => { let e = document.querySelector('.a31-load'); e.scrollIntoView() })
  await end(); await p.waitForSelector('text=Couldn’t load more', { timeout: 20000 }); ok(`${n} a failed page says so`, true)
  fail = 0; await p.locator('text=Try again').click()
  for (let i = 0; i < 25 && !(await p.locator('text=That’s everything').count()); i++) { await end(); await p.waitForTimeout(250) }
  const rows = await p.locator('.a31-li:not(.is-sub)').count(); ok(`${n} scrolls to the end, nothing twice`, rows === all.length, `${rows} of ${all.length}`)
  if (!phone) {
    await p.locator('[data-filter="calls"]').click(); await p.waitForFunction(() => document.querySelectorAll('.a31-li').length === 1); ok(`${n} filter`, calls.some(([f, a]) => f === 'activity_feed' && a.p_group === 'calls'))
    await p.locator('.fx-act-nav').first().click(); await p.waitForTimeout(400); ok(`${n} day before asks for that day`, new Set(calls.filter(([f]) => f === 'activity_day').map(([, a]) => a.p_day)).size > 1)
  }
  ok(`${n} no errors`, !errs.length, errs.join(' | ')); await c.close()
}
await run('agent', false)
await Promise.all([run('leader', false), run('admin', false), run('agent', true), run('leader', true)])
await b.close(); await server.close(); console.log(bad ? `${bad} BAD` : 'all good'); process.exit(bad ? 1 : 0)
