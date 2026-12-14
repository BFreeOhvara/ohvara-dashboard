// P1166 — Leads tabs, Overview by product, the account menu order in every role and Invite an agent, on the sample
// portals. node scripts/p1166-shots.mjs [outDir] (default qa/p1166). Writes checks.json + PNGs. Nothing real is called.
// ?agency=house = our Team Leader (like Nate), ?agency=active = an agency owner, ?agency=none = a regular agent.
// ?products=… and ?dialer=none pick what the sample agent pays for.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1166'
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
const menuRows = page => page.evaluate(() => {
  const m = document.querySelector('section.fx-menu[aria-label="Your account"]')
  if (!m) return null
  const role = m.querySelector('.fx-menu-h small')?.textContent.trim()
  const rows = [...m.querySelectorAll('.fx-mrow')].filter(r => r.offsetParent !== null).map(r => r.querySelector('b')?.textContent.trim())
  return { role, rows, plan: !!m.querySelector('.fx-mplan'), text: m.innerText }
})
const SPEC = ['Dark mode', 'Billing', 'Activity', 'Get the phone app', 'Help', 'Settings', 'Sign out']
// Spec items keep their relative order; Help (when there), Settings, Sign out are the last three / last two.
const ordered = rows => {
  const r = rows.map(x => (x === 'Light mode' ? 'Dark mode' : x))
  const seen = r.filter(x => SPEC.includes(x))
  const rel = seen.every((x, i) => i === 0 || SPEC.indexOf(seen[i - 1]) < SPEC.indexOf(x))
  const tail = r.slice(-2).join('|') === 'Settings|Sign out'
  const help = !r.includes('Help') || r[r.length - 3] === 'Help'
  return rel && tail && help && r[0] === 'Dark mode'
}

// ── + menu: Invite an agent (Team Leader yes, agent no), and an invite sent from it ──────────────────────────────────
{
  const { page, errors } = await open('/template/?agency=house')
  await page.getByRole('button', { name: /^(Add|Create|New)/ }).first().click().catch(() => {})
  await page.waitForTimeout(500)
  const items = await page.evaluate(() => [...document.querySelectorAll('section[aria-label="Add"] .fx-mrow b')].map(b => b.textContent.trim()))
  ok('+ menu (Team Leader): Add a lead · Import leads · Invite an agent', items[0] === 'Add a lead' && items[1] === 'Import leads' && items[2] === 'Invite an agent', items.join(' · '))
  ok('+ menu: Invite subline', await page.getByText('Email or text an invite to join your team').count() > 0)
  await shot(page, 'plus-menu-leader')
  await page.locator('[data-row="invite"]').click()
  await page.waitForTimeout(700)
  ok('Invite drawer opens with the Team page form (email / text, no copy link)', await page.locator('[data-invite-drawer="plus"]').count() === 1 && !/copy/i.test(await page.locator('[data-invite-drawer="plus"]').innerText()))
  await page.locator('[data-invite-drawer="plus"] input[type="email"]').fill('new.agent@example.com')
  await shot(page, 'invite-drawer')
  await page.locator('[data-invite-drawer="plus"] button', { hasText: 'Send invite' }).click()
  await page.waitForTimeout(1200)
  ok('Invite sent from the + menu (sample: "Invite emailed", drawer closes)', await page.getByText('Invite emailed').count() > 0 && await page.locator('[data-invite-drawer="plus"]').count() === 0)
  await page.locator('nav a', { hasText: 'Team' }).first().click(); await page.waitForTimeout(1400) // in-app (the sample keeps the invite until a reload)
  await page.locator('[data-invite-open]').click().catch(() => {}); await page.waitForTimeout(700)
  ok('the invite shows as pending on the Team page', /new\.agent@example\.com/.test(await page.locator('[data-invite-drawer]').innerText().catch(() => '')))
  ok('no page errors (Team Leader)', errors.length === 0, errors.join(' | '))
  await page.close()
}
{
  const { page } = await open('/template/?agency=none')
  await page.getByRole('button', { name: /^(Add|Create|New)/ }).first().click().catch(() => {})
  await page.waitForTimeout(500)
  const items = await page.evaluate(() => [...document.querySelectorAll('section[aria-label="Add"] .fx-mrow b')].map(b => b.textContent.trim()))
  ok('+ menu (regular agent): no Invite an agent', items.length > 0 && !items.includes('Invite an agent'), items.join(' · '))
  await shot(page, 'plus-menu-agent')
  await page.close()
}

// ── Leads: tabs, no chip row, always opens on All leads ────────────────────────────────────────────────────────────
{
  const { page, errors } = await open('/template/leads')
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.lc-tabs [role="tab"], .lc-tabs button')].map(b => b.textContent.replace(/\d+$/, '').trim()))
  ok('Leads tabs: All leads · Dialer · Message campaigns · Hot leads & live transfers', tabs.join('|') === 'All leads|Dialer|Message campaigns|Hot leads & live transfers', tabs.join('|'))
  ok('Hot leads tab keeps its count badge', await page.evaluate(() => !![...document.querySelectorAll('.lc-tabs button')].at(-1)?.querySelector('.fx-pt-n')))
  ok('no status chip row (All statuses · Booked · …)', await page.getByText('All statuses').count() === 0 && await page.locator('.lc-stages').count() === 0)
  ok('search and Import leads stay on All leads', await page.getByLabel('Find a lead').count() === 1 && await page.getByRole('button', { name: 'Import leads' }).count() === 1)
  ok('every status column shows', await page.locator('.lc-board .fx-lane').count() === 5)
  ok('no sideways scroll', await sideways(page) <= 0)
  await shot(page, 'leads-all')
  await page.locator('.lc-tabs button', { hasText: 'Dialer' }).click(); await page.waitForTimeout(600)
  ok('inside Leads: Dialer tab opens', await page.locator('.fx-leads[data-tab="dialer"]').count() === 1)
  await page.locator('nav a', { hasText: 'Clients' }).first().click(); await page.waitForTimeout(900)
  await page.locator('nav a', { hasText: 'Leads' }).first().click(); await page.waitForTimeout(1200)
  ok('Dialer → Clients → Leads lands on All leads', await page.locator('.fx-leads[data-tab="all"]').count() === 1, await page.evaluate(() => document.querySelector('.fx-leads')?.dataset.tab))
  await page.locator('.lc-tabs button', { hasText: 'Hot leads' }).click(); await page.waitForTimeout(600)
  await page.locator('nav a', { hasText: 'Overview' }).first().click(); await page.waitForTimeout(900)
  await page.locator('nav a', { hasText: 'Leads' }).first().click(); await page.waitForTimeout(1200)
  ok('Hot leads → Overview → Leads lands on All leads', await page.locator('.fx-leads[data-tab="all"]').count() === 1)
  ok('no page errors (Leads)', errors.length === 0, errors.join(' | '))
  await page.close()
}
{
  const { page } = await open('/template/leads', ...PHONE)
  const tabs = await page.evaluate(() => [...document.querySelectorAll('.ma-ltabs [role="tab"]')].map(b => b.textContent.replace(/\d+$/, '').trim()))
  ok('phone Leads tabs end with Hot leads & live transfers', tabs.at(-1) === 'Hot leads & live transfers', tabs.join('|'))
  await shot(page, 'leads-phone')
  await page.close()
}

// ── Overview by product ────────────────────────────────────────────────────────────────────────────────────────────
const CASES = [
  ['fresh', '/template/?products=leads&dialer=none', 'Delivered this week', ['clients in your book', 'booked this week', 'lead spend a day']],
  ['dialer', '/template/?products=reactivation', 'This week', ['hot lead', 'booked this week', 'Dialer hours left']],
  ['both', '/template/?agency=house', 'This week', ['hot lead', 'booked this week', 'Dialer hours left']],
  ['none', '/template/?products=none&dialer=none', 'Get started', []],
]
for (const [mode, url, title, chips] of CASES) {
  const { page, errors } = await open(url)
  const hero = await page.evaluate(() => { const h = document.querySelector('.fx-ovl-hero'); return { title: h?.querySelector('h2')?.textContent.trim(), mode: h?.dataset.mode || (h?.dataset.startCard != null ? 'none' : null), text: h?.innerText || '' } })
  const head = ''
  const stats = await page.evaluate(() => [...document.querySelectorAll('.fx-kpis li')].map(s => s.innerText.replace(/\s+/g, ' ').trim()))
  ok(`Overview ${mode}: hero "${title}"`, hero.title === title, `${hero.title} / ${hero.mode}`)
  if (mode === 'both') {
    ok('Overview both: Fresh leads · Dialer + Text switch, Fresh leads first', await page.locator('.cw-switch button').count() === 2 && /Delivered/.test(hero.text))
    await shot(page, 'overview-both-fresh')
    await page.locator('.cw-switch button', { hasText: 'Dialer + Text' }).click(); await page.waitForTimeout(900)
    hero.text = await page.locator('.fx-ovl-hero').innerText()
    await shot(page, 'overview-both-dialer')
  }
  if (mode === 'dialer' || mode === 'both') {
    const labels = ['texts sent', 'replies · hot leads', 'calls made', 'connect rate', 'appointments booked', 'Dialer hours used']
    ok(`Overview ${mode}: the six campaign numbers`, labels.every(l => hero.text.includes(l)), labels.filter(l => !hero.text.includes(l)).join(','))
    ok(`Overview ${mode}: chart by week`, await page.locator('.fx-ovl-hero .recharts-surface, .fx-ovl-hero svg').count() > 0)
    ok(`Overview ${mode}: hours "of 25"`, /of 25/.test(hero.text))
  }
  if (mode === 'none') ok('Overview none: Upload your first list + Start the Dialer + Text campaign, no zero chart', /Upload your first list/.test(hero.text) && /Start the Dialer \+ Text campaign/.test(hero.text) && await page.locator('.fx-ovl-hero svg.recharts-surface').count() === 0)
  const all = `${head}\n${stats.join('\n')}`
  ok(`Overview ${mode}: head chips`, chips.every(c => all.includes(c)), stats.join(' | ') || head.slice(0, 160))
  if (mode !== 'fresh') ok(`Overview ${mode}: no lead spend chip`, !/lead spend a day/.test(all))
  ok(`Overview ${mode}: no sideways scroll, no errors`, await sideways(page) <= 0 && errors.length === 0, errors.join(' | '))
  if (mode !== 'both') await shot(page, `overview-${mode}`)
  await page.close()
  // phone Home
  const ph = await open(url, ...PHONE)
  const strip = await ph.page.evaluate(() => document.querySelector('.ma-week')?.innerText.replace(/\s+/g, ' ') || null)
  const start = await ph.page.locator('[data-start-card]').count()
  if (mode === 'none') ok('phone Home none: Get started card, no week strip', start === 1 && strip === null)
  else if (mode === 'fresh') ok('phone Home fresh: delivered + a day on leads', /delivered/.test(strip) && /a day on leads/.test(strip), strip)
  else ok(`phone Home ${mode}: hot leads + Dialer hours left, no lead spend`, /hot leads/.test(strip) && /Dialer hours left/.test(strip) && !/a day on leads/.test(strip), strip)
  await shot(ph.page, `home-phone-${mode}`)
  await ph.page.close()
}

// ── Account menu: agent, Team Leader, agency owner (desktop + phone), VA, admin ────────────────────────────────────
for (const [who, url, role] of [['agent', '/template/?agency=none', 'Agent'], ['leader', '/template/?agency=house', 'Team Leader'], ['owner', '/template/?agency=active', 'Agency owner']]) {
  for (const theme of who === 'leader' ? ['light', 'dark'] : ['light']) {
    const { page } = await open(url, 1440, 900, theme)
    await page.locator('button[aria-label^="Your account"]').first().click(); await page.waitForTimeout(600)
    const m = await menuRows(page)
    if (theme === 'light') {
      ok(`menu ${who}: role "${role}"`, m?.role === role, m?.role)
      ok(`menu ${who}: order`, m && ordered(m.rows), m?.rows.join(' · '))
      ok(`menu ${who}: no "Nothing yet ›" / plan row`, m && !m.plan && !/Nothing yet/.test(m.text))
    }
    await shot(page, `menu-${who}-${theme}`)
    await page.close()
  }
  const { page } = await open(url, ...PHONE)
  await page.locator('button.ma-tab[aria-label="Account"]').click().catch(() => {}); await page.waitForTimeout(900)
  const p = await page.evaluate(() => {
    const sec = document.querySelector('section[data-ma-tab="account"]')
    const list = sec?.querySelector('[data-list="account"]')
    return { role: sec?.querySelector('.ma-plan-me small')?.textContent || '', rows: list ? [...list.querySelectorAll('.ma-row b, .ma-row .ma-grow > b')].map(b => b.textContent.trim()) : [], out: !!sec?.querySelector('.ma-signout') }
  })
  const rows = [...new Set(p.rows)].concat(p.out ? ['Sign out'] : [])
  ok(`phone account ${who}: role "${role}"`, p.role.startsWith(role), p.role)
  ok(`phone account ${who}: order`, ordered(rows), rows.join(' · '))
  await shot(page, `account-phone-${who}`, true)
  await page.close()
}
{
  const { page } = await open('/template/fulfillment')
  await page.locator('button[aria-label^="Your account"]').first().click(); await page.waitForTimeout(600)
  const m = await menuRows(page)
  ok('menu VA: order (Dark mode first; Settings right above Sign out)', m && ordered(m.rows), m?.rows.join(' · '))
  await shot(page, 'menu-va')
  await page.close()
  const ph = await open('/template/fulfillment', ...PHONE)
  await ph.page.locator('button.ma-tab[aria-label="Me"]').click().catch(() => {}); await ph.page.waitForTimeout(900)
  const rows = await ph.page.evaluate(() => { const l = document.querySelector('[data-list="account"]'); return l ? [...l.querySelectorAll('.ma-row b')].map(b => b.textContent.trim()).concat(document.querySelector('.ma-signout') ? ['Sign out'] : []) : [] })
  ok('phone VA Me: order', ordered([...new Set(rows)]), rows.join(' · '))
  await shot(ph.page, 'account-phone-va', true)
  await ph.page.close()
}
{
  const { page } = await open('/preview/admin')
  await page.locator('button[aria-label^="Your account"]').first().click(); await page.waitForTimeout(600)
  const m = await menuRows(page)
  ok('menu admin: order (Dark mode first; Settings right above Sign out)', m && ordered(m.rows), m?.rows.join(' · '))
  await shot(page, 'menu-admin')
  await page.close()
  const ph = await open('/preview/admin', ...PHONE)
  await ph.page.locator('button.ma-tab[aria-label^="You"]').click().catch(() => {}); await ph.page.waitForTimeout(900)
  const rows = await ph.page.evaluate(() => { const l = document.querySelector('[data-list="account"]'); return l ? [...l.querySelectorAll('.ma-row b')].map(b => b.textContent.trim()).concat(document.querySelector('.ma-signout') ? ['Sign out'] : []) : [] })
  ok('phone admin You: order', ordered([...new Set(rows)]), rows.join(' · '))
  await shot(ph.page, 'account-phone-admin', true)
  await ph.page.close()
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
const failed = checks.filter(c => !c.pass)
console.log(`\n${checks.length - failed.length}/${checks.length} passed`)
await browser.close()
await server.close()
process.exit(failed.length ? 1 : 0)
