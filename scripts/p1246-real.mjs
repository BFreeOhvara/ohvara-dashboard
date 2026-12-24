// P1246 — the real built app against a throwaway Ohvara (p1246-stage.mjs): links, sign-in, two devices, a forwarded link, a wrong
// email, a 360-wide phone, the leader looking. Nothing touches live and no email leaves.
//   VITE_SUPABASE_URL=http://127.0.0.1:5298 VITE_SUPABASE_ANON_KEY=walk npx vite build --outDir <dir>
//   node scripts/p1246-real.mjs <dir> [shots dir]
import { createServer } from 'node:http'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { AGENT, CASEY, TEAM, readJwt, stage } from './p1246-stage.mjs'
import { portalApi } from '../src/lib/recruitApi1246.js'

const [DIST, SHOTS] = process.argv.slice(2), PORT = 5298, HOME = `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 150000)
let bad = 0, n = 0
const ok = (what, pass, more = '') => { n++; if (!pass) { bad++; console.log(`BAD  ${what} ${more}`) } }
const w = await stage({ site: HOME })

// ── the server ──
const asked = [] // every database call a browser made: [role, name, status]
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer(async (q, s) => {
  const u = new URL(q.url, HOME), chunks = []; for await (const c of q) chunks.push(c)
  const buf = Buffer.concat(chunks), json = (code, x) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(x === undefined ? '' : JSON.stringify(x)) }
  const claims = readJwt(String(q.headers.authorization || '').slice(7)), body = () => { try { return JSON.parse(buf.toString() || '{}') } catch { return {} } }
  if (u.pathname.startsWith('/up/')) { const k = decodeURIComponent(u.pathname.slice(4)); w.files.set(k, buf); await w.sql("insert into storage.objects (bucket_id, name) values ('recruit-files', $1)", [k]); return json(200, {}) }
  if (u.pathname.startsWith('/down/')) { s.writeHead(w.files.has(decodeURIComponent(u.pathname.slice(6))) ? 200 : 404); return s.end('file') }
  if (u.pathname === '/functions/v1/recruit-path') { const r = await w.fn(claims, body()); if (/HIDDEN/.test(r.body?.error)) ok('no hidden error', false, r.body.error); return json(r.status, r.body) }
  if (u.pathname === '/auth/v1/verify') { const x = await w.verify(body().token_hash); return x ? json(200, x) : json(403, { msg: 'expired', error_code: 'otp_expired' }) }
  if (u.pathname === '/auth/v1/user') { if (q.method === 'PUT') asked.push([claims?.role, 'password', 200]); return json(200, { id: claims?.sub, email: claims?.email, role: claims?.role, aud: 'authenticated', app_metadata: {}, user_metadata: {}, factors: [] }) }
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

const lead = portalApi(w.client(await w.session(CASEY)))
const person = async (name, x = {}) => (await w.sql(`insert into public.team_people (team_id, name, step, handler) values ($1, $2, $3, $4) returning id`, [TEAM, name, x.step || 'studying', CASEY]))[0].id
const marcus = await person('Marcus Dunn'), priya = await person('Priya Nolan'), kim = await person('Kim Extra')
const to = who => w.mails.filter(m => m.to === `${who}@example.invalid`).at(-1), url = m => `${HOME}/path#${w.linkIn(m)}`

const b = await chromium.launch()
const device = async (wide = 360, s = null) => {
  const c = await b.newContext({ viewport: { width: wide, height: wide < 800 ? 740 : 900 }, isMobile: wide < 800, hasTouch: wide < 800, timezoneId: 'America/Chicago' })
  if (s) await c.addInitScript(x => localStorage.getItem('sb-127-auth-token') || localStorage.setItem('sb-127-auth-token', x), JSON.stringify(s))
  const p = await c.newPage(); p.setDefaultTimeout(9000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); return p
}
const gate = (p, k) => p.waitForSelector(`[data-gate="${k}"]`), text = p => p.evaluate(() => { const sr = [...document.querySelectorAll('.lw-sr')].map(x => x.textContent), t = document.body.innerText; return sr.reduce((a, x) => a.replace(x, ''), t) }) // minus what only screen readers hear
const fits = async (p, what) => { const x = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth); ok(`${what}: fits`, x <= 0, `${x}px over`); const odd = /.{0,40}(Loading|undefined|NaN|null).{0,40}/.exec(await text(p)); ok(`${what}: no Loading or undefined`, !odd, odd?.[0]) }
const seen = new Set() // every class a page drew, to find a stylesheet the real page forgot
const shot = async (p, name) => { for (const c of await p.evaluate(() => [...new Set([...document.querySelectorAll('[class]')].flatMap(e => [...e.classList]))])) seen.add(c); if (SHOTS) await p.screenshot({ path: join(SHOTS, `${name}.png`) }) }
const tab = async (p, k) => { await (await p.$(`nav a[href="/recruit/${k}"], nav a[href^="/recruit/${k}"]`) || p.locator('.r46-tabs button').nth(['today', 'steps', 'info', 'team'].indexOf(k))).click(); await p.waitForSelector(`[data-recruit="${k}"]`); await p.waitForTimeout(350) }

const walkMarcus = async () => {
  await lead.send(marcus, 'marcus@example.invalid')
  const phone = await device(), link = url(to('marcus'))
  for (let i = 0; i < 2; i++) { const scan = await device(1000); await scan.goto(link); await gate(scan, 'hello'); await scan.context().close() } // a mail scanner opening it
  await phone.goto(link); await gate(phone, 'hello'); await fits(phone, 'welcome'); ok('welcome names him and her', /Welcome, Marcus/.test(await text(phone)) && /Casey/.test(await text(phone)))
  ok('never indexed', await phone.getAttribute('meta[name=robots]', 'content') === 'noindex, nofollow')
  await phone.click('[data-lets-start]'); await phone.waitForSelector('[data-recruit="today"]'); await phone.waitForSelector('[data-one]'); ok('no second hello', !await phone.$('[data-hello]')); await phone.waitForTimeout(1200); ok('the one card is really showing', await phone.evaluate(() => { let e = document.querySelector('[data-one]'), o = 1; const r = e.getBoundingClientRect(); for (; e; e = e.parentElement) o *= +getComputedStyle(e).opacity; return o > 0.95 && r.width > 280 && r.height > 80 && r.top < 300 })); await fits(phone, 'today'); await shot(phone, 'today-360')
  for (const k of ['steps', 'info', 'team', 'today']) { await tab(phone, k); await fits(phone, k) }
  // the questions, through the page
  await tab(phone, 'info'); await shot(phone, 'info-list-360'); ok('the tabs sit at the bottom of the phone', await phone.evaluate(() => { const r = document.querySelector('.ma-tabbar').getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.top > innerHeight - 130 })); await phone.click('[data-row="name"]'); await phone.waitForSelector('[data-f="first"]')
  ok('his name is there already', await phone.inputValue('[data-f="first"]') === 'Marcus')
  await phone.fill('[data-f="last"]', 'Dunnley'); await phone.locator('[data-f="last"]').blur(); await phone.waitForSelector('.r46-ok'); await shot(phone, 'info-360')
  await phone.reload(); await phone.waitForSelector('[data-recruit]'); ok('still signed in after a reload', !await phone.$('[data-gate]'))
  ok('it saved', (await w.sql('select info from public.team_path where person_id = $1', [marcus]))[0].info.last === 'Dunnley')
  // forwarded: a friend gets nothing, and the new one goes to Marcus
  const friend = await device(390); await friend.goto(link); await gate(friend, 'old'); ok('a used link says nothing about whose', !/Marcus|Casey|Saint/.test(await text(friend))); await fits(friend, 'old link'); await shot(friend, 'old-390')
  const before = w.mails.length; await friend.click('[data-old-link]'); await friend.waitForFunction(() => /Check your email/.test(document.body.innerText)); ok('the new link went to Marcus only', w.mails.length === before + 1 && w.mails.at(-1).to === 'marcus@example.invalid')
  await friend.goto(`${HOME}/path#${'c'.repeat(64)}`); await friend.reload(); await gate(friend, 'old'); await friend.goto(`${HOME}/path`); await friend.reload(); await gate(friend, 'bad')
  await friend.goto(`${HOME}/recruit`); await gate(friend, 'out')
  // his computer, with the new link; the phone stays in
  const pc = await device(1440); await pc.goto(url(to('marcus'))); await gate(pc, 'back'); await pc.click('[data-open-mine]'); await pc.waitForSelector('[data-one]'); await fits(pc, 'computer'); await shot(pc, 'today-1440')
  await phone.goto(`${HOME}/recruit`); await phone.waitForSelector('[data-one]'); ok('two devices at once', true)
  await phone.goto(link); await phone.waitForSelector('[data-one]'); ok('his own old email still opens it here', new URL(phone.url()).pathname.startsWith('/recruit'))
  // nowhere else to go
  for (const x of ['/agent', '/settings', '/admin', '/messages', '/agent/billing', `/recruits/${priya}`]) { await pc.goto(HOME + x); await pc.waitForSelector('[data-recruit]'); ok(`${x} brings him back`, new URL(pc.url()).pathname.startsWith('/recruit') && !new URL(pc.url()).pathname.startsWith('/recruits'), pc.url()) }
  // help reaches the leader
  await pc.goto(`${HOME}/recruit`); await pc.click('[data-help]'); await pc.click('[role=radio]'); await pc.click('[data-help-send]'); await pc.waitForFunction(() => /Sent to Casey/.test(document.body.innerText)); ok('help is on the Tracker', /I can’t get into the course/.test((await w.sql('select blocker from public.team_people where id = $1', [marcus]))[0].blocker.note))
  // password, then sign out
  await pc.click('.fx-me'); await pc.click('[data-add-password]'); await pc.fill('[data-password]', 'long-enough-1'); await pc.click('[data-password-save]'); await pc.waitForFunction(() => /Password added/.test(document.body.innerText))
  await pc.click('.fx-me'); await pc.click('[data-sign-out]'); await gate(pc, 'out'); await pc.reload(); await gate(pc, 'out'); await phone.reload(); await phone.waitForSelector('[data-recruit]')
  // the leader looks: covered until he shares, and says who filled what in
  const casey = await device(1440, await w.session(CASEY)); await casey.goto(`${HOME}/recruits/${marcus}`); await casey.waitForSelector('[data-lead-bar]'); await fits(casey, 'leader’s view'); await shot(casey, 'leader-1440')
  await casey.goto(`${HOME}/recruits/${marcus}/info/live`); await casey.waitForSelector('[data-f="city"]'); await casey.fill('[data-f="city"]', 'Tulsa'); await casey.locator('[data-f="city"]').blur(); await casey.waitForFunction(() => /Casey filled this in|Saved/.test(document.body.innerText))
  await casey.goto(`${HOME}/recruits/${marcus}/info/share`); await casey.waitForFunction(() => /Only Marcus can say yes/.test(document.body.innerText)); ok('she can’t agree for him', !await casey.$('[data-agree]'))
  await phone.goto(`${HOME}/recruit/info/live`); await phone.waitForFunction(() => /Casey filled this in/.test(document.body.innerText)); ok('he sees she filled it in', true); await phone.fill('[data-f="street"]', '9 Private Rd'); await phone.locator('[data-f="street"]').blur(); await phone.waitForSelector('.r46-ok')
  await casey.goto(`${HOME}/recruits/${marcus}/info/live`); await casey.waitForSelector('[data-covered="street"]'); ok('what he typed is covered', !/9 Private/.test(await casey.content()))
  // the leader opens the link she copied
  const copied = await lead.copy(marcus); await casey.goto(copied); await gate(casey, 'not-yours'); await casey.click('[data-gate] .tp-primary'); ok('and it still works for him', (await w.admin('recruit_link_look', { p_raw: copied.split('#')[1] })).state === 'good')
  // the Agents page itself
  await casey.goto(`${HOME}/agent/team?tab=agents&person=${marcus}`); await casey.waitForSelector('[data-portal="on"]', { timeout: 15000 }).then(() => ok('the Agents page shows his portal', true), async () => { ok('the Agents page shows his portal', false, (await text(casey)).slice(0, 300)) }); await shot(casey, 'agents-1440')
  const word = await casey.locator('[data-same-step]').innerText().catch(() => ''); await phone.goto(`${HOME}/recruit`); await phone.waitForSelector('[data-one]'); const step = /Step (\d)/.exec(word)?.[1]; ok('same step on both', await phone.locator('.r46-stages .is-now i').innerText() === step, word)
  // stop reminders, from the bottom of an email
  const stop = await device(390); await stop.goto(`${HOME}/path${/#stop-[0-9a-f-]{36}/.exec(to('marcus').text)[0]}`); await gate(stop, 'stop'); await stop.click('[data-stop-yes]'); await stop.waitForFunction(() => /Reminders are off/.test(document.body.innerText)); ok('reminders are off', (await w.sql('select reminders from public.team_path where person_id = $1', [marcus]))[0].reminders === false)
  for (const p of [phone, pc, friend, casey, stop]) ok('no page crashed', p.errs.length === 0, p.errs[0])
}
const walkPriya = async () => { // sent to the wrong address, and a stranger got in
  await lead.send(priya, 'wrong@example.invalid'); const old = url(to('wrong')), stranger = await device(390)
  await stranger.goto(old); await gate(stranger, 'hello'); await stranger.click('[data-lets-start]'); await stranger.waitForSelector('[data-one]')
  await lead.send(priya, 'priya@example.invalid'); await stranger.reload(); await gate(stranger, 'out'); ok('the stranger is signed out', true); await stranger.goto(old); await stranger.reload(); await gate(stranger, 'old')
  const m = w.mails.length; await stranger.click('[data-old-link]'); await stranger.waitForFunction(() => /Check your email/.test(document.body.innerText)); ok('and can’t ask for another', w.mails.length === m, w.mails.at(-1).to)
  const p = await device(360); await p.goto(url(to('priya'))); await p.waitForSelector('[data-gate="hello"], [data-gate="back"]'); await p.click('[data-gate] .tp-primary'); await p.waitForSelector('[data-one]'); ok('Priya is in, on the same account', (await w.sql("select count(*)::int n from public.profiles where role::text = 'recruit' and email like '%priya%'"))[0].n === 1)
  await lead.send(priya, 'priya@example.invalid', { replace: true }); await p.reload(); await gate(p, 'out'); ok('Replace link signs every device out', true)
}
const walkKim = async () => { // an agent, and someone who left
  const ben = await device(390, await w.session(AGENT)); await ben.goto(`${HOME}/recruit`); await gate(ben, 'agent'); ok('an agent is told where to go', true)
  await lead.send(kim, 'kim@example.invalid'); const p = await device(390); await p.goto(url(to('kim'))); await gate(p, 'hello'); await p.click('[data-lets-start]'); await p.waitForSelector('[data-one]')
  await w.sql("update public.team_people set out = 'left', out_at = now() where id = $1", [kim]); await p.reload(); await p.waitForSelector('[data-gate="closed"], [data-gate="out"]'); ok('Not in anymore closes it kindly', true)
}
const safe = f => f().catch(e => ok(f.name, false, String(e.message || e).split('\n').slice(0, 3).join(' ')))
await Promise.all([safe(walkMarcus), safe(walkPriya), safe(walkKim)])
const five = new Set(['recruit_home', 'recruit_save', 'recruit_file_new', 'recruit_file_done', 'recruit_file', 'password']), rec = asked.filter(x => x[0] === 'recruit')
ok('a recruit’s browser only ever asks for its own calls', rec.every(x => five.has(x[1])), [...new Set(rec.filter(x => !five.has(x[1])).map(x => x[1]))].join())
if (SHOTS) writeFileSync(join(SHOTS, 'classes.txt'), [...seen].join('\n'))
console.log(`${n - bad} of ${n} checks pass`); process.exit(bad ? 1 : 0)
