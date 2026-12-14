// P1175 — the Overview chart from day one + no See all on the to-dos, on the sample portal (nothing real is called).
// node scripts/p1175-shots.mjs <root> <outDir> <tag>   root = the checkout to serve (master for "before", this branch for
// "after"). Writes <tag>-*.png and <tag>-checks.json.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const ROOT = resolve(process.argv[2] || '.')
const OUT = process.argv[3] || 'qa/p1175'
const TAG = process.argv[4] || 'after'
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
  await page.waitForTimeout(1600)
  return { page, errors }
}

const CASES = [
  ['dialer-new', '/template/?products=reactivation&agent=empty'],
  ['dialer-first', '/template/?products=reactivation&agent=first'],
  ['dialer-weeks', '/template/?products=reactivation'],
  ['fresh-first', '/template/?products=leads&dialer=none&agent=first'],
]
for (const theme of ['light', 'dark']) {
  for (const [name, url] of CASES) {
    const { page, errors } = await open(url, 1440, 900, theme)
    const m = await page.evaluate(() => {
      const hero = document.querySelector('.fx-ovl-hero')
      const needs = document.querySelector('.fx-ovl-needs')
      const list = needs?.querySelector('.fx-ncards')
      return {
        chart: !!hero?.querySelector('.fx-dchart svg .recharts-area-curve, .fx-dchart svg path'),
        xLabels: [...(hero?.querySelectorAll('.fx-dchart .recharts-cartesian-axis-tick-value') || [])].map(t => t.textContent),
        empty: hero?.querySelector('[data-empty]')?.textContent || null,
        key: hero?.querySelector('.fx-key span')?.textContent || null,
        by: hero?.querySelector('[data-by]')?.getAttribute('data-by') || null,
        heroH: Math.round(hero?.getBoundingClientRect().height || 0),
        needsH: Math.round(needs?.getBoundingClientRect().height || 0),
        todos: list?.children.length || 0,
        seeAll: [...(needs?.querySelectorAll('button') || [])].some(b => /See all|View all/.test(b.textContent)),
        scrolls: list ? list.scrollHeight > list.clientHeight : null,
        sideways: document.scrollingElement.scrollWidth - window.innerWidth,
      }
    })
    await page.screenshot({ path: join(OUT, `${TAG}-desk-${name}-${theme}.png`) })
    out.push({ view: `desk ${name} ${theme}`, ...m, errors })
    await page.close()
  }
  for (const [name, url] of [['phone', '/template/?products=reactivation&agent=first']]) {
    const { page, errors } = await open(url, 390, 844, theme)
    const m = await page.evaluate(() => {
      const sec = document.querySelector('.ma-needs')
      const list = sec?.querySelector('.ma-needs-scroll')
      return {
        todos: sec?.querySelectorAll('.ma-needs-scroll > *, .ma-needs > :not(.ma-h2):not(button)').length || 0,
        count: sec?.querySelector('.ma-h2 span')?.textContent || null,
        seeAll: [...(sec?.querySelectorAll('button') || [])].some(b => /See all|View all/.test(b.textContent)),
        listH: Math.round(list?.getBoundingClientRect().height || 0),
        scrolls: list ? list.scrollHeight > list.clientHeight : null,
        sideways: document.scrollingElement.scrollWidth - window.innerWidth,
      }
    })
    await sec(page)
    await page.screenshot({ path: join(OUT, `${TAG}-${name}-${theme}.png`) })
    out.push({ view: `${name} ${theme}`, ...m, errors })
    await page.close()
  }
}
async function sec(page) { await page.evaluate(() => document.querySelector('.ma-needs')?.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300) }
writeFileSync(join(OUT, `${TAG}-checks.json`), JSON.stringify(out, null, 1))
for (const r of out) console.log(JSON.stringify(r))
await browser.close()
await server.close()
