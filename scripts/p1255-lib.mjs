// P1255 — open the sample portal at any size and theme. BASE = a running dev server or a build served as files.
import { chromium } from 'playwright'
export const BASE = process.env.BASE || 'http://127.0.0.1:5255'
export async function start() {
  const b = await chromium.launch()
  const open = async (path, { w = 390, theme = 'light' } = {}) => {
    const c = await b.newContext({ viewport: { width: w, height: w < 800 ? 844 : 900 }, isMobile: w < 800, hasTouch: w < 800, timezoneId: 'America/Chicago' })
    await c.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* private mode */ } }, theme)
    const p = await c.newPage(); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); p.setDefaultTimeout(9000)
    await p.goto(BASE + path, { waitUntil: 'load' }); await p.waitForSelector('.tp-app, .ma', { timeout: 60000 }); await p.waitForTimeout(1200)
    return p
  }
  return { b, open }
}
// Anything that sticks out past the screen, and every element wider than its own box.
export const sides = p => p.evaluate(() => ({
  page: document.documentElement.scrollWidth - document.documentElement.clientWidth,
  out: [...document.querySelectorAll('body *')].filter(e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && (r.right > innerWidth + 1 || r.left < -1) && getComputedStyle(e).position !== 'fixed' }).slice(0, 8).map(e => `${e.tagName}.${String(e.className?.baseVal ?? e.className).slice(0, 40)} ${Math.round(e.getBoundingClientRect().left)}-${Math.round(e.getBoundingClientRect().right)}`),
}))
