// P1165 — the Team page for Team Leaders, the Dialer's "is listening" line and Messages, on the sample portals.
//   node scripts/p1165-shots.mjs [outDir]   (default qa/p1165). Writes checks.json + PNGs (not viewed by the run).
// ?agency=house = our Team Leader (Saint Imperial), ?agency=none = a regular agent. Nothing real is called.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1165'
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
const shot = (page, name, full = false) => page.screenshot({ path: join(OUT, `${name}.png`), fullPage: full })
const drawerText = page => page.evaluate(() => [...document.querySelectorAll('[role="dialog"]')].map(d => d.innerText).join('\n'))

for (const theme of ['light', 'dark']) {
  const { page, errors } = await open('/template/team?agency=house', 1440, 900, theme)
  if (theme === 'light') {
    const tabs = await navTabs(page)
    const want = ['Overview', 'Leads', 'Clients', 'Team', 'Calendar', 'Activity', 'Billing']
    const seen = tabs.map(t => want.find(w => t.startsWith(w))).filter(Boolean)
    ok('desktop: top nav order Overview · Leads · Clients · Team · Calendar · Activity · Billing', seen.indexOf('Team') === seen.indexOf('Clients') + 1 && seen.indexOf('Calendar') === seen.indexOf('Team') + 1, tabs.join(' · '))
    const tt = await page.evaluate(() => [...document.querySelectorAll('.t65-tabs [role="tab"]')].map(b => b.textContent.trim()))
    ok('desktop: Team page tabs Agents · Leaderboard · What the team pays for', tt.length === 3 && tt[0].startsWith('Agents') && tt[1] === 'Leaderboard' && tt[2] === 'What the team pays for', tt.join(' · '))
    ok('desktop: Agents is the default tab', await page.locator('[data-tab="agents"]').count() === 1 && await page.locator('[data-tab="board"]').count() === 0)
    const heads = await page.evaluate(() => [...document.querySelectorAll('.t65-table thead th')].map(t => t.textContent.trim()))
    ok('desktop: columns name · status · calls today · appts · sales · AP · Dialer hours', heads.join('|') === 'Agent|Status|Calls today|Appointments|Sales|AP|Dialer hours', heads.join('|'))
    const st = await page.evaluate(() => [...document.querySelectorAll('.t65-row')].map(r => r.dataset.status))
    ok('desktop: live statuses shown, on a call first', st[0] === 'call' && st.includes('dialing') && st.includes('available') && st.includes('offline'), st.join(','))
    ok('desktop: no join requests on the Team Leader side', await page.getByText(/Join requests|asked to join|Applied on the Saint Imperial page/).count() === 0)
    ok('desktop: no Team calling section on the page', await page.getByRole('heading', { name: 'Team calling' }).count() === 0)
    ok('desktop: Invite agents button top right', await page.evaluate(() => { const b = document.querySelector('[data-invite-open]'); const r = b?.getBoundingClientRect(); return !!r && r.right > innerWidth * 0.7 && r.top < 260 }))
    ok('desktop: no sideways scroll', await sideways(page) <= 0)
    await shot(page, 'team-agents-1440-light')

    // Ana is on a call: her drawer shows the call and Listen.
    await page.locator('.t65-row[data-status="call"]').first().click()
    await page.waitForTimeout(700)
    const dt = await drawerText(page)
    ok('drawer: "On a call with Mary · m:ss"', /On a call with Mary · \d+:\d\d/.test(dt), (dt.match(/On a call with[^\n]*/) || [''])[0])
    ok('drawer: Listen button', await page.locator('[data-listen]').count() === 1)
    await shot(page, 'drawer-oncall-1440-light')
    await page.locator('[data-listen]').click()
    await page.waitForTimeout(900)
    ok('listen: Stop listening in the drawer + listening bar', await page.locator('[data-listen-stop]').count() === 1 && await page.locator('.t65-listenbar').count() === 1)
    await shot(page, 'drawer-listening-1440-light')
    await page.locator('[data-listen-stop]').click()
    await page.waitForTimeout(900)
    ok('listen: Stop ends it (Listen back, bar gone)', await page.locator('[data-listen]').count() === 1 && await page.locator('.t65-listenbar').count() === 0)
    await page.keyboard.press('Escape'); await page.waitForTimeout(500)
    if (await page.locator('[data-agent-drawer]').count()) { await page.mouse.click(30, 450); await page.waitForTimeout(500) }

    // Invite drawer: the form + pending invites inside.
    await page.locator('[data-invite-open]').click(); await page.waitForTimeout(700)
    ok('invite: drawer with the form and Pending invites', await page.locator('[data-invite-drawer] .tm-invite').count() === 1 && await page.locator('[data-invite-drawer] [data-pending]').count() === 1)
    await shot(page, 'invite-drawer-1440-light')
    await page.keyboard.press('Escape'); await page.waitForTimeout(500)

    // Team settings (gear): Team calling lives here.
    await page.locator('[data-settings-open]').click(); await page.waitForTimeout(700)
    ok('settings: gear opens Team settings with Team calling', /Team settings[\s\S]*Team calling/.test(await drawerText(page)))
    await shot(page, 'settings-drawer-1440-light')
    await page.keyboard.press('Escape'); await page.waitForTimeout(500)

    await page.locator('.t65-tabs [role="tab"]', { hasText: 'Leaderboard' }).click(); await page.waitForTimeout(600)
    ok('tabs: Leaderboard is its own tab', await page.locator('[data-tab="board"] .t59-rank li').count() > 0 && await page.locator('[data-tab="agents"]').count() === 0)
    await shot(page, 'team-board-1440-light')
    await page.locator('.t65-tabs [role="tab"]', { hasText: 'pays for' }).click(); await page.waitForTimeout(600)
    ok('tabs: What the team pays for', await page.locator('[data-tab="pays"]').count() === 1)
  } else {
    ok('dark: no sideways scroll', await sideways(page) <= 0)
    await shot(page, 'team-agents-1440-dark')
  }
  ok(`${theme}: no page errors`, errors.length === 0, errors.join(' | ').slice(0, 200))
  await page.close()
}

// Old links: ?tab=invite opens the drawer, ?tab=board the tab.
{
  const a = await open('/template/team?agency=house&tab=invite')
  ok('old link ?tab=invite opens the Invite drawer', await a.page.locator('[data-invite-drawer]').count() === 1)
  await a.page.close()
  const b = await open('/template/team?agency=house&tab=board')
  ok('old link ?tab=board opens Leaderboard', await b.page.locator('[data-tab="board"]').count() === 1)
  await b.page.close()
}

// Phone.
{
  const m = await open('/template/more?agency=house', 390, 844)
  ok('phone: Team row in Account', await m.page.getByText('Your agents, live calls and leaderboard').count() > 0)
  await m.page.close()
  const t = await open('/template/team?agency=house', 390, 844)
  ok('phone: tabs + Invite + gear', await t.page.locator('.t65-tabs [role="tab"]').count() === 3 && await t.page.locator('[data-invite-open]').count() === 1 && await t.page.locator('[data-settings-open]').count() === 1)
  ok('phone: agent cards with live status', await t.page.locator('.t59-card [data-live]').count() > 3)
  ok('phone: no sideways scroll', await sideways(t.page) <= 0)
  ok('phone: no join requests', await t.page.getByText(/Join requests|asked to join/).count() === 0)
  await shot(t.page, 'team-phone-390', true)
  await t.page.locator('.t59-card').first().click(); await t.page.waitForTimeout(700)
  ok('phone: first card (on a call) opens the drawer with Listen', await t.page.locator('[data-listen]').count() === 1)
  await shot(t.page, 'drawer-phone-390')
  ok('phone: no page errors', t.errors.length === 0, t.errors.join(' | ').slice(0, 200))
  await t.page.close()
}

// A regular agent: no Team tab.
{
  const n = await open('/template/?agency=none')
  ok('regular agent: no Team tab', !(await navTabs(n.page)).some(t => t.startsWith('Team')))
  await n.page.close()
}

// Dialer: the agent sees "Nate is listening" while on a call (sample: ?listen=1).
{
  const d = await open('/template/dialer?listen=1', 1440, 900)
  const start = d.page.getByRole('button', { name: /Start dialing/ })
  if (await start.count()) await start.first().click()
  let talk = false
  for (let i = 0; i < 30 && !talk; i++) { await d.page.waitForTimeout(500); talk = await d.page.locator('.dl-lead.is-talk').count() > 0 }
  ok('dialer: a sample call connects', talk)
  const txt = talk ? await d.page.locator('[data-testid="dialer-listening"]').innerText().catch(() => '') : ''
  ok('dialer: agent sees "Nate is listening"', txt === 'Nate is listening', txt)
  if (talk) await d.page.locator('.dl-lead').first().screenshot({ path: join(OUT, 'dialer-listening-1440.png') })
  await d.page.close()
}

// Messages: no Kinward number bar.
for (const [w, h, name] of [[1440, 900, 'messages-1440'], [390, 844, 'messages-phone-390']]) {
  const g = await open('/template/messages', w, h)
  ok(`${name}: no "Kinward number"`, await g.page.getByText(/Kinward number/).count() === 0)
  await shot(g.page, name)
  await g.page.close()
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
await browser.close()
await server.close()
const failed = checks.filter(c => !c.pass)
console.log(`\n${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
