// P1160 — every purchase is paid inside the portal, on the sample portals (nothing real, nothing charged).
//   node scripts/p1160-shots.mjs [outDir]   (default qa/p1160). Writes checks.json + PNGs; exits 1 on a failed check.
// ?card=none = a sample agent with no saved card yet; ?pay=declined = the sample card is declined.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1160'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const checks = []
const ok = (name, pass, info = '') => { checks.push({ name, pass: !!pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }
const BAD = /Add a card first|Add your card|Add a card in Billing|card on file first|checkout\.stripe|billing\.stripe/i

async function open(url, width = 1440, height = 900) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = []
  const away = []
  page.on('pageerror', e => errors.push(e.message))
  page.on('framenavigated', f => { if (f === page.mainFrame() && !f.url().startsWith(base)) away.push(f.url()) })
  await page.addInitScript(() => { try { localStorage.setItem('ohvara-theme', 'light') } catch { /* */ } })
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  return { page, errors, away }
}
const win = page => page.locator('[data-testid="pay-window"]')
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`) })
const text = page => page.evaluate(() => document.body.innerText)

// 1. New agent, no card: start Dialer + Text → the window opens in the page → pay → "You're all set" → closes, plan on.
{
  const { page, errors, away } = await open('/template/dialer?dialer=none&card=none')
  const url0 = page.url()
  ok('dialer: no "Add a card" words', !BAD.test(await text(page)))
  await page.getByRole('button', { name: /^Start Dialer/ }).click(); await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Confirm' }).click(); await page.waitForTimeout(700)
  ok('dialer: payment window opens in the portal', await win(page).count() === 1)
  ok('dialer: window shows today + weekly renewal', /Then \$\d+ every \w+day/.test(await page.locator('[data-testid="pay-then"]').innerText().catch(() => '')))
  await shot(page, '1-dialer-window')
  await page.locator('[data-testid="pay-submit"]').click(); await page.waitForTimeout(700)
  ok('dialer: "You’re all set"', await page.locator('[data-testid="pay-done"]').count() === 1)
  await shot(page, '2-dialer-all-set')
  await page.waitForTimeout(2600)
  ok('dialer: window closed', await win(page).count() === 0)
  ok('dialer: plan on (no Start offer)', await page.getByRole('button', { name: /^Start Dialer/ }).count() === 0)
  ok('dialer: URL unchanged, never left the portal', page.url() === url0 && away.length === 0, away.join(' '))
  ok('dialer: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}

// 2. Servicing with no card: Pay opens the window; closing it charges nothing and turns nothing on.
{
  const { page, errors } = await open('/template/billing?add=servicing&card=none')
  const pay = page.locator('[data-testid="pr-pay"]')
  ok('servicing (no card): button says Pay', /^Pay \$/.test(await pay.innerText()))
  ok('servicing (no card): no card step', !BAD.test(await text(page)))
  await pay.click(); await page.waitForTimeout(1500)
  ok('servicing (no card): window opens', await win(page).count() === 1)
  await shot(page, '3-servicing-window')
  await page.keyboard.press('Escape'); await page.waitForTimeout(700)
  ok('servicing (no card): closed = nothing charged', /Nothing was charged/.test(await text(page)))
  ok('servicing: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}

// 3. Fresh leads with no card: one Pay (setup + month + first days) in one window.
{
  const { page } = await open('/template/billing?products=servicing&add=leads&card=none')
  ok('leads (no card): one Pay button, no card step', /^Pay\b/.test(await page.locator('[data-testid="pr-pay"]').innerText({ timeout: 5000 }).catch(() => '')) && !BAD.test(await text(page)))
  await page.screenshot({ path: join(OUT, '4-leads-drawer.png'), fullPage: false })
  await page.close()
}

// 4. A saved card: adding Servicing is one Confirm, no window.
{
  const { page, errors } = await open('/template/billing?add=servicing')
  const pay = page.locator('[data-testid="pr-pay"]')
  ok('servicing (card): button says Confirm $X today', /^Confirm \$[\d,.]+ today$/.test(await pay.innerText()), await pay.innerText())
  await shot(page, '5-servicing-confirm')
  await pay.click(); await page.waitForTimeout(1200)
  ok('servicing (card): no window', await win(page).count() === 0)
  ok('servicing (card): no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}

// 5. Team Leader pays for an agent with no card: the card window opens (nothing charged today).
{
  const { page } = await open('/template/team?agency=house&card=none')
  ok('team: no "Add a card" words', !BAD.test(await text(page)))
  const row = page.locator('#tm-pays li[data-product="leads_monthly"]')
  await row.locator('button, [role="switch"], input').first().click(); await page.waitForTimeout(500)
  await page.locator('[data-confirm-pay]').click(); await page.waitForTimeout(700)
  ok('team: card window opens in the portal', await win(page).count() === 1)
  await shot(page, '6-team-card-window')
  await page.close()
}

// 6. Billing › Payment method › Change: saved cards, default, add, remove; no "Card on file — Add card" box.
{
  const { page } = await open('/template/billing')
  const pm = page.locator('[data-testid="payment-method"]')
  ok('billing: Payment method shows brand ••last4 · Change', /••\d{4}/.test(await pm.innerText()) && await pm.getByRole('button', { name: 'Change' }).count() === 1)
  ok('billing: no Add card box', !/Add card|Add a card/.test(await text(page)))
  await pm.getByRole('button', { name: 'Change' }).click(); await page.waitForTimeout(600)
  ok('methods: window opens', await page.locator('[data-testid="methods-window"]').count() === 1)
  await shot(page, '7-methods-window')
  await page.close()
}

// 7. Declined card: Stripe's words, the window stays, nothing turns on.
{
  const { page } = await open('/template/dialer?dialer=none&card=none&pay=declined')
  await page.getByRole('button', { name: /^Start Dialer/ }).click(); await page.waitForTimeout(600)
  await page.getByRole('button', { name: 'Confirm' }).click(); await page.waitForTimeout(700)
  await page.locator('[data-testid="pay-submit"]').click(); await page.waitForTimeout(700)
  ok('declined: Stripe error shown', /declined/i.test(await page.locator('[data-testid="pay-error"]').innerText().catch(() => '')))
  await shot(page, '8-declined')
  await page.keyboard.press('Escape'); await page.waitForTimeout(700)
  ok('declined: nothing on (offer still shown)', await page.locator('section.dl-offer').count() === 1)
  await page.close()
}

// 8. Phone width: the window fits.
{
  const { page } = await open('/template/billing?full=1&add=servicing&card=none', 390, 844)
  await page.locator('[data-testid="pr-pay"]').click(); await page.waitForTimeout(1500)
  const over = await page.evaluate(() => { const w = document.querySelector('[data-testid="pay-window"]'); const r = w?.closest('[role="dialog"]')?.getBoundingClientRect() || w?.getBoundingClientRect(); return r ? Math.max(0, r.right - window.innerWidth, -r.left) : -1 })
  ok('phone: window fits 390', over === 0, `overflow ${over}`)
  await shot(page, '9-phone-window')
  await page.close()
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
await browser.close()
await server.close()
const failed = checks.filter(c => !c.pass)
console.log(`${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
