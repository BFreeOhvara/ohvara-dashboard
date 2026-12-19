// P1210 — Team page: WhatsApp team roster (Agents tab) + Recruiting tab (sample portals).
// node scripts/p1210-shots.mjs [outDir] (default qa/p1210).
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1210'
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
const pick = async (page, label, option) => {
  await page.getByRole('button', { name: label }).first().click()
  await page.getByRole('option', { name: option, exact: true }).first().click()
  await page.waitForTimeout(600)
}
const tabBtn = (page, name) => page.locator('.t65-tabs [role="tab"]').filter({ hasText: name })

for (const [theme, w, h, tag] of [['light', 1440, 900, 'desktop-light'], ['dark', 1440, 900, 'desktop-dark'], ['light', 390, 844, 'phone-light'], ['light', 360, 780, 'phone360']]) {
  // ── Agents tab: WhatsApp team ──
  const { page, errors } = await open('/template/team?agency=house', w, h, theme)
  const rows = await page.locator('.t1210-wa [data-sender]').count()
  ok(`${tag}: WhatsApp team lists every number (6, incl. one with no deals)`, rows === 6, `${rows}`)
  ok(`${tag}: "2 still need a name" with both`, /2 still need a name:[\s\S]*Isa 🔥[\s\S]*Mike/.test(await page.locator('.t1210-missing').innerText()))
  ok(`${tag}: missing ones first`, (await page.locator('.t1210-wa [data-sender]').first().getAttribute('data-named')) === '0')
  ok(`${tag}: numbers masked`, !/555\d{4}|\(512\)/.test(await page.locator('.t1210-wa').innerText()))
  ok(`${tag}: linked person shows On Ohvara`, /Ben Carter[\s\S]*On Ohvara/.test(await page.locator('.t1210-wa').innerText()))
  ok(`${tag}: same-name agent → Link to Marcus`, await page.getByRole('button', { name: /Link to Marcus/ }).count() === 1)
  ok(`${tag}: AP in mono`, await page.evaluate(() => /mono/i.test(getComputedStyle(document.querySelector('.t1210-wa .tp-money')).fontFamily)))
  ok(`${tag}: Recruiting tab with badge 2`, /Recruiting\s*2/.test(await tabBtn(page, 'Recruiting').innerText()))
  ok(`${tag}: agents no sideways scroll`, (await sideways(page)) <= 0, `${await sideways(page)}`)
  await page.screenshot({ path: join(OUT, `agents-${tag}.png`), fullPage: true })
  if (tag === 'desktop-light') {
    await page.locator('.t1210-wa [data-sender]').filter({ hasText: 'Mike' }).getByRole('button', { name: 'Add name' }).click()
    await page.locator('.t1210-wa .t88-name-in').fill('Michael Robinson')
    await page.locator('.t1210-wa').getByRole('button', { name: 'Save' }).click()
    await page.waitForTimeout(900)
    ok('add name: Mike → Michael Robinson, 1 left to name', /1 still needs a name:/.test(await page.locator('.t1210-missing').innerText()) && /Michael Robinson/.test(await page.locator('.t1210-wa').innerText()))
    await page.getByRole('button', { name: /Link to Marcus/ }).click()
    await page.waitForTimeout(900)
    ok('link: Marcus row now On Ohvara, no Link button', await page.getByRole('button', { name: /Link to Marcus/ }).count() === 0 && /Marcus Taylor[\s\S]*On Ohvara/.test(await page.locator('.t1210-wa').innerText()))
  }

  // ── Recruiting tab ──
  await tabBtn(page, 'Recruiting').click()
  await page.waitForTimeout(700)
  const cards = await page.locator('.t1210-card').count()
  ok(`${tag}: Recruiting open list = 5 (New ×2, Contacted, Interview, Contracting)`, cards === 5, `${cards}`)
  const first = await page.locator('.t1210-card').first().innerText()
  ok(`${tag}: card has name, phone, email, state, path, source`, /Maria Lopez/.test(first) && /\(512\) 555-/.test(first) && /maria\.lopez@example\.com/.test(first) && /TX/.test(first) && /Getting licensed/.test(first) && /fb · dec-recruit/.test(first))
  ok(`${tag}: tap to call / text`, (await page.locator('.t1210-card').first().locator('a[href^="tel:+1512555"]').count()) === 1 && (await page.locator('.t1210-card').first().locator('a[href^="sms:"]').count()) === 1)
  ok(`${tag}: recruiting no sideways scroll`, (await sideways(page)) <= 0, `${await sideways(page)}`)
  ok(`${tag}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.screenshot({ path: join(OUT, `recruiting-${tag}.png`), fullPage: true })
  if (tag === 'desktop-light' || tag === 'phone-light') {
    await pick(page, 'Stage for Maria Lopez', 'Contacted')
    ok(`${tag}: stage change → badge 1`, /Recruiting\s*1/.test(await tabBtn(page, 'Recruiting').innerText()))
    await pick(page, 'Who\'s handling Maria Lopez', 'Marcus Taylor')
    const maria = page.locator('.t1210-card').filter({ hasText: 'Maria Lopez' })
    await maria.locator('.t1210-addnote input').fill('Left a voicemail, calling back 6 PM')
    await maria.getByRole('button', { name: 'Save' }).click()
    await page.waitForTimeout(700)
    await maria.locator('.t1210-log summary').click()
    const log = await maria.locator('.t1210-log').innerText()
    ok(`${tag}: history logs stage, handler, note`, /New → Contacted/.test(log) && /Marcus Taylor is handling it/.test(log) && /Left a voicemail/.test(log), log.replace(/\s+/g, ' ').slice(0, 160))
    await page.locator('.t1210-stages [role="tab"]').filter({ hasText: 'Joined' }).click()
    await page.waitForTimeout(500)
    ok(`${tag}: Joined → Invite to the team`, await page.getByRole('button', { name: 'Invite to the team' }).count() === 1)
    await page.getByRole('button', { name: 'Invite to the team' }).click()
    await page.waitForTimeout(800)
    ok(`${tag}: invite sent chip`, /Invite sent/.test(await page.locator('.t1210-card').first().innerText()))
    if (tag === 'desktop-light') await page.screenshot({ path: join(OUT, 'recruiting-after-actions.png'), fullPage: true })
    await pick(page, 'Path', 'Leads a team')
    await page.locator('.t1210-stages [role="tab"]').filter({ hasText: 'All' }).last().click()
    await page.waitForTimeout(400)
    ok(`${tag}: filter by path (Leads a team = 1)`, await page.locator('.t1210-card').count() === 1)
  }
  await page.close()
}

// Co-leader (not the owner) gets Recruiting + WhatsApp team too.
{
  const { page, errors } = await open('/template/team?agency=house&teamrole=leader')
  ok('co-leader: Recruiting tab', await tabBtn(page, 'Recruiting').count() === 1)
  ok('co-leader: WhatsApp team', await page.locator('.t1210-wa').count() === 1)
  ok('co-leader: no errors', errors.length === 0, errors.join(' | '))
  await page.close()
}
// An agency (not our house team): no Recruiting, no WhatsApp team.
{
  const { page } = await open('/template/team?agency=active')
  ok('agency owner: no Recruiting tab', await tabBtn(page, 'Recruiting').count() === 0)
  ok('agency owner: no WhatsApp team', await page.locator('.t1210-wa').count() === 0)
  await page.close()
}
// A member of our team: members' view, no Recruiting.
{
  const { page } = await open('/template/team?teammember=house')
  ok('member: no Recruiting', await page.getByText('Recruiting').count() === 0)
  ok('member: no WhatsApp roster', await page.locator('.t1210-wa').count() === 0)
  await page.close()
}
// ?tab=recruiting (the bell's link) opens the tab.
{
  const { page } = await open('/template/team?agency=house&tab=recruiting')
  ok('bell link ?tab=recruiting opens Recruiting', await page.locator('.t1210').count() === 1)
  await page.close()
}

// Admin (Brayden): Agents › Our team shows the WhatsApp team and Recruiting too.
{
  const { page, errors } = await open('/preview/admin/agents')
  ok('admin: WhatsApp team on Our team', await page.locator('.t1210-wa').count() === 1)
  await page.locator('[data-admin-recruiting] > summary').click()
  await page.waitForTimeout(500)
  ok('admin: Recruiting with the applicants', await page.locator('[data-admin-recruiting] .t1210-card').count() === 5)
  ok('admin: no sideways scroll', (await sideways(page)) <= 0)
  ok('admin: no page errors', errors.length === 0, errors.join(' | '))
  await page.screenshot({ path: join(OUT, 'admin-our-team.png'), fullPage: true })
  await page.close()
}

await browser.close()
await server.close()
const failed = checks.filter(c => !c.pass)
writeFileSync(join(OUT, 'results.json'), JSON.stringify({ at: new Date().toISOString(), passed: checks.length - failed.length, total: checks.length, checks }, null, 2))
console.log(`\n${checks.length - failed.length}/${checks.length} passed`)
process.exit(failed.length ? 1 : 0)
