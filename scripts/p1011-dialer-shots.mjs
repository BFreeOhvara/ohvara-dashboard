// P1011 — the Dialer's result pop-up and in-call buttons on the sample portal (nothing real is called).
// node scripts/p1011-dialer-shots.mjs [outDir]
import process from 'node:process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1011-dialer'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
let fails = 0
const ok = (name, pass, info = '') => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }

async function connected(theme, phone = false) {
  const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + '/template/leads?tab=dialer', { waitUntil: 'networkidle' })
  await page.getByRole('button', { name: /Start dialing/ }).first().click()
  await page.locator('.dl-res-wrap').waitFor({ timeout: 20000 })
  await page.waitForTimeout(700)
  return { page, errors }
}
const shot = async (page, name) => { await page.screenshot({ path: join(OUT, `${name}.png`) }) }

for (const theme of ['dark', 'light']) {
  // 1. On a call: the coloured result row, the plain call controls under it.
  const { page, errors } = await connected(theme)
  const look = await page.evaluate(() => {
    const css = el => { const s = getComputedStyle(el); return { bg: s.backgroundColor, color: s.color, radius: s.borderTopLeftRadius } }
    const res = [...document.querySelectorAll('.dl-out .dl-res')].map(b => ({ k: b.dataset.result, ...css(b) }))
    const ctl = [...document.querySelectorAll('.dl-ctl .dl-ctl-btn')].map(b => ({ k: b.textContent.trim(), ...css(b) }))
    return { res, ctl }
  })
  ok(`${theme}: four results, four different colours`, look.res.length === 4 && new Set(look.res.map(r => r.color)).size === 4, look.res.map(r => `${r.k}:${r.color}`).join(' '))
  ok(`${theme}: controls End call / Pause / Stop dialing, square corners, not a result colour`,
    look.ctl.map(c => c.k).join('|') === 'End call|Pause|Stop dialing' && look.ctl.every(c => c.radius === '8px') && look.ctl.every(c => !look.res.some(r => r.color === c.color && r.k !== 'no_answer')),
    look.ctl.map(c => `${c.k}:${c.color}/${c.radius}`).join(' '))
  await shot(page, `1-on-call-${theme}`)
  // 2. Stop dialing with the call unmarked: the pop-up, no X, Escape and the scrim don't close it.
  await page.getByRole('button', { name: 'Stop dialing' }).click()
  await page.locator('[data-testid=dialer-result-gate]').waitFor()
  await page.keyboard.press('Escape'); await page.mouse.click(20, 20); await page.waitForTimeout(400)
  const gate = await page.evaluate(() => ({ open: !!document.querySelector('[data-testid=dialer-result-gate]'), x: !!document.querySelector('.tp-sheet .fx-x'), session: !!document.querySelector('.dl-ctl') }))
  ok(`${theme}: Stop asks first; the pop-up can't be closed; the Dialer is still on`, gate.open && !gate.x && gate.session, JSON.stringify(gate))
  await page.waitForTimeout(300)
  await shot(page, `2-stop-asks-${theme}`)
  if (theme === 'dark') {
    // 3. Sold opens the AP sheet over it; Cancel comes back to the pop-up; saving stops the Dialer.
    await page.locator('[data-testid=dialer-result-gate] [data-result=sold]').click()
    await page.locator('[data-sold-sale]').waitFor()
    await page.waitForTimeout(300)
    await shot(page, '3-sold-ap-dark')
    await page.getByRole('button', { name: 'Cancel', exact: true }).click()
    await page.waitForTimeout(500)
    ok('Cancel on the AP sheet comes back to the pop-up', await page.locator('[data-testid=dialer-result-gate]').isVisible())
    await page.locator('[data-testid=dialer-result-gate] [data-result=no_answer]').click()
    await page.waitForTimeout(1200)
    const after = await page.evaluate(() => ({ gate: !!document.querySelector('[data-testid=dialer-result-gate]'), on: !!document.querySelector('.dl-ctl') }))
    ok('No answer saves, the pop-up closes, the Dialer stops', !after.gate && !after.on, JSON.stringify(after))
  }
  ok(`${theme}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}

// 4. End call keeps the session and asks for the result at once.
{
  const { page, errors } = await connected('dark')
  await page.getByRole('button', { name: 'End call' }).click()
  await page.locator('[data-testid=dialer-result-gate]').waitFor({ timeout: 5000 })
  await page.waitForTimeout(400)
  const st = await page.evaluate(() => ({ gate: !!document.querySelector('[data-testid=dialer-result-gate]'), on: !!document.querySelector('.dl-ctl'), end: !!document.querySelector('[data-ctl=end]') }))
  ok('End call: the pop-up comes up, the Dialer stays on, End call is gone', st.gate && st.on && !st.end, JSON.stringify(st))
  await shot(page, '4-end-call-dark')
  await page.locator('[data-testid=dialer-result-gate] [data-result=follow_up]').click()
  await page.waitForTimeout(500)
  ok('Follow up opens its day sheet', (await page.locator('.tp-sheet').count()) > 0)
  ok('end call: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}
// 5. Phone width: the pop-up.
{
  const { page, errors } = await connected('dark', true)
  await shot(page, '5-phone-on-call-dark')
  await page.getByRole('button', { name: 'Stop dialing' }).click()
  await page.locator('[data-testid=dialer-result-gate]').waitFor()
  await page.waitForTimeout(400)
  await shot(page, '6-phone-stop-asks-dark')
  ok('phone: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}
// 6. P1011 (Dec 19): nobody ready: Start is off, the line names who's next, when and why.
for (const [theme, phone] of [['dark', false], ['light', false], ['dark', true]]) {
  const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 860 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + '/template/leads?tab=dialer&dialer=wait', { waitUntil: 'networkidle' })
  await page.locator('[data-testid=dialer-next-up]').waitFor({ timeout: 15000 })
  const st = await page.evaluate(() => ({
    off: document.querySelector('.dl-go')?.disabled,
    when: document.querySelector('.dl-nobody-when')?.textContent,
    why: document.querySelector('.dl-nobody-why')?.textContent,
  }))
  ok(`${theme}${phone ? ' phone' : ''}: nobody ready: Start is off and the line names the next person`, st.off === true && /^Marcus Webb can be called .*at \d/.test(st.when || '') && /^Texas calls run 9:00 AM–9:00 PM on \w+days/.test(st.why || ''), JSON.stringify(st))
  await page.waitForTimeout(400)
  await shot(page, `7-nobody-ready-${theme}${phone ? '-phone' : ''}`)
  ok(`${theme}${phone ? ' phone' : ''} nobody ready: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}
await browser.close(); await server.close()
console.log(fails ? `${fails} FAILED` : 'ALL PASS')
process.exit(fails ? 1 : 0)
