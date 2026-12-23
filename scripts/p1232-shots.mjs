// P1232 — Join our team / Build your own team on the sample portal (nothing real is called).
// node scripts/p1232-shots.mjs <outDir> [only]
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1232', ONLY = process.argv[3] || ''
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'; process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ root: resolve('.'), configFile: 'vite.config.js', server: { port: 5300 + Math.floor(Math.random() * 400), fs: { allow: ['..'] } }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const out = []
const Q = 'products=reactivation'
const CARDS = [['none', `${Q}`], ['pick', `${Q}&join=pick`], ['booked', `${Q}&join=booked`], ['review', `${Q}&join=review`], ['offer', `${Q}&join=offer`], ['no', `${Q}&join=no`], ['owner', `${Q}&agency=active`], ['ended', `${Q}&agency=ended`], ['house', `${Q}&agency=house`], ['member', `${Q}&agency=member`]]
// the leader's side: Recruiting, the applicant with an Ohvara account
const LEAD = {
  'r-card': async p => { await p.locator('[data-app="sr8"]').scrollIntoViewIfNeeded() },
  'r-letin': async p => { await p.click('[data-app="sr8"] [data-let-in]'); await p.waitForTimeout(700); await p.locator('.t1210-stages .fx-ptab', { hasText: 'Joined' }).click(); await p.locator('[data-app="sr8"]').scrollIntoViewIfNeeded(); if (!/Let in/.test(await p.locator('[data-app="sr8"]').innerText())) throw new Error('not let in') },
}
const act = (p, k) => p.click(`[data-team-act="${k}"]`)
const FLOW = {
  form: async p => { await act(p, 'apply') },
  bare: async p => { await act(p, 'apply'); await p.click('[data-join="next"]') },
  calendar: async p => { await act(p, 'pick') },
  times: async p => { await act(p, 'pick'); await p.waitForTimeout(500); await p.click('button.j32-d >> nth=2'); await p.click('.j32-t >> nth=9') },
  done: async p => { await act(p, 'pick'); await p.waitForTimeout(500); await p.click('button.j32-d >> nth=2'); await p.click('.j32-t >> nth=9'); await p.click('[data-join="book"]'); await p.waitForSelector('.j32-done') },
  accept: async p => { await act(p, 'accept') },
  full: async p => { await act(p, 'pick') },
}
const FQ = { form: Q, bare: `${Q}&join=bare`, calendar: `${Q}&join=pick`, times: `${Q}&join=pick`, done: `${Q}&join=pick`, accept: `${Q}&join=offer`, full: `${Q}&join=full` }
const JOBS = [...CARDS.map(([n, q]) => [n, q, null]), ...Object.keys(FLOW).map(n => [`f-${n}`, FQ[n], FLOW[n]]), ...Object.keys(LEAD).map(n => [n, 'stage', LEAD[n]])]
const ALL = []
for (const theme of ['light', 'dark']) for (const [sz, w, h] of [['desk', 1440, 900], ['phone', 390, 844]]) for (const [name, q, fn] of JOBS) {
  const tag = `${name}-${sz}-${theme}`
  if (!ONLY || new RegExp(ONLY).test(tag)) ALL.push({ theme, sz, w, h, name, q, fn, tag })
}
async function shot({ theme, w, h, q, fn, tag }) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: 1 })
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
  await page.goto(q === 'stage' ? `${base}/template/team?agency=house&tab=recruiting` : `${base}/template/billing?${q}`, { waitUntil: 'networkidle' })
  await page.waitForTimeout(1100)
  try {
    page.setDefaultTimeout(8000)
    if (fn) { await fn(page); await page.waitForTimeout(700) }
    const m = await page.evaluate(() => {
      const cards = [...document.querySelectorAll('.j32-card')]
      const s = document.querySelector('.tp-sheet')
      const over = [...document.querySelectorAll('.j32-card *, .tp-sheet *, [data-app] *')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.clientWidth > 0 && !['INPUT', 'TEXTAREA'].includes(e.tagName)).map(e => e.className || e.tagName).slice(0, 4)
      return { cards: cards.map(c => `${c.dataset.product}:${c.dataset.state || ''}[${[...c.querySelectorAll('[data-team-act]')].map(b => b.innerText.trim()).join('|')}] ${Math.round(c.getBoundingClientRect().width)}x${Math.round(c.getBoundingClientRect().height)}`), sheet: s && `${s.querySelector('h2')?.innerText} ${Math.round(s.getBoundingClientRect().width)}x${Math.round(s.getBoundingClientRect().height)} b${s.querySelector('.tp-sheet-b').scrollHeight}`, sideways: document.scrollingElement.scrollWidth - innerWidth, over }
    })
    if (!fn) { await page.evaluate(() => document.querySelector('.j32-pair')?.scrollIntoView({ block: 'center' })); await page.waitForTimeout(300) }
    await page.screenshot({ path: join(OUT, `${tag}.png`) })
    out.push({ v: tag, ...m, errors })
  } catch (e) { out.push({ v: tag, fail: e.message.split('\n')[0], errors }) }
  await page.close()
}
// Eight pages at a time, one browser, one server.
await Promise.all(Array.from({ length: 8 }, async () => { while (ALL.length) await shot(ALL.shift()) }))
writeFileSync(join(OUT, 'checks.json'), JSON.stringify(out, null, 1))
for (const r of out) console.log(JSON.stringify(r))
await browser.close(); await server.close()
