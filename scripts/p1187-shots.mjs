// P1187 — more than one Team Leader, on the sample Team page. node scripts/p1187-shots.mjs [outDir] (default qa/p1187).
// ?agency=house = the owner (like Nate) · ?agency=house&teamrole=leader = a co-leader (like Roos) · ?agency=active&teamrole=leader
// = a co-leader of an agency · ?teammember=house = a member. Writes checks.json + PNGs. Nothing real is called.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1187'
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

async function open(url, { width = 1440, height = 900, theme = 'light' } = {}) {
  const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1200)
  return { page, errors }
}
const shot = (page, name) => page.screenshot({ path: join(OUT, `${name}.png`) })
const sideways = page => page.evaluate(() => document.scrollingElement.scrollWidth - window.innerWidth)
const has = (page, sel) => page.evaluate(s => !!document.querySelector(s), sel)
const text = (page, sel) => page.evaluate(s => document.querySelector(s)?.innerText || '', sel)
const tabs = page => page.evaluate(() => [...document.querySelectorAll('.t65-tabs [role="tab"], .t65-tabs button')].map(b => b.innerText.trim()))
const rowText = (page, id) => page.evaluate(i => document.querySelector(`[data-agent="${i}"]`)?.innerText || '', id)
async function drawer(page, id) {
  await page.evaluate(i => document.querySelector(`[data-agent="${i}"] .t59-who, button[data-agent="${i}"]`)?.click(), id)
  await page.waitForTimeout(500)
  return {
    make: await has(page, '[data-make-leader]'), unmake: await has(page, '[data-unmake-leader]'), remove: await has(page, '[data-remove]'),
    role: await text(page, '.t87-role'),
  }
}
const close = async page => { await page.keyboard.press('Escape'); await page.waitForTimeout(450) }

// ── 1. Owner (desktop light + dark) ────────────────────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { page, errors } = await open('/template/team?agency=house', { theme })
  ok(`owner ${theme}: three tabs incl. What the team pays for`, (await tabs(page)).some(t => /pays for/.test(t)), (await tabs(page)).join(','))
  ok(`owner ${theme}: Ana tagged Team Leader in the roster`, /Team Leader/.test(await rowText(page, 's-ana')))
  ok(`owner ${theme}: Ben (member) has no tag`, !/Team Leader/.test(await rowText(page, 's-ben')))
  ok(`owner ${theme}: no sideways scroll`, (await sideways(page)) <= 0)
  await shot(page, `owner-agents-${theme}`)
  const me = await drawer(page, 's-own')
  ok(`owner ${theme}: own drawer has no leader / remove buttons`, !me.make && !me.unmake && !me.remove)
  await close(page)
  const ana = await drawer(page, 's-ana')
  ok(`owner ${theme}: co-leader drawer = Remove as leader + Remove from team`, !ana.make && ana.unmake && ana.remove, JSON.stringify(ana))
  if (theme === 'light') await shot(page, 'owner-drawer-coleader-light')
  await close(page)
  const ben = await drawer(page, 's-ben')
  ok(`owner ${theme}: member drawer = Make Team Leader + Remove from team`, ben.make && !ben.unmake && ben.remove, JSON.stringify(ben))
  await shot(page, `owner-drawer-member-${theme}`)
  if (theme === 'light') {
    await page.click('[data-make-leader]'); await page.waitForTimeout(500)
    const t = await page.evaluate(() => document.querySelector('[data-lead-text]')?.closest('[role="dialog"], .tp-sheet')?.innerText || '')
    ok('owner: confirm says what a Team Leader can do', /Make Ben a Team Leader\?/.test(t) && /invite people, make other Team Leaders, see everyone’s stats and remove people/.test(t), t.slice(0, 160))
    await shot(page, 'owner-confirm-make-light')
    await page.click('[data-confirm-lead="on"]'); await page.waitForTimeout(900)
    ok('owner: Ben is tagged Team Leader after confirm', /Team Leader/.test(await rowText(page, 's-ben')))
    const ben2 = await drawer(page, 's-ben')
    ok('owner: Ben now offers Remove as leader', ben2.unmake && !ben2.make)
    await page.click('[data-unmake-leader]'); await page.waitForTimeout(500)
    ok('owner: remove confirm asks', /Remove Ben as a Team Leader\?/.test(await page.evaluate(() => document.body.innerText)))
    await page.click('[data-confirm-lead="off"]'); await page.waitForTimeout(900)
    ok('owner: Ben untagged again', !/Team Leader/.test(await rowText(page, 's-ben')))
  }
  ok(`owner ${theme}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}

// ── 2. Co-leader of our team (desktop light + dark) ──────────────────────────────────────────────────────────────────
for (const theme of ['light', 'dark']) {
  const { page, errors } = await open('/template/team?agency=house&teamrole=leader', { theme })
  const t = await tabs(page)
  ok(`co-leader ${theme}: no What the team pays for tab`, t.length === 2 && !t.some(x => /pays/.test(x)), t.join(','))
  ok(`co-leader ${theme}: header chip Team Leader`, /Team Leader/.test(await text(page, '.t59-id')))
  ok(`co-leader ${theme}: invite + sign-up link + settings (leader tools)`, await has(page, '[data-invite-open]') && await has(page, '[data-join-link]') && await has(page, '[data-settings-open]'))
  ok(`co-leader ${theme}: owner Marcus tagged Team Leader`, /Marcus Taylor[\s\S]*Team Leader/.test(await rowText(page, 's-own')))
  ok(`co-leader ${theme}: no sideways scroll`, (await sideways(page)) <= 0)
  await shot(page, `coleader-agents-${theme}`)
  const own = await drawer(page, 's-own')
  ok(`co-leader ${theme}: owner drawer has no buttons`, !own.make && !own.unmake && !own.remove)
  await close(page)
  const me = await drawer(page, 's-dev')
  ok(`co-leader ${theme}: own drawer has no buttons`, !me.make && !me.unmake && !me.remove)
  await close(page)
  const ben = await drawer(page, 's-ben')
  ok(`co-leader ${theme}: can make a member a Team Leader`, ben.make && ben.remove)
  if (theme === 'light') {
    await page.click('[data-make-leader]'); await page.waitForTimeout(500)
    ok('co-leader: confirm says billing stays with the owner', /stays with the owner/.test(await page.evaluate(() => document.body.innerText)))
    await close(page)
  }
  await page.goto(base + '/template/team?agency=house&teamrole=leader&tab=pays', { waitUntil: 'networkidle' }); await page.waitForTimeout(900)
  ok(`co-leader ${theme}: ?tab=pays lands on Agents`, !(await has(page, '[data-tab="pays"]')) && await has(page, '[data-tab="agents"]'))
  ok(`co-leader ${theme}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}

// ── 3. Co-leader of an agency: the owner is "Owner" ─────────────────────────────────────────────────────────────────
{
  const { page, errors } = await open('/template/team?agency=active&teamrole=leader')
  ok('agency co-leader: owner tagged Owner', /Owner/.test(await rowText(page, 's-own')))
  ok('agency co-leader: header chip Team Leader, no pays tab', /Team Leader/.test(await text(page, '.t59-id')) && !(await tabs(page)).some(x => /pays/.test(x)))
  ok('agency co-leader: no page errors', errors.length === 0, errors.join(' | '))
  await shot(page, 'agency-coleader-light')
  await page.close()
}

// ── 4. Member view unchanged (leader tag only) ──────────────────────────────────────────────────────────────────────
{
  const { page, errors } = await open('/template/team?teammember=house')
  ok('member: members view, no leader tools', await has(page, '[data-team-view="member"]') && !(await has(page, '[data-invite-open]')) && !(await has(page, '[data-make-leader]')))
  ok('member: the leader is tagged Team Leader', /Team Leader/.test(await page.evaluate(() => document.body.innerText)))
  ok('member: no page errors', errors.length === 0, errors.join(' | '))
  await shot(page, 'member-light')
  await page.close()
}

// ── 5. Phone (owner + co-leader, light + dark): the drawer's buttons fit ──────────────────────────────────────────────
for (const [who, q] of [['owner', 'agency=house'], ['coleader', 'agency=house&teamrole=leader']]) {
  for (const theme of ['light', 'dark']) {
    const { page, errors } = await open(`/template/team?${q}`, { width: PHONE[0], height: PHONE[1], theme })
    ok(`phone ${who} ${theme}: no sideways scroll`, (await sideways(page)) <= 0)
    const d = await drawer(page, 's-ana')
    ok(`phone ${who} ${theme}: co-leader drawer buttons`, d.unmake && d.remove)
    const fits = await page.evaluate(() => [...document.querySelectorAll('[data-leader-acts] button')].every(b => { const r = b.getBoundingClientRect(); return r.right <= window.innerWidth && r.left >= 0 }))
    ok(`phone ${who} ${theme}: buttons fit the screen`, fits)
    await shot(page, `phone-${who}-drawer-${theme}`)
    ok(`phone ${who} ${theme}: no page errors`, errors.length === 0, errors.join(' | '))
    await page.close()
  }
}

writeFileSync(join(OUT, 'checks.json'), JSON.stringify(checks, null, 2))
const failed = checks.filter(c => !c.pass)
console.log(`\n${checks.length - failed.length}/${checks.length} passed`)
await browser.close()
await server.close()
process.exit(failed.length ? 1 : 0)
