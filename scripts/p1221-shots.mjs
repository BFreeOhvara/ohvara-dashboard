// P1221 — the "Get the Ohvara app" pop-up on phone browsers (iPhone Safari, Android Chrome, Instagram / Facebook's
// own browsers) and the computer pop-up (unchanged), on the sample portal. Nothing real is called.
// node scripts/p1221-shots.mjs <outDir>
import process from 'node:process'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium, devices } from 'playwright'

const OUT = resolve(process.argv[2])
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const ROOT = process.cwd()
const vite = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.js'), server: { port: 5300 + Math.floor(Math.random() * 400), fs: { allow: ['..', 'C:/Users/freem/ohvara-dashboard'] } }, logLevel: 'error' })
await vite.listen()
const base = vite.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const checks = {}
const IG = ' Instagram 360.0.0.21.106 (iPhone14,5; iOS 18_1; en_US)'
const FB = ' [FB_IAB/FB4A;FBAV/490.0.0.40.108;]'
const PHONES = [['iphone-safari', 'iPhone 13', ''], ['android-chrome', 'Pixel 7', ''], ['iphone-instagram', 'iPhone 13', IG], ['android-facebook', 'Pixel 7', FB], ['iphone-se', 'iPhone SE', '']]

const read = p => p.evaluate(() => {
  const a = document.querySelector('.fx-app')
  const d = a?.closest('[role="dialog"]')
  const big = a?.querySelector('.fx-app-big')
  return a && {
    title: d?.querySelector('h2, h1, [id$="title"]')?.textContent?.trim() || null,
    big: big?.textContent.trim(), tag: big?.tagName, href: big?.getAttribute('href'), target: big?.getAttribute('target'),
    other: a.querySelector('.fx-app-other')?.textContent || null, iab: a.querySelector('.fx-app-iab')?.textContent || null,
    qr: !!a.querySelector('.fx-app-qr'), overflowX: document.documentElement.scrollWidth > window.innerWidth,
  }
})

for (const [name, dev, extra] of PHONES) {
  const d = devices[dev]
  const ctx = await browser.newContext({ userAgent: d.userAgent + extra, viewport: d.viewport, hasTouch: true, isMobile: true, deviceScaleFactor: 2 })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(`${base}/template/`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  const tab = page.locator('.ma-tabbar button[aria-label^="Account"]')
  if (await tab.count()) { await tab.click(); await page.waitForTimeout(800) }
  const row = page.getByText('Get the phone app').first()
  if (!(await row.count())) { checks[name] = 'menu row not found'; await ctx.close(); continue }
  await row.click(); await page.waitForTimeout(1000)
  checks[name] = await read(page)
  await page.screenshot({ path: join(OUT, `${name}.png`) })
  const other = page.locator('.fx-app-other')
  if (await other.count()) { await other.click(); await page.waitForTimeout(300); checks[`${name}-switched`] = await read(page) }
  checks[`${name}-errors`] = errors
  await ctx.close()
}

// the computer pop-up, unchanged (QR + iPhone / Android switch)
{
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1 })
  const page = await ctx.newPage()
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(`${base}/template/`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  await page.locator('[aria-label="Get the phone app"]').first().click()
  await page.waitForTimeout(1200)
  checks.desktop = await read(page)
  await page.screenshot({ path: join(OUT, 'desktop.png') })
  await ctx.close()
}

// one contact sheet, downscaled
const imgs = [...PHONES.map(p => p[0]), 'desktop'].filter(n => checks[n] && typeof checks[n] === 'object')
const html = `<body style="margin:0;background:#888;display:flex;flex-wrap:wrap;gap:8px;padding:8px;font:14px sans-serif">${imgs.map(n => `<figure style="margin:0;text-align:center"><img src="data:image/png;base64,${readFileSync(join(OUT, n + '.png')).toString('base64')}" style="height:${n === 'desktop' ? 340 : 560}px;display:block"><figcaption>${n}</figcaption></figure>`).join('')}</body>`
const ctx = await browser.newContext({ viewport: { width: 1600, height: 900 } })
const pg = await ctx.newPage()
await pg.setContent(html)
await pg.screenshot({ path: join(OUT, 'sheet.png'), fullPage: true })
writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
await browser.close(); await vite.close()
console.log(JSON.stringify(checks))
