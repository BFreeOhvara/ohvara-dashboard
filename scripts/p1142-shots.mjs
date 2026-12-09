// P1142 proof (sample data): Settings → Profile (Your cell, +1 format, Change → code) and Booking hours (no cell),
// desktop 1440 and phone 390, light and dark.
//   node scripts/p1142-shots.mjs --base-url http://localhost:5142 [--out qa/p1142]
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const flag = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
const BASE = (flag('--base-url') || '').replace(/\/$/, '')
const OUT = flag('--out') || 'qa/p1142'
if (!BASE) { console.error('--base-url is required'); process.exit(2) }
mkdirSync(OUT, { recursive: true })
const measure = () => ({
  sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
  cellBoxes: document.querySelectorAll('#ds-phone-h').length,
  cellShown: document.querySelector('.ds-phone .ds-phone-n')?.textContent || null,
  hasChange: [...document.querySelectorAll('.ds-phone button')].some(b => b.textContent.trim() === 'Change'),
  oldWords: document.body.innerText.includes('Booking hours and cell'),
})
const browser = await chromium.launch()
const report = []
for (const v of [{ w: 1440, h: 900 }, { w: 390, h: 844 }]) for (const t of ['light', 'dark']) {
  const ctx = await browser.newContext({ viewport: { width: v.w, height: v.h }, colorScheme: t })
  await ctx.addInitScript(x => { try { localStorage.setItem('theme', x); localStorage.setItem('ohvara-theme', x) } catch { /* private */ } }, t)
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message.slice(0, 160)))
  const shot = async name => { await page.waitForTimeout(900); report.push({ w: v.w, t, name, ...(await page.evaluate(measure)) }); await page.screenshot({ path: `${OUT}/${name}-${v.w}-${t}.png`, fullPage: v.w === 390 }) }
  const phone = v.w < 768
  await page.goto(`${BASE}/template/settings${phone ? '?set=profile' : '?tab=profile'}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  await page.locator('#ds-phone-h').first().scrollIntoViewIfNeeded().catch(() => {})
  await shot('profile')
  await page.locator('.ds-phone button', { hasText: 'Change' }).first().click()
  await page.waitForTimeout(400)
  const input = page.locator('.ds-verify input').first()
  await input.click(); await input.pressSequentially('4698968416')
  await page.locator('.ds-verify .tp-primary').first().click()
  await page.waitForTimeout(700)
  report.push({ w: v.w, t, name: 'change', codeBox: await page.locator('.ds-verify input.ds-code').count(), hint: await page.locator('.ds-verify .ds-hint').first().textContent().catch(() => null) })
  await shot('profile-change-code')
  await page.goto(`${BASE}/template/settings${phone ? '?set=calls' : '?tab=calls'}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  await shot('booking-hours')
  if (errors.length) report.push({ w: v.w, t, errors })
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/report.json`, JSON.stringify(report, null, 2))
console.log(JSON.stringify(report))
