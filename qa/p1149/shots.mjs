// P1149 — the Dialer in its four states (idle, ringing your phone, dialing, connected), light + dark, desktop + phone,
// on the sample side (/template/dialer: nobody is called, nothing is charged).
//   node qa/p1149/shots.mjs <tag>      writes qa/p1149/<tag>/*.png, sheet-<tag>.png and results.json
import process from 'node:process'
import { mkdirSync, writeFileSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const TAG = process.argv[2] || 'after'
const OUT = resolve('qa/p1149', TAG)
mkdirSync(OUT, { recursive: true })
const PORT = 5900 + Math.floor(Math.random() * 90)
const server = await createServer({ server: { port: PORT, strictPort: true, fs: { allow: [resolve('.'), 'C:/Users/freem/ohvara-dashboard/node_modules'] } }, logLevel: 'error' })
await server.listen()
const BASE = `http://localhost:${PORT}`
const browser = await chromium.launch()
const results = []
const VIEWS = [['desk', { width: 1280, height: 900 }], ['phone', { width: 390, height: 844 }]]
const shots = []
for (const [vname, vp] of VIEWS) for (const theme of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 1, reducedMotion: 'no-preference' })
  await ctx.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch {} }, theme)
  const page = await ctx.newPage()
  const errs = []
  page.on('pageerror', e => errs.push(String(e.message || e)))
  await page.goto(`${BASE}/template/dialer`, { waitUntil: 'networkidle' })
  await page.waitForSelector('.dl-page:not([aria-busy])', { timeout: 20000 })
  await page.waitForTimeout(4000)
  const snap = async st => {
    const f = join(OUT, `${vname}-${theme}-${st}.png`)
    await page.screenshot({ path: f, fullPage: true })
    const m = await page.evaluate(() => ({ overflowX: document.documentElement.scrollWidth > window.innerWidth + 1, h: document.documentElement.scrollHeight }))
    results.push({ view: vname, theme, state: st, ...m })
    shots.push({ f, label: `${vname} · ${theme} · ${st}` })
  }
  await snap('1-idle')
  const go = page.getByRole('button', { name: /Start dialing/ })
  await go.click()
  await page.waitForTimeout(700); await snap('2-ringing')
  await page.waitForTimeout(2200); await snap('3-dialing')
  await page.getByText(/You’re talking with|On the line/).first().waitFor({ timeout: 20000 })
  await page.waitForTimeout(2500); await snap('4-connected')
  if (vname === 'phone') { await page.evaluate(() => { const el = document.querySelector('.ma-sub-scroll') || document.scrollingElement; el.scrollTop = el.scrollHeight }); await page.waitForTimeout(1500); await snap('5-lower') }
  results.push({ view: vname, theme, errors: errs })
  await ctx.close()
}
// Contact sheet: one image per view+theme row, four states across, scaled down.
const sheet = async (filter, name, w) => {
  const pick = shots.filter(s => filter.test(s.label))
  const imgs = pick.map(s => `<figure><img src="data:image/png;base64,${readFileSync(s.f).toString('base64')}"><figcaption>${s.label}</figcaption></figure>`).join('')
  const ctx = await browser.newContext({ viewport: { width: w, height: 800 } })
  const p = await ctx.newPage()
  await p.setContent(`<style>body{margin:0;background:#888;font:12px sans-serif;display:grid;grid-template-columns:repeat(${w > 1200 ? 4 : 5},1fr);gap:6px;padding:6px}figure{margin:0}img{width:100%;display:block}figcaption{color:#fff;padding:2px}</style>${imgs}`)
  await p.waitForTimeout(300)
  await p.screenshot({ path: join(OUT, name), fullPage: true })
  await ctx.close()
}
await sheet(/^desk/, `sheet-desk-${TAG}.png`, 1600)
await sheet(/^phone/, `sheet-phone-${TAG}.png`, 1000)
writeFileSync(join(OUT, 'results.json'), JSON.stringify(results, null, 1))
await browser.close(); await server.close()
console.log(JSON.stringify(results.filter(r => r.errors?.length || r.overflowX)))
