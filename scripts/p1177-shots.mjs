// P1177 — Get the app: the portal pop-up (iPhone / Android codes), the sign-in page and ohvara.com, before and after,
// on the sample portal and the built site (nothing real is called).
// node scripts/p1177-shots.mjs <portalRoot> <siteRoot> <outDir> <tag>
import process from 'node:process'
import { createServer as http } from 'node:http'
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, resolve, extname } from 'node:path'
import { createServer } from 'vite'
import { chromium, devices } from 'playwright'

const [ROOT, SITE, OUT, TAG] = [resolve(process.argv[2]), resolve(process.argv[3]), resolve(process.argv[4]), process.argv[5]]
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const vite = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.js'), server: { port: 5300 + Math.floor(Math.random() * 400), fs: { allow: ['..', 'C:/Users/freem/ohvara-dashboard'] } }, logLevel: 'error' })
await vite.listen()
const base = vite.resolvedUrls.local[0].replace(/\/$/, '')
const TYPES = { '.html': 'text/html', '.css': 'text/css', '.js': 'text/javascript', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const site = http((q, r) => {
  let f = join(SITE, decodeURIComponent(q.url.split('?')[0]))
  if (existsSync(f) && statSync(f).isDirectory()) f = join(f, 'index.html')
  else if (!extname(f)) f += '.html'
  if (!existsSync(f)) { r.writeHead(404); r.end(); return }
  r.writeHead(200, { 'content-type': TYPES[extname(f)] || 'application/octet-stream' }); r.end(readFileSync(f))
})
await new Promise(ok => site.listen(0, ok))
const web = `http://localhost:${site.address().port}`
const browser = await chromium.launch()
const checks = {}

async function open(url, opts, theme = 'light') {
  const ctx = await browser.newContext(opts)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  return { page, ctx, errors }
}
const desk = { viewport: { width: 1280, height: 800 } }

// the portal pop-up on a computer (and a Mac)
const sheet = p => p.evaluate(() => {
  const a = document.querySelector('.fx-app')
  return a && { buttons: [...a.querySelectorAll('button, [role=tab]')].map(b => b.textContent.trim()), on: a.querySelector('.tp-seg > .on')?.textContent || null, line: a.querySelector('p')?.textContent || null, qrAlt: a.querySelector('img')?.alt || null }
})
for (const theme of ['light', 'dark']) {
  const { page, ctx, errors } = await open(`${base}/template/`, { ...desk, deviceScaleFactor: 2 }, theme)
  await page.locator('[aria-label="Get the phone app"]').first().click()
  await page.waitForTimeout(900)
  const box = page.locator('.fx-app').locator('xpath=ancestor::*[@role="dialog"][1]')
  checks[`popup-${theme}-first`] = await sheet(page)
  await box.screenshot({ path: join(OUT, `${TAG}-popup-ios-${theme}.png`) })
  const droid = page.locator('.fx-app .tp-seg').getByText('Android', { exact: true })
  if (await droid.count()) {
    await droid.click(); await page.waitForTimeout(700)
    checks[`popup-${theme}-android`] = await sheet(page)
    await box.screenshot({ path: join(OUT, `${TAG}-popup-android-${theme}.png`) })
  }
  checks[`popup-${theme}-tabs-opened`] = ctx.pages().length
  checks[`popup-${theme}-errors`] = errors
  await ctx.close()
}
// the same sheet on a phone's web browser
for (const [name, dev] of [['iphone', 'iPhone 13'], ['android', 'Pixel 7']]) {
  const { userAgent, viewport, hasTouch, isMobile } = devices[dev]
  const { page, ctx, errors } = await open(`${base}/template/`, { userAgent, viewport, hasTouch, isMobile })
  await page.evaluate(() => { window.__opened = []; window.open = u => { window.__opened.push(String(u)); return null } })
  const tab = page.locator('.ma-tabbar button[aria-label^="Account"]')
  if (await tab.count()) { await tab.click(); await page.waitForTimeout(900) }
  const row = page.getByText('Get the phone app').first()
  if (await row.count()) {
    await row.click(); await page.waitForTimeout(900)
    checks[`phone-${name}`] = await sheet(page)
    await page.screenshot({ path: join(OUT, `${TAG}-phone-${name}.png`) })
    const big = page.locator('.fx-app-big')
    if (await big.count()) {
      const popup = ctx.waitForEvent('page', { timeout: 3000 }).then(p => p.url()).catch(() => null)
      await ctx.route(/apps\.apple\.com|ohvara\.com/, r => r.fulfill({ status: 200, body: 'ok' }))
      await big.click()
      checks[`phone-${name}-opens`] = (await popup) || (await page.evaluate(() => window.__opened).catch(() => null)) || page.url()
    }
  } else checks[`phone-${name}`] = 'row not found'
  checks[`phone-${name}-errors`] = errors
  await ctx.close()
}
// sign-in
{
  const { page, ctx, errors } = await open(`${base}/login`, desk)
  checks.login = await page.evaluate(() => ({ appLinks: [...document.querySelectorAll('a')].filter(a => /\/app$|Get the/.test(a.href + a.textContent)).length, hasCard: !!document.querySelector('.lg-card') }))
  checks.loginErrors = errors
  await page.screenshot({ path: join(OUT, `${TAG}-signin.png`) })
  await ctx.close()
}
// ohvara.com
const appLinks = p => p.evaluate(() => [...document.querySelectorAll('a')].filter(a => /\/app(\?|$)|apps\.apple|play\.google/.test(a.getAttribute('href') || '') || /get the app/i.test(a.textContent)).map(a => a.textContent.trim()))
for (const path of ['/', '/how-it-works', '/servicing', '/pricing', '/faq', '/leads', '/reactivation', '/for/new-agents', '/guides', '/support', '/404']) {
  const { page, ctx } = await open(web + path, desk)
  checks[`site ${path}`] = await appLinks(page)
  if (path === '/') {
    await page.screenshot({ path: join(OUT, `${TAG}-site-header.png`), clip: { x: 0, y: 0, width: 1280, height: 120 } })
    await page.locator('footer.site').scrollIntoViewIfNeeded(); await page.waitForTimeout(900)
    await page.locator('footer.site').screenshot({ path: join(OUT, `${TAG}-site-footer.png`) })
  }
  await ctx.close()
}
{
  const { page, ctx } = await open(web + '/', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true })
  await page.locator('#menuBtn').click(); await page.waitForTimeout(900)
  await page.screenshot({ path: join(OUT, `${TAG}-site-menu.png`) })
  await ctx.close()
}
// the page the Android code opens, on an Android phone
{
  const { userAgent, viewport, hasTouch, isMobile } = devices['Pixel 7']
  const { page, ctx, errors } = await open(web + '/app?os=android', { userAgent, viewport, hasTouch, isMobile })
  checks.androidPage = await page.evaluate(() => ({ h1: document.querySelector('.ga-droid h1')?.textContent, shown: !!document.querySelector('.ga-droid')?.offsetParent, steps: [...document.querySelectorAll('.ga-step')].map(a => a.href) }))
  checks.androidPageErrors = errors
  await page.screenshot({ path: join(OUT, `${TAG}-android-page.png`) })
  await ctx.close()
}
writeFileSync(join(OUT, `${TAG}-checks.json`), JSON.stringify(checks, null, 1))
console.log(JSON.stringify(checks))
await browser.close(); await vite.close(); site.close()
process.exit(0)
