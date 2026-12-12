// P1154 — the Settings pill-tab row must never shrink into a cut-off strip when the section scrolls.
//   node scripts/p1154-shots.mjs [outDir] [--shots]   (default qa/p1154). Sample portals only, nothing real.
// For agent, VA and admin Settings at 1920/1440/1280/390: clicks every tab, scrolls the panel to top and bottom, and
// checks the tab row is its full height (clientHeight == scrollHeight, nothing clipped) and every tab is clickable.
// Also checks every other pill/tab row on the portals' main screens. Writes checks.json; exits 1 on a failed check.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv.find((a, i) => i > 1 && !a.startsWith('--')) || 'qa/p1154'
const SHOTS = process.argv.includes('--shots')
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()

const SETTINGS = { agent: '/template/settings', va: '/template/fulfillment/settings', admin: '/preview/admin/settings' }
const OTHER = { 'agent-leads': '/template/leads', 'agent-billing': '/template/billing', 'va-pay': '/template/fulfillment/pay', 'admin-agents': '/preview/admin/agents', 'admin-billing': '/preview/admin/billing', 'admin-team': '/preview/admin/fulfillment', 'admin-ads': '/preview/admin/ads' }
const WIDTHS = [1920, 1440, 1280, 390]
const H = { 1920: 1080, 1440: 900, 1280: 800, 390: 844 }

// Every pill/tab row on the page: tabs that are visible must not be clipped vertically by their own row.
const measureRows = () => [...document.querySelectorAll('[role="tablist"], .fx-ptabs, .fs-ph-tabs, .mx-stabs, .fx-fpills')]
  .filter(e => e.offsetParent && e.getClientRects().length)
  .map(e => {
    const r = e.getBoundingClientRect()
    const tabs = [...e.querySelectorAll('[role="tab"], button, a')].filter(t => t.offsetParent)
    const tabH = Math.max(0, ...tabs.map(t => t.getBoundingClientRect().height))
    return { cls: (e.className || '').toString().slice(0, 40), h: Math.round(r.height), sh: e.scrollHeight, ch: e.clientHeight, tabH: Math.round(tabH), n: tabs.length }
  })
const rowOk = r => r.ch >= r.sh - 1 && r.h >= r.tabH

const results = []
let failed = false
for (const [role, url] of Object.entries(SETTINGS)) {
  for (const width of WIDTHS) {
    const page = await browser.newPage({ viewport: { width, height: H[width] }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
    await page.goto(base + url, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1500)
    // The Settings tab row (desktop: .fx-set .fx-ptabs; phone: the visible Settings tablist).
    const tabs = page.locator('.fx-set .fx-ptabs [role="tab"]:visible, .fx-set .fx-ptabs .fx-ptab:visible')
    let n = await tabs.count()
    const labels = []
    for (let i = 0; i < n; i++) labels.push((await tabs.nth(i).innerText()).trim())
    for (let i = 0; i < Math.max(n, 1); i++) {
      if (n) await tabs.nth(i).click({ timeout: 3000, force: true }).catch(e => errors.push(`click ${labels[i]}: ${e.message.split('\n')[0]}`))
      await page.waitForTimeout(250)
      for (const pos of ['top', 'bottom']) {
        const m = await page.evaluate(([pos, measure]) => {
          const panel = document.querySelector('.fx-set .fx-panel')
          const sc = panel && panel.scrollHeight > panel.clientHeight + 1 ? panel : document.scrollingElement
          sc.scrollTop = pos === 'top' ? 0 : sc.scrollHeight
          const rows = new Function(`return (${measure})()`)()
          const set = document.querySelector('.fx-set .fx-ptabs')
          let hit = true
          if (set) {
                        // The row is pinned at the top of the scrolling panel, so at the top AND the bottom of the scroll every
            // tab's centre must hit that tab (on screen and clickable, nothing scrolled over it).
            hit = [...set.querySelectorAll('.fx-ptab, [role="tab"]')].filter(t => t.offsetParent).every(t => {
              const r = t.getBoundingClientRect(); const el = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
              return r.top >= 0 && r.bottom <= innerHeight && !!el && (t === el || t.contains(el))
            })
          }
          // Pinned flush: once scrolled, no strip of the section shows above the row (gap between panel's inner top and row).
          const gap = set && panel && panel.scrollTop > 40 ? Math.round(set.getBoundingClientRect().top - panel.getBoundingClientRect().top - parseFloat(getComputedStyle(panel).borderTopWidth)) : null
          const bg = set ? getComputedStyle(set).backgroundColor : ''
          const opaque = !set || innerWidth < 1000 || !/\/ 0\.|rgba\([^)]*, 0\.|transparent/.test(bg)
          return { gap, opaque, bg, scrolls: !!panel && panel.scrollHeight > panel.clientHeight + 1, set: set ? { h: Math.round(set.getBoundingClientRect().height), sh: set.scrollHeight, ch: set.clientHeight } : null, rows, hit,
            overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth }
        }, [pos, measureRows.toString()])
        // Phone Settings is a list of rows, not a tab row: there only the other tab rows are checked.
        const ok = (m.set ? m.set.ch >= m.set.sh - 1 && m.set.h >= 30 && m.hit && (m.gap === null || Math.abs(m.gap) <= 1) && m.opaque : width < 768) && m.rows.every(rowOk) && m.overflowX <= 0
        if (!ok) failed = true
        results.push({ role, width, tab: labels[i] || '-', pos, ok, ...m })
        if (SHOTS && pos === 'top' && (/notif/i.test(labels[i] || '') || n === 0)) await page.screenshot({ path: join(OUT, `${role}-${width}-notifications.png`) })
        if (SHOTS && pos === 'bottom' && /notif/i.test(labels[i] || '')) await page.screenshot({ path: join(OUT, `${role}-${width}-notifications-bottom.png`) })
      }
    }
    if (errors.length) { failed = true; results.push({ role, width, ok: false, errors }) }
    await page.close()
  }
}
for (const [name, url] of Object.entries(OTHER)) {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: H[width] }, deviceScaleFactor: 1 })
    await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
    await page.goto(base + url, { waitUntil: 'networkidle' }).catch(() => {})
    await page.waitForTimeout(1500)
    for (const pos of ['top', 'bottom']) {
      const rows = await page.evaluate(([pos, measure]) => {
        for (const e of [document.scrollingElement, ...document.querySelectorAll('*')]) if (e.scrollHeight > e.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(e).overflowY)) e.scrollTop = pos === 'top' ? 0 : e.scrollHeight
        return new Function(`return (${measure})()`)()
      }, [pos, measureRows.toString()])
      const ok = rows.every(rowOk)
      if (!ok) failed = true
      results.push({ role: name, width, pos, ok, rows })
    }
    await page.close()
  }
}
writeFileSync(join(OUT, 'checks.json'), JSON.stringify(results, null, 2))
const bad = results.filter(r => !r.ok)
console.log(`${results.length - bad.length}/${results.length} ok`)
for (const r of bad.slice(0, 40)) console.log('FAIL', r.role, r.width, r.tab || '', r.pos || '', JSON.stringify(r.set || r.errors || r.rows?.filter(x => !rowOk(x))))
await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
