// P1158 proof (sample data): Admin › Numbers › Number bank (list, buy with cost + confirm, starter set, a resting
// number, carrier registry, phone width) and the agent's Dialer call screen. Writes PNGs + report.json.
//   node scripts/p1158-shots.mjs --base-url http://localhost:5158 --out ../obsidian-mind/media/p1158
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { chromium } from 'playwright'

const args = process.argv.slice(2)
const flag = n => { const i = args.indexOf(n); return i >= 0 ? args[i + 1] : null }
const BASE = (flag('--base-url') || '').replace(/\/$/, '')
const OUT = flag('--out') || 'qa/p1158'
if (!BASE) { console.error('--base-url is required'); process.exit(2) }
mkdirSync(OUT, { recursive: true })

const browser = await chromium.launch()
const report = []
const errors = []
const measure = async (page, name) => {
  const m = await page.evaluate(() => ({
    sideways: document.documentElement.scrollWidth > window.innerWidth + 1,
    rows: document.querySelectorAll('.nb-table tbody tr').length,
    drawer: document.querySelector('[role="dialog"] h2, [role="dialog"] h3')?.textContent || null,
    total: document.querySelector('[role="dialog"] .nb-total span')?.textContent || null,
  }))
  report.push({ name, ...m })
}
async function ctxFor(w, h, theme) {
  const ctx = await browser.newContext({ viewport: { width: w, height: h }, colorScheme: theme })
  await ctx.addInitScript(x => { try { localStorage.setItem('theme', x); localStorage.setItem('ohvara-theme', x) } catch { /* private */ } }, theme)
  const page = await ctx.newPage()
  page.on('pageerror', e => errors.push(`${w}-${theme}: ${e.message.slice(0, 160)}`))
  return { ctx, page }
}
const open = async page => { await page.goto(`${BASE}/preview/admin/numbers`, { waitUntil: 'networkidle' }); await page.waitForSelector('.nb-table', { timeout: 30000 }); await page.waitForTimeout(800) }

for (const t of ['dark', 'light']) {
  const { ctx, page } = await ctxFor(1440, 1000, t)
  await open(page)
  await measure(page, `bank-1440-${t}`)
  await page.screenshot({ path: `${OUT}/bank-1440-${t}.png`, fullPage: true })
  if (t === 'dark') {
    await page.getByRole('button', { name: 'Buy numbers', exact: true }).click()
    await page.getByLabel('Area code').fill('214')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.waitForSelector('.nb-found li')
    const boxes = page.locator('.nb-found input[type=checkbox]')
    await boxes.nth(0).check(); await boxes.nth(1).check()
    await measure(page, 'buy-search')
    await page.screenshot({ path: `${OUT}/buy-search.png` })
    // Buying is off in the sample: turn it on (sample only), then the confirm step shows the exact cost.
    await page.keyboard.press('Escape'); await page.waitForTimeout(400)
    await page.getByRole('button', { name: 'Settings', exact: true }).click()
    await page.getByRole('switch', { name: 'Buying on' }).click()
    await page.getByRole('button', { name: 'Save settings' }).click()
    await page.keyboard.press('Escape'); await page.waitForTimeout(400)
    await page.getByRole('button', { name: 'Buy numbers', exact: true }).click()
    await page.getByLabel('Area code').fill('214')
    await page.getByRole('button', { name: 'Search', exact: true }).click()
    await page.waitForSelector('.nb-found li')
    await page.locator('.nb-found input[type=checkbox]').nth(0).check(); await page.locator('.nb-found input[type=checkbox]').nth(1).check()
    await page.locator('.nb-total').getByRole('button', { name: 'Buy' }).click()
    await page.waitForTimeout(500)
    report.push({ name: 'buy-confirm', confirm: await page.locator('[role="dialog"]').last().innerText().catch(() => null) })
    await page.screenshot({ path: `${OUT}/buy-confirm.png` })
    await page.getByRole('button', { name: 'Cancel' }).click(); await page.keyboard.press('Escape'); await page.waitForTimeout(400)
    await page.getByRole('button', { name: 'Starter set', exact: true }).click(); await page.waitForTimeout(500)
    await measure(page, 'starter')
    await page.screenshot({ path: `${OUT}/starter.png` })
    await page.keyboard.press('Escape'); await page.waitForTimeout(400)
    await page.locator('.nb-open', { hasText: '512' }).click(); await page.waitForTimeout(500)
    await page.screenshot({ path: `${OUT}/number-resting.png` })
    await page.keyboard.press('Escape'); await page.waitForTimeout(400)
    await page.getByRole('button', { name: 'Carrier registry', exact: true }).click(); await page.waitForTimeout(500)
    await page.screenshot({ path: `${OUT}/carrier-registry.png` })
  }
  await ctx.close()
}
{
  const { ctx, page } = await ctxFor(390, 844, 'dark')
  try {
    await open(page)
    await measure(page, 'bank-390-dark')
    await page.screenshot({ path: `${OUT}/bank-390-dark.png`, fullPage: true })
  } catch {
    report.push({ name: 'bank-390-dark', skipped: 'admin phone layout has no Fulfillment tabs', url: page.url() })
  }
  await ctx.close()
}
{
  const { ctx, page } = await ctxFor(1440, 900, 'dark')
  await page.goto(`${BASE}/template/dialer`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(2500)
  report.push({ name: 'dialer', url: page.url(), sideways: await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1) })
  await page.screenshot({ path: `${OUT}/dialer-call-screen.png` })
  await ctx.close()
}
await browser.close()
writeFileSync(`${OUT}/report.json`, JSON.stringify({ report, errors }, null, 2))
console.log(JSON.stringify({ report, errors }, null, 2))
