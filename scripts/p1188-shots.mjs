// P1188 — WhatsApp deal wins on the Team page (sample portals). node scripts/p1188-shots.mjs [outDir] (default qa/p1188).
// Leader (?agency=house&tab=board): unmatched WhatsApp names + Team wins with sources, delete, link. Member: sources.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1188'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const checks = []
const ok = (name, pass, info = '') => { checks.push({ name, pass: !!pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }

async function open(url, width = 1440, height = 900, theme = 'light') {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1400)
  return { page, errors }
}
const sideways = page => page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth)
const winsText = page => page.evaluate(() => document.querySelector('.t88-wins')?.innerText || '')

for (const [theme, w, h, tag] of [['light', 1440, 900, 'desktop-light'], ['dark', 1440, 900, 'desktop-dark'], ['light', 390, 844, 'phone-light']]) {
  const { page, errors } = await open('/template/team?agency=house&tab=board', w, h, theme)
  ok(`leader ${tag}: unmatched WhatsApp names card`, await page.locator('.t88-unmatched li[data-sender]').count() === 1)
  ok(`leader ${tag}: 6 wins`, await page.locator('.t88-wins [data-win]').count() === 6)
  const t = await winsText(page)
  ok(`leader ${tag}: sources shown`, /Ohvara \+ WhatsApp/.test(t) && /· WhatsApp/.test(t), '')
  ok(`leader ${tag}: unmatched win says Not linked`, /Not linked/.test(t))
  ok(`leader ${tag}: delete only on WhatsApp wins (5 of 6)`, await page.locator('.t88-del').count() === 5)
  ok(`leader ${tag}: AP in mono`, await page.evaluate(() => /mono/i.test(getComputedStyle(document.querySelector('.t88-wins .tp-money')).fontFamily)))
  ok(`leader ${tag}: no sideways scroll`, (await sideways(page)) <= 0)
  ok(`leader ${tag}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.locator('.t88-unmatched').scrollIntoViewIfNeeded()
  await page.screenshot({ path: join(OUT, `leader-${tag}.png`), fullPage: true })
  if (tag === 'desktop-light') {
    await page.locator('.t88-del').first().click()
    await page.screenshot({ path: join(OUT, 'leader-delete-ask.png'), clip: await page.locator('.t88-wins').boundingBox() })
    await page.getByRole('button', { name: 'Delete win' }).click()
    await page.waitForTimeout(600)
    ok('leader: Delete win removes it (6 → 5)', await page.locator('.t88-wins [data-win]').count() === 5)
    await page.locator('.t88-link').click()
    await page.getByRole('option').first().click()
    await page.waitForTimeout(700)
    ok('leader: linking the WhatsApp name clears the unmatched card', await page.locator('.t88-unmatched').count() === 0)
    ok('leader: linked wins no longer say Not linked', !/Not linked/.test(await winsText(page)))
    await page.screenshot({ path: join(OUT, 'leader-after-link.png'), fullPage: true })
  }
  await page.close()
}

for (const theme of ['light', 'dark']) {
  const { page, errors } = await open('/template/team?teammember=house', 1440, 900, theme)
  const t = await page.evaluate(() => document.querySelector('.t83-wins')?.innerText || '')
  ok(`member ${theme}: wins say WhatsApp / Ohvara + WhatsApp`, /Ohvara \+ WhatsApp/.test(t) && /· WhatsApp/.test(t))
  ok(`member ${theme}: no delete, no unmatched names`, await page.locator('.t88-del, .t88-unmatched').count() === 0)
  ok(`member ${theme}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.screenshot({ path: join(OUT, `member-${theme}.png`), clip: await page.locator('.t83-wins').boundingBox() })
  await page.close()
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
console.log(`${checks.filter(c => c.pass).length}/${checks.length} passed`)
await browser.close()
await server.close()
process.exit(checks.every(c => c.pass) ? 0 : 1)
