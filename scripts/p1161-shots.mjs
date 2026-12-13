// P1161 — Leads tabs (All leads · Dialer · Message campaigns · Hot leads) and Fresh leads "Coming soon", on the sample
// portals (nothing real).   node scripts/p1161-shots.mjs [outDir]   (default qa/p1161). Writes checks.json + PNGs.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1161'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const checks = []
const ok = (name, pass, info = '') => { checks.push({ name, pass: !!pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }

async function open(url, width = 1440, height = 900) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  return { page, errors }
}
const sideways = page => page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth)
const shot = (page, name, full = true) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full })
const tabOf = page => page.evaluate(() => document.querySelector('[data-tab]')?.getAttribute('data-tab'))

// 1. Desktop Leads
{
  const { page, errors } = await open('/template/leads')
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.lc-tabs [role="tab"], .lc-tabs button')].map(b => b.textContent.replace(/\d+$/, '').trim()))
  ok('desk: tabs in order', tabs.join(' · ') === 'All leads · Dialer · Message campaigns · Hot leads', tabs.join(' · '))
  ok('desk: opens on All leads', await tabOf(page) === 'all')
  ok('desk: status filters on All leads', await page.locator('.lc-stages').count() === 1 && await page.locator('.lc-stages button').count() === 6)
  await page.locator('.lc-stages button', { hasText: 'Sold' }).click(); await page.waitForTimeout(300)
  ok('desk: a status filter shows one column', await page.locator('.lc-board .fx-lane').count() === 1)
  await page.locator('.lc-stages button', { hasText: 'All statuses' }).click(); await page.waitForTimeout(300)
  await shot(page, 'desk-all', false)
  await page.locator('.lc-tabs').getByText('Dialer', { exact: true }).click(); await page.waitForTimeout(700)
  ok('desk: Dialer tab = the Dialer page', await tabOf(page) === 'dialer' && await page.locator('.lc-dialer .dl-page').count() === 1)
  await shot(page, 'desk-dialer', false)
  await page.locator('.lc-tabs').getByText('Message campaigns').click(); await page.waitForTimeout(600)
  ok('desk: campaign cards with Opted out', await page.locator('.rx-card').count() > 0 && await page.locator('.rx-card dt', { hasText: 'Opted out' }).count() > 0)
  ok('desk: campaign stats fit', await page.evaluate(() => [...document.querySelectorAll('.rx-card .rx-n')].every(n => n.scrollWidth <= n.clientWidth + 1)))
  await shot(page, 'desk-campaigns', false)
  await page.locator('.lc-tabs').getByText('Hot leads').click(); await page.waitForTimeout(600)
  ok('desk: Hot leads has the live-transfer switch', await page.locator('.lc-switch').count() === 1)
  ok('desk: Hot leads shows replies or its empty line', await page.locator('.rx-hot').count() + await page.getByText('No hot leads right now').count() > 0)
  const badge = await page.evaluate(() => [...document.querySelectorAll('.lc-tabs button')].find(b => b.textContent.startsWith('Hot leads'))?.textContent.replace('Hot leads', '').trim())
  ok('desk: Hot leads badge', badge === '' || /^\d+$/.test(badge), `badge "${badge}"`)
  await shot(page, 'desk-hot', false)
  ok('desk: no sideways scroll', await sideways(page) <= 0)
  ok('desk: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
  const old = await open('/template/leads?tab=live')
  ok('desk: old ?tab=live opens Hot leads', await tabOf(old.page) === 'hot')
  await old.page.close()
}

// 2. Phone Leads
{
  const { page, errors } = await open('/template/leads', 390, 844)
  const tabs = await page.evaluate(() => [...document.querySelectorAll('[role="tablist"][aria-label="Leads"] button')].map(b => b.textContent.replace(/\d+$/, '').trim()))
  ok('phone: tabs in order', tabs.join(' · ') === 'All leads · Dialer · Message campaigns · Hot leads', tabs.join(' · '))
  ok('phone: opens on All leads', await tabOf(page) === 'all')
  await shot(page, 'phone-all', false)
  for (const [name, sel] of [['Dialer', '.ma-ldialer .dl-page'], ['Message campaigns', '[aria-label="Message campaigns"]'], ['Hot leads', '[role="tabpanel"][aria-label="Hot leads"]']]) {
    await page.locator('[role="tablist"][aria-label="Leads"] button', { hasText: name }).click(); await page.waitForTimeout(600)
    ok(`phone: ${name} tab`, await page.locator(sel).count() === 1)
    if (name !== 'Message campaigns') await shot(page, `phone-${name.split(' ')[0].toLowerCase()}`, false)
  }
  ok('phone: no sideways scroll', await sideways(page) <= 0)
  ok('phone: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}

// 3. Fresh leads: Coming soon, no way to buy (desktop + phone Billing, the Add drawer, the Leads card)
{
  const { page, errors } = await open('/template/billing?products=reactivation')
  const row = page.locator('[data-add-row="leads"]')
  ok('billing: Fresh leads row says Coming soon', await row.locator('[data-soon="leads"]').count() === 1)
  ok('billing: no Add for Fresh leads', await page.locator('[data-add="leads"]').count() === 0)
  await row.scrollIntoViewIfNeeded(); await shot(page, 'billing-soon', false)
  ok('billing: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
  const d = await open('/template/billing?products=reactivation&add=leads')
  ok('drawer: ?add=leads opens Coming soon, nothing to pay', await d.page.locator('[data-soon="leads"]').count() > 0 && await d.page.getByRole('button', { name: /^Pay/ }).count() === 0)
  await d.page.close()
  const l = await open('/template/leads?products=reactivation')
  ok('leads: no Fresh leads card or nudge', await l.page.locator('[data-suggest="leads"], [data-suggest="nudge"]').count() === 0)
  await l.page.close()
  const m = await open('/template/billing?products=reactivation', 390, 844)
  ok('phone billing: Fresh leads Coming soon, not tappable', await m.page.locator('[data-soon="leads"]').count() === 1
    && await m.page.locator('.ma-row.is-soon').evaluate(e => e.tagName !== 'BUTTON' && e.tagName !== 'A'))
  await m.page.locator('[data-soon="leads"]').scrollIntoViewIfNeeded(); await shot(m.page, 'phone-billing-soon', false)
  await m.page.close()
}

// 4. Admin › Ads: the switch, off, flips on
{
  const { page, errors } = await open('/preview/admin/ads')
  ok('admin: Fresh leads switch shows Coming soon (off)', await page.locator('[data-fresh-switch="soon"]').count() === 1)
  await shot(page, 'admin-ads-switch', false)
  await page.locator('[data-fresh-switch] [role="switch"], [data-fresh-switch] button').first().click(); await page.waitForTimeout(500)
  ok('admin: flipping it opens Fresh leads', await page.locator('[data-fresh-switch="open"]').count() === 1)
  ok('admin: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
await browser.close(); await server.close()
const failed = checks.filter(c => !c.pass).length
console.log(`${checks.length - failed}/${checks.length} passed`)
process.exit(failed ? 1 : 0)
