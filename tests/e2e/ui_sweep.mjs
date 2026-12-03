// tests/e2e/ui_sweep.mjs (P1006): every page of every role on sample data, desktop + phone, light + dark,
// then every visible button clicked once (desktop light + phone light).
//
// RUN: node tests/e2e/ui_sweep.mjs [outDir]   (default qa/p1006)
// Safe: Vite is started here with a mock Supabase URL and every request to it is answered locally, so nothing
// can reach Ohvara's live database. The sample previews (/template, /template/fulfillment, /preview/admin) make no
// backend calls by design; any request they do make is reported as `requests`.
// Writes <outDir>/sweep.json (every check) and <outDir>/shots/*.png (not committed). Exit 1 if any check fails.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1006'
const SHOTS = join(OUT, 'shots')
mkdirSync(SHOTS, { recursive: true })
const SB = 'https://mock.supabase.co'
const PORT = Number(process.env.PORT) || 5700 + Math.floor(Math.random() * 200)
const CLICKS = process.env.CLICKS !== '0'
const MAX_BUTTONS = Number(process.env.MAX_BUTTONS || 80)
// PAGES=0 skips the page pass; ROLES=agent,va limits both passes to those roles (to split a run across processes).
const PAGE_PASS = process.env.PAGES !== '0'
const ROLES = process.env.ROLES ? process.env.ROLES.split(',') : null
// ONLY=/preview/admin/agents,... limits both passes to those paths (to re-check one page after a fix).
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null

const PAGES = {
  agent: ['/template', '/template/leads', '/template/calendar', '/template/clients', '/template/submit', '/template/messages',
    '/template/activity', '/template/billing', '/template/settings', '/template/more', '/template/signup', '/template/welcome'],
  va: ['/template/fulfillment', '/template/fulfillment/calendar', '/template/fulfillment/pipeline', '/template/fulfillment/schedule',
    '/template/fulfillment/pay', '/template/fulfillment/training', '/template/fulfillment/messages', '/template/fulfillment/settings'],
  admin: ['/preview/admin', '/preview/admin/agents', '/preview/admin/setup', '/preview/admin/fulfillment', '/preview/admin/inbounds',
    '/preview/admin/pipeline', '/preview/admin/billing', '/preview/admin/billing?tab=payouts', '/preview/admin/messages',
    ...['profile', 'people', 'pay', 'stripe', 'servicing', 'ai', 'audit', 'review', 'prefs'].map(t => `/preview/admin/settings?tab=${t}`),
    '/preview/admin/bugs', '/preview/admin/numbers', '/preview/admin/compliance'],
  public: ['/login', '/signup', '/protect', '/sign/sample'],
}
const VIEWS = [
  { tag: 'desk-light', w: 1440, h: 900, theme: 'light' },
  { tag: 'desk-dark', w: 1440, h: 900, theme: 'dark' },
  { tag: 'phone-light', w: 390, h: 844, theme: 'light', phone: true },
  { tag: 'phone-dark', w: 390, h: 844, theme: 'dark', phone: true },
]
const ERR_TEXT = /couldn.t load|something went wrong|\bundefined\b|\bNaN\b|\[object Object\]|Unexpected Application Error/i
const IGNORE_CONSOLE = /Failed to load resource|wss:\/\/mock\.supabase\.co|Download the React DevTools|favicon/i

process.env.VITE_SUPABASE_URL = SB
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: PORT, strictPort: true, fs: { strict: false }, hmr: false }, logLevel: 'error' })
await server.listen()
const base = `http://localhost:${PORT}`
// PW_CHROMIUM: a chromium build to use when the one this playwright version wants isn't downloaded.
const browser = await chromium.launch({ args: ['--hide-scrollbars'], ...(process.env.PW_CHROMIUM ? { executablePath: process.env.PW_CHROMIUM } : null) })
const results = []
const fail = []
const check = (o) => { results.push(o); if (!o.pass) { fail.push(o); console.error('FAIL', o.role, o.path, o.view, o.what, o.why || '') } }

async function open(view, path) {
  const ctx = await browser.newContext({ viewport: { width: view.w, height: view.h }, colorScheme: view.theme,
    ...(view.phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : null) })
  await ctx.addInitScript(th => { localStorage.setItem('ohvara-theme', th) }, view.theme)
  const page = await ctx.newPage()
  const errors = []; const requests = []
  page.on('pageerror', e => errors.push(String(e).slice(0, 200)))
  page.on('console', m => { if (m.type() === 'error' && !IGNORE_CONSOLE.test(m.text())) errors.push(m.text().slice(0, 200)) })
  await page.route(`${SB}/**`, route => {
    const r = route.request()
    if (r.method() !== 'OPTIONS') requests.push(`${r.method()} ${new URL(r.url()).pathname}`)
    return route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' }, body: '[]' })
  })
  await page.goto(base + path, { waitUntil: 'domcontentloaded' })
  await page.waitForLoadState('networkidle', { timeout: 3000 }).catch(() => {})
  await page.waitForTimeout(700)
  return { ctx, page, errors, requests }
}

const pageFacts = page => page.evaluate(() => ({
  text: document.body.innerText,
  sideways: document.documentElement.scrollWidth - window.innerWidth,
  bg: getComputedStyle(document.body).backgroundColor,
  buttons: [...document.querySelectorAll('button, [role=button], a[href]')].filter(b => b.offsetParent).length,
}))

try {
  // 1. every page x every view
  for (const [role, paths] of Object.entries(PAGES)) {
    if (!PAGE_PASS || (ROLES && !ROLES.includes(role))) continue
    for (const path of paths) {
      if (ONLY && !ONLY.includes(path)) continue
      for (const view of VIEWS) {
        const { ctx, page, errors, requests } = await open(view, path)
        const f = await pageFacts(page)
        const name = `${role}${path.replace(/[/?=]/g, '_')}-${view.tag}`
        await page.screenshot({ path: join(SHOTS, `${name}.png`) }).catch(() => {})
        const base = { role, path, view: view.tag }
        check({ ...base, what: 'loads with content', pass: f.text.trim().length > 40, why: `${f.text.trim().length} chars` })
        check({ ...base, what: 'no page errors', pass: errors.length === 0, why: errors.slice(0, 3).join(' | ') })
        check({ ...base, what: 'no error words on screen', pass: !ERR_TEXT.test(f.text), why: String(ERR_TEXT.exec(f.text)) })
        check({ ...base, what: 'no sideways scroll', pass: f.sideways <= 1, why: `${f.sideways}px` })
        check({ ...base, what: 'no backend calls in sample mode', pass: role === 'public' || requests.length === 0, why: requests.slice(0, 4).join(', ') })
        if (view.theme === 'dark') {
          const dark = /rgb\((\d+), (\d+), (\d+)/.exec(f.bg); const lum = dark ? (+dark[1] + +dark[2] + +dark[3]) / 3 : 255
          check({ ...base, what: 'dark theme is dark', pass: role === 'public' || lum < 90 || f.bg === 'rgba(0, 0, 0, 0)', why: f.bg })
        }
        await ctx.close()
      }
    }
  }

  // 2. every visible button, clicked once
  if (CLICKS) {
    for (const [role, paths] of Object.entries(PAGES)) {
      if (role === 'public' || (ROLES && !ROLES.includes(role))) continue
      for (const path of paths) {
        if (ONLY && !ONLY.includes(path)) continue
        for (const view of VIEWS.filter(v => v.theme === 'light')) {
          const { ctx, page, errors, requests } = await open(view, path)
          const n = Math.min(MAX_BUTTONS, await page.locator('button:visible').count())
          let clicked = 0; const broke = []
          for (let i = 0; i < n; i++) {
            const btn = page.locator('button:visible').nth(i)
            const label = ((await btn.innerText().catch(() => '')) || (await btn.getAttribute('aria-label').catch(() => '')) || `#${i}`).trim().slice(0, 40)
            if (/sign out|log out|delete my account/i.test(label)) continue
            const before = errors.length
            const ok = await btn.click({ timeout: 1500, trial: false }).then(() => true).catch(() => false)
            if (ok) clicked++
            await page.waitForTimeout(250)
            if (errors.length > before) broke.push(`${label}: ${errors[errors.length - 1]}`)
            await page.keyboard.press('Escape').catch(() => {})
            if (!page.url().startsWith(base + path.split('?')[0]) || page.url() !== base + path) {
              await page.goto(base + path, { waitUntil: 'domcontentloaded' }).catch(() => {})
              await page.waitForTimeout(400)
            }
          }
          check({ role, path, view: view.tag, what: `clicked ${clicked}/${n} buttons, no errors`, pass: broke.length === 0, why: broke.slice(0, 4).join(' | ') })
          check({ role, path, view: view.tag, what: 'buttons made no backend calls', pass: requests.length === 0, why: [...new Set(requests)].slice(0, 5).join(', ') })
          await ctx.close()
        }
      }
    }
  }
} finally {
  await browser.close(); await server.close()
  const summary = { ran: new Date().toISOString(), checks: results.length, failed: fail.length }
  writeFileSync(join(OUT, `sweep${ROLES ? '-' + ROLES.join('-') : ''}${PAGE_PASS ? '' : '-clicks'}.json`), JSON.stringify({ summary, fail, results }, null, 1))
  console.log(JSON.stringify(summary))
  process.exitCode = fail.length ? 1 : 0
}
