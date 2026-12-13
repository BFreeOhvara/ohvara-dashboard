// P1163 proof (sample data): Admin › Numbers shows calls AND texts per number and who is in the texting pool.
//   node scripts/p1163-shots.mjs --base-url http://localhost:5163 --out ../obsidian-mind/media/p1163
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const flag = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
const BASE = (flag('--base-url') || '').replace(/\/$/, '')
const OUT = flag('--out') || 'qa/p1163'
if (!BASE) { console.error('--base-url is required'); process.exit(2) }
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch()
const report = []
const errors = []
for (const [w, h, theme] of [[1440, 1000, 'dark'], [390, 844, 'light']]) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme })
  await ctx.addInitScript(x => { try { localStorage.setItem('theme', x); localStorage.setItem('ohvara-theme', x) } catch { /* private */ } }, theme)
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(`${w}: ${e.message.slice(0, 160)}`))
  await page.goto(`${BASE}/preview/admin/numbers`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2500)
  const m = await page.evaluate(() => ({
    sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
    heads: [...document.querySelectorAll('.nb-table thead th')].map(t => t.textContent),
    inPool: [...document.querySelectorAll('.nb-table tbody .tp-chip')].filter(c => c.textContent === 'In pool').length,
    callsOnly: [...document.querySelectorAll('.nb-table tbody .tp-chip')].filter(c => c.textContent === 'Calls only').length,
    near: document.querySelectorAll('.nb-table .nb-full').length,
    kpi: [...document.querySelectorAll('.nb-kpis li')].map(l => l.textContent),
    pool: [...document.querySelectorAll('.nb-note')].map(n => n.textContent).find(t => t.startsWith('Texting pool')) || null,
    button: !![...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Texting pool'),
  }))
  await page.screenshot({ path: `${OUT}/bank-${w}-${theme}.png`, fullPage: w > 400 })
  if (w > 400) {
    await page.locator('.nb-open').first().click()
    await page.waitForTimeout(500)
    m.drawer = await page.evaluate(() => [...document.querySelectorAll('.nb-facts dt')].map(d => d.textContent))
    await page.keyboard.press('Escape')
    await page.waitForTimeout(300)
    await page.getByRole('button', { name: 'Settings' }).first().click()
    await page.waitForTimeout(500)
    m.settings = await page.evaluate(() => [...document.querySelectorAll('label, .tp-field')].some(l => /Warn at texts a day/.test(l.textContent)))
  }
  report.push({ w, theme, ...m })
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/report.json`, JSON.stringify({ report, errors }, null, 2))
console.log(JSON.stringify({ report, errors }, null, 2))
