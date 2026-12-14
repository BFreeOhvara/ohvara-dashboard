// P1180 — Your to-dos: at most 4, See all (N) past 4, no inner scroll. Sample portal only (nothing real is called).
// node scripts/p1180-todos.mjs <root> <outDir> <tag>
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const ROOT = resolve(process.argv[2] || '.')
const OUT = process.argv[3] || 'qa/p1180'
const TAG = process.argv[4] || 'after'
const SHOTS = process.argv[5] !== 'noshots'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ root: ROOT, configFile: join(ROOT, 'vite.config.js'), server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const out = []
async function open(url, width, height, theme) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1500)
  return { page, errors }
}
const VARIANTS = [['dialer', 'products=reactivation'], ['fresh', 'products=leads&dialer=none'], ['both', 'products=leads,reactivation'], ['none', 'products=none']]
const SIZES = [[1920, 950], [1440, 900], [1366, 768], [900, 1000]]
const MEASURE = !process.env.SHOTS_ONLY
if (MEASURE) for (const [vn, q] of VARIANTS) for (const n of [0, 3, 4, 5, 9]) for (const [w, h] of SIZES) {
  const { page, errors } = await open(`/template/?${q}&todos=${n}`, w, h, 'light')
  const m = await page.evaluate(() => {
    const sec = document.querySelector('.fx-ovl-needs')
    const list = sec?.querySelector('.fx-ncards')
    const sr = sec?.getBoundingClientRect()
    const cut = list ? [...list.children].filter(c => { const r = c.getBoundingClientRect(); const lr = list.getBoundingClientRect(); return r.bottom > lr.bottom + 1 || r.bottom > sr.bottom + 1 }).length : 0
    return {
      shown: list?.children.length || 0,
      count: sec?.querySelector('.fx-tile-h p')?.textContent || null,
      seeAll: [...(sec?.querySelectorAll('button') || [])].map(b => b.textContent).find(t => /See all/.test(t)) || null,
      scrolls: list ? list.scrollHeight > list.clientHeight + 1 : null,
      cut, cardH: Math.round(sr?.height || 0), heroH: Math.round(document.querySelector('.fx-ovl-hero')?.getBoundingClientRect().height || 0),
    }
  })
  out.push({ v: `${vn} n=${n} ${w}x${h}`, ...m, errors: errors.length })
  await page.close()
}
// phone: the phone app at 390
if (MEASURE) for (const n of [0, 3, 4, 5, 9]) {
  const { page, errors } = await open(`/template/?products=reactivation&todos=${n}`, 390, 844, 'light')
  const m = await page.evaluate(() => {
    const sec = document.querySelector('.ma-needs') || [...document.querySelectorAll('section')].find(s => /Needs you/.test(s.textContent))
    return { app: !!document.querySelector('.ma-needs'), shown: sec ? sec.querySelectorAll(':scope > :not(.ma-h2):not(button), .mx-need, li').length : 0, seeAll: [...(sec?.querySelectorAll('button') || [])].map(b => b.textContent).find(t => /See all|View all/.test(t)) || null, inner: [...(sec?.querySelectorAll('*') || [])].some(e => e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) }
  })
  out.push({ v: `phone n=${n}`, ...m, errors: errors.length })
  await page.close()
}
writeFileSync(join(OUT, `${TAG}-todos.json`), JSON.stringify(out, null, 1))
for (const r of out) console.log(JSON.stringify(r))
if (SHOTS) for (const theme of ['light', 'dark']) {
  for (const [name, url, w, h] of [['desk-5', '/template/?products=reactivation&todos=5', 1440, 900], ['desk-3', '/template/?products=reactivation&todos=3', 1440, 900], ['phone-5', '/template/?products=reactivation&todos=5', 390, 844]]) {
    const { page } = await open(url, w, h, theme)
    if (name.startsWith('phone')) await page.evaluate(() => document.querySelector('.ma-needs')?.scrollIntoView({ block: 'center' }))
    await page.waitForTimeout(300)
    await page.screenshot({ path: join(OUT, `${TAG}-${name}-${theme}.png`) })
    await page.close()
  }
}
await browser.close()
await server.close()
