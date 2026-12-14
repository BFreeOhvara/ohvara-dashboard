// P1168 proof (sample data): Admin › Numbers shows this month against the cap, each uploaded list's buy and the
// unused flag; Settings has the cap. Serves the built dist/ itself (vite preview) and stops it when done.
//   npm run build && node scripts/p1168-shots.mjs --out ../obsidian-mind/media/p1168
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { preview } from 'vite'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const OUT = (i => (i >= 0 ? args[i + 1] : 'qa/p1168'))(args.indexOf('--out'))
mkdirSync(OUT, { recursive: true })

const server = await preview({ preview: { port: 5168, strictPort: true }, logLevel: 'silent' })
const BASE = 'http://localhost:5168'
const browser = await chromium.launch()
const report = []
const errors = []
try {
  for (const [w, h, theme] of [[1440, 1000, 'dark'], [390, 844, 'light']]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme })
    await ctx.addInitScript(x => { try { localStorage.setItem('theme', x); localStorage.setItem('ohvara-theme', x) } catch { /* private */ } }, theme)
    const page = await ctx.newPage()
    page.on('pageerror', e => errors.push(`${w}: ${e.message.slice(0, 160)}`))
    await page.goto(`${BASE}/preview/admin/numbers`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(2500)
    const m = await page.evaluate(() => ({
      sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
      month: document.querySelector('.nb-month')?.textContent || null,
      monthMono: [...document.querySelectorAll('.nb-month .tp-money')].map(e => getComputedStyle(e).fontFamily.split(',')[0]),
      warns: [...document.querySelectorAll('.adm-warn')].map(n => n.textContent),
      plans: [...document.querySelectorAll('.nb-plan')].map(li => ({ text: li.querySelector('b')?.textContent, chip: li.querySelector('.tp-chip')?.textContent,
        items: li.querySelectorAll('.nb-item').length, buyNow: !!li.querySelector('button'), width: li.getBoundingClientRect().width })),
      unusedChip: [...document.querySelectorAll('.nb-table .tp-chip')].filter(c => c.textContent.startsWith('Unused')).length,
      unusedNote: [...document.querySelectorAll('.nb-note')].map(n => n.textContent).find(t => t.includes('no calls or texts')) || null,
    }))
    await page.screenshot({ path: `${OUT}/bank-${w}-${theme}.png`, fullPage: w > 400 })
    if (w > 400) try {
      await page.getByRole('button', { name: 'Settings' }).first().click({ timeout: 5000 })
      await page.waitForTimeout(500)
      m.settings = await page.evaluate(() => [...document.querySelectorAll('.nb-settings label, .nb-settings .tp-field')].map(l => l.textContent.slice(0, 40)))
      m.switchText = await page.evaluate(() => [...document.querySelectorAll('.nb-switch small')].map(s => s.textContent)[0] || null)
      await page.screenshot({ path: `${OUT}/settings-${w}-${theme}.png` })
    } catch (e) { m.settingsError = e.message.slice(0, 120); m.title = await page.title(); m.body = (await page.evaluate(() => document.body.innerText)).slice(0, 300) }
    report.push({ w, theme, ...m })
    await ctx.close()
  }
} finally {
  await browser.close()
  await new Promise(r => server.httpServer.close(r))
}
writeFileSync(`${OUT}/report.json`, JSON.stringify({ report, errors }, null, 2))
console.log(JSON.stringify({ report, errors }, null, 1).slice(0, 4000))
