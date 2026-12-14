// P1181 — Leads › Dialer, Message campaigns, Hot leads & live transfers, and Billing, on the sample portal (nothing
// real is called). node scripts/p1181-shots.mjs <root> <outDir> <tag> [only]
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const ROOT = resolve(process.argv[2] || '.')
const OUT = process.argv[3] || 'qa/p1181'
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
// Test Agent = Dialer + Text, owned team ended; Nate = Dialer + Text, Team Leader; empty = brand-new.
const CASES = [
  ['testagent', 'products=reactivation&agency=ended'],
  ['nate', 'products=reactivation&agency=house'],
  ['empty', 'products=none'],
]
const SIZES = [['1920', 1920, 1080], ['1536', 1536, 864], ['1366', 1366, 768], ['phone', 390, 844]]
const PAGES = [['dialer', '/template/leads?tab=dialer'], ['campaigns', '/template/leads?tab=campaigns'], ['hot', '/template/leads?tab=hot'], ['billing', '/template/billing']]

const measure = () => {
  const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return { l: Math.round(b.left), r: Math.round(b.right), t: Math.round(b.top), b: Math.round(b.bottom), w: Math.round(b.width) } }
  const empty = document.querySelector('.lc-panel .tp-empty, .lc-panel .fx-empty, .lc-panel [data-empty], .ma-lpanel .ma-empty, [role=tabpanel] [data-empty], [role=tabpanel] .ma-empty')
  const panel = document.querySelector('.lc-panel, .ma-lpanel, .ma-embed[role=tabpanel]')
  let emptyCenter = null
  if (empty && panel) {
    // Desktop: the panel under the tabs. Phone: under the Leads tabs, above the bottom bar (about 90 px).
    const e = empty.getBoundingClientRect(), p = panel.getBoundingClientRect()
    const phone = innerWidth < 700, top = phone ? document.querySelector('.ma-ltabs').getBoundingClientRect().bottom : p.top
    const bottom = phone ? innerHeight - 90 : Math.min(p.bottom, innerHeight)
    // On Hot leads the open space starts under the banner.
    const above = document.querySelector('.h81-live')
    const from = above ? above.getBoundingClientRect().bottom : top
    emptyCenter = { dx: Math.round((e.left + e.right) / 2 - innerWidth / 2 * (phone ? 1 : 0) - (phone ? 0 : (p.left + p.right) / 2)), dy: Math.round((e.top + e.bottom) / 2 - (from + bottom) / 2) }
  }
  // Side-by-side buttons: any two visible buttons in one row of the same parent with different sizes.
  const uneven = []
  for (const row of document.querySelectorAll('.tp-btns, .b80-acts, [data-pair]')) {
    const bs = [...row.querySelectorAll(':scope > button, :scope > a')].filter(b => b.offsetWidth)
    if (bs.length === 2) { const [a, b] = bs.map(x => x.getBoundingClientRect()); if (Math.abs(a.top - b.top) < 4 && (Math.abs(a.width - b.width) > 1 || Math.abs(a.height - b.height) > 1)) uneven.push(bs.map(x => `${x.textContent.trim().slice(0, 30)} ${Math.round(x.offsetWidth)}x${Math.round(x.offsetHeight)}`).join(' | ')) }
  }
  return {
    title: r('.tp-ptitle, .fx-title, h1'), tabbar: r('.lc-tabbar'), dialer: r('.dl-page'), panel: r('.lc-panel'),
    emptyCenter, uneven,
    payment: (document.querySelector('[data-pay], .b-pay, [aria-label="Payment method"]')?.innerText || '').replace(/\s+/g, ' ').slice(0, 80),
    sideways: document.scrollingElement.scrollWidth - window.innerWidth,
  }
}

for (const theme of ['light', 'dark']) for (const [name, q] of CASES) for (const [sz, w, h] of SIZES) for (const [pg, url] of PAGES) {
  const key = `${pg}-${name}-${sz}-${theme}`
  if (ONLY && !ONLY.split(',').some(o => key.includes(o))) continue
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1, hasTouch: w < 700 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(`${base}${url}${url.includes('?') ? '&' : '?'}${q}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2200)
  const m = await page.evaluate(measure)
  // The phone shell scrolls inside its own strip: grow the window to the page's height for the shot (not for empty
  // pages, whose message is centred in the first screen).
  if (sz === 'phone' && !m.emptyCenter) {
    const tall = await page.evaluate(() => Math.max(...[...document.querySelectorAll('*')].filter(e => e.scrollHeight > e.clientHeight + 40 && /auto|scroll/.test(getComputedStyle(e).overflowY)).map(e => e.scrollHeight + (e.getBoundingClientRect().top || 0) + 120), 844))
    await page.setViewportSize({ width: w, height: Math.min(3200, Math.round(tall)) })
    await page.waitForTimeout(500)
  }
  await page.screenshot({ path: join(OUT, `${TAG}-${key}.png`), fullPage: true, animations: 'disabled' })
  out.push({ v: key, ...m, errors })
  await page.close()
}
writeFileSync(join(OUT, `${TAG}.json`), JSON.stringify(out, null, 1))
for (const r of out) console.log(JSON.stringify(r))
await browser.close()
await server.close()
