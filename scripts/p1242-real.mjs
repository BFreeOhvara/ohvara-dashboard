// P1242 — the real (signed-in) path in a browser against a pretend server: nothing leaves this computer.
// node scripts/p1242-real.mjs <outDir>  (KEEP_DIST=1 reuses the build p1242-shots.mjs made there)
import process from 'node:process'
import assert from 'node:assert/strict'
import { existsSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build, preview } from 'vite'
import { chromium } from 'playwright'
import { START_QUESTIONS } from '../src/lib/interview1242.js'

const OUT = process.argv[2] || 'qa/p1242', SB = 'https://mock.supabase.co', ME = '11111111-1111-4111-8111-111111111111', T = '22222222-2222-4222-8222-222222222222'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = SB; process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const DIST = join(OUT, '.dist')
if (!process.env.KEEP_DIST || !existsSync(DIST)) await build({ root: resolve('.'), configFile: 'vite.config.js', build: { outDir: resolve(DIST), emptyOutDir: true }, logLevel: 'error' })
const server = await preview({ root: resolve('.'), configFile: 'vite.config.js', build: { outDir: resolve(DIST) }, preview: { port: 5300 + Math.floor(Math.random() * 400) }, logLevel: 'error' })
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const iso = ms => new Date(Date.now() + ms).toISOString(), H = 36e5
const b64 = o => Buffer.from(JSON.stringify(o)).toString('base64url'), nowS = Math.floor(Date.now() / 1000)
const SESSION = { access_token: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64({ sub: ME, role: 'authenticated', aal: 'aal1', exp: nowS + 36000, iat: nowS })}.mock`, refresh_token: 'mock', token_type: 'bearer', expires_in: 36000, expires_at: nowS + 36000,
  user: { id: ME, aud: 'authenticated', role: 'authenticated', email: 'test.agent@example.com', app_metadata: {}, user_metadata: {}, created_at: iso(-1e11) } }
const PROFILE = { id: ME, role: 'agent', full_name: 'Test Agent', email: 'test.agent@example.com', timezone: 'America/Chicago', is_active: true, billing_exempt: true, billing_status: 'active' }
const CORS = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' }

async function open({ leader, on = true, missing = false, phone = false, fail = '' }, path) {
  const calls = []; const s = { rows: [
    { id: 'c1', title: 'Most sales by Friday', body: 'Post your deals.', picture: null, goal: 'sales', prize: 'Dinner', by: 'Marcus T.', at: iso(-H), count_from: iso(-9 * H), ends_at: iso(60 * H), ended_at: null, read: false, reads: 2, people: 5, discord: false,
      board: [{ id: 'a', name: 'Dev P.', sales: 3, ap: 5400, you: false }, { id: ME, name: 'You', sales: 1, ap: 900, you: true }] }], list: START_QUESTIONS, answers: {} }
  const RPC = {
    get_my_profile: () => PROFILE, my_push_settings: () => ({ push_on: false }), my_money_banner: () => null, my_agency: () => null,
    my_team: () => ({ leader, team: { id: T, name: 'Test team', kind: 'house' }, member: !leader, teams: [] }),
    team_news_mine: () => (on ? { on: true, leader, ...(leader ? { team: T, alerts_left: 1, discord: false } : {}), rows: s.rows } : { on: false }),
    team_news_read: a => { s.rows = s.rows.map(r => (r.id === a.p_id ? { ...r, read: true } : r)); return null },
    team_news_save: a => { s.rows = [{ ...s.rows[0], id: 'n2', title: a.p.title, body: a.p.body, goal: null, picture: a.p.picture || null, board: [], at: iso(0), reads: 0 }, ...s.rows]; return { id: 'n2', alerted: true } },
    team_news_delete: a => { s.rows = s.rows.filter(r => r.id !== a.p_id); return null },
    recruit_calls: () => ({ me: ME, admin: false, leader: true, leaders: [{ id: ME, name: 'Test Agent' }], calls: [{ id: 'k1', at: iso(-H / 6), ends_at: iso(H / 3), minutes: 30, status: 'booked', owner_id: ME, owner_name: 'Test Agent', outcome: null, requests: [],
      app: { id: 'ap1', first: 'Tyler', name: 'Tyler Reed', email: 't@example.invalid', phone: '+15125550100', state: 'TX', licensed: true, path: 'licensed', stage: 'booked', status: 'pending' } }] }),
    interview_sheet: () => ({ on, list: s.list, answers: s.answers }),
    interview_answer: a => { s.answers = { ...s.answers, [a.p_question]: { q: 'x', a: a.p_answer } }; return null },
    interview_questions_save: a => { s.list = a.p_list; return null },
  }
  const ctx = await browser.newContext({ viewport: phone ? { width: 390, height: 844 } : { width: 1440, height: 900 } })
  await ctx.addInitScript(v => { localStorage.setItem('sb-mock-auth-token', JSON.stringify(v)); localStorage.setItem('ohvara-theme', 'light') }, SESSION)
  const page = await ctx.newPage(); page.setDefaultTimeout(9000)
  const errors = []; page.on('pageerror', e => errors.push(e.message)); const logs = []; page.on('console', m => { if (m.type() === 'error') logs.push(m.text().slice(0, 400)) })
  await page.route(`${SB}/**`, async r => {
    const q = r.request(); if (q.method() === 'OPTIONS') return r.fulfill({ status: 204, headers: CORS })
    const u = new URL(q.url()); const send = (status, b) => r.fulfill({ status, headers: { ...CORS, 'content-type': 'application/json' }, body: JSON.stringify(b) })
    if (u.pathname.startsWith('/auth/')) return send(200, u.pathname.endsWith('/user') ? SESSION.user : {})
    if (u.pathname.startsWith('/storage/')) { calls.push([q.method(), u.pathname]); return send(200, u.pathname.includes('/sign/') ? [] : { Key: 'x' }) }
    const fn = u.pathname.split('/rpc/')[1]
    if (!fn) return send(200, (q.headers().accept || '').includes('object') ? PROFILE : [])
    const args = q.postData() ? q.postDataJSON() : {}
    if (/^(team_news|interview)/.test(fn)) { calls.push([fn, args]); if (missing) return send(404, { message: 'Could not find the function', code: 'PGRST202' }); if (fail === fn) return send(400, { message: 'Team Leaders only' }) }
    return send(200, fn in RPC ? RPC[fn](args) : [])
  })
  await page.goto(base + path, { waitUntil: 'load' }); await page.waitForTimeout(3000)
  return { page, calls, errors, logs, s, did: fn => calls.filter(c => c[0] === fn), text: () => page.evaluate(() => document.body.innerText), done: async name => { await page.screenshot({ path: join(OUT, `real-${name}.png`) }); await ctx.close(); return errors } }
}
const TESTS = {
  'teammate sees it, Got it is saved': async () => { for (const phone of [false, true]) {
    const x = await open({ leader: false, phone }, '/agent'); await x.page.waitForSelector('[data-news-top="card"]')
    assert.match(await x.text(), /2 sales away from 1st/); assert.equal(await x.page.locator('[data-news-new]').count(), 0)
    await x.page.click('[data-news-ok]'); await x.page.waitForSelector('[data-news-top="line"]'); await x.page.waitForTimeout(400)
    assert.deepEqual(x.did('team_news_read'), [['team_news_read', { p_id: 'c1' }]]); assert.deepEqual(await x.done(`mate-${phone ? 'phone' : 'desk'}`), []) } },
  'not switched on, or not there yet: nothing shows': async () => { for (const o of [{ on: false }, { missing: true }]) {
    const x = await open({ leader: true, ...o }, '/agent'); assert.equal(await x.page.locator('.an42, .an42-foot').count(), 0); assert.ok((await x.text()).length > 200, 'Overview itself is there'); assert.deepEqual(await x.done('off'), []) } },
  'leader posts with a picture, then deletes': async () => {
    const x = await open({ leader: true }, '/agent'); await x.page.click('[data-news-new]'); await x.page.fill('.an42-form input.tp-input', 'Hello team'); await x.page.fill('.an42-form textarea', 'Words')
    assert.equal(await x.page.locator('.an42-disc').count(), 0, 'no Discord switch without a channel')
    await x.page.setInputFiles('.an42-form input[type=file]', { name: 'p.png', mimeType: 'image/png', buffer: Buffer.from('iVBORw0KGgo=', 'base64') }); await x.page.waitForSelector('.an42-picbox')
    await x.page.click('[data-news-save]'); await x.page.waitForTimeout(900)
    const sent = x.did('team_news_save')[0][1]; assert.equal(sent.p_id, null); assert.match(sent.p.picture, new RegExp(`^${T}/[0-9a-f-]+\\.png$`)); assert.equal(sent.p.discord, false)
    const t = await x.text(); assert.match(t, /Posted to your team/); assert.doesNotMatch(t, /Sample only/); assert.match(t, /Hello team/)
    await x.page.locator('.an42-open').click(); await x.page.locator('.an42-item', { hasText: 'Hello team' }).getByRole('button', { name: 'Delete' }).click(); await x.page.locator('.an42-item .tp-danger').click(); await x.page.waitForTimeout(700)
    assert.equal(x.did('team_news_delete').length, 1); assert.doesNotMatch(await x.text(), /Hello team/); assert.deepEqual(await x.done('leader'), []) },
  'a refused save keeps the form open and says why': async () => {
    const x = await open({ leader: true, fail: 'team_news_save' }, '/agent'); await x.page.click('[data-news-new]'); await x.page.fill('.an42-form input.tp-input', 'Hello team'); await x.page.fill('.an42-form textarea', 'Words')
    await x.page.click('[data-news-save]'); await x.page.waitForTimeout(700); assert.match(await x.text(), /Team Leaders only/); assert.equal(await x.page.inputValue('.an42-form textarea'), 'Words'); await x.done('refused') },
  'interview answers save by themselves, the list too': async () => { for (const phone of [false, true]) {
    const x = await open({ leader: true, phone }, '/agent/calendar?recruit=k1'); await x.page.waitForSelector('.iv42').catch(async () => { throw new Error(`no questions (phone ${phone}): ${JSON.stringify(x.calls)} ${x.errors} ${x.logs.join(' ;; ')} ${(await x.text()).slice(-500)}`) })
    const box = x.page.locator('.iv42-a textarea'); await box.nth(0).fill('Ran a lawn business'); await box.nth(1).fill('A friend sells it'); await x.page.waitForTimeout(1600)
    assert.deepEqual(x.did('interview_answer').map(c => [c[1].p_app, c[1].p_question, c[1].p_answer]), [['ap1', 'own', 'Ran a lawn business'], ['ap1', 'why', 'A friend sells it']])
    assert.match(await x.text(), /2 of 6 answered/)
    await x.page.click('[data-iv-open-edit]'); await x.page.locator('.iv42-x').last().click(); await x.page.getByRole('button', { name: 'Save questions' }).click(); await x.page.waitForTimeout(600)
    assert.equal(x.did('interview_questions_save')[0][1].p_list.length, 5); assert.doesNotMatch(await x.text(), /Sample only/); assert.deepEqual(await x.done(`call-${phone ? 'phone' : 'desk'}`), []) } },
  'questions stay hidden when off': async () => { const x = await open({ leader: true, on: false }, '/agent/calendar?recruit=k1'); await x.page.waitForSelector('[data-rc]'); assert.equal(await x.page.locator('.iv42').count(), 0); assert.deepEqual(await x.done('call-off'), []) },
}
let bad = 0
const ONLY = process.argv[3]
await Promise.all(Object.entries(TESTS).filter(([n]) => !ONLY || n.includes(ONLY)).map(async ([name, fn]) => { try { await fn(); console.log('ok   ', name) } catch (e) { bad++; console.log('FAIL ', name, '\n     ', String(e.message).split('\n').slice(0, 6).join(' | ').slice(0, 500)) } }))
await browser.close(); await server.close?.(); server.httpServer?.close()
process.exitCode = bad ? 1 : 0
