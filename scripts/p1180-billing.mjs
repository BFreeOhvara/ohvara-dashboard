// P1180 — Billing › Products banners on the sample portal (nothing real is called).
// node scripts/p1180-billing.mjs <root> <outDir> <tag> [only]
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const ROOT = resolve(process.argv[2] || '.')
const OUT = process.argv[3] || 'qa/p1180'
const TAG = process.argv[4] || 'after'
const ONLY = process.argv[5] || ''
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.js'), server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const out = []
// Test Agent = Dialer + Text, owned team off; Nate = Dialer + Text, Team Leader of our team; solo = Dialer + Text,
// never had a team; member = on a team that pays for things; none = brand-new.
const CASES = [
  ['testagent', 'products=reactivation&agency=ended'],
  ['nate', 'products=reactivation&agency=house'],
  ['solo', 'products=reactivation'],
  ['member', 'products=reactivation&agency=member'],
  ['none', 'products=none&dialer=none'],
  ['all', 'products=leads,reactivation,servicing'],
]
const SIZES = [['desk', 1440, 900], ['phone', 390, 844]]
for (const theme of ['light', 'dark']) for (const [name, q] of CASES) for (const [sz, w, h] of SIZES) {
  if (ONLY && !`${name}-${sz}-${theme}`.includes(ONLY)) continue
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(`${base}/template/billing?${q}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1400)
  const m = await page.evaluate(() => {
    const bans = [...document.querySelectorAll('[data-product]')].filter(e => e.closest('.b80-products, .ma-b80'))
    return {
      banners: bans.map(b => `${b.dataset.product}:${b.dataset.on}`).join(' '),
      team: (bans.find(b => b.dataset.product === 'team')?.innerText || '').replace(/\s+/g, ' ').slice(0, 220),
      oldSections: ['Uploaded leads', 'Add a product', 'Start something'].filter(t => [...document.querySelectorAll('section[aria-label], .ma-cap')].some(s => (s.getAttribute('aria-label') || s.textContent) === t)),
      sideways: document.scrollingElement.scrollWidth - window.innerWidth,
    }
  })
  await page.evaluate(() => document.querySelector('.b80-products, .ma-b80')?.scrollIntoView({ block: 'start' }))
  await page.waitForTimeout(400)
  await page.screenshot({ path: join(OUT, `${TAG}-billing-${name}-${sz}-${theme}.png`), fullPage: sz === 'desk' })
  out.push({ v: `${name} ${sz} ${theme}`, ...m, errors })
  await page.close()
}
writeFileSync(join(OUT, `${TAG}-billing.json`), JSON.stringify(out, null, 1))
for (const r of out) console.log(JSON.stringify(r))
await browser.close()
await server.close()
