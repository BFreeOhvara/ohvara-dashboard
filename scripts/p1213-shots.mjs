// P1213 — the result ribbon on the sample portal (/template, nothing real called): the lead panel (desktop 1440), the
// phone result sheet (390 + 360), the Dialer row + pop-up, the live call / Hot leads cards when present. Dark + light.
//   node scripts/p1213-shots.mjs [outDir]     (default qa/p1213)
// Checks: one row, equal segments, >= 44px taps, no clipped label, arrow keys move focus, no page errors.
import process from 'node:process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1213'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
let fails = 0
const ok = (name, pass, info = '') => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }

async function open(url, { w = 1440, h = 900, theme = 'dark' } = {}) {
  const phone = w < 500
  const page = await browser.newPage({ viewport: { width: w, height: h }, isMobile: phone, hasTouch: phone })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + url, { waitUntil: 'networkidle' })
  await page.waitForTimeout(900)
  return { page, errors }
}

// Every visible ribbon (and the Dialer rows) measured.
const measure = page => page.evaluate(() => [...document.querySelectorAll('.rb-in, .dl-out, .dl-gate')].filter(e => e.getClientRects().length && e.offsetWidth).map(strip => {
  const segs = [...strip.children].filter(b => b.matches('button'))
  const r = segs.map(b => b.getBoundingClientRect())
  const labels = segs.map(b => [...b.querySelectorAll('.rb-l, .rb-s')].find(s => getComputedStyle(s).display !== 'none') || b)
  return {
    where: strip.closest('.lc-res') ? 'lead panel' : strip.closest('.ma-sheet-rb') ? 'phone sheet' : strip.closest('.ma-need') ? 'phone home' : strip.closest('.lv-card') ? 'live card' : strip.closest('.h81-res') ? 'hot leads' : strip.matches('.dl-gate') ? 'dialer pop-up' : strip.matches('.dl-out') ? 'dialer row' : 'other',
    n: segs.length,
    rows: Math.max(...r.map(x => x.top)) - Math.min(...r.map(x => x.top)) <= 2 ? 1 : 2, // sub-pixel tops count as one row
    widths: [...new Set(r.map(x => Math.round(x.width)))],
    minH: Math.round(Math.min(...r.map(x => x.height))),
    clipped: labels.filter(s => s.scrollWidth > s.clientWidth + 1).map(s => s.textContent),
    words: labels.map(s => s.textContent.trim()),
    width: Math.round(strip.getBoundingClientRect().width),
    radius: getComputedStyle(strip).borderTopLeftRadius,
    colors: segs.map(b => getComputedStyle(b).color),
  }
}))
const check = (tag, list) => {
  if (!list.length) { ok(`${tag}: a ribbon shows`, false, 'none found'); return }
  for (const m of list) {
    ok(`${tag} · ${m.where}: ${m.n} on one row, equal, >=44px, nothing clipped`, m.rows === 1 && m.widths.length <= 2 && Math.max(...m.widths) - Math.min(...m.widths) <= 1 && m.minH >= 44 && !m.clipped.length,
      `w ${m.width} seg ${m.widths.join('/')} h ${m.minH} r ${m.radius} [${m.words.join(' | ')}]${m.clipped.length ? ` clipped ${m.clipped}` : ''}`)
    ok(`${tag} · ${m.where}: each result its own colour`, new Set(m.colors).size === m.n || m.where.startsWith('dialer'), m.colors.join(' '))
  }
}
const shot = (page, name, el) => (el ? page.locator(el).last().screenshot({ path: join(OUT, `${name}.png`) }) : page.screenshot({ path: join(OUT, `${name}.png`) }))

for (const theme of ['dark', 'light']) {
  // 1. Desktop lead panel (booked, time passed: all four results)
  {
    const { page, errors } = await open('/template/leads/sample-lead-8', { theme })
    await page.locator('.lc-res .rb').waitFor({ timeout: 15000 })
    check(`desktop ${theme}`, await measure(page))
    // keyboard: Tab lands on one segment, arrows move, Home/End
    const kb = await page.evaluate(() => {
      const segs = [...document.querySelectorAll('.lc-res .rb-seg')]
      return { tabbable: segs.filter(b => b.tabIndex === 0).length, role: document.querySelector('.lc-res .rb').getAttribute('role'), name: document.querySelector('.lc-res .rb').getAttribute('aria-label') }
    })
    await page.locator('.lc-res .rb-seg[tabindex="0"]').focus()
    await page.keyboard.press('ArrowRight'); const a1 = await page.evaluate(() => document.activeElement.dataset.result)
    await page.keyboard.press('End'); const a2 = await page.evaluate(() => document.activeElement.dataset.result)
    await page.keyboard.press('ArrowRight'); const a3 = await page.evaluate(() => document.activeElement.dataset.result)
    ok(`desktop ${theme}: toolbar, one Tab stop, arrows/End/wrap move focus`, kb.role === 'toolbar' && kb.tabbable === 1 && a1 === 'no_show' && a2 === 'not_interested' && a3 === 'sold', `${JSON.stringify(kb)} → ${a1}, ${a2}, ${a3}`)
    await page.keyboard.press('Home')
    await page.locator('.lc-res .rb-seg[data-result=follow_up]').hover()
    await page.waitForTimeout(250)
    await shot(page, `1-lead-panel-${theme}`)
    // the one being marked fills solid while its sheet is open
    await page.locator('.lc-res .rb-seg[data-result=follow_up]').click()
    await page.waitForTimeout(500)
    const on = await page.evaluate(() => [...document.querySelectorAll('.lc-res .rb-seg')].map(b => [b.dataset.result, b.getAttribute('aria-pressed'), getComputedStyle(b).backgroundColor]))
    ok(`desktop ${theme}: Follow up picked → filled solid, aria-pressed`, on.find(x => x[0] === 'follow_up')?.[1] === 'true' && /rgb\(/.test(on.find(x => x[0] === 'follow_up')[2]), JSON.stringify(on))
    ok(`desktop ${theme}: no page errors`, !errors.length, errors.join(' | '))
    await page.close()
  }
  // 2. Phone 390 + 360: the lead page → How did it go? → the sheet's ribbon
  for (const w of [390, 360]) {
    const { page, errors } = await open('/template/leads/sample-lead-8', { w, h: 800, theme })
    await page.getByRole('button', { name: 'How did it go?' }).first().click()
    await page.locator('.ma-sheet-rb .rb').waitFor({ timeout: 15000 })
    await page.waitForTimeout(600)
    const list = (await measure(page)).filter(m => m.where === 'phone sheet')
    check(`phone ${w} ${theme}`, list)
    const sideways = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth + 1)
    ok(`phone ${w} ${theme}: no sideways scroll, no page errors`, !sideways && !errors.length, errors.join(' | '))
    await shot(page, `2-phone-${w}-${theme}`)
    await page.close()
  }
}

// 3. The Dialer (CSS only; its files belong to P1011): the on-call row, desktop + phone 360, then the Stop pop-up
for (const [w, h] of [[1366, 860], [360, 800]]) {
  const { page, errors } = await open('/template/leads?tab=dialer', { w, h, theme: 'dark' })
  await page.getByRole('button', { name: /Start dialing/ }).first().click()
  await page.locator('.dl-res-wrap').waitFor({ timeout: 20000 })
  await page.waitForTimeout(700)
  check(`dialer ${w}`, (await measure(page)).filter(m => m.where === 'dialer row'))
  await shot(page, `3-dialer-row-${w}`, '.dl-res-wrap')
  await page.getByRole('button', { name: 'Stop dialing' }).click()
  await page.locator('[data-testid=dialer-result-gate]').waitFor()
  await page.waitForTimeout(600)
  check(`dialer ${w} pop-up`, (await measure(page)).filter(m => m.where === 'dialer pop-up'))
  await shot(page, `3-dialer-popup-${w}`)
  ok(`dialer ${w}: no page errors`, !errors.length, errors.join(' | '))
  await page.close()
}

// 4. Leads board / Overview: live call cards and Hot leads, wherever the sample shows them
for (const url of ['/template/leads', '/template', '/template/leads?tab=hot']) {
  const { page, errors } = await open(url, { theme: 'dark' })
  const list = (await measure(page)).filter(m => m.where === 'live card' || m.where === 'hot leads')
  if (list.length) check(`${url}`, list); else console.log(`INFO  ${url}: no live/hot ribbons in the sample`)
  if (list.length) await shot(page, `4-${url.replace(/\W+/g, '-')}`)
  ok(`${url}: no page errors`, !errors.length, errors.join(' | '))
  await page.close()
}

await browser.close()
await server.close()
console.log(fails ? `${fails} FAILED` : 'ALL PASS')
process.exit(fails ? 1 : 0)
