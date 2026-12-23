// P1234 — the full walk, offline: the real built page and the real recruit-path rules on a throwaway copy of the database
// (every migration replayed in memory, like run-sql-tests.mjs). Nothing touches live and no email leaves: they land in `mails`.
//   VITE_SUPABASE_URL=http://127.0.0.1:5299 VITE_SUPABASE_ANON_KEY=walk npx vite build --outDir <dir>
//   node scripts/p1234-walk.mjs <dir> [shots dir]
import { createServer } from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { EXTENSIONS, PGlite, SUPABASE_STANDIN, replay } from './run-sql-tests.mjs'
import { handle, sweep } from '../supabase/functions/recruit-path/core.js'
import { withCourse, withPaths } from '../src/lib/path1234.js'
import { buildRows, withRules } from '../src/lib/tracker1223.js'

const [DIST, SHOTS] = process.argv.slice(2), PORT = 5299, HOME = `http://127.0.0.1:${PORT}`
const limit = setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 160000)
let bad = 0, n = 0
const ok = (what, pass, more = '') => { n++; if (!pass) { bad++; console.log(`BAD  ${what} ${more}`) } }

// ── the database ──
const db = await PGlite.create({ extensions: EXTENSIONS })
const available = new Set((await db.query('select name from pg_available_extensions')).rows.map(r => r.name))
await db.exec(SUPABASE_STANDIN)
const rep = await replay(db, available); ok('every migration loads', !rep.failures.length, rep.failures.map(f => f.file).join())
const seed = readFileSync(new URL('../supabase/tests/p1234_my_path.sql', import.meta.url), 'utf8').replace(/\r\n/g, '\n')
await db.exec('create extension if not exists pgtap with schema extensions; set search_path = public, extensions;')
// one block: the seed's role switches only last inside a transaction
await db.exec(`begin; ${seed.slice(seed.indexOf('-- P1234'), seed.indexOf('-- a. on for'))}
  select pg_temp.as_owner();
  insert into public.team_tracker_settings (team_id, paths_on, rules) values (pg_temp.t(), true, '{"path":{"course_link":"https://course.example.com"}}')
  on conflict (team_id) do update set paths_on = true, rules = excluded.rules; commit;`)
const TESS = 'a1366000-0000-4000-8000-000000000001'
let line = Promise.resolve()
const one = f => (line = line.then(f, f))
const call = (role, uid) => (fn, args = {}) => one(() => db.transaction(async tx => {
  await tx.query("select set_config('role', $1, true), set_config('request.jwt.claims', $2, true)", [role, JSON.stringify({ sub: uid, role })])
  const k = Object.keys(args)
  try {
    return (await tx.query(`select public.${fn}(${k.map((x, i) => `${x} => $${i + 1}`).join(', ')}) as r`, k.map(x => args[x]))).rows[0].r
  } catch (e) {
    const shown = e.code === 'P0001' || e.code === '42501'
    throw Object.assign(new Error(shown ? e.message : 'That didn’t save. Try again.'), { code: e.hint || undefined, shown, raw: `${fn}: ${e.message}` })
  }
}))
const admin = call('service_role', null), sql = (q, a) => one(() => db.query(q, a)).then(r => r.rows)
const pid = async who => (await sql('select pg_temp.p($1) as id', [who]))[0].id

// ── the server: the built app, the function, and a pretend file store ──
const mails = [], files = new Map(); let online = true
const deps = auth => ({
  admin, leader: async () => (auth === 'Bearer tess' ? { id: TESS, rpc: call('authenticated', TESS) } : null),
  send: async m => { if (!online) throw new Error('down'); mails.push(m); return true },
  upload: async path => ({ path, url: `${HOME}/up/${encodeURIComponent(path)}` }), sign: async p => `${HOME}/down/${encodeURIComponent(p)}`,
  over: async () => false, isCron: async () => false, site: HOME, fn: `${HOME}/functions/v1/recruit-path`, log: m => ok('no server trouble', false, m),
})
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const server = createServer(async (q, s) => {
  const u = new URL(q.url, HOME), chunks = []
  for await (const c of q) chunks.push(c)
  const buf = Buffer.concat(chunks), json = (code, x) => { s.writeHead(code, { 'Content-Type': 'application/json' }); s.end(JSON.stringify(x)) }
  if (u.pathname.startsWith('/up/')) { const k = decodeURIComponent(u.pathname.slice(4)); files.set(k, buf); await sql("insert into storage.objects (bucket_id, name) values ('recruit-files', $1)", [k]).catch(e => ok('the file store', false, e.message)); return json(200, {}) }
  if (u.pathname.startsWith('/down/')) { const f = files.get(decodeURIComponent(u.pathname.slice(6))); s.writeHead(f ? 200 : 404, { 'Content-Disposition': 'attachment; filename="file.pdf"' }); return s.end(f) }
  if (u.pathname === '/functions/v1/recruit-path') {
    if (!online) return json(503, {})
    const stop = u.searchParams.get('stop')
    try { const r = await handle(deps(q.headers.authorization), stop ? { action: 'stop', code: stop } : JSON.parse(buf.toString()), 'ip'); return json(r.status, r.body) } catch (e) {
      if (!e.shown) ok('no hidden error', false, e.raw || e.stack)
      return json(400, { error: e.message, code: e.code })
    }
  }
  if (/^\/(auth|rest|functions|storage|realtime)\//.test(u.pathname)) return json(404, {})
  let f = join(DIST, u.pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html')
  s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f))
}).listen(PORT)
const leader = b => fetch(`${HOME}/functions/v1/recruit-path`, { method: 'POST', headers: { Authorization: 'Bearer tess' }, body: JSON.stringify(b) }).then(r => r.json())
const to = who => mails.filter(m => m.to === `${who}@example.invalid`).at(-1)
const linkIn = m => /http:\S+\/path#[0-9a-f]{64}(?=\s|$)/.exec(m.text)[0]

// ── the phone: 360 wide ──
const b = await chromium.launch()
const phone = async url => {
  const c = await b.newContext({ viewport: { width: 360, height: 740 }, isMobile: true, hasTouch: true, timezoneId: 'America/New_York', acceptDownloads: true })
  const p = await c.newPage(); p.setDefaultTimeout(9000); p.errs = []
  p.on('pageerror', e => p.errs.push(e.message)); p.on('request', r => { if (/[0-9a-f]{64}/.test(r.url())) p.errs.push('the link was in an address') })
  await p.goto(url); await p.waitForSelector('[data-my-path], [data-path-closed]'); return p
}
const text = p => p.evaluate(() => document.querySelector('main').innerText)
const fits = async (p, w) => {
  const m = await p.evaluate(() => ({ side: document.documentElement.scrollWidth - innerWidth, small: [...document.querySelectorAll('.p34 button, .p34 a')].filter(e => e.offsetHeight && e.offsetHeight < 43).map(e => e.innerText) }))
  ok(`${w}: fits 360`, m.side <= 0 && !m.small.length, JSON.stringify(m))
}
const nextIs = async (p, key) => { try { await p.waitForSelector(`[data-next="${key}"]`) } catch { ok(`next is ${key}`, false, (await text(p)).slice(0, 160)); throw new Error(`stuck before ${key}`) } n++ }
const shot = async (p, name) => { if (SHOTS) { await p.waitForTimeout(500); await p.screenshot({ path: join(SHOTS, `walk-${name}.png`) }) } }
const won = async p => { await p.waitForSelector('[data-win]'); await p.click('[data-win] .p34-go'); await p.waitForSelector('[data-win]', { state: 'detached' }) }
const tap = async (p, key) => { await nextIs(p, key); await p.click('[data-go]'); await won(p) }
const pickOne = async (p, label, v) => { await p.click(`.p34-form [aria-label^="${label}"]`); await p.waitForSelector('.fx-sellist'); await p.locator('.fx-sellist [role="option"]', { hasText: v }).first().click(); await p.waitForSelector('.fx-sellist', { state: 'detached' }) }
const info = async (p, x) => {
  await p.click('[data-go]'); await p.waitForSelector('.p34-form')
  for (const [label, v] of Object.entries(x)) {
    if (label === 'state') await pickOne(p, 'State', v); else await p.locator('.p34-form label', { hasText: label }).locator('input').fill(v)
  }
  await p.locator('.p34-share input').check(); await p.click('button:has-text("Save and agree")'); await won(p)
}
const book = async (p, day, time) => {
  await p.click('[data-go]'); await pickOne(p, 'Day', day); await pickOne(p, 'Time', time)
  await p.locator('.tp-sheet-f .tp-primary').click(); await won(p)
}
const dayWord = k => new Date(Date.now() + k * 864e5).toLocaleDateString('en-US', { timeZone: 'America/New_York', month: 'short', day: 'numeric' })
const dayIn = k => new Date(Date.now() + k * 864e5).toLocaleDateString('en-CA', { timeZone: 'America/New_York' })
const person = async who => (await sql('select * from public.team_people where id = pg_temp.p($1)', [who]))[0]
const MARCUS = { 'Email': 'marcus.vtr@example.com', 'Phone': '(512) 555-0142', state: 'Texas' }

const passer = async () => {
  const sent = await leader({ action: 'send', id: await pid('Marcus Reed') }); ok('Send says so', sent.sent && sent.email === 'marcus@example.invalid', JSON.stringify(sent))
  const url = linkIn(to('marcus')), p = await phone(url)
  ok('not for search engines', await p.evaluate(() => document.querySelector('head [name=robots][content*=noindex]') != null)); await fits(p, 'first open')
  await nextIs(p, 'info'); await info(p, MARCUS)
  let x = await text(p); ok('saved info isn’t a price or a promise', !/\$\d|undefined|null|NaN/.test(x))
  if (await p.locator('[data-next="new_email"]').count()) await tap(p, 'new_email').catch(() => {})
  await tap(p, 'course_start'); await nextIs(p, 'chapters'); await fits(p, 'chapters'); await shot(p, 'chapters')
  ok('the course link is the one in settings', await p.locator('a[href="https://course.example.com"]').count() === 1)
  // two devices: a second phone has the same page open while the first one works
  const other = await phone(url)
  for (let i = 1; i <= 12; i++) { await p.waitForSelector(`[data-go]:has-text("chapter ${i}")`); await p.click('[data-go]'); await won(p) }
  await other.evaluate(() => document.dispatchEvent(new Event('visibilitychange'))); await nextIs(other, 'course_exam'); await other.context().close()
  // a file, up and back down
  const [ch] = await Promise.all([p.waitForEvent('filechooser'), p.click('[data-add]')]); await ch.setFiles({ name: 'cert.pdf', mimeType: 'application/pdf', buffer: Buffer.from('%PDF-1.4 walk') })
  await p.waitForSelector('.p34-files li'); const [d] = await Promise.all([p.waitForEvent('download'), p.click('.p34-files button')]); ok('their file comes back', readFileSync(await d.path(), 'utf8') === '%PDF-1.4 walk')
  await tap(p, 'course_exam'); await nextIs(p, 'exam_booked'); await book(p, dayWord(3), '10:30 AM')
  ok('the leader’s step moved', (await person('Marcus Reed')).step === 'exam'); x = await text(p); ok('the countdown', /\b3\b/.test(x) && /10:30 AM/.test(x), x.slice(0, 200)); await fits(p, 'booked'); await shot(p, 'booked')
  await nextIs(p, 'fingerprints_booked'); await book(p, dayWord(3), '1:00 PM')
  // two reminders on the way: three days out now, then the day comes and goes
  await sweep(deps(), new Date(`${dayIn(0)}T16:30:00Z`)); ok('nothing more on the day the page email went', !mails.some(m => m.to === 'marcus@example.invalid' && /10:30 AM/.test(m.text)))
  await sql("update public.team_path set mail_at = null, mails = '{\"page\":\"2026-01-01T00:00:00Z\"}' where person_id = pg_temp.p('Marcus Reed')")
  // (the other recruits sweep at the same time, so count his by what they say)
  const at11 = new Date(`${dayIn(0)}T16:30:00Z`), three = () => mails.filter(m => m.to === 'marcus@example.invalid' && /10:30 AM/.test(m.text)).length
  await sweep(deps(), at11); ok('one reminder: three days out', three() === 1, mails.map(m => `${m.to} ${m.subject}`).join(' | ')); await sweep(deps(), at11); ok('not twice the same day', three() === 1)
  await sql("update public.team_people set dates = dates || jsonb_build_object('exam_at', $1::text, 'fingerprints_at', $2::text) where id = pg_temp.p('Marcus Reed')", [`${dayIn(-1)}T10:30`, `${dayIn(-1)}T13:00`])
  ok('they’re asked before their leader', (await admin('my_path_first', { p_team: (await person('Marcus Reed')).team_id })).includes(await pid('Marcus Reed')))
  await p.reload(); await p.waitForSelector('[data-ask="result"]'); await fits(p, 'how did it go'); await p.click('text=I passed'); await won(p)
  ok('passed on the Tracker', (await person('Marcus Reed')).step === 'passed'); await nextIs(p, 'license')
  await tap(p, 'license'); await tap(p, 'fingerprints_done'); await nextIs(p, 'npn_issued')
  // the leader’s side of the same person
  const d1 = withPaths(await call('authenticated', TESS)('team_tracker')), me = d1.people.find(q => q.name === 'Marcus Reed')
  ok('the leader sees their file, answer and info', me.files?.[0]?.kind === 'Certificate' && me.said === 'passed' && me.info?.email === 'marcus.vtr@example.com' && !!me.agreed_at, JSON.stringify([me.files, me.said]))
  ok('and chapters on the row', withCourse(buildRows(d1.people, withRules(d1.rules)), d1.people, withRules(d1.rules)).some(r => r.name === 'Marcus Reed') && me.course.list.length === 12)
  const f = await leader({ action: 'leader_file', id: me.files[0].id }); ok('and can open the file', (await (await fetch(f.url)).text()) === '%PDF-1.4 walk')
  // forwarded: a friend with the link sees one person’s steps, nobody else’s; replaced: the old link is dead
  const friend = await phone(url), seen = await text(friend); ok('a forwarded link shows nobody else', !/Fay|Sid|Dana|Casey|commission/i.test(seen))
  const re = await leader({ action: 'send', id: await pid('Marcus Reed'), replace: true }); ok('replaced', re.sent)
  await friend.reload(); await friend.waitForSelector('[data-path-closed]'); ok('the old link is closed', /doesn’t work/.test(await text(friend))); await fits(friend, 'closed'); await shot(friend, 'closed')
  await p.click('[data-go]').catch(() => {}); await p.goto('about:blank'); const p2 = await phone(linkIn(to('marcus'))); await nextIs(p2, 'npn_issued')
  return [p, p2, friend]
}
const failer = async () => {
  await leader({ action: 'send', id: await pid('Fay Second') }); const p = await phone(linkIn(mails.filter(m => m.to === 'fay@example.invalid').at(-1)))
  await sql("update public.team_people set step = 'exam', dates = dates || jsonb_build_object('course_start', $2::text, 'exam_at', $1::text) where id = pg_temp.p('Fay Second')", [`${dayIn(-1)}T10:30`, dayIn(-15)])
  await p.reload(); await p.waitForSelector('[data-ask="result"]'); await p.click('text=Not this time'); await won(p)
  let f = await person('Fay Second'); ok('back at Studying, date kept', f.step === 'studying' && f.dates.exam_result === 'failed'); await fits(p, 'after a fail'); await shot(p, 'failed')
  await p.waitForSelector('[data-go]'); if (await p.locator('[data-next="info"]').count()) await info(p, { ...MARCUS, Email: 'fay.vtr@example.com' })
  for (const k of ['new_email', 'course_start']) if (await p.locator(`[data-next="${k}"]`).count()) await tap(p, k)
  await nextIs(p, 'exam_booked'); await book(p, dayWord(5), '9:00 AM'); f = await person('Fay Second'); ok('the new date is the retake', f.dates.retake_at?.startsWith(dayIn(5)), JSON.stringify(f.dates))
  // Stop, from the email
  const off = await phone(`${p.url()}.stop`); await off.click('[data-stop]'); await off.waitForSelector('text=Reminders are off'); await shot(off, 'stop')
  ok('stopped', (await sql("select reminders from public.team_path where person_id = pg_temp.p('Fay Second')"))[0].reminders === false)
  const k = mails.length; await sweep(deps(), new Date(`${dayIn(4)}T16:30:00Z`)); ok('no more emails', !mails.slice(k).some(m => m.to === 'fay@example.invalid'))
  await p.reload(); await p.waitForSelector('[data-reminders]'); await p.click('[data-reminders]'); await p.waitForSelector('[data-reminders]:has-text("Stop reminders")')
  const code = mails.filter(m => m.to === 'fay@example.invalid')[0].headers['List-Unsubscribe'].slice(1, -1); await fetch(code, { method: 'POST', body: 'List-Unsubscribe=One-Click' })
  ok('an email app’s own button works', (await sql("select reminders from public.team_path where person_id = pg_temp.p('Fay Second')"))[0].reminders === false)
  // no signal
  online = false; await p.reload(); await p.waitForSelector('[data-path-closed] button'); ok('no signal says so', /Check your signal/.test(await text(p))); online = true; await p.click('[data-path-closed] button'); await p.waitForSelector('[data-my-path]')
  return [p, off]
}
const silent = async () => {
  const none = await leader({ action: 'send', id: await pid('Sid Silent') }); ok('no email: asks for one', none.code === 'email', JSON.stringify(none))
  await leader({ action: 'send', id: await pid('Sid Silent'), email: 'wrong@example.invalid' }); const old = linkIn(to('wrong'))
  await leader({ action: 'send', id: await pid('Sid Silent'), email: 'sid@example.invalid' }); const w = await phone(old); ok('a wrong email’s link dies when it’s fixed', (await w.locator('[data-path-closed]').count()) === 1)
  const p = await phone(linkIn(to('sid'))); await info(p, { ...MARCUS, Email: 'sid.vtr@example.com' }); if (await p.locator('[data-next="new_email"]').count()) await tap(p, 'new_email'); await tap(p, 'course_start'); await nextIs(p, 'chapters')
  const back = h => sql("update public.team_path set mail_at = null, mails = '{\"day1\":\"2026-01-01T00:00:00Z\"}', course = course || jsonb_build_object('at', now() - make_interval(hours => $1)) where person_id = pg_temp.p('Sid Silent')", [h])
  const noon = new Date(`${dayIn(0)}T16:30:00Z`), quiet = () => sql("select count(*)::int n from public.notifications where title = 'Sid has gone quiet'").then(r => r[0].n)
  await back(30); let k = mails.length; await sweep(deps(), noon); ok('24 hours: one email to them', mails.slice(k).filter(m => m.to === 'sid@example.invalid').length === 1, mails.slice(k).map(m => `${m.to} ${m.subject}`).join()); await admin('my_path_quiet', { p_now: noon }); ok('and the leader isn’t told yet', await quiet() === 0)
  await back(60); await admin('my_path_quiet', { p_now: noon }); const told = await quiet(); ok('48 hours: the leaders are told', told > 0); await admin('my_path_quiet', { p_now: noon }); ok('once', await quiet() === told); ok('and nobody is removed', (await person('Sid Silent')).out == null)
  // stuck
  await p.reload(); await p.click('text=I’m stuck'); await p.click('.p34-why [role="radio"]'); await p.locator('.tp-sheet-f .tp-primary').click(); await p.waitForTimeout(500); ok('“I’m stuck” reaches the Tracker', !!(await person('Sid Silent')).blocker)
  // too old, then taken off
  await sql("update public.team_path set expires_at = now() - interval '1 minute' where person_id = pg_temp.p('Sid Silent')"); await p.reload(); await p.waitForSelector('[data-path-closed]')
  await sql("update public.team_path set expires_at = now() + interval '9 days' where person_id = pg_temp.p('Sid Silent')"); await sql("update public.team_people set out = 'left' where id = pg_temp.p('Sid Silent')").catch(e => ok('take off', false, e.message))
  await p.reload(); await p.waitForSelector('[data-my-path="gone"]'); ok('a goodbye, and nothing else', !/chapter|Sid/i.test(await text(p))); await fits(p, 'goodbye')
  return [p, w]
}
const licensed = async () => {
  await leader({ action: 'send', id: await pid('Dana Ortiz') }); const p = await phone(linkIn(mails.filter(m => m.to === 'dana@example.invalid').at(-1)))
  const x = await text(p); ok('already licensed: no course', !/Finish chapter/.test(x)); await nextIs(p, 'info'); await info(p, { ...MARCUS, Email: 'dana.vtr@example.com' }); await fits(p, 'licensed'); await shot(p, 'licensed')
  await p.waitForSelector('[data-next]'); const k = await p.getAttribute('[data-next]', 'data-next'); ok('goes on to joining, not studying', !['course_start', 'chapters', 'exam_booked', 'license'].includes(k), k)
  return [p]
}
const LOOK = () => ['.p34-page', '.p34-top img', '.p34-next', '.p34-next h2', '.p34-next p', '.p34-go', '.p34-blocks > .is-now', '.p34-soft', '.p34-all', '.p34-stage > button > b', '.p34-foot button'].map(q => { const e = document.querySelector(q), c = e && getComputedStyle(e); return c ? [q, c.color, c.backgroundColor, c.backgroundImage.replace(/url\([^)]*\)/g, 'url'), c.borderRadius, c.fontSize, c.fontWeight, c.fontFamily, c.borderColor, c.boxShadow, c.backdropFilter].join('|') : `${q} missing` })
const looks = async () => {
  const p = await phone(linkIn(mails.filter(m => m.to === 'sam@example.invalid').at(-1))); await info(p, { ...MARCUS, Email: 'sam.vtr@example.com' }); await tap(p, 'course_start'); await nextIs(p, 'chapters')
  for (const theme of ['light', 'dark']) {
    const real = linkIn(mails.filter(m => m.to === 'sam@example.invalid').at(-1))
    for (const [q, u] of [[p, real], [p, `${HOME}/template/path/marcus`]]) { await q.evaluate(t => localStorage.setItem('ohvara-theme', t), theme); await q.goto('about:blank'); await q.goto(u); await q.waitForSelector('.p34-foot'); await q.waitForTimeout(500); (looks[theme] ||= []).push(await q.evaluate(LOOK)); await shot(q, `look-${theme}-${looks[theme].length}`);  }
    const [a, z] = looks[theme], off = a.filter((v, i) => v !== z[i]); ok(`${theme}: the real page looks like the approved picture`, !off.length, off.map(v => `\n  real ${v}\n  pic  ${z[a.indexOf(v)]}`).join(''))
  }
  return [p]
}
await sql("insert into public.team_people (team_id, name, step, email) values (pg_temp.t(), 'Sam Look', 'studying', 'sam@example.invalid')"); await leader({ action: 'send', id: await pid('Sam Look') })
const all = await Promise.all(Object.entries({ passer, failer, silent, licensed, looks }).map(([k, f]) => f().catch(e => { ok(k, false, e.message.slice(0, 1100)); return [] })))
ok('no errors on any phone', !all.flat().some(p => p.errs.length), all.flat().flatMap(p => p.errs).join(' | '))
await b.close(); server.close(); await db.close(); clearTimeout(limit)
console.log(`${n - bad} of ${n} good`); process.exit(bad ? 1 : 0)
