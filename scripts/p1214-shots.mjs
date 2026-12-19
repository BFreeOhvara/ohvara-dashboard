// P1214 — the result ribbon's fuller colours on the sample portal (/template, nothing real called): lead panel desktop
// 1440, phone result sheet 390, Dialer "How did the call go?" pop-up (desktop + 390). Dark + light.
//   node scripts/p1214-shots.mjs [outDir]     (default qa/p1214)
// Checks: every segment's label vs its own fill >= 4.5:1 at rest, on hover and picked; rest fills clearly tinted
// (not near-white / near-page); the same result has the same colours on every surface; no page errors.
import process from 'node:process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1214'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
let fails = 0
const ok = (name, pass, info = '') => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }

const rgb = s => (s.match(/[\d.]+/g) || []).slice(0, 3).map(Number)
const lum = c => { const v = c.map(x => x / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] }
const cr = (a, b) => { const x = lum(rgb(a)), y = lum(rgb(b)); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
const sat = s => { const [r, g, b] = rgb(s); return Math.max(r, g, b) - Math.min(r, g, b) }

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
const colours = (page, scope) => page.evaluate(sc => [...document.querySelectorAll(`${sc} .rb-seg`)].map(b => {
  const cs = getComputedStyle(b); const ic = b.querySelector('.rb-ic')
  return { k: b.dataset.result, bg: cs.backgroundColor, fg: cs.color, icon: ic ? getComputedStyle(ic).color : cs.color }
}), scope)
// rest, then hover + picked fill read by forcing each state's colours from the segment's own custom properties
const states = (page, scope) => page.evaluate(sc => [...document.querySelectorAll(`${sc} .rb-seg`)].map(b => {
  const cs = getComputedStyle(b); const probe = document.createElement('i'); b.appendChild(probe)
  const read = v => { probe.style.color = `var(${v})`; return getComputedStyle(probe).color }
  const r = { k: b.dataset.result, h: read('--rb-h'), i: read('--rb-i'), o: read('--rb-o'), oi: read('--rb-oi'), b: read('--rb-b'), rest: cs.backgroundColor }
  probe.remove(); return r
}), scope)

const seen = { dark: {}, light: {} }
async function audit(tag, theme, page, scope) {
  const c = await colours(page, scope); const s = await states(page, scope)
  if (!c.length) { ok(`${tag}: ribbon found`, false); return }
  for (const x of s) {
    const v = c.find(y => y.k === x.k)
    const restCr = cr(v.bg, v.fg), hovCr = cr(x.h, x.i), onCr = cr(x.o, x.oi)
    ok(`${tag} · ${x.k}: AA rest ${restCr.toFixed(2)} / hover ${hovCr.toFixed(2)} / picked ${onCr.toFixed(2)}, icon = label`, restCr >= 4.5 && hovCr >= 4.5 && onCr >= 4.5 && v.icon === v.fg, `${v.bg} ${v.fg}`)
    const pageBg = theme === 'dark' ? 'rgb(20,22,20)' : 'rgb(255,255,255)'
    ok(`${tag} · ${x.k}: rest fill is full, not washed out`, (x.k.startsWith('no_') ? true : sat(v.bg) >= 40) && cr(v.bg, pageBg) >= 1.25 && !/rgba\(.*, 0\.\d+\)/.test(v.bg), `sat ${sat(v.bg)} vs page ${cr(v.bg, pageBg).toFixed(2)}`)
    const key = `${x.k}`; const sig = `${v.bg}|${v.fg}|${x.h}|${x.o}|${x.oi}`
    if (seen[theme][key] && seen[theme][key] !== sig) ok(`${tag} · ${x.k}: same colours as other surfaces`, false, `${seen[theme][key]} vs ${sig}`)
    seen[theme][key] ||= sig
  }
}

for (const theme of ['dark', 'light']) {
  // 1. Desktop lead panel; hover Sold, then pick Follow up (solid)
  {
    const { page, errors } = await open('/template/leads/sample-lead-8', { theme })
    await page.locator('.lc-res .rb').waitFor({ timeout: 15000 })
    await audit(`desktop ${theme}`, theme, page, '.lc-res')
    await page.locator('.lc-res .rb-seg[data-result=sold]').hover(); await page.waitForTimeout(250)
    const hv = await page.evaluate(() => getComputedStyle(document.querySelector('.lc-res .rb-seg[data-result=sold]')).backgroundColor)
    const st = await states(page, '.lc-res')
    ok(`desktop ${theme}: Sold deeper on hover`, hv === st.find(x => x.k === 'sold').h, hv)
    await page.locator('.lc-res .rb').screenshot({ path: join(OUT, `1-lead-panel-${theme}.png`) })
    await page.locator('.lc-res .rb-seg[data-result=sold]').click(); await page.waitForTimeout(500)
    const on = await page.evaluate(() => { const b = document.querySelector('.lc-res .rb-seg[data-result=sold]'); return [b.getAttribute('aria-pressed'), getComputedStyle(b).backgroundColor, getComputedStyle(b).color] })
    ok(`desktop ${theme}: Sold picked → solid green, white text`, on[0] === 'true' && on[2] === 'rgb(255, 255, 255)' && rgb(on[1])[1] > rgb(on[1])[0], JSON.stringify(on))
    await page.screenshot({ path: join(OUT, `1-lead-panel-sold-${theme}.png`) })
    ok(`desktop ${theme}: no page errors`, !errors.length, errors.join(' | '))
    await page.close()
  }
  // 2. Phone 390: lead page → How did it go? → the sheet's ribbon
  {
    const { page, errors } = await open('/template/leads/sample-lead-8', { w: 390, h: 800, theme })
    await page.getByRole('button', { name: 'How did it go?' }).first().click()
    await page.locator('.ma-sheet-rb .rb').waitFor({ timeout: 15000 })
    await page.waitForTimeout(600)
    await audit(`phone 390 ${theme}`, theme, page, '.ma-sheet-rb')
    await page.screenshot({ path: join(OUT, `2-phone-390-${theme}.png`) })
    ok(`phone 390 ${theme}: no page errors`, !errors.length, errors.join(' | '))
    await page.close()
  }
  // 3. Dialer pop-up (desktop + 390): Start dialing → End call → "How did the call go?"
  for (const w of [1366, 390]) {
    const { page, errors } = await open('/template/leads?tab=dialer', { w, h: 860, theme })
    await page.getByRole('button', { name: /Start dialing/ }).first().click()
    await page.locator('[data-ctl=end]').waitFor({ timeout: 20000 }); await page.waitForTimeout(700)
    await page.getByRole('button', { name: 'End call' }).click()
    const gate = '[data-testid=dialer-result-gate]'
    await page.locator(gate).waitFor({ timeout: 5000 }); await page.waitForTimeout(600)
    await audit(`dialer pop-up ${w} ${theme}`, theme, page, gate)
    await page.screenshot({ path: join(OUT, `3-dialer-popup-${w}-${theme}.png`) })
    ok(`dialer ${w} ${theme}: no page errors`, !errors.length, errors.join(' | '))
    await page.close()
  }
}

await browser.close()
await server.close()
console.log(fails ? `${fails} FAILED` : 'ALL PASS')
process.exit(fails ? 1 : 0)
