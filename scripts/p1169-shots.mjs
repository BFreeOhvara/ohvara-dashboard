// P1169 — AP on a sale, the Team podium + period filter, one avatar color per person, Get started, the Import + icon,
// portal dropdowns, Add servicing price per tier, the Agency fee wording and the Settings profile card, on the sample
// portals. node scripts/p1169-shots.mjs [outDir] (default qa/p1169). Writes checks.json + PNGs. Nothing real is called.
// ?agency=house = our Team Leader (like Nate), ?agency=active = an agency owner, ?agency=none = a regular agent.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1169'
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
const nativeSelects = page => page.evaluate(() => [...document.querySelectorAll('select')].filter(s => s.offsetParent !== null).length)
const kpis = page => page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-kpi]')].map(k => [k.dataset.kpi, k.textContent.trim()])))

// ── 1. Mark a lead sold: AP is asked for in the same step, required; the lead then shows it ──────────────────────────
{
  const { page, errors } = await open('/template/leads/sample-lead-7?agency=house&products=leads')
  await page.locator('[data-result="sold"]').first().click()
  await page.waitForTimeout(600)
  ok('Sold asks for AP in the same step', await page.locator('[data-sold-sale] [data-ap-input]').count() === 1)
  const save = page.locator('.tp-primary', { hasText: 'Mark sold' }).last()
  await save.click(); await page.waitForTimeout(400)
  ok('Mark sold without AP is blocked', await page.locator('[data-sold-sale]').count() === 1 && await page.locator('.sl-err, [role="alert"]').count() > 0)
  await page.locator('[data-ap-input]').fill('$1,450')
  const dd = page.locator('[data-sold-sale] .fx-sel').last()
  await dd.click().catch(() => {}); await page.waitForTimeout(300)
  await page.getByRole('option', { name: 'Term life' }).first().click().catch(() => {})
  await shot(page, 'sold-ap-step')
  await save.click(); await page.waitForTimeout(900)
  ok('the Marked sold sheet repeats the AP', /\$1,450/.test(await page.locator('[data-sheet="result"]').innerText().catch(() => '')))
  await page.locator('.tp-primary', { hasText: 'Done' }).last().click().catch(() => {}); await page.waitForTimeout(600)
  const line = await page.locator('.sl-line').first().innerText().catch(() => '')
  ok('the sold lead shows its AP ($1,450)', /\$1,450/.test(line), line.replace(/\s+/g, ' '))
  await shot(page, 'sold-lead-ap')
  ok('no page errors (mark sold)', errors.length === 0, errors.join(' | '))
  await page.close()
}
{ // an older sale with no AP shows the nudge, and AP can be added later
  const { page } = await open('/template/leads/sample-lead-5?agency=house&products=leads')
  ok('a sale without AP shows "Add AP"', await page.locator('[data-ap-nudge]').count() === 1)
  await page.locator('[data-ap-nudge] button').first().click().catch(() => {}); await page.waitForTimeout(500)
  await page.locator('[data-ap-input]').last().fill('2400')
  await page.locator('.tp-primary', { hasText: /Save/ }).last().click().catch(() => {}); await page.waitForTimeout(800)
  ok('AP added later shows on the lead', /\$2,400/.test(await page.locator('.sl-line').first().innerText().catch(() => '')))
  await page.close()
}
{ // phone: Mark sold sheet has the AP step
  const { page, errors } = await open('/template/?agency=house&products=leads', ...PHONE)
  await page.locator('button.ma-nb', { hasText: /^Sold$/ }).first().evaluate(b => b.click()); await page.waitForTimeout(700)
  ok('phone: Sold asks for AP', await page.locator('[data-ap-input]').count() === 1)
  await page.locator('[data-ap-input]').fill('1800')
  await shot(page, 'phone-sold-ap')
  await page.locator('[data-sold-save]').evaluate(b => b.click()); await page.waitForTimeout(700)
  ok('phone: saved with AP, then "Nice work"', /Nice work/.test(await page.locator('body').innerText()))
  ok('no page errors (phone sold)', errors.length === 0, errors.join(' | '))
  await page.close()
}

// ── 2-4. Team page: header stats, filter, podium, agents table ───────────────────────────────────────────────────────
for (const n of [1, 2, 3, 5]) {
  const { page, errors } = await open(`/template/team?agency=house&team=${n}&tab=board`)
  const steps = await page.evaluate(() => [...document.querySelectorAll('[data-podium] [data-rank]')].map(s => s.dataset.rank))
  const rest = await page.locator('[data-podium] ol li, .t69-rest li').count()
  const want = n >= 3 ? ['2', '1', '3'] : n === 2 ? ['2', '1'] : ['1']
  ok(`podium with ${n} agent(s): order ${want.join(',')}, ${Math.max(0, n - 3)} in the list`, steps.join(',') === want.join(',') && rest === Math.max(0, n - 3), `${steps.join(',')} + ${rest}`)
  if (n === 5) {
    const h = await page.evaluate(() => Object.fromEntries([...document.querySelectorAll('[data-podium] [data-rank]')].map(s => [s.dataset.rank, Math.round(s.querySelector('.t69-block')?.getBoundingClientRect().height || 0)])))
    ok('1st is tallest, then 2nd, then 3rd', h['1'] > h['2'] && h['2'] > h['3'], JSON.stringify(h))
    await shot(page, 'team-podium-5', true)
    const per = {}
    for (const key of ['today', 'week', 'month', 'all']) {
      await page.locator('.t69-when button').filter({ hasText: { today: 'Today', week: 'This week', month: 'This month', all: 'All time' }[key] }).first().click()
      await page.waitForTimeout(350)
      per[key] = { ...(await kpis(page)), table: await page.evaluate(() => document.querySelector('[data-agents], table')?.innerText.slice(0, 200) || ''), board: await page.evaluate(() => document.querySelector('[data-podium]')?.innerText.slice(0, 160) || '') }
    }
    const apSet = new Set(Object.values(per).map(p => p.ap))
    ok('filter changes the header AP', apSet.size >= 3, Object.entries(per).map(([k, v]) => `${k} ${v.ap}`).join(' · '))
    await page.getByRole('tab', { name: 'Agents' }).or(page.locator('button', { hasText: /^Agents$/ })).first().click(); await page.waitForTimeout(500)
    const tables = []
    for (const label of ['Today', 'This week', 'This month', 'All time']) {
      await page.locator('.t69-when button').filter({ hasText: label }).first().click(); await page.waitForTimeout(350)
      tables.push(await page.evaluate(() => (document.querySelector('[data-tab="agents"]') || document.querySelector('main')).innerText.replace(/\s+/g, ' ').slice(-900)))
    }
    ok('filter changes the agents table', new Set(tables).size >= 3)
    await shot(page, 'team-agents-all-time')
    ok('filter changes the leaderboard', new Set(Object.values(per).map(p => p.board)).size >= 2)
    ok('header shows AP, sales, appointments, active now, top agent, sparkline',
      ['ap', 'sales', 'appointments', 'active'].every(k => per.all[k] != null) && await page.locator('[data-top-agent]').count() === 1 && await page.locator('[data-spark] polyline, [data-spark] path').count() > 0)
    ok('Invite agents + gear still in the header', await page.locator('[data-invite-open]').count() > 0)
    ok('Team Leader tag in the header', /Team Leader/.test(await page.locator('.t69-head').innerText()))
    await shot(page, 'team-all-time')
    ok('no sideways scroll (team desktop)', await sideways(page) <= 0)
  }
  ok(`no page errors (team ${n})`, errors.length === 0, errors.join(' | '))
  await page.close()
}
{
  const { page } = await open('/template/team?agency=house&team=5', ...PHONE)
  ok('phone team: no sideways scroll', await sideways(page) <= 0, String(await sideways(page)))
  await shot(page, 'phone-team', true)
  await page.close()
}

// ── 5. One avatar color per person in every place ────────────────────────────────────────────────────────────────────
{
  const { page } = await open('/template/team?agency=house&team=5&tab=board')
  const hues = await page.evaluate(() => {
    const out = {}
    for (const a of document.querySelectorAll('[class*="av-"]')) {
      const name = a.textContent.trim()
      const hue = [...a.classList].find(c => /^av-/.test(c))
      if (!name || !hue) continue
      ;(out[name] ||= new Set()).add(hue)
    }
    return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, [...v]]))
  })
  const multi = Object.entries(hues).filter(([, v]) => v.length > 1)
  const people = Object.keys(hues).length
  ok('Team page: each person keeps one avatar color across header, podium and table', multi.length === 0 && people >= 3, `${people} people; ${multi.map(([k, v]) => `${k}: ${v}`).join('; ')}`)
  await page.close()
}

// ── 6. Overview Get started ──────────────────────────────────────────────────────────────────────────────────────────
for (const [tier, q] of [['house', 'agency=house'], ['agency', 'agency=active'], ['public', 'agency=none']]) {
  const { page, errors } = await open(`/template/?${q}&products=none&dialer=none`)
  const card = page.locator('[data-start-card]').first()
  const steps = await card.locator('[data-step]').count()
  const price = await card.locator('[data-dialer-price]').getAttribute('data-dialer-price').catch(() => null)
  ok(`Get started (${tier}): welcome, 3 steps, price $${price}/week, two buttons`, steps === 3 && price && await card.locator('[data-start]').count() === 2 && /Welcome/.test(await card.innerText()))
  if (tier === 'house') await shot(page, 'overview-get-started')
  ok(`no page errors (overview ${tier})`, errors.length === 0, errors.join(' | '))
  await page.close()
}
{
  const { page } = await open('/template/?agency=house&products=none&dialer=none', ...PHONE)
  ok('phone: Get started card, 3 steps', await page.locator('[data-start-card] [data-step]').count() === 3)
  ok('phone overview: no sideways scroll', await sideways(page) <= 0)
  await shot(page, 'phone-get-started', true)
  await page.close()
}

// ── 7-8. Import + icon and portal dropdowns ─────────────────────────────────────────────────────────────────────────
{
  const { page, errors } = await open('/template/leads?agency=house')
  const icon = await page.locator('[data-import-btn] svg').getAttribute('class').catch(() => '')
  ok('Import leads uses the + icon', /lucide-plus/.test(icon || ''), icon)
  await page.locator('[data-import-btn]').click(); await page.waitForTimeout(800)
  ok('Import leads: no native <select>', await nativeSelects(page) === 0)
  await page.locator('.rx-type-pick, .fx-sel').first().click().catch(() => {}); await page.waitForTimeout(400)
  ok('Import leads: portal dropdown opens a list', await page.locator('[role="listbox"]').count() > 0)
  await shot(page, 'import-dropdown')
  ok('no page errors (import)', errors.length === 0, errors.join(' | '))
  await page.close()
}
for (const url of ['/template/settings?agency=house', '/template/calendar?agency=house', '/template/billing?agency=active']) {
  const { page } = await open(url)
  ok(`no native <select> on ${url.split('?')[0]}`, await nativeSelects(page) === 0)
  await page.close()
}

// ── 9. Add servicing price: the Clients card only shows to real accounts without Servicing (portalAccess gateView),
// so the price per tier is checked in src/p1169.test.js (servicingPrice, tierOf).

// ── 10. Billing team fee wording ────────────────────────────────────────────────────────────────────────────────────
{
  const { page } = await open('/template/billing?agency=active')
  const t = await page.locator('main').innerText()
  ok('agency owner: "Agency fee" + "gives everyone on your team agency prices", no "Team fee"', /Agency fee/.test(t) && /gives everyone on your team agency prices/i.test(t) && !/Team fee/.test(t))
  await shot(page, 'billing-agency-owner', true)
  await page.close()
}
{
  const { page } = await open('/template/billing?agency=house')
  const t = await page.locator('main').innerText()
  ok('our team (Nate): "No team fee", no fee charged', /No team fee/.test(t) && !/Agency fee/.test(t) && !/Team fee ·/.test(t))
  await shot(page, 'billing-house', true)
  await page.close()
}
{
  const { page } = await open('/template/billing?agency=none')
  const t = await page.evaluate(() => { const m = document.querySelector('main').cloneNode(true); m.querySelectorAll('table').forEach(x => x.remove()); return m.innerText })
  ok('regular agent: no team / agency fee line (the Start an agency price table aside)', !/Agency fee|Team fee|No team fee/.test(t))
  await page.close()
}

// ── 11. Settings profile card ───────────────────────────────────────────────────────────────────────────────────────
{
  const { page } = await open('/template/settings?agency=house&products=reactivation')
  const t = await page.locator('main').innerText()
  ok('Settings (Nate): role "Team Leader"', /Team Leader/.test(t))
  ok('Settings without Fresh leads: no "Lead spend", shows Dialer + Text week', !/Lead spend/.test(t) && /Dialer \+ Text this week/.test(t))
  await shot(page, 'settings-profile')
  await page.close()
}
{
  const { page } = await open('/template/settings?agency=active')
  ok('Settings (agency owner): role "Agency owner"', /Agency owner/.test(await page.locator('main').innerText()))
  await page.close()
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
const fails = checks.filter(c => !c.pass)
console.log(`\n${checks.length - fails.length}/${checks.length} pass`)
await browser.close()
await server.close()
process.exit(fails.length ? 1 : 0)
