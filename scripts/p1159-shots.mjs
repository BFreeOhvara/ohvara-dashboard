// P1159 — the Team tab, on the sample portals (nothing real).
//   node scripts/p1159-shots.mjs [outDir]   (default qa/p1159). Writes checks.json + PNGs; exits 1 on a failed check.
// ?agency=house = our Team Leader (Saint Imperial), ?agency=active = an agency owner, ?agency=none = a regular agent.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1159'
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
const navTabs = page => page.evaluate(() => [...document.querySelectorAll('nav.fx-tabs a, nav.tp-tabs a')].map(a => a.textContent.trim()).filter(Boolean))
const sideways = page => page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth)
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true })

// 1. Our Team Leader: the Team tab, last, and every section.
{
  const { page, errors } = await open('/template/team?agency=house')
  const tabs = await navTabs(page)
  ok('house: Team tab is last in the top nav', tabs[tabs.length - 1]?.startsWith('Team'), tabs.join(' · '))
  ok('house: Team tab lit on its page', await page.evaluate(() => [...document.querySelectorAll('nav.fx-tabs a')].some(a => a.textContent.trim() === 'Team' && (a.getAttribute('aria-current') === 'page' || a.className.includes('on')))))
  for (const id of ['tm-agents', 'tm-board', 'tm-requests', 'tm-invite', 'tm-pays', 'tm-live']) ok(`house: section ${id}`, await page.locator(`#${id}`).count() === 1)
  ok('house: team name from data', (await page.locator('#t59-name').innerText()) === 'Saint Imperial')
  ok('house: Team Leader tag', await page.locator('.t59-head').getByText('Team Leader').count() > 0)
  ok('house: month totals', await page.locator('[data-kpi="ap"]').innerText().then(t => /^\$[\d,]+$/.test(t)))
  ok('house: Nothing on yet shown', await page.getByText('Nothing on yet').count() > 0)
  ok('house: leaderboard ranked', await page.locator('.t59-rank li').count() >= 3)
  await shot(page, 'house-desktop')
  // Drawer
  await page.locator('.t59-who').nth(1).click(); await page.waitForTimeout(500)
  ok('drawer: read-only numbers', await page.locator('[data-agent-drawer]').count() === 1)
  await page.screenshot({ path: join(OUT, 'house-drawer.png') })
  await page.keyboard.press('Escape'); await page.waitForTimeout(400)
  // Approve a join request → the agent appears in Agents.
  const before = await page.locator('.t59-table tbody tr').count()
  await page.locator('#tm-requests').getByRole('button', { name: 'Approve' }).first().click(); await page.waitForTimeout(900)
  const after = await page.locator('.t59-table tbody tr').count()
  ok('approve: agent appears in Agents', after === before + 1 && await page.locator('.t59-table').getByText('Ivy Moreno').count() === 1, `${before} → ${after}`)
  // Invite → pending list
  const pend0 = await page.locator('[data-invite]').count()
  await page.locator('#tm-invite input[type="email"]').fill('new.agent@example.com')
  await page.locator('#tm-invite').getByRole('button', { name: 'Send invite' }).click(); await page.waitForTimeout(800)
  ok('invite: shows in pending', await page.locator('[data-invite]').count() === pend0 + 1)
  await page.locator('[data-invite]').first().getByRole('button', { name: 'Cancel' }).click(); await page.waitForTimeout(800)
  ok('invite: cancel removes it', await page.locator('[data-invite]').count() === pend0)
  // Sponsorship on (asks first, with the cost) and off.
  const row = page.locator('#tm-pays li[data-product="leads_monthly"]')
  await row.locator('button, [role="switch"], input').first().click(); await page.waitForTimeout(500)
  const cost = await page.locator('[data-cost="leads_monthly"]').innerText().catch(() => '')
  ok('sponsor on: cost shown before confirming', /\$499/.test(cost) && /agents/.test(cost), cost.replace(/\s+/g, ' ').slice(0, 90))
  await page.screenshot({ path: join(OUT, 'house-pay-confirm.png') })
  await page.locator('[data-confirm-pay]').click(); await page.waitForTimeout(900)
  ok('sponsor on: line on', await row.evaluate(e => e.classList.contains('is-on')))
  await row.locator('button, [role="switch"], input').first().click(); await page.waitForTimeout(900)
  ok('sponsor off: ending', await row.getByText(/Ends/).count() > 0 || !(await row.evaluate(e => e.classList.contains('is-on'))))
  // Remove with confirm
  const n0 = await page.locator('.t59-table tbody tr').count()
  await page.locator('.t59-table').getByRole('button', { name: 'Remove' }).first().click(); await page.waitForTimeout(400)
  await page.locator('[data-confirm-remove]').click(); await page.waitForTimeout(900)
  ok('remove: agent off the list', await page.locator('.t59-table tbody tr').count() === n0 - 1)
  ok('house: no sideways scroll', (await sideways(page)) <= 0)
  ok('house: no page errors', errors.length === 0, errors.join(' | ').slice(0, 200))
  await page.close()
}

// 2. Agency owner: agency wording, the team fee on Billing.
{
  const { page, errors } = await open('/template/team?agency=active', 1440, 900, 'dark')
  ok('agency: Team tab shown', (await navTabs(page)).includes('Team'))
  ok('agency: Owner tag', await page.locator('.t59-head').getByText('Owner').count() > 0)
  ok('agency: no join requests section', await page.locator('#tm-requests').count() === 0)
  ok('agency: agency plan in team pays', await page.locator('#tm-pays').getByText('Agency plan').count() > 0)
  await shot(page, 'agency-desktop-dark')
  ok('agency: no page errors', errors.length === 0, errors.join(' | ').slice(0, 200))
  await page.close()
  const b = await open('/template/billing?agency=active')
  const lines = await b.page.locator('[data-team-money]').innerText().catch(() => '')
  ok('agency billing: team fee line, money only', /\$299\/mo/.test(lines) && await b.page.locator('.b48-team').getByText('Invite agents').count() === 0, lines.replace(/\s+/g, ' ').slice(0, 120))
  await b.page.locator('.b48-team').screenshot({ path: join(OUT, 'agency-billing-team.png') })
  await b.page.close()
}

// 3. Our Team Leader's Billing: money lines only, no team tools.
{
  const { page, errors } = await open('/template/billing?agency=house')
  const lines = await page.locator('[data-team-money]').innerText().catch(() => '')
  ok('house billing: Team fee None + what he pays', /None/.test(lines) && /What you pay for your agents/.test(lines), lines.replace(/\s+/g, ' ').slice(0, 120))
  ok('house billing: no roster / switches', await page.locator('.b48-team .ag-items, .b48-team table').count() === 0)
  ok('house billing: no page errors', errors.length === 0)
  await page.close()
}

// 4. A regular agent and a VA: never see it.
{
  const { page } = await open('/template/?agency=none')
  ok('agent: no Team tab', !(await navTabs(page)).includes('Team'), (await navTabs(page)).join(' · '))
  const b = await page.goto(base + '/template/billing?agency=none').then(() => page.waitForTimeout(1200))
  void b
  ok('agent billing: no team money lines', await page.locator('[data-team-money]').count() === 0)
  await page.close()
  const va = await open('/template/fulfillment')
  ok('VA: no Team tab', await va.page.evaluate(() => ![...document.querySelectorAll('nav a')].some(a => a.textContent.trim() === 'Team' && a.getAttribute('href')?.includes('/team') && !a.getAttribute('href')?.includes('fulfillment'))))
  await va.page.close()
  const m = await open('/template/team?agency=none')
  ok('agent: /team says Team Leaders only', await m.page.getByText('Team Leaders only').count() > 0)
  await m.page.close()
}

// 5. Phone: Team row in Account, the page as a sub-screen.
{
  const { page, errors } = await open('/template/more?agency=house', 390, 844)
  ok('phone: Team row in Account', await page.getByRole('button', { name: /^Team/ }).count() > 0 || await page.getByText('Your agents, invites and leaderboard').count() > 0)
  await page.close()
  const t = await open('/template/team?agency=house', 390, 844)
  for (const id of ['tm-agents', 'tm-board', 'tm-requests', 'tm-invite', 'tm-pays', 'tm-live']) ok(`phone: section ${id}`, await t.page.locator(`#${id}`).count() === 1)
  // Wide tables scroll inside their own box (.tm-scroll); the page itself never scrolls sideways.
  ok('phone: no sideways scroll', await t.page.evaluate(() => document.scrollingElement.scrollWidth <= innerWidth
    && ![...document.querySelectorAll('.t59 *')].some(e => !e.closest('.tm-scroll, .ag-scroll') && e.getBoundingClientRect().right > innerWidth + 1)))
  await t.page.screenshot({ path: join(OUT, 'house-phone.png') })
  ok('phone: no page errors', [...errors, ...t.errors].length === 0, [...errors, ...t.errors].join(' | ').slice(0, 200))
  await t.page.close()
  const n = await open('/template/more?agency=none', 390, 844)
  ok('phone agent: no Team row', await n.page.getByText('Your agents, invites and leaderboard').count() === 0)
  await n.page.close()
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
await browser.close()
await server.close()
const bad = checks.filter(c => !c.pass)
console.log(`\n${checks.length - bad.length}/${checks.length} passed`)
process.exit(bad.length ? 1 : 0)
