// P1242 — announcements and interview questions on the sample portal. node scripts/p1242-shots.mjs <outDir> [only]
import process from 'node:process'
import { existsSync, mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build, preview } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1242', ONLY = process.argv[3] || ''
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'; process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
// The built portal, served as static files: faster than the dev server and safe to run beside other sessions.
const DIST = join(OUT, '.dist')
if (!process.env.KEEP_DIST || !existsSync(DIST)) await build({ root: resolve('.'), configFile: 'vite.config.js', build: { outDir: resolve(DIST), emptyOutDir: true }, logLevel: 'error' })
const server = await preview({ root: resolve('.'), configFile: 'vite.config.js', build: { outDir: resolve(DIST) }, preview: { port: 5300 + Math.floor(Math.random() * 400) }, logLevel: 'error' })
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const M = '?teammember=house', L = '?agency=house', C = '/calendar?agency=house&recruit='
const fill = async (p, goal) => {
  await p.click('[data-news-new]'); await p.waitForTimeout(500)
  await p.fill('.an42-form input.tp-input', goal ? 'Most sales by Friday' : 'Training moves to 8:30 tomorrow')
  await p.fill('.an42-form textarea', goal ? 'Post every deal so it counts.' : 'Same Discord room, 15 minutes earlier.')
  if (goal) { await p.locator('.an42-two button').nth(0).click(); await p.getByRole('option', { name: 'Most sales' }).click(); await p.waitForTimeout(400); await p.locator('.an42-two button').nth(1).click(); await p.getByRole('option', { name: 'Friday' }).click() }
}
const iv = p => p.locator('.iv42').scrollIntoViewIfNeeded()
const JOBS = [
  ['contest', `${M}&news=contest`], ['post', `${M}&news=post`], ['picture', `${M}&news=picture`], ['two', `${M}&news=two`], ['read', `${M}&news=read`], ['quiet', `${M}&news=none`],
  ['noteam', ''],
  ['gotit', `${M}&news=contest`, async p => { await p.click('[data-news-ok]') }],
  ['past', `${M}&news=none`, async p => { await p.click('[data-news-past]') }],
  ['bell', `${M}&news=contest&announcement=n-contest`],
  ['leader', `${L}&news=contest`], ['leadernone', `${L}&news=none`],
  ['leaderlist', `${L}&news=contest`, async p => { await p.locator('.an42-open b').click() }],
  ['form', `${L}&news=none`, p => fill(p, true)], ['formplain', `${L}&news=none`, p => fill(p, false)],
  ['posted', `${L}&news=none`, async p => { await fill(p, true); await p.click('[data-news-save]') }],
  ['call', `${C}sc-tyler`, iv], ['callbottom', `${C}sc-tyler`, p => p.locator('.rc11-more').scrollIntoViewIfNeeded()],
  ['calledit', `${C}sc-tyler`, async p => { await p.click('[data-iv-open-edit]'); await p.locator('.iv42-edit textarea').nth(3).fill('Can you commit to 50+ hours a week?'); await iv(p) }],
]
const ALL = []
for (const theme of ['light', 'dark']) for (const [sz, w, h] of [['desk', 1440, 900], ['phone', 390, 844], ['small', 360, 740], ['tab', 900, 900]]) for (const [name, q, fn] of JOBS) {
  const tag = `${name}-${sz}-${theme}`
  if (!ONLY || new RegExp(ONLY).test(tag)) ALL.push({ theme, w, h, q, fn, tag })
}
const out = []
async function shot({ theme, w, h, q, fn, tag }) {
  const page = await browser.newPage({ viewport: { width: w, height: h } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(`${base}/template${q}`, { waitUntil: 'load' }); await page.waitForSelector('.tp-app, .ma', { timeout: 15000 }); await page.waitForTimeout(1200)
  try {
    page.setDefaultTimeout(4000)
    if (fn) { await fn(page); await page.waitForTimeout(800) }
    const m = await page.evaluate(() => {
      const vis = e => e.getClientRects().length > 0
      const mine = [...document.querySelectorAll('.an42, .an42 *, .an42-list *, .an42-form *, .iv42 *')].filter(vis)
      const r = s => { const e = document.querySelector(s); if (!e) return null; const b = e.getBoundingClientRect(); return [b.x, b.y, b.width, b.height].map(Math.round) }
      return {
        side: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        over: mine.filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.clientWidth > 0 && !['INPUT', 'TEXTAREA'].includes(e.tagName)).map(e => e.className || e.tagName).slice(0, 5),
        small: innerWidth < 768 ? [...document.querySelectorAll('.an42 button, .an42-item button, .an42-form button, .iv42 button')].filter(vis).map(b => [b.innerText.trim() || b.getAttribute('aria-label'), Math.round(b.getBoundingClientRect().height)]).filter(x => x[1] < 43) : [],
        hit: (() => { const e = document.querySelector('.an42-open'); if (!e) return ''; const b = e.getBoundingClientRect(); const h = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2); return e.contains(h) ? 'ok' : `${h?.tagName}.${h?.className}` })(), top: r('.an42'), hero: r('.fx-ovl-hero') || r('.ma-next'), kind: document.querySelector('[data-news-top]')?.dataset.newsTop || null, away: document.querySelector('.an42-away')?.innerText || '', qs: document.querySelectorAll('.iv42-list li').length, bad: document.querySelector('[role=alert]')?.innerText || '',
      }
    })
    await page.screenshot({ path: join(OUT, `${tag}.png`) })
    out.push({ v: tag, ...m, errors })
  } catch (e) { out.push({ v: tag, fail: e.message.split('\n')[0], errors }); await page.screenshot({ path: join(OUT, `${tag}.png`) }) }
  await page.close()
}
await Promise.all(Array.from({ length: 8 }, async () => { while (ALL.length) await shot(ALL.shift()) }))
writeFileSync(join(OUT, 'checks.json'), JSON.stringify(out, null, 1))
for (const r of out) console.log(JSON.stringify(r))
await browser.close(); await server.close?.(); server.httpServer?.close()
