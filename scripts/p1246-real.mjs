// P1246 — the real built app against a throwaway Ohvara (p1246-stage.mjs): links, sign-in, two devices, a forwarded link, a wrong
// email, a 360-wide phone, the leader looking. Nothing touches live and no email leaves.
//   VITE_SUPABASE_URL=http://127.0.0.1:5298 VITE_SUPABASE_ANON_KEY=walk npx vite build --outDir <dir>
//   node scripts/p1246-real.mjs <dir> [shots dir]
import { createServer } from 'node:http'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { AGENT, CASEY, TEAM, readJwt, stage } from './p1246-stage.mjs'
import { PATH } from '../src/lib/path1234.js'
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

const lead = portalApi(w.client(await w.session(CASEY)))
const person = async (name, x = {}) => (await w.sql(`insert into public.team_people (team_id, name, step, handler) values ($1, $2, $3, $4) returning id`, [TEAM, name, x.step || 'studying', CASEY]))[0].id
const marcus = await person('Marcus Dunn'), priya = await person('Priya Nolan'), kim = await person('Kim Extra'), jo = await person('Jo Ready', { step: 'contracting' }), dana = await person('Dana Ortiz', { step: 'contracting' }), finn = await person('Finn Again')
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
  const seenBy = () => w.mails.filter(x => /^(wrong|priya)@/.test(x.to)).length, m = seenBy(); await stranger.click('[data-old-link]'); await stranger.waitForFunction(() => /Check your email/.test(document.body.innerText)); ok('and can’t ask for another', seenBy() === m, w.mails.at(-1).to)
  const p = await device(360); await p.goto(url(to('priya'))); await p.waitForSelector('[data-gate="hello"], [data-gate="back"]'); await p.click('[data-gate] .tp-primary'); await p.waitForSelector('[data-one]'); ok('Priya is in, on the same account', (await w.sql("select count(*)::int n from public.profiles where role::text = 'recruit' and email like '%priya%'"))[0].n === 1)
  await lead.send(priya, 'priya@example.invalid', { replace: true }); await p.reload(); await gate(p, 'out'); ok('Replace link signs every device out', true)
}
const walkKim = async () => { // an agent, and someone who left
  const ben = await device(390, await w.session(AGENT)); await ben.goto(`${HOME}/recruit`); await gate(ben, 'agent'); ok('an agent is told where to go', true)
  await lead.send(kim, 'kim@example.invalid'); const p = await device(390); await p.goto(url(to('kim'))); await gate(p, 'hello'); await p.click('[data-lets-start]'); await p.waitForSelector('[data-one]')
  await w.sql("update public.team_people set out = 'left', out_at = now() where id = $1", [kim]); await p.reload(); await p.waitForSelector('[data-gate="closed"], [data-gate="out"]'); ok('Not in anymore closes it kindly', true)
}
const walkJo = async () => { // every step done: an agent, a recruit again, then an agent whose Dialer the leader pays for
  await lead.send(jo, 'jo@example.invalid'); const p = await device(390); await p.goto(url(to('jo'))); await gate(p, 'hello'); await p.click('[data-lets-start]'); await p.waitForSelector('[data-one]')
  const money = async () => (await w.sql('select (select count(*) from public.lead_spend_charges)::int + (select count(*) from public.dialer_subscriptions)::int n'))[0].n, none = await money()
  let e = await lead.agent(jo, true).catch(x => x); ok('not ready: refused, and says why', e.code === 'missing' && e.message.startsWith('Not yet'), e.message)
  const all = Object.fromEntries(PATH.flatMap(i => [i.key, i.tk]).filter(Boolean).map(k => [k, { at: new Date().toISOString(), by: 'Casey Rivers' }]))
  await w.sql(`update public.team_people set done = $2, npn = '20010046', states = '{OK,TX}', training = array['a','b','c','d','e','f'], dates = '{"exam_result":"passed","course_start":"2026-12-01"}' where id = $1`, [jo, JSON.stringify(all)])
  await w.sql(`update public.team_path set course = $2 where person_id = $1`, [jo, JSON.stringify({ at: new Date().toISOString(), final: 'passed', list: Array.from({ length: 12 }, (_, i) => ({ n: i + 1, end: '2026-12-10' })) })])
  const left = (await lead.agentLook(jo)).missing; ok('every step counts as done', left.length === 0, JSON.stringify(left))
  const at = q => q.evaluate(() => location.pathname), key = q => q.evaluate(() => JSON.parse(localStorage.getItem('sb-127-auth-token')).refresh_token)
  // the leader, on a computer
  const casey = await device(1440, await w.session(CASEY)); await casey.goto(`${HOME}/agent/team?tab=agents&person=${jo}`); await casey.waitForSelector('[data-make]'); await casey.click('[data-make]'); await casey.waitForSelector('[data-make-in="free"]')
  ok('his NPN is on it', (await casey.locator('[data-make-in]').innerText()).includes('20010046')); ok('$0 today', (await casey.locator('[data-make-cost]').innerText()).includes('$0')); await shot(casey, 'make-free'); const sent = w.mails.length
  await casey.click('[data-make-yes]'); await casey.waitForSelector('[data-portal="agent"]').then(() => ok('her list says he is an agent', true), async () => ok('her list says he is an agent', false, (await text(casey)).slice(0, 400)))
  const m = w.mails.filter(x => x.to === 'jo@example.invalid').at(-1); ok('one email, to him, answered to Casey', w.mails.length > sent && m.reply === 'casey@example.invalid' && m.subject === 'You’re in', JSON.stringify(m)); ok('nothing was charged', await money() === none)
  // his page was open the whole time: the same sign-in turns into an agent's
  const was = await key(p); await p.reload(); await gate(p, 'youin'); await fits(p, 'you’re in'); await shot(p, 'youin-390'); ok('the same sign-in, never asked again', was === await key(p)); ok('and he is asked for a password there too', await p.locator('[data-password]').count() === 1)
  await p.click('[data-youin-steps]'); await gate(p, 'back'); ok('his seven steps, nothing to change', await p.locator('.r46-back li').count() === 7 && await p.locator('[data-gate] input, [data-gate] select').count() === 0); await fits(p, 'the look back')
  await p.goto(HOME); await p.waitForFunction(() => location.pathname.startsWith('/agent')); ok('home is the agent portal', true)
  // the email's link, on a phone that never signed in: signed in, password picked there, straight into the portal. No Forgot password anywhere.
  ok('the email has no sign-in page or Forgot password in it', !/login|forgot/i.test(m.text + m.html) && /\/path#[0-9a-f]{64}/.test(m.text), m.text)
  await casey.waitForSelector('[data-no-pass]'); await casey.click('[data-agent-mail]'); await casey.waitForFunction(() => /Sent to jo@/.test(document.body.innerText)); const m2 = to('jo'); ok('she can email it again', m2 !== m && m2.subject === 'You’re in')
  const nu = await device(390), old = await device(390); await nu.goto(url(m)); await gate(nu, 'youin'); await fits(nu, 'the new agent’s link'); await shot(nu, 'youin-pass-390')
  await nu.fill('[data-password]', 'short'); ok('a short one can’t be saved', await nu.locator('[data-youin-go]').isDisabled())
  await nu.fill('[data-password]', 'weak-pass-1'); await nu.click('[data-youin-go]'); await nu.waitForSelector('[role="alert"]'); ok('a refused password says why and stays put', /weak/.test(await nu.locator('[role="alert"]').innerText()) && await nu.locator('[data-password]').count() === 1)
  await nu.fill('[data-password]', 'long-enough-1'); await nu.click('[data-youin-go]'); await nu.waitForFunction(() => location.pathname.startsWith('/agent'), null, { timeout: 9000 }).then(() => ok('one tap: signed in, password saved, in the agent portal', true), async () => ok('one tap: signed in, password saved, in the agent portal', false, `${await at(nu)} ${(await text(nu)).slice(0, 200)}`))
  ok('the password is really his', (await w.sql('select u.encrypted_password x from auth.users u where email = $1', ['jo@example.invalid']))[0].x === 'picked long-enough-1')
  await old.goto(url(m2)); await gate(old, 'signin'); ok('any other link just says sign in', true)
  await nu.goto(url(m2)); await gate(nu, 'youin'); ok('and he is never asked twice', await nu.locator('[data-password]').count() === 0)
  await casey.reload(); await casey.waitForSelector('[data-portal="agent"]'); ok('she sees he is set', await casey.locator('[data-no-pass]').count() === 0)
  // a mistake
  await casey.click('[data-unmake]'); await casey.waitForSelector('[data-portal="on"]'); ok('a recruit again', (await w.sql('select u.role::text r from public.profiles u join public.team_path t on t.user_id = u.id where t.person_id = $1', [jo]))[0].r === 'recruit')
  await nu.goto(`${HOME}/agent`); await nu.waitForTimeout(2500); ok('and nothing of the agent portal answers him', !(await at(nu)).startsWith('/agent') || (await nu.locator('[data-gate]').count()) > 0, `${await at(nu)} ${(await text(nu)).slice(0, 200)}`)
  // now Casey pays for the whole team's Dialer
  await w.sql("insert into public.agency_sponsorships (team_id, product, agent_id, created_by) values ($1, 'dialer', null, $2)", [TEAM, CASEY]); const [{ c }] = await w.sql('select team_cents c from public.dialer_settings where id'), usd = `$${c / 100}`
  e = await lead.agent(jo, true).catch(x => x); ok('no yes to the price: nothing happens', e.code === 'price' && await money() === none, e.message)
  const ph = await device(390, await w.session(CASEY)); await ph.goto(`${HOME}/agent/team?tab=agents&person=${jo}`); await ph.waitForSelector('[data-make]'); await ph.click('[data-make]'); await ph.waitForSelector('[data-make-in="price"]')
  ok('the price is on the page and on the button', (await ph.locator('[data-make-price]').innerText()).includes(`${usd} a week`) && (await ph.locator('[data-make-yes]').innerText()).includes(usd)); await fits(ph, 'the price'); await shot(ph, 'make-price-390')
  await ph.click('[data-make-yes]'); await ph.waitForSelector('[data-portal="agent"]'); const ch = await w.sql('select amount_cents a from public.lead_spend_charges'); ok('one charge, that exact price', ch.length === 1 && ch[0].a === c, JSON.stringify(ch))
  for (const x of [p, casey, ph, nu, old]) ok('no page crashed (agent)', x.errs.length === 0, x.errs[0])
}
// P1254: already licensed with four carriers, a file from the leader, the group message, delete, then invited again. And one who failed.
const PDF = { name: 'receipt.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 test') }
const says = (p, re) => p.waitForFunction(x => new RegExp(x).test(document.body.innerText), re.source)
const choose = async (p, field, label) => { await field.locator('button').first().click(); await p.getByRole('option', { name: label, exact: true }).click() }
const walkDana = async () => {
  await w.sql(`update public.team_people set npn = '20010044', states = array['TX','FL'] where id = $1`, [dana]); await lead.send(dana, 'dana@example.invalid')
  const p = await device(390); await p.goto(url(to('dana'))); await gate(p, 'hello'); await p.click('[data-lets-start]'); await p.waitForSelector('[data-one]')
  await p.goto(`${HOME}/recruit/info`); await p.click('[data-row="before"]'); await p.waitForSelector('[data-before]'); ok('nothing more is asked before a yes', await p.locator('[data-agency]').count() === 0)
  await p.click('[data-pick="yes"]'); await p.fill('[data-agency]', 'Bright Path Life'); ok('no release picked: can’t save yet, and it says why', await p.locator('[data-before-save]').isDisabled())
  const four = [['Americo', 'AM4418', null], ['Mutual of Omaha', '', 'Never sent any'], ['Transamerica', 'TA-9', 'Over 2 years ago'], ['Foresters', '', 'I don’t remember']]
  for (const [i, [name, num, last]] of four.entries()) { if (i) await p.click('[data-car-add]'); const car = p.locator(`[data-car="${i}"]`); await car.locator('[data-car-name]').fill(name); if (num) await car.locator('[data-car-number]').fill(num); await choose(p, car, last || new Date().toLocaleDateString('en-US', { month: 'long', year: 'numeric' })) }
  await p.click('[data-before] [data-pick="yes"] >> nth=1'); ok('a release: no form to end anything', await p.locator('[data-terminate]').count() === 0)
  await p.click('[data-before] [data-pick="no"] >> nth=1'); ok('no release: Eterna’s form is right there', await p.locator('[data-terminate] a').getAttribute('href') === 'https://signoff.eternaops.com/termination'); await fits(p, 'last agency on a phone'); await shot(p, 'before-390')
  await p.click('[data-before-save]'); await says(p, /Saved/); const b = (await w.sql('select before from public.team_path where person_id = $1', [dana]))[0].before; ok('it saved all four', b.carriers.length === 4 && b.release === 'no' && b.carriers[0].number === 'AM4418', JSON.stringify(b))
  const casey = await device(1440, await w.session(CASEY)); await casey.goto(`${HOME}/recruits/${dana}/info/before`); await casey.waitForSelector('[data-covered="before"]'); ok('covered until she shares', !/Bright Path/.test(await casey.content()))
  await casey.goto(`${HOME}/agent/team?tab=agents&person=${dana}`); await casey.waitForSelector('[data-portal]'); ok('and not on her page either', await casey.locator('[data-before-card]').count() === 0)
  await p.goto(`${HOME}/recruit/info/reach`); await p.fill('[data-f="email"]', 'dana.vtr@example.com'); await p.locator('[data-f="email"]').blur(); await p.waitForSelector('.r46-ok'); await p.fill('[data-f="phone"]', '(512) 555-0144'); await p.locator('[data-f="phone"]').blur(); await p.waitForTimeout(500)
  await w.sql(`update public.team_path set info = info || '{"state":"Texas"}' where person_id = $1`, [dana]); await p.goto(`${HOME}/recruit/info/share`); await p.reload(); await p.click('[data-agree]'); await says(p, /You said yes/)
  await casey.reload(); await casey.waitForSelector('[data-before-card]'); const card = await casey.locator('[data-before-card]').innerText(); ok('shared: agency, carriers and the release are on her page', /Came from Bright Path Life/.test(card) && /Americo/.test(card) && /AM4418/.test(card) && /Can’t get a release/.test(card), card)
  // the leader adds a file
  await choose(casey, casey.locator('[data-new-file]'), 'License receipt'); await casey.locator('[data-new-file] input[type=file]').setInputFiles(PDF); await casey.waitForSelector('[data-path-files]'); ok('it says who added it', /Casey added this/.test(await casey.locator('[data-path-files]').innerText())); await fits(casey, 'the leader’s page'); await casey.locator('[data-before-card]').scrollIntoViewIfNeeded(); await shot(casey, 'leader-before-1440')
  await p.goto(`${HOME}/recruit/info/files`); await says(p, /Casey added this/); await choose(p, p.locator('[data-new-file]'), 'Something else'); await p.locator('[data-new-file] input[type=file]').setInputFiles(PDF); await says(p, /File added/); ok('and she can add her own, of any kind', (await w.sql('select kind from public.team_path_files where person_id = $1 and ready and by_name is null', [dana]))[0]?.kind === 'Other'); await fits(p, 'files on a phone')
  // everything done but the leader's part: the message for the group
  const keys = [...new Set(PATH.filter(i => i.key !== 'cleared').flatMap(i => [i.key, i.tk]).filter(Boolean))], all = Object.fromEntries([...keys, 'rec_script', 'rec_ssn', 'rec_bank', 'rec_think', 'rec_family', 'rec_paper'].map(k => [k, { at: new Date().toISOString() }]))
  await w.sql('update public.team_people set done = done || $2::jsonb where id = $1', [dana, JSON.stringify(all)]); await p.goto(`${HOME}/recruit`); await p.waitForSelector('[data-group-message]'); const msg = await p.locator('[data-group-message] textarea').inputValue()
  ok('the message for the group is on Today, filled in', /^Onboarding complete:\nFull Name: Dana Ortiz\nState\(s\): TX, FL\nNPN: 20010044/.test(msg), msg); await fits(p, 'the group message'); await shot(p, 'message-390'); await p.goto(`${HOME}/recruit/steps/calls`); await p.waitForSelector('[data-step="cleared"] [data-group-message]'); ok('and on the last step', true)
  await casey.reload(); await casey.waitForSelector('[data-group-message]'); ok('and on the leader’s page', true)
  // delete
  const pc = await device(1440); await lead.send(dana); await pc.goto(url(to('dana'))); await pc.waitForSelector('[data-gate="back"], [data-recruit]'); if (await pc.$('[data-open-mine]')) await pc.click('[data-open-mine]'); await pc.waitForSelector('[data-recruit]')
  await pc.click('.fx-me'); await pc.click('[data-delete-account]'); await pc.waitForSelector('[data-delete-me]'); await fits(pc, 'delete on a computer'); await shot(pc, 'delete-1440'); ok('locked until the word is typed', await pc.locator('[data-delete-yes]').isDisabled()); await pc.fill('[data-delete-word]', 'delete'); ok('the exact word', await pc.locator('[data-delete-yes]').isDisabled())
  await p.goto(`${HOME}/recruit/info`); await p.click('[data-delete-account]'); await p.waitForSelector('[data-delete-me]'); await p.waitForTimeout(500); await fits(p, 'delete on a phone'); await shot(p, 'delete-390')
  const held = w.files.size; await p.fill('[data-delete-word]', 'DELETE'); await p.click('[data-delete-yes]'); await p.waitForFunction(() => location.pathname === '/login'); await says(p, /account was deleted/); ok('gone, and the sign-in page says so', true)
  ok('both files left storage', w.files.size <= held - 2 && (await w.sql("select count(*)::int n from storage.objects where name like '%' || $1 || '%'", [dana]))[0].n === 0); const [row] = await w.sql('select name, out, phone, email, npn from public.team_people where id = $1', [dana]); ok('only her name stays, as someone who left', row.name === 'Dana Ortiz' && row.out === 'left' && !row.phone && !row.email && !row.npn, JSON.stringify(row))
  await pc.reload(); await gate(pc, 'out'); ok('her computer is signed out too', true)
  await casey.goto(`${HOME}/agent/team?tab=agents`); await casey.waitForTimeout(800); ok('off the leader’s list', !/Dana Ortiz/.test(await casey.locator('main').innerText()))
  // invited again
  await w.client(await w.session(CASEY)).rpc('team_tracker_add', { p_name: 'Dana Ortiz', p_step: 'contracting' }); await lead.send(dana, 'dana@example.invalid'); await p.goto(url(to('dana'))); await gate(p, 'hello'); await p.click('[data-lets-start]'); await p.waitForSelector('[data-one]'); await p.goto(`${HOME}/recruit/info/files`); await says(p, /What is it|Add a file/); ok('back with the same email, starting clean', !/Casey added this/.test(await text(p)))
  for (const x of [p, pc, casey]) ok('no page crashed (last agency)', x.errs.length === 0, x.errs[0])
}
const walkFinn = async () => {
  await w.sql(`update public.team_people set dates = '{"course_start":"2026-12-01","exam_result":"failed","said_result":true}', done = '{"course_start":{},"course_exam":{}}' where id = $1`, [finn]); await lead.send(finn, 'finn@example.invalid')
  const p = await device(390); await p.goto(url(to('finn'))); await gate(p, 'hello'); await p.click('[data-lets-start]'); await says(p, /Book your new test date/); ok('one who failed: the new date is still the one thing', true)
  await p.goto(`${HOME}/recruit/info`); await p.waitForSelector('[data-row="work"]'); ok('and isn’t asked about a last agency', await p.locator('[data-row="before"]').count() === 0 && await p.locator('[data-group-message]').count() === 0); await fits(p, 'info for one who failed')
  // closed by the leader: they can still delete
  await w.sql("update public.team_people set out = 'left' where id = $1", [finn]); await p.goto(`${HOME}/recruit`); await gate(p, 'closed'); await p.click('[data-delete-account]'); await p.fill('[data-delete-word]', 'DELETE'); await p.click('[data-delete-yes]'); await p.waitForFunction(() => location.pathname === '/login'); ok('a closed portal can still be deleted', (await w.sql('select count(*)::int n from public.team_path where person_id = $1', [finn]))[0].n === 0)
  ok('no page crashed (failed)', p.errs.length === 0, p.errs[0])
}
const safe = f => f().catch(e => ok(f.name, false, String(e.message || e).split('\n').slice(0, 3).join(' ')))
const only = (process.argv[4] || '').split(',').filter(Boolean) // e.g. walkJo,walkDana
for (const some of [[walkMarcus, walkPriya, walkKim], [walkJo, walkFinn], [walkDana]]) await Promise.all(some.filter(f => !only.length || only.includes(f.name)).map(safe)) // Casey signs in on a computer in both Jo's and Dana's: one device at a time, so never together
const five = new Set(['recruit_home', 'recruit_save', 'recruit_file_new', 'recruit_file_done', 'recruit_file', 'password']), rec = asked.filter(x => x[0] === 'recruit')
ok('a recruit’s browser only ever asks for its own calls', rec.every(x => five.has(x[1])), [...new Set(rec.filter(x => !five.has(x[1])).map(x => x[1]))].join())
if (SHOTS) writeFileSync(join(SHOTS, 'classes.txt'), [...seen].join('\n'))
console.log(`${n - bad} of ${n} checks pass`); process.exit(bad ? 1 : 0)
