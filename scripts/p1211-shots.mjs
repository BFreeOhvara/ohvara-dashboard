// P1211 — recruitment calls: the leaders' Calendar layer (desktop + phone), the call pop-up (Accept, Request, Accept /
// Deny, How did it go), Recruiting cards + hours, the admin view, and the saintimperialgroup.com booking step + /call.
//   node scripts/p1211-shots.mjs [siteDir] [outDir]   (defaults ../sis-p1211, qa/p1211). Nothing real is called:
//   the portal runs on sample data, the site's API calls are answered here.
import process from 'node:process'
import { mkdirSync, writeFileSync, readFileSync, existsSync } from 'node:fs'
import { join, extname } from 'node:path'
import { createServer as httpServer } from 'node:http'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const SITE = process.argv[2] || '../sis-p1211'
const OUT = process.argv[3] || 'qa/p1211'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const checks = []
const ok = (name, pass, info = '') => { checks.push({ name, pass: !!pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }

async function open(url, width = 1440, height = 900, theme = 'light', root = base) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(root + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1400)
  return { page, errors }
}
const sideways = page => page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth)
const shot = (page, name, full = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full })
const drawer = page => page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].map(d => d.innerText).join('\n'))
const toast = page => page.evaluate(() => document.body.innerText)

// ── 1. Desktop Calendar, a house Team Leader (sample week Mon Nov 2) ───────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { page, errors } = await open('/template/calendar?agency=house', 1440, 900, theme)
  const boxes = () => page.locator('.tp-ev.recruit').count()
  if (theme === 'light') {
    ok('cal: 4 recruitment calls on the leader\'s week', await boxes() === 4, String(await boxes()))
    ok('cal: violet', await page.locator('.tp-ev.recruit.is-violet').count() === 4)
    ok('cal: someone else\'s call greyed', await page.locator('.tp-ev.recruit.is-theirs').count() === 1)
    const hrs = await page.locator('.tp-hours span').count()
    ok('cal: grid stretched past 7 PM for a 6:30 PM call', hrs === 11, `${hrs} hour rows`)
    const fits = await page.evaluate(() => [...document.querySelectorAll('.tp-ev.recruit')].every(b => { const c = b.parentElement.getBoundingClientRect(), r = b.getBoundingClientRect(); return r.bottom <= c.bottom + 1 && r.top >= c.top - 1 }))
    ok('cal: every call box inside its day column', fits)
    await page.click('[data-rc-layer]'); await page.waitForTimeout(300)
    ok('cal: Recruiting layer hides them', await boxes() === 0)
    await page.click('[data-rc-layer]'); await page.waitForTimeout(300)
    ok('cal: and shows them again', await boxes() === 4)
    await shot(page, 'cal-desktop-light')
    // Maria: nobody has it → Accept
    await page.locator('.tp-ev.recruit', { hasText: 'Maria' }).click(); await page.waitForTimeout(900)
    let t = await drawer(page)
    ok('pop-up: open call says nobody has it, offers Accept', t.includes('Nobody has it yet') && await page.locator('[data-rc-accept]').count() === 1)
    ok('pop-up: name, path, state, source, note, call/text', /Maria Lopez/.test(t) && /Getting licensed/.test(t) && /TX/.test(t) && /fb · dec-recruit/.test(t) && /Evenings work best/.test(t) && await page.locator('.rc11-reach a[href^="tel:"]').count() === 1)
    await shot(page, 'popup-open-call')
    await page.click('[data-rc-accept]'); await page.waitForTimeout(900)
    t = await drawer(page)
    ok('pop-up: Accept → Yours', t.includes('Yours'))
    // Keisha: Marcus's → Request to take it
    await page.goto(base + '/template/calendar?agency=house&recruit=sc-keisha', { waitUntil: 'networkidle' }); await page.waitForTimeout(1200)
    t = await drawer(page)
    ok('pop-up: someone else\'s → "Marcus’s call" + Request', t.includes('Marcus’s call') && await page.locator('[data-rc-request]').count() === 1)
    await page.click('[data-rc-request]'); await page.waitForTimeout(900)
    t = await drawer(page)
    ok('pop-up: requested → waiting for them', /You asked Marcus for it/.test(t) && await page.locator('[data-rc-request]').count() === 0)
    await page.keyboard.press('Escape'); await page.waitForTimeout(600)
    // Andre: mine, Marcus asked → Accept / Deny
    await page.goto(base + '/template/calendar?agency=house&recruit=sc-andre', { waitUntil: 'networkidle' }); await page.waitForTimeout(1200)
    t = await drawer(page)
    ok('pop-up: an ask to me shows Accept / Deny', t.includes('Marcus Taylor wants to take this call') && await page.locator('[data-rc-ask]').count() === 1)
    await shot(page, 'popup-ask')
    await page.locator('[data-rc-ask] button', { hasText: 'Deny' }).click(); await page.waitForTimeout(900)
    ok('pop-up: Deny → ask gone, still mine', await page.locator('[data-rc-ask]').count() === 0 && (await drawer(page)).includes('Yours'))
    await page.keyboard.press('Escape'); await page.waitForTimeout(600)
    // Tyler: started, mine → How did it go?
    await page.goto(base + '/template/calendar?agency=house&recruit=sc-tyler', { waitUntil: 'networkidle' }); await page.waitForTimeout(1200)
    ok('pop-up: after the call → How did it go? (3 choices)', await page.locator('[data-rc-how] [data-outcome]').count() === 3)
    await shot(page, 'popup-how')
    await page.click('[data-outcome="next"]'); await page.waitForTimeout(1000)
    ok('pop-up: Next step closes it and says Interview', /moved to Interview/.test(await toast(page)))
    ok('cal: no page errors', errors.length === 0, errors.join(' | '))
  } else {
    ok('cal dark: 4 calls', await boxes() === 4)
    await shot(page, 'cal-desktop-dark')
  }
  await page.close()
}
{ // a bell alert link opens the call
  const { page, errors } = await open('/template/calendar?agency=house&recruit=sc-maria')
  ok('bell link ?recruit= opens the call', (await drawer(page)).includes('Maria Lopez') && errors.length === 0)
  await page.close()
}
{ // a regular agent: no layer
  const { page } = await open('/template/calendar?agency=none')
  ok('regular agent: no Recruiting toggle, no calls', await page.locator('[data-rc-layer]').count() === 0 && await page.locator('.tp-ev.recruit').count() === 0)
  await page.close()
}

// ── 2. Phone Calendar ───────────────────────────────────────────────────────────────────────────────────────────────
for (const w of [390, 360]) {
  const { page, errors } = await open('/template/calendar?agency=house', w, 844)
  const sel = '.ma-weekv .ma-up[data-kind="recruit"]'
  const rows = await page.locator(sel).count()
  ok(`phone ${w}: the week's recruitment calls listed`, rows === 4, String(rows))
  ok(`phone ${w}: violet, someone else's faded`, await page.locator(`${sel}.is-violet`).count() === 4 && await page.locator(`${sel}.is-theirs`).count() === 1)
  await page.click('[data-rc-layer]'); await page.waitForTimeout(300)
  ok(`phone ${w}: Recruiting layer hides them`, await page.locator(sel).count() === 0)
  await page.click('[data-rc-layer]'); await page.waitForTimeout(300)
  ok(`phone ${w}: no sideways scroll`, await sideways(page) <= 0)
  if (w === 390) {
    await shot(page, 'cal-phone390')
    await page.locator(sel, { hasText: 'Andre' }).click(); await page.waitForTimeout(900)
    ok('phone: tap opens the call pop-up', (await drawer(page)).includes('Andre Wallace'))
    await shot(page, 'popup-phone390')
  }
  ok(`phone ${w}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}

// ── 3. Recruiting tab ───────────────────────────────────────────────────────────────────────────────────────────────
for (const [w, name] of [[1440, 'recruiting-desktop'], [390, 'recruiting-phone390']]) {
  const { page, errors } = await open('/template/team?agency=house&tab=recruiting', w, w > 500 ? 900 : 844)
  const lines = await page.locator('[data-rc-line]').count()
  ok(`recruiting ${w}: call line on the 4 booked applicants`, lines === 4, String(lines))
  ok(`recruiting ${w}: "Call booked" stage in the filters`, (await page.locator('.t1210-stages').innerText()).includes('Call booked'))
  ok(`recruiting ${w}: no sideways scroll`, await sideways(page) <= 0)
  if (w === 1440) {
    await page.locator('[data-rc-line] button', { hasText: 'Accept' }).first().click(); await page.waitForTimeout(900)
    ok('recruiting: Accept opens the call', (await drawer(page)).includes('Nobody has it yet'))
    await page.keyboard.press('Escape'); await page.waitForTimeout(600)
    await page.click('[data-rc-hours]'); await page.waitForTimeout(900)
    const t = await drawer(page)
    ok('recruiting: Your call hours (Mon-Sat 9-7 default)', t.includes('Your recruiting hours') && t.includes('Monday to Saturday, 9 AM to 7 PM'))
    await shot(page, 'recruiting-hours')
    await page.locator('[role="dialog"] button', { hasText: 'Save hours' }).click(); await page.waitForTimeout(900)
    ok('recruiting: hours saved', /Recruiting hours saved/.test(await toast(page)))
  }
  await shot(page, name, true)
  ok(`recruiting ${w}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}

// ── 4. Admin: sees calls, Unclaimed warning, can't take them ────────────────────────────────────────────────────────
{
  const { page, errors } = await open('/preview/admin/agents')
  const d = page.locator('[data-admin-recruiting]')
  await page.locator('[data-admin-recruiting] > summary').click(); await page.waitForTimeout(800)
  const txt = await d.innerText().catch(() => '')
  ok('admin: Unclaimed warning on the open call', txt.includes('Unclaimed'))
  ok('admin: no Accept buttons', await d.locator('[data-rc-line] button', { hasText: 'Accept' }).count() === 0)
  await shot(page, 'admin-recruiting')
  ok('admin: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}
await server.close()

// ── 5. The site: apply → pick a time → booked; /call: move or cancel ────────────────────────────────────────────────
const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.ico': 'image/x-icon', '.mp4': 'video/mp4' }
const site = httpServer((req, res) => {
  let p = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  if (p === '/' || /^\/(licensed|get-licensed|why|leaders|team|faq)$/.test(p)) p = '/index.html'
  else if (!extname(p)) p += '.html'
  const f = join(SITE, p)
  if (!existsSync(f)) { res.writeHead(404); return res.end('nf') }
  res.writeHead(200, { 'Content-Type': TYPES[extname(f)] || 'application/octet-stream' }); res.end(readFileSync(f))
})
await new Promise(r => site.listen(0, r))
const siteBase = `http://localhost:${site.address().port}`
const T = 'b'.repeat(64)
const slotsFrom = start => { const out = []; const d0 = new Date(start); d0.setUTCMinutes(0, 0, 0); for (let d = 1; d <= 6; d++) for (const h of [15, 16, 17, 20, 21, 23]) for (const m of [0, 15, 30, 45]) out.push(new Date(Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth(), d0.getUTCDate() + d, h, m)).toISOString()); return out }
async function sitePage(path, w, h, { call = null, taken = false } = {}) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('dialog', d => d.accept())
  await page.addInitScript(() => { window.__noAnim = true })
  await page.route('https://challenges.cloudflare.com/**', r => r.fulfill({ status: 200, contentType: 'text/javascript', body: 'window.turnstile={render:function(el,o){setTimeout(function(){o.callback("tok")});return 1},reset:function(){}}' }))
  await page.route('**/_vercel/**', r => r.fulfill({ status: 200, body: '' }))
  let state = { call }
  let bookCalls = 0
  await page.route('https://jjextitmbptoaolacocs.supabase.co/functions/v1/team-apply', r => r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, book: T }) }))
  await page.route('https://jjextitmbptoaolacocs.supabase.co/functions/v1/recruit-call', r => {
    const b = JSON.parse(r.request().postData() || '{}')
    if (b.action === 'view') return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, first: 'Maria', team: 'Saint Imperial', minutes: 15, closed: false, call: state.call, slots: slotsFrom(Date.now()) }) })
    if (b.action === 'book') {
      bookCalls++
      if (taken && bookCalls === 1) return r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ error: 'That time was just taken. Pick another.', code: 'taken' }) })
      const moved = !!state.call; state.call = { at: b.at, minutes: 15, past: false }
      return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ ok: true, at: b.at, minutes: 15, moved, emailed: true }) })
    }
    if (b.action === 'cancel') { state.call = null; return r.fulfill({ status: 200, contentType: 'application/json', body: '{"ok":true}' }) }
    return r.fulfill({ status: 400, body: '{}' })
  })
  await page.goto(siteBase + path, { waitUntil: 'networkidle' })
  await page.waitForTimeout(800)
  return { page, errors }
}
for (const [w, h] of [[1440, 900], [390, 844]]) {
  const { page, errors } = await sitePage('/licensed', w, h, { taken: w === 390 })
  await page.locator('[data-apply]:visible').first().click(); await page.waitForTimeout(700)
  const f = page.locator('#apply-form')
  await f.locator('[name=first]').fill('maria'); await f.locator('[name=last]').fill('lopez')
  await f.locator('[name=email]').fill('maria@example.com'); await f.locator('[name=phone]').fill('5125550101')
  await f.locator('[name=state]').selectOption('TX'); await f.locator('input[name=licensed][value=yes]').check({ force: true })
  await f.locator('[name=years]').selectOption('1-2')
  await page.click('#apply-go'); await page.waitForTimeout(1500)
  ok(`site ${w}: after applying, pick a time`, await page.locator('#apply-book .bk-pick').count() === 1 && (await page.locator('#apply-book').innerText()).includes('Pick a time for a quick call, Maria'))
  ok(`site ${w}: days + times in their zone`, await page.locator('.bk-day').count() === 6 && await page.locator('.bk-t').count() > 10)
  ok(`site ${w}: Skip for now offered`, await page.locator('.bk-skip').count() === 1)
  await page.locator('.bk-day').nth(1).click(); await page.waitForTimeout(300)
  await page.locator('.bk-t').first().click(); await page.waitForTimeout(400)
  ok(`site ${w}: Book button names the time`, /^Book \w{3}, \w{3} \d+ at \d+:\d\d [AP]M$/.test((await page.locator('.bk-go').innerText()).trim()), await page.locator('.bk-go').innerText())
  ok(`site ${w}: no sideways scroll (picking)`, await sideways(page) <= 0)
  await shot(page, `site-pick-${w}`)
  await page.click('.bk-go'); await page.waitForTimeout(1200)
  if (w === 390) {
    ok('site: a time just taken → says so, list reloaded', (await page.locator('#apply-book').innerText()).includes('That time was just taken') && await page.locator('#apply-book .bk-pick').count() === 1)
    await page.locator('.bk-t').nth(2).click(); await page.waitForTimeout(300); await page.click('.bk-go'); await page.waitForTimeout(1200)
  }
  const done = await page.locator('#apply-book').innerText()
  ok(`site ${w}: no stray "null"/"undefined" text`, !/\b(null|undefined)\b/.test(done))
  ok(`site ${w}: booked + add to calendar`, done.includes('You’re booked, Maria') && await page.locator('.bk-cal a[download]').count() === 1 && await page.locator('.bk-cal a[href^="https://calendar.google.com"]').count() === 1)
  await shot(page, `site-booked-${w}`)
  ok(`site ${w}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}
{ // /call: their booking → move it → cancel
  const at = slotsFrom(Date.now())[5]
  const { page, errors } = await sitePage(`/call?t=${T}`, 390, 844, { call: { at, minutes: 15, past: false } })
  let t = await page.locator('#call').innerText()
  ok('/call: shows their call with Move it / Cancel', t.includes('Your call, Maria') && t.includes('Move it') && t.includes('Cancel the call'))
  ok('/call: private link taken out of the address bar', !page.url().includes('t='))
  ok('/call: no stray "null"/"undefined" text', !/\b(null|undefined)\b/.test(t))
  await shot(page, 'site-call-page-390')
  await page.click('text=Move it'); await page.waitForTimeout(500)
  ok('/call: Move it → pick a new time (keep current offered)', (await page.locator('#call').innerText()).includes('Pick a new time') && (await page.locator('#call').innerText()).includes('Keep my current time'))
  await page.locator('.bk-t').nth(4).click(); await page.click('.bk-go'); await page.waitForTimeout(1000)
  ok('/call: moved', (await page.locator('#call').innerText()).includes('Your call moved'))
  await page.click('text=Move or cancel it'); await page.waitForTimeout(800)
  await page.click('.bk-cancel'); await page.waitForTimeout(1000)
  t = await page.locator('#call').innerText()
  ok('/call: canceled → pick a new time offered', t.includes('Your call is canceled') && t.includes('Pick a new time'))
  ok('/call: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}
{
  const { page } = await sitePage('/call?t=nope', 390, 844)
  ok('/call: a bad link says so', (await page.locator('#call').innerText()).includes('This link didn’t work'))
  await page.close()
}
site.close()
await browser.close()
writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
const failed = checks.filter(c => !c.pass)
console.log(`\n${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
