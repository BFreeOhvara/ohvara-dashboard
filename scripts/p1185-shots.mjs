// P1185 — Import leads drawer on the sample portal: the five files, desktop + phone, light + dark.
// node scripts/p1185-shots.mjs [outDir]. Nothing real is called (Supabase is mocked).
import process from 'node:process'
import { mkdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1185'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false, fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
let fails = 0
const ok = (name, pass, info = '') => { if (!pass) fails++; console.log(`${pass ? 'PASS' : 'FAIL'}  ${name}${info ? `  (${info})` : ''}`) }

const FILES = {
  brayden: 'First name,Last name,Phone,State\nBrayden,Freeman,8063950374,TX\n',
  onename: 'Name,Phone,State\nBrayden Freeman,8063950374,TX\n',
  noheader: 'Brayden,Freeman,8063950374,TX\n',
  nophone: 'First name,Last name,State,Notes\nBrayden,Freeman,TX,8063950374 is his old number\n',
  skips: 'First name,Last name,Phone,State\nBrayden,Freeman,8063950374,TX\nAnn,Lee,,TX\nBo,Ray,8063950374,TX\nCy,Poe,2125550199,NY\nDee,Fox,8063950375,TX\n',
}

async function open(phone, theme, query = '?products=none&react=1') {
  const page = await browser.newPage({ viewport: phone ? { width: 390, height: 844 } : { width: 1366, height: 800 } })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(base + '/template/leads' + query, { waitUntil: 'networkidle' })
  // The phone app has no ?react=1: go to Leads in the bottom bar and tap Import, like a person would.
  if (phone) {
    await page.waitForTimeout(1500)
    await page.locator(".ma-tabbar button[aria-label^=Leads]").click()
    await page.waitForTimeout(900)
    await page.getByRole('button', { name: /^Import( leads)?$/ }).first().click()
    await page.getByRole('button', { name: /Choose a file/ }).click() // the phone's Import page opens the drawer
  }
  await page.locator('input[aria-label="CSV file"]').waitFor({ state: 'attached', timeout: 15000 })
  await page.waitForTimeout(700)
  return { page, errors }
}
const upload = async (page, name) => {
  await page.locator('input[aria-label="CSV file"]').setInputFiles({ name: `${name}.csv`, mimeType: 'text/csv', buffer: Buffer.from(FILES[name]) })
  await page.waitForTimeout(400)
}
const pickType = async page => {
  await page.locator('.rx-type-pick').first().click()
  await page.getByRole('option', { name: 'Mortgage protection' }).first().click()
  await page.waitForTimeout(300)
}
const text = async (page, sel) => ((await page.locator(sel).count()) ? (await page.locator(sel).first().innerText()).replace(/\s+/g, ' ').trim() : '')
const button = page => page.locator('.rx-attest ~ button').first()
const tops = page => page.evaluate(() => [...['input[placeholder^="e.g. 2024"]', '[data-rx-file]', '.rx-type-pick', '.rx-attest']
  .map(s => document.querySelector(s)), document.querySelector('.rx-attest ~ button')].map(e => (e ? Math.round(e.getBoundingClientRect().top) : null)))
const wide = page => page.evaluate(() => [...document.querySelectorAll('[data-rx-file], [data-rx-file] *, .rx-ask, .rx-attest ~ button')]
  .filter(e => { const r = e.getBoundingClientRect(); return r.right > window.innerWidth + 1 || r.left < -1 }).length)

for (const phone of [false, true]) for (const theme of ['light', 'dark']) {
  const tag = `${phone ? 'phone' : 'desktop'}-${theme}`
  const { page, errors } = await open(phone, theme)
  if (tag.endsWith('light')) await page.screenshot({ path: join(OUT, `${tag}-empty.png`) })
  await upload(page, 'brayden')
  ok(`${tag}: card says 1 person ready`, /brayden\.csv 1 person ready/.test(await text(page, '[data-rx-file]')), await text(page, '[data-rx-file]'))
  ok(`${tag}: nothing asked, no mapping box, paste box hidden`, await page.locator('[data-rx-ask], .rx-map').count() === 0 && await page.locator('textarea').count() === 0)
  await pickType(page)
  await page.locator('.rx-attest input').check()
  const t = await tops(page)
  ok(`${tag}: list name → file → lead type → consent → button`, t.every(v => v != null) && t.every((v, i) => !i || v >= t[i - 1]), t.join(' < '))
  const label = (await button(page).innerText()).trim()
  ok(`${tag}: button says how many`, label === 'Check card & start · 1 person' && await button(page).isEnabled(), label)
  ok(`${tag}: nothing runs off the screen`, await wide(page) === 0)
  await page.screenshot({ path: join(OUT, `${tag}-brayden.png`) })
  if (tag === 'desktop-light') {
    await button(page).click(); await page.waitForTimeout(1500)
    ok(`${tag}: start goes through (sample)`, /1 people ready|1 person ready/.test(await text(page, '.rx-done')), await text(page, '.rx-done'))
  }
  ok(`${tag}: no page errors`, errors.length === 0, errors.join(' | '))
  await page.close()

  const b = await open(phone, theme)
  await upload(b.page, 'nophone')
  const asks = await b.page.locator('[data-rx-ask]').evaluateAll(els => els.map(e => e.dataset.rxAsk))
  ok(`${tag}: no phone asks only for the phone`, asks.join() === 'phone', asks.join())
  await b.page.screenshot({ path: join(OUT, `${tag}-nophone.png`) })
  await b.page.locator('[data-rx-ask] .fx-sel').click()
  await b.page.getByRole('option', { name: /Notes/ }).first().click(); await b.page.waitForTimeout(300)
  ok(`${tag}: answering the question fills the card`, /ready/.test(await text(b.page, '[data-rx-count]')), await text(b.page, '[data-rx-file]'))
  await b.page.getByRole('button', { name: 'Remove', exact: true }).click(); await b.page.waitForTimeout(300)
  ok(`${tag}: Remove brings the upload and paste box back`, await b.page.locator('[data-rx-file]').count() === 0 && await b.page.locator('textarea').count() === 1)
  await upload(b.page, 'skips')
  await b.page.screenshot({ path: join(OUT, `${tag}-skips.png`) })
  ok(`${tag}: skipped people get one line why`, /2 people ready · 3 skipped/.test(await text(b.page, '[data-rx-count]')), `${await text(b.page, '[data-rx-count]')} / ${await text(b.page, '[data-rx-why]')}`)
  await b.page.close()
}

{ // the other files, and a Google Sheets paste
  const { page } = await open(false, 'light')
  for (const f of ['onename', 'noheader']) {
    await upload(page, f)
    ok(`${f}: 1 person ready, nothing asked`, await text(page, '[data-rx-count]') === '1 person ready' && await page.locator('[data-rx-ask]').count() === 0, await text(page, '[data-rx-count]'))
  }
  await page.getByRole('button', { name: 'Paste from a sheet instead' }).click(); await page.waitForTimeout(300)
  await page.locator('textarea').fill('Name\tPhone\tState\nBrayden Freeman\t(806) 395-0374\tTX')
  await page.getByRole('button', { name: 'Read the paste' }).click(); await page.waitForTimeout(400)
  ok('paste: shows as a card, 1 person ready', /Pasted from a sheet 1 person ready/.test(await text(page, '[data-rx-file]')), await text(page, '[data-rx-file]'))
  await page.screenshot({ path: join(OUT, 'desktop-light-paste.png') })
  await page.close()
  // an account with running campaigns: the add-or-new choice still shows
  const r = await open(false, 'light', '?react=1')
  await upload(r.page, 'brayden'); await pickType(r.page)
  ok('running campaign: still offers to add to it, button says how many', await r.page.locator('.rx-camp').count() === 1 && /^Add to .* · 1 person$/.test((await button(r.page).innerText()).trim()), (await button(r.page).innerText()).trim())
  await r.page.close()
}

// one sheet to look at
const sheet = async (name, files) => {
  const page = await browser.newPage({ viewport: { width: 1240, height: 400 } })
  const img = f => `<figure style="margin:0"><figcaption style="font:12px sans-serif">${f}</figcaption><img style="width:100%" src="data:image/png;base64,${readFileSync(join(OUT, `${f}.png`)).toString('base64')}"></figure>`
  await page.setContent(`<body style="margin:8px;background:#888;display:grid;gap:8px;align-items:start;grid-template-columns:repeat(${files[0].startsWith('phone') ? 5 : 2},1fr)">${files.map(img).join('')}</body>`)
  await page.screenshot({ path: join(OUT, `${name}.png`), fullPage: true })
  await page.close()
}
await sheet('sheet-desktop', ['desktop-light-empty', 'desktop-light-brayden', 'desktop-light-nophone', 'desktop-dark-skips'])
await sheet('sheet-phone', ['phone-light-empty', 'phone-light-brayden', 'phone-dark-nophone', 'phone-dark-skips', 'phone-dark-brayden'])
console.log(fails ? `${fails} FAILED` : 'ALL PASS')
await browser.close()
await server.close()
