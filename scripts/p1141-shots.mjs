// P1141 proof (sample data): the Dialer with no cell and no plan, its code step, and Settings → Your cell,
// at 1440 and 390, light and dark, plus the phone box's measured size against the portal's own inputs.
//   node scripts/p1141-shots.mjs --base-url http://localhost:5141 [--out qa/p1141/after]
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const flag = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
const BASE = (flag('--base-url') || '').replace(/\/$/, '')
const OUT = flag('--out') || 'qa/p1141/after'
if (!BASE) { console.error('--base-url is required'); process.exit(2) }
mkdirSync(OUT, { recursive: true })

const sizes = [{ w: 1440, h: 900 }, { w: 390, h: 844 }]
const themes = ['light', 'dark']
const measure = () => {
  const box = el => { if (!el) return null; const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return { h: Math.round(r.height), w: Math.round(r.width), top: Math.round(r.top), radius: s.borderTopLeftRadius, border: s.borderTopWidth + ' ' + s.borderTopColor, bg: s.backgroundColor } }
  const phone = document.querySelector('.ds-verify input')
  const btn = document.querySelector('.ds-verify .tp-primary')
  return {
    sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
    title: document.querySelector('.fx-title')?.getAttribute('aria-label') || null,
    phone: box(phone), button: box(btn), btnDisabled: btn?.disabled ?? null,
    ref: box(document.querySelector('.tp-field input, .tp-input:not(.ds-verify *)')),
  }
}
const browser = await chromium.launch()
const report = []
for (const v of sizes) for (const t of themes) {
  const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, colorScheme: t })
  await ctx.addInitScript(x => { try { localStorage.setItem('theme', x); localStorage.setItem('ohvara-theme', x) } catch { /* private */ } }, t)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)))
  const shot = async name => { await page.waitForTimeout(900); report.push({ w: v.w, t, name, ...(await page.evaluate(measure)) }); await page.screenshot({ path: `${OUT}/${name}-${v.w}-${t}.png`, fullPage: v.w === 390 }) }

  await page.goto(`${BASE}/template/dialer?cell=none&dialer=none`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  await shot('dialer')
  const input = page.locator('.ds-verify input').first()
  await input.click(); await input.pressSequentially('512555010')
  report.push({ w: v.w, t, name: 'nine-digits', shown: await input.inputValue(), btnDisabled: await page.locator('.ds-verify .tp-primary').first().isDisabled() })
  await input.pressSequentially('1')
  report.push({ w: v.w, t, name: 'ten-digits', shown: await input.inputValue(), btnDisabled: await page.locator('.ds-verify .tp-primary').first().isDisabled() })
  await page.locator('.ds-verify .tp-primary').first().click()
  await page.waitForTimeout(700)
  await page.locator('.ds-verify input.ds-code').first().focus()
  await shot('dialer-code')

  await page.goto(`${BASE}/template/settings?cell=none`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  await page.getByText('Booking hours and cell').first().click().catch(() => {})
  await page.waitForTimeout(600)
  await page.locator('#ds-phone-h').first().scrollIntoViewIfNeeded().catch(() => {})
  await shot('settings-cell')
  if (errors.length) report.push({ w: v.w, t, errors })
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 1))
console.log(JSON.stringify(report))
