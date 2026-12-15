// P1183 — the Team tab for every agent on a team (members' view), on the sample portals. node scripts/p1183-shots.mjs [outDir]
// (default qa/p1183). Writes checks.json + PNGs. Nothing real is called.
// ?agency=house = our Team Leader (like Nate) · ?teammember=house = a Saint Imperial member · ?teammember=agency = an
// agency member · ?agency=none = a solo agent.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1183'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const checks = []
const ok = (name, pass, info = '') => { checks.push({ name, pass: !!pass, info }); console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }
const PHONE = [390, 844]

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
const shot = (page, name, full = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full })
const sideways = page => page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth)
// The top nav's page links in order (desktop).
const navOrder = page => page.evaluate(() => [...document.querySelectorAll('a[href]')]
  .filter(a => /\/template\/(clients|team|calendar)$/.test(new URL(a.href).pathname) && a.offsetParent !== null)
  .map(a => new URL(a.href).pathname.split('/').pop()))
const has = (page, sel) => page.evaluate(s => !!document.querySelector(s), sel)
const text = page => page.evaluate(() => document.querySelector('main, .tp-page')?.innerText || document.body.innerText)

// ── 1. Leader (our Team Leader): unchanged leader page ───────────────────────────────────────────────────────────────
{
  const { page, errors } = await open('/template/team?agency=house')
  ok('leader: Team tab between Clients and Calendar', (await navOrder(page)).join(',').includes('clients,team,calendar'), (await navOrder(page)).join(','))
  ok('leader: the leader page (Invite + settings), not the members view', await has(page, '[data-invite-open]') && await has(page, '[data-settings-open]') && !(await has(page, '[data-team-view="member"]')))
  ok('leader: no page errors', errors.length === 0, errors.join(' | '))
  await shot(page, 'leader-desktop-light')
  await page.close()
}

// ── 2. Saint Imperial member, desktop, light + dark ──────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { page, errors } = await open('/template/team?teammember=house', 1440, 900, theme)
  const order = await navOrder(page)
  ok(`member ${theme}: Team tab between Clients and Calendar`, order.join(',').includes('clients,team,calendar'), order.join(','))
  ok(`member ${theme}: the members view`, await has(page, '[data-team-view="member"]'))
  const t = await text(page)
  ok(`member ${theme}: no Invite, settings, billing, Listen or join requests`,
    !(await has(page, '[data-invite-open], [data-settings-open], [data-listen], [data-pending]')) && !/Invite agents|What the team pays for|Team settings|Listen|Request to join|Team fee/.test(t))
  ok(`member ${theme}: no other agent's numbers beyond AP`, !/Appointments|Dialer hours|Calls today|Last active|\bsales?\b/i.test(t.replace(/Sales on your team/, '')))
  ok(`member ${theme}: team name + Saint Imperial`, /Saint Imperial/.test(t))
  ok(`member ${theme}: podium`, await has(page, '.t69-podium[data-podium="3"]'))
  const you = await page.locator('[data-testid="t83-you"]').innerText()
  ok(`member ${theme}: own rank "You’re #4 this week"`, /You’re #4 this week/.test(you), you)
  ok(`member ${theme}: you highlighted on the board`, await has(page, '.t69-rest li.is-you[data-rank="4"]'))
  ok(`member ${theme}: team wins feed (8, carrier + product + AP)`, (await page.locator('[data-win]').count()) === 8 && /Mutual of Omaha · Term life/.test(t))
  ok(`member ${theme}: roster with Team Leader tag and on-a-call dots`, (await page.locator('.t83-people li').count()) === 8 && /Team Leader/.test(t) && (await page.locator('.t83-dot').count()) === 2)
  ok(`member ${theme}: no sideways scroll`, (await sideways(page)) <= 0)
  ok(`member ${theme}: no page errors`, errors.length === 0, errors.join(' | '))
  await shot(page, `member-house-desktop-${theme}`, true)
  if (theme === 'light') {
    await page.getByRole('tab', { name: 'Today' }).click().catch(() => page.getByText('Today', { exact: true }).first().click())
    await page.waitForTimeout(300)
    const y2 = await page.locator('[data-testid="t83-you"]').innerText()
    ok('member: Today filter moves the rank line', /today/.test(y2), y2)
  }
  await page.close()
}

// ── 3. Agency member ─────────────────────────────────────────────────────────────────────────────────────────────────
{
  const { page, errors } = await open('/template/team?teammember=agency')
  const t = await text(page)
  ok('agency member: Rivera Agency, Owner tag, members view', /Rivera Agency/.test(t) && /Owner/.test(t) && await has(page, '[data-team-view="member"]'))
  ok('agency member: no Invite or billing', !/Invite agents|What the team pays for|Team fee/.test(t))
  ok('agency member: no page errors', errors.length === 0, errors.join(' | '))
  await shot(page, 'member-agency-desktop-light')
  await page.close()
}

// ── 4. Solo agent: no Team tab ───────────────────────────────────────────────────────────────────────────────────────
{
  const { page } = await open('/template/?agency=none')
  ok('solo: no Team tab', !(await navOrder(page)).includes('team'), (await navOrder(page)).join(','))
  await page.close()
  const m = await open('/template/more?agency=none', ...PHONE)
  ok('solo phone: no Team row in More', !/Leaderboard, team wins/.test(await m.page.evaluate(() => document.body.innerText)) && !(await m.page.locator('text=Your agents, live calls').count()))
  await m.page.close()
}

// ── 5. Phone: member (light + dark) and the More row ─────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { page, errors } = await open('/template/team?teammember=house', ...PHONE, theme)
  ok(`phone member ${theme}: members view`, await has(page, '[data-team-view="member"]'))
  ok(`phone member ${theme}: no sideways scroll`, (await sideways(page)) <= 0)
  ok(`phone member ${theme}: no page errors`, errors.length === 0, errors.join(' | '))
  await shot(page, `member-house-phone-${theme}`, true)
  await page.close()
}
{
  const { page } = await open('/template/more?teammember=house', ...PHONE)
  ok('phone member: Team row in More', /Leaderboard, team wins and your rank/.test(await page.evaluate(() => document.body.innerText)))
  await shot(page, 'member-phone-more')
  await page.close()
  const l = await open('/template/more?agency=house', ...PHONE)
  ok('phone leader: Team row keeps its leader line', /Your agents, live calls and leaderboard/.test(await l.page.evaluate(() => document.body.innerText)))
  await l.page.close()
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
const fails = checks.filter(c => !c.pass)
console.log(`\n${checks.length - fails.length}/${checks.length} pass`)
await browser.close()
await server.close()
process.exit(fails.length ? 1 : 0)
