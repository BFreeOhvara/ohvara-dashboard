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

async function open(theme, phone = false, width = 390) {
  const page = await browser.newPage({ viewport: phone ? { width, height: 844 } : { width: 1366, height: 860 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + '/template/leads?tab=dialer', { waitUntil: 'networkidle' })
  return { page, errors }
}
async function connected(theme, phone = false, width = 390) {
  const o = await open(theme, phone, width)
  await o.page.getByRole('button', { name: /Start dialing/ }).first().click()
  // While ringing: never the pop-up.
  await o.page.waitForTimeout(1200)
  ok(`${theme}${phone ? ` phone ${width}` : ''}: no pop-up while ringing`, (await o.page.locator('[data-testid=dialer-result-gate]').count()) === 0)
  await o.page.locator('[data-ctl=end]').waitFor({ timeout: 20000 })
  await o.page.waitForTimeout(700)
  return o
}
const shot = async (page, name) => { await page.screenshot({ path: join(OUT, `${name}.png`) }) }
const gate = '[data-testid=dialer-result-gate]'

for (const theme of ['dark', 'light']) {
  // 1. On a call: the ribbon (three results), the plain call controls under it.
  const { page, errors } = await connected(theme)
  const look = await page.evaluate(() => ({
    results: document.querySelectorAll('.dl-hero [data-result], .dl-hero .rb').length,
    ctl: [...document.querySelectorAll('.dl-ctl .dl-ctl-btn')].map(b => ({ k: b.textContent.trim(), radius: getComputedStyle(b).borderTopLeftRadius })),
    texts: (() => { const t = document.querySelector('[data-testid=dialer-texts]'); return t ? { open: t.open, label: t.querySelector('summary').textContent.trim() } : null })(),
  }))
  ok(`${theme}: live call card has no result buttons`, look.results === 0, `results ${look.results}`)
  ok(`${theme}: controls End call / Pause / Stop dialing, square corners`, look.ctl.map(c => c.k).join('|') === 'End call|Pause|Stop dialing' && look.ctl.every(c => c.radius === '8px'))
  ok(`${theme}: texts start closed ("Texts with Denise (1)")`, look.texts && !look.texts.open && look.texts.label === 'Texts with Denise (1)', JSON.stringify(look.texts))
  if (theme === 'dark') {
    await page.locator('[data-testid=dialer-texts] summary').click()
    await page.waitForTimeout(300)
    ok('a tap opens the text history', await page.evaluate(() => document.querySelector('[data-testid=dialer-texts]').open && document.querySelectorAll('[data-testid=dialer-texts] li').length === 1))
    await shot(page, '1b-texts-open-dark')
    await page.locator('[data-testid=dialer-texts] summary').click()
    await page.waitForTimeout(200)
  }
  await shot(page, `1-on-call-${theme}`)
  // 2. End call: both sides hang up (the session ends), one pop-up that stays: no flicker for 5 s.
  await page.getByRole('button', { name: 'End call' }).click()
  await page.locator(gate).waitFor({ timeout: 5000 })
  let gone = 0
  for (let i = 0; i < 25; i++) { if (!(await page.locator(gate).count())) gone++; await page.waitForTimeout(200) }
  const st = await page.evaluate(g => ({ on: !!document.querySelector('.dl-ctl'), x: !!document.querySelector('.tp-sheet .fx-x'), cancel: [...document.querySelectorAll('.tp-sheet button')].some(b => b.textContent.trim() === 'Cancel'), sub: document.querySelector('.tp-sheet .tp-sub')?.textContent, segs: [...document.querySelectorAll(`${g} .rb-seg`)].map(b => b.dataset.result).join() }), gate)
  ok(`${theme}: End call ends the session; the pop-up shows once and stays (no flicker), can't be closed`, !st.on && gone === 0 && !st.x && !st.cancel && /^Call \d+:\d\d · /.test(st.sub || '') && st.segs === 'sold,follow_up,not_interested', JSON.stringify({ ...st, gone }))
  await page.keyboard.press('Escape'); await page.mouse.click(10, 10); await page.waitForTimeout(300)
  ok(`${theme}: Escape and the scrim don't close it`, (await page.locator(gate).count()) === 1)
  await shot(page, `2-end-call-${theme}`)
  // 3. Sold asks for the AP right there; saving closes it.
  await page.locator(`${gate} [data-result=sold]`).click()
  await page.locator(`${gate} [data-sold-sale]`).waitFor()
  await page.waitForTimeout(300)
  await shot(page, `3-sold-ap-${theme}`)
  await page.locator(`${gate} [data-sold-sale] input`).first().fill('1500')
  await page.getByRole('button', { name: 'Mark sold' }).click()
  await page.waitForTimeout(900)
  ok(`${theme}: Sold + AP 1500 saves and the pop-up closes for good`, (await page.locator(gate).count()) === 0)
  ok(`${theme}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}

// 4. Stop dialing mid-call asks first; Follow up asks for a day right there; Not interested is one tap.
{
  const { page, errors } = await connected('dark')
  await page.getByRole('button', { name: 'Stop dialing' }).click()
  await page.locator(gate).waitFor()
  ok('Stop asks first (the Dialer still on, "then the Dialer stops")', !!(await page.evaluate(() => document.querySelector('.dl-ctl'))) && /then the Dialer stops/.test(await page.locator('.tp-sheet .tp-sub').first().textContent()))
  await page.locator(`${gate} [data-result=follow_up]`).click()
  await page.locator(`${gate} .rs-days`).waitFor()
  await page.waitForTimeout(300)
  await shot(page, '4-follow-up-dark')
  await page.locator(`${gate} [data-result=not_interested]`).click()
  await page.waitForTimeout(1200)
  const after = await page.evaluate(g => ({ gate: !!document.querySelector(g), on: !!document.querySelector('.dl-ctl') }), gate)
  ok('Not interested saves in one tap, the pop-up closes, the Dialer stops', !after.gate && !after.on, JSON.stringify(after))
  ok('stop: no page errors', errors.length === 0, errors.join(' | '))
  await page.close()
}
// 5. Phone widths: the pop-up never wraps the ribbon.
for (const w of [390, 360]) {
  const { page, errors } = await connected('dark', true, w)
  await page.getByRole('button', { name: 'End call' }).click()
  await page.locator(gate).waitFor()
  await page.waitForTimeout(400)
  const rows = await page.evaluate(g => new Set([...document.querySelectorAll(`${g} .rb-seg`)].map(b => Math.round(b.getBoundingClientRect().top))).size, gate)
  const h = await page.evaluate(g => Math.min(...[...document.querySelectorAll(`${g} .rb-seg`)].map(b => b.getBoundingClientRect().height)), gate)
  ok(`phone ${w}: ribbon on one row, taps >= 44 px`, rows === 1 && h >= 44, `rows ${rows}, h ${h}`)
  await shot(page, `5-phone-${w}-dark`)
  ok(`phone ${w}: no page errors`, errors.length === 0, errors.join(' | '))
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
  ok(`${theme}${phone ? ' phone' : ''}: nobody ready: Start is off and the line names the next person`, st.off === true && /^Marcus Webb can be called .*at \d/.test(st.when || '') && /^Texas calls run (9:00 AM|12:00 PM)–9:00 PM on \w+days, and part of Texas is on Mountain time/.test(st.why || ''), JSON.stringify(st))
  await page.waitForTimeout(400)
  await shot(page, `7-nobody-ready-${theme}${phone ? '-phone' : ''}`)
  ok(`${theme}${phone ? ' phone' : ''} nobody ready: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()
}
await browser.close(); await server.close()
console.log(fails ? `${fails} FAILED` : 'ALL PASS')
process.exit(fails ? 1 : 0)
