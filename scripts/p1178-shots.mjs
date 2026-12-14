// P1178 — one Dialer: every link opens Leads › Dialer. Sample portal only (nothing real is called).
// node scripts/p1178-shots.mjs <outDir>
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const ROOT = resolve('.')
const OUT = process.argv[2] || 'qa/p1178'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.js'), server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const out = {}

async function open(url, width, height, theme = 'light') {
  const page = await browser.newPage({ viewport: { width, height }, hasTouch: width < 700 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  return { page, errors }
}
const settle = p => p.waitForTimeout(1200)
const desk = page => page.evaluate(() => ({
  url: location.pathname + location.search,
  topTab: document.querySelector('.fx-tabs [aria-selected="true"], .fx-tabs .is-on, .fx-tabs .active')?.textContent?.trim(),
  pill: document.querySelector('.lc-tabs [aria-selected="true"], .lc-tabs .is-on, .lc-tabs .active')?.textContent?.trim(),
  railLit: !!document.querySelector('a.fx-ri[aria-label="Dialer"].active'),
  dialerPages: document.querySelectorAll('.dl-page').length,
  banners: document.querySelectorAll('[data-testid="dialer-usage"]').length,
  state: document.querySelector('.dl-state-t b')?.textContent || null,
  sideways: document.documentElement.scrollWidth - innerWidth,
}))
const rail = page => page.click('a.fx-ri[aria-label="Dialer"]')
const pill = (page, name) => page.locator('.lc-tabs button, .lc-tabs a').filter({ hasText: name }).first().click()

{
  const { page, errors } = await open('/template/', 1440, 900)
  await rail(page); await settle(page)
  out.rail = await desk(page)
  await page.screenshot({ path: join(OUT, 'desktop-rail-light.png') })
  await pill(page, 'All leads'); await settle(page)
  out.otherPill = await desk(page)
  await rail(page); await settle(page)
  out.railAgain = await desk(page)
  // a live session, then switching Leads tabs
  const go = page.locator('.dl-go')
  if (await go.count() && await go.isEnabled()) {
    await go.click(); await settle(page)
    out.started = await desk(page)
    await pill(page, 'Message campaigns'); await settle(page)
    out.away = await desk(page)
    await rail(page); await settle(page)
    out.back = await desk(page)
    await page.screenshot({ path: join(OUT, 'desktop-live-after-tabs.png') })
  } else out.started = 'Start dialing not available in this sample'
  // search
  await page.click('.fx-tabs a:first-child, .fx-tabs button:first-child'); await settle(page)
  await page.keyboard.press('Control+k'); await page.waitForTimeout(600)
  await page.keyboard.type('dialer'); await page.waitForTimeout(600)
  await page.keyboard.press('Enter'); await settle(page)
  out.search = await desk(page)
  out.errorsDesk = errors
  await page.close()
}
for (const theme of ['light', 'dark']) {
  const { page, errors } = await open('/template/dialer', 1440, 900, theme)
  out[`typed-${theme}`] = { ...(await desk(page)), errors }
  if (theme === 'dark') await page.screenshot({ path: join(OUT, 'desktop-old-address-dark.png') })
  await page.close()
}
const phone = page => page.evaluate(() => ({
  url: location.pathname + location.search,
  bar: document.querySelector('.ma-tabbar [aria-selected="true"], .ma-tabbar .is-on, .ma-tabbar [aria-current="page"]')?.getAttribute('aria-label'),
  pill: document.querySelector('.ma-ltabs button.is-on')?.textContent?.trim(),
  dialerPages: document.querySelectorAll('.dl-page').length,
  banners: document.querySelectorAll('[data-testid="dialer-usage"]').length,
  sideways: document.documentElement.scrollWidth - innerWidth,
}))
{
  const { page, errors } = await open('/template/more', 390, 844)
  await page.locator('button:has(b:text-is("Dialer")), button:has-text("We call your leads, you talk")').first().click(); await settle(page)
  out.phoneAccount = await phone(page)
  await page.screenshot({ path: join(OUT, 'phone-account-dialer.png') })
  out.errorsPhone = errors
  await page.close()
}
{
  const { page, errors } = await open('/template/dialer', 390, 844)
  out.phoneTyped = { ...(await phone(page)), errors }
  await page.close()
}
writeFileSync(join(OUT, 'checks.json'), JSON.stringify(out, null, 1))
console.log(JSON.stringify(out))
await browser.close(); await server.close()
