// P1245 — the real built app against a throwaway Ohvara (p1246-stage.mjs): an agent answers on Overview and in the bell, a licensed
// one does the next step with a receipt, a recruit taps the answer in an email, and the leader looks. Nothing touches live.
//   VITE_SUPABASE_URL=http://127.0.0.1:5245 VITE_SUPABASE_ANON_KEY=walk npx vite build --outDir <dir>
//   node scripts/p1245-walk.mjs <dir> [shots dir]
import { createServer } from 'node:http'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { AGENT, CASEY, TEAM, readJwt, stage } from './p1246-stage.mjs'
import { portalApi } from '../src/lib/recruitApi1246.js'

const [DIST, SHOTS] = process.argv.slice(2), PORT = 5245, HOME = `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 150000)
let bad = 0, n = 0
const ok = (what, pass, more = '') => { n++; if (!pass) { bad++; console.log(`BAD  ${what} ${more}`) } }
const w = await stage({ site: HOME })
const errors = []

// ── the server ──
const asked = [] // every database call a browser made: [role, name, status]
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer(async (q, s) => {
  const u = new URL(q.url, HOME), chunks = []; for await (const c of q) chunks.push(c)
  const buf = Buffer.concat(chunks), json = (code, x) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(x === undefined ? '' : JSON.stringify(x)) }
  const claims = readJwt(String(q.headers.authorization || '').slice(7)), body = () => { try { return JSON.parse(buf.toString() || '{}') } catch { return {} } }
  if (u.pathname.startsWith('/up/')) { const k = decodeURIComponent(u.pathname.slice(4)); w.files.set(k, buf); await w.sql("insert into storage.objects (bucket_id, name) values ('recruit-files', $1)", [k]); return json(200, {}) }
  if (u.pathname.startsWith('/down/')) { s.writeHead(w.files.has(decodeURIComponent(u.pathname.slice(6))) ? 200 : 404); return s.end('file') }
  if (u.pathname === '/functions/v1/team-ai') return json(200, { ok: true })
  if (u.pathname === '/functions/v1/recruit-path') { const r = await w.fn(claims, body()); if (/HIDDEN/.test(r.body?.error)) ok('no hidden error', false, r.body.error); return json(r.status, r.body) }
  if (u.pathname === '/auth/v1/verify') { const x = await w.verify(body().token_hash); return x ? json(200, x) : json(403, { msg: 'expired', error_code: 'otp_expired' }) }
  if (u.pathname === '/auth/v1/token') { const x = await w.refresh(body().refresh_token); return x ? json(200, x) : json(400, { msg: 'gone', error_code: 'refresh_token_not_found' }) }
  if (u.pathname === '/rest/v1/profiles' && claims?.role === 'authenticated' && u.searchParams.get('id') === `eq.${claims.sub}`) { const x = (await w.sql('select * from public.profiles where id = $1', [claims.sub]))[0]; return json(200, /object/.test(q.headers.accept) ? x : [x]) }
  if (u.pathname === '/auth/v1/user') { if (q.method === 'PUT') { if (/^weak/.test(body().password)) return json(422, { msg: 'Password is known to be weak and easy to guess, please choose a different one.', error_code: 'weak_password' }); asked.push([claims?.role, 'password', 200]); await w.password(claims.sub, body().password) } return json(200, { id: claims?.sub, email: claims?.email, role: claims?.role, aud: 'authenticated', app_metadata: {}, user_metadata: {}, factors: [] }) }
  if (u.pathname === '/auth/v1/logout') { if (claims) await w.sql('delete from auth.sessions where id = $1', [claims.session_id]); return json(204) }
  const f1 = /^\/rest\/v1\/rpc\/(\w+)$/.exec(u.pathname)
  if (f1) {
    try { let r = await w.rpc(claims?.sub ? claims : null, f1[1], body()); asked.push([claims?.role, f1[1], 200]); if (/object/.test(q.headers.accept) && Array.isArray(r)) r = r[0]; return json(200, r ?? null) }
    catch (e) { asked.push([claims?.role, f1[1], e.message]); return json(e.code === 'PT401' ? 401 : 400, { message: e.message, hint: e.hint, code: e.code }) }
  }
  if (/^\/(auth|rest|functions|storage|realtime)\//.test(u.pathname)) { asked.push([claims?.role, u.pathname, 404]); return json(/^\/rest/.test(u.pathname) ? 200 : 404, /^\/rest/.test(u.pathname) ? (/object/.test(q.headers.accept) ? null : []) : {}) }
  let f = join(DIST, u.pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html')
  s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f))
}).listen(PORT)

import { tick } from '../supabase/functions/team-ai/core.js'
const lead = portalApi(w.client(await w.session(CASEY)))
// everybody lives where it's 2 PM right now, so somebody can be asked whenever this runs
const off = 14 - new Date().getUTCHours(), ZONE = off === 0 ? 'Etc/GMT' : `Etc/GMT${off > 0 ? '-' : '+'}${Math.abs(off)}`
const iso = d => new Date(Date.now() + d * 864e5).toISOString().slice(0, 10)
await w.sql(`insert into public.team_ai (team_id, is_on, cfg) values ($1, true, '{"tracker_notes":true}') on conflict (team_id) do update set is_on = true, cfg = excluded.cfg`, [TEAM])
await w.sql('delete from public.team_people where team_id = $1', [TEAM])
const LIA = 'a1245000-0000-4000-8000-00000000000c', NEW = 'a1245000-0000-4000-8000-00000000000d'
for (const [id, email, name, on] of [[LIA, 'lia@example.invalid', 'Lia Licensed', true], [NEW, 'zed@example.invalid', 'Zed Alone', false]]) {
  await w.sql(`insert into auth.users (instance_id, id, aud, role, email, raw_app_meta_data, raw_user_meta_data, created_at, updated_at) values ('00000000-0000-0000-0000-000000000000', $1, 'authenticated', 'authenticated', $2, '{"provider":"email","role":"agent"}', $3, now(), now())`, [id, email, JSON.stringify({ full_name: name })])
  if (on) await w.sql(`select public.agent_team_put($1, $2, 'admin', $3)`, [id, TEAM, CASEY])
}
await w.sql(`update public.profiles set terms_accepted_at = now(), timezone = $2 where id = any($1)`, [[LIA, NEW, AGENT, CASEY], ZONE])
await w.sql('delete from public.team_people where team_id = $1', [TEAM])
const person = async (name, step, dates = {}, x = {}) => (await w.sql(`insert into public.team_people (team_id, agent_id, name, step, dates, npn, email, phone, step_at, confirmed_at, log_note) values ($1,$2,$3,$4,$5,$6,$7,$8,now() - interval '4 days', now() - interval '4 days', null) returning id`.replace(', log_note', '').replace(', null) returning', ') returning'), [TEAM, x.agent || null, name, step, JSON.stringify(dates), x.npn || null, x.email || null, x.phone || null]))[0].id
const ex = d => ({ course_start: iso(-9), exam_at: `${iso(d)}T10:00` })
const ben = await person('Ben Agent', 'exam', ex(-1), { agent: AGENT, phone: '+15125550101' }), lia = await person('Lia Licensed', 'contracting', {}, { agent: LIA, npn: '20010051' })
const dee = await person('Dee Portal', 'exam', ex(-1)), flo = await person('Flo Nowhere', 'studying', { course_start: iso(-3) }), quinn = await person('Quinn Quiet', 'exam', ex(-4), { phone: '+15125550109' })
await lead.send(dee, 'dee@example.invalid'); await lead.send(quinn, 'quinn@example.invalid')
await w.sql('update public.team_path set mail_at = null, mails = \'{}\', tz = $1, tz_known = true', [ZONE]); w.mails.length = 0
await w.sql('select public.team_own_switch($1, true)', [TEAM])
const noon = new Date()
await tick({ admin: w.admin, log: (...a) => errors.push(a.join(' ')), now: noon })
await w.sql(`update public.team_own_asks set told = array[now() - interval '4 days', now() - interval '3 days', now() - interval '2 days'] where person_id = $1`, [quinn])
const list = await w.admin('my_path_mail_list', { p_now: noon.toISOString() }); ok('the email run has Dee', list.some(x => x.person_id === dee && x.own?.ask), JSON.stringify(list).slice(0, 200))
await w.sweep(noon)
const b = await chromium.launch()
const device = async (wide = 360, s = null, theme = 'dark') => {
  const c = await b.newContext({ viewport: { width: wide, height: wide < 800 ? 740 : 900 }, isMobile: wide < 800, hasTouch: wide < 800, timezoneId: 'America/Chicago' })
  if (s) await c.addInitScript(x => localStorage.getItem('sb-127-auth-token') || localStorage.setItem('sb-127-auth-token', x), JSON.stringify(s))
  await c.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme)
  const p = await c.newPage(); p.bad = []; p.on('console', m => { if (m.type() === 'error' && !/Failed to load resource|WebSocket|assurance level/.test(m.text())) p.bad.push(m.text().slice(0, 200)) }); p.setDefaultTimeout(9000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); return p
}
const text = p => p.evaluate(() => document.body.innerText)
const fits = async (p, what) => { const x = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${what}: fits`, x <= 0, `${x}px over`); const odd = /.{0,40}(undefined|NaN|\bnull\b).{0,40}/.exec(await text(p)); ok(`${what}: no odd words`, !odd, odd?.[0]) }
const shot = async (p, name) => { if (SHOTS) await p.screenshot({ path: join(SHOTS, `${name}.png`) }) }
const card = '[data-next-step]', own = id => w.sql('select ask_key, status, said from public.team_own_asks where person_id = $1 order by said_at desc nulls last', [id]), row = async id => (await w.sql('select * from public.team_people where id = $1', [id]))[0]

async function walkBen() { // the card, the phone, the bell
  const p = await device(1440, await w.session(AGENT)); await p.goto(`${HOME}/agent`); await p.waitForSelector(card, { timeout: 15000 }); await p.waitForTimeout(700)
  ok('ben: asked about the test', /How did your test go\?/.test(await p.locator(card).innerText())); await fits(p, 'ben 1440'); await shot(p, 'overview-ask-1440-dark')
  await p.click(`${card} [data-own-pick="failed"]`); await p.waitForSelector(`${card} [data-own-saved]`); ok('ben: saved', (await row(ben)).step === 'studying'); await p.click(`${card} [data-own-undo]`); await p.waitForSelector(`${card} [data-own-pick="passed"]`); ok('ben: undo', (await row(ben)).step === 'exam')
  const m = await device(390, await w.session(AGENT), 'light'); await m.goto(`${HOME}/agent`); await m.waitForSelector(card); await m.waitForTimeout(700); await fits(m, 'ben 390'); await shot(m, 'home-ask-390-light')
  ok('ben: every button is big enough', await m.evaluate(s => [...document.querySelectorAll(`${s} button, ${s} a`)].every(b => b.getBoundingClientRect().height >= 43.5), card))
  await m.click('button[aria-label^="Notifications"]'); await m.waitForSelector('.ow-bell'); await m.waitForTimeout(500); await fits(m, 'ben bell'); await shot(m, 'bell-ask-390-light')
  await m.click('.ow-bell [data-own-pick="passed"]'); await m.waitForSelector('.ow-bell [data-own-saved]'); const r = await row(ben); ok('ben: passed from the bell', r.step === 'passed' && r.done.exam_passed.by === 'Ben (their page)', r.step)
  const q = await device(1440, await w.session(AGENT)); await q.goto(`${HOME}/agent`); await q.waitForSelector('.fx-ovl'); await q.waitForTimeout(1500); ok('ben: the card is gone', !await q.$(card)); await shot(q, 'overview-gone-1440')
  for (const x of [p, m]) ok('ben: no crash', !x.errs.length && !x.bad.length, [...x.errs, ...x.bad].slice(0, 2).join(' | '))
}
async function walkLia() { // the next step, with a receipt
  const p = await device(390, await w.session(LIA)); await p.goto(`${HOME}/agent?step=1`); await p.waitForSelector(card); await p.waitForTimeout(600); await fits(p, 'lia 390'); await shot(p, 'home-step-390-dark')
  for (const key of ['contracts', 'states']) { const q = p.locator(`${card} [data-own-card]`); const k = await q.getAttribute('data-own-card'); ok(`lia: ${key}`, k.includes(key), k); await p.click(`${card} [data-own-pick="yes"]`); await p.waitForFunction(([s, was]) => document.querySelector(`${s} [data-own-card]`)?.dataset.ownCard !== was, [card, k]) }
  await p.setInputFiles(`${card} input[type=file]`, { name: 'receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4') }); await p.waitForFunction(() => /Added\. Your team sees it too/.test(document.body.innerText)); ok('lia: the receipt is on file', (await w.sql('select kind from public.team_path_files where person_id = $1 and ready', [lia]))[0]?.kind === 'NIPR receipt'); await shot(p, 'home-receipt-390-dark')
  await p.click(`${card} [data-own-pick="yes"]`); await p.waitForFunction(s => !document.querySelector(`${s} [data-own-card]`), card); ok('lia: nothing left in this step', !!(await row(lia)).done.state_proof)
  const d = await device(1440, await w.session(LIA), 'light'); await w.sql(`update public.team_people set step = 'signoff', done = done || '{"academy_exam":{},"expectations":{},"crm":{}}' where id = $1`, [lia]); await d.goto(`${HOME}/agent`); await d.waitForSelector(card); await d.click(`${card} [data-own-pick="yes"]`); await d.waitForSelector(`${card} .ow-form`); await d.waitForTimeout(400); await fits(d, 'lia 1440'); await shot(d, 'overview-day-1440-light')
  for (const x of [p, d]) ok('lia: no crash', !x.errs.length && !x.bad.length, [...x.errs, ...x.bad].slice(0, 2).join(' | '))
}
async function walkDee() { // one tap in the email
  const m = w.mails.find(x => x.to === 'dee@example.invalid'); ok('dee: the email', m?.subject === 'How did your test go?', m?.subject); if (!m) return
  if (SHOTS) writeFileSync(join(SHOTS, 'email.html'), m.html)
  const p = await device(360); await p.goto(/https?:\S+\.passed/.exec(m.text)[0]); await p.waitForSelector('[data-gate]'); ok('dee: opening it saves nothing', (await row(dee)).step === 'exam'); await p.waitForTimeout(400); await fits(p, 'dee gate'); await shot(p, 'email-land-360')
  await p.click('[data-gate] .tp-primary'); await p.waitForSelector('[data-own-saved]'); ok('dee: saved', (await row(dee)).step === 'passed'); await p.waitForTimeout(700); await fits(p, 'dee portal'); await shot(p, 'portal-saved-360'); await p.click('[data-own-undo]'); await p.waitForFunction(() => /How did (your|the) test go/.test(document.body.innerText)); ok('dee: undo', (await row(dee)).step === 'exam')
  await w.sql(`update public.team_people set step = 'passed', dates = '{"exam_result":"passed","exam_result_at":"${iso(-1)}"}' where id = $1`, [dee]); await w.sql('update public.team_own_asks set told = array[now() - interval \'1 day\'] where person_id = $1', [dee]); await w.sql('update public.team_path set mail_at = null, mails = \'{}\''); await tick({ admin: w.admin, now: noon }); w.mails.length = 0; await w.sweep(noon)
  await p.goto(/https?:\S+\.booked/.exec(w.mails.find(x => x.to === 'dee@example.invalid')?.text || '')?.[0] || HOME); await p.waitForSelector('[data-one="ask"] .ow-form'); ok('dee: an answer that needs a day opens it', true); await p.waitForTimeout(500); await fits(p, 'dee day'); await shot(p, 'portal-day-360')
  ok('dee: no crash', !p.errs.length && !p.bad.length, [...p.errs, ...p.bad].slice(0, 2).join(' | '))
}
async function walkCasey() { // the leader just looks
  const s = await w.session(CASEY), p = await device(1440, s); await p.goto(`${HOME}/agent/team?tab=agents`); await p.waitForSelector('[data-person]', { timeout: 15000 }); await p.waitForTimeout(700); const t = await text(p)
  ok('casey: how we know, on the row', /No way to reach Flo/.test(t), t.slice(0, 600)); ok('casey: quiet is Watch', /Hasn’t answered in 4 days/.test(t)); await fits(p, 'casey list'); await shot(p, 'agents-1440-dark')
  await p.goto(`${HOME}/agent/team?tab=agents&person=${quinn}`); await p.waitForSelector('[data-own-person="quiet"]'); await p.waitForTimeout(600); await fits(p, 'quinn'); await shot(p, 'person-quiet-1440'); const n = w.mails.length
  await p.click('[data-own-person] [data-quiet-nudge]'); await p.waitForFunction(() => /Nudge sent to Quinn|already/.test(document.body.innerText)); ok('casey: a nudge goes by email, or says why not', w.mails.length === n + 1 || /already got an email today/.test(await text(p)))
  await p.click('[data-own-person] [data-quiet-not]'); await p.waitForSelector('[data-quiet-out]'); ok('casey: taking someone off asks first', !(await row(quinn)).out)
  await p.goto(`${HOME}/agent/team?tab=agents&person=${flo}`); await p.waitForSelector('[data-own-email]'); await p.click('[data-own-email]'); await p.fill('.ow-person input[type=email]', 'flo@example.invalid'); await p.waitForTimeout(300); await shot(p, 'person-noway-1440'); await p.click('[data-own-send]'); await p.waitForFunction(() => /Flo can update things/.test(document.body.innerText)); ok('casey: Add email sends Flo’s portal', w.mails.some(m => m.to === 'flo@example.invalid'))
  await p.goto(`${HOME}/agent/team?tab=agents&person=${ben}`); await p.waitForSelector('[data-own-says="exam_passed"]'); await p.waitForTimeout(400); await shot(p, 'person-says-1440'); await p.click('[data-own-confirm]'); await p.waitForFunction(() => !document.querySelector('[data-own-says]')); ok('casey: It’s true', (await row(ben)).done.exam_passed.by === 'Casey Rivers')
  const m = await device(390, s, 'light'); await m.goto(`${HOME}/agent`); await m.waitForSelector('button[aria-label^="Notifications"]'); await m.waitForTimeout(800); ok('casey: no card of her own', !await m.$(card)); await m.click('button[aria-label^="Notifications"]'); await m.waitForSelector('[data-gone-quiet]'); await m.waitForTimeout(500); ok('casey: no question in the bell', !await m.$('.tn-needs')); await fits(m, 'casey bell'); await shot(m, 'bell-quiet-390-light')
  await m.goto(`${HOME}/agent/team?tab=agents`); await m.waitForSelector('[data-person]'); await m.waitForTimeout(500); await fits(m, 'casey list 390'); await shot(m, 'agents-390-light')
  for (const x of [p, m]) ok('casey: no crash', !x.errs.length && !x.bad.length, [...x.errs, ...x.bad].slice(0, 2).join(' | '))
}
async function walkZed() { // an agent on no team, with nothing at all
  const p = await device(390, await w.session(NEW)); await p.goto(`${HOME}/agent`); await p.waitForSelector('.ma-home', { timeout: 15000 }); await p.waitForTimeout(1200); ok('zed: nothing new', !await p.$(card)); ok('zed: no crash', !p.errs.length, p.errs[0])
}
for (const f of [walkBen, walkLia, walkDee, walkCasey, walkZed]) await f().catch(e => ok(f.name, false, e.message.split('\n').slice(0, 3).join(' ')))
ok('the run had no trouble', !errors.length, errors.slice(0, 2).join(' | '))
console.log(`${n} checks, ${bad} bad`); await b.close(); process.exit(bad ? 1 : 0)
