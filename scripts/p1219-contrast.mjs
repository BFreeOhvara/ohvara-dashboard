// P1219 — dark-mode contrast sweep: every sample page of every role, desktop 1440 + phone 390, light and dark.
// For each visible text run and each icon (svg), the foreground is measured against the background it actually sits
// on (ancestor background colours composited down to the page). An item that reads in light (>= 3:1) but not in dark
// (< 2:1 icons, < 3:1 text) is a theme bug: a hard-coded dark colour or a light-only token. Mocked backend, no live calls.
//   node scripts/p1219-contrast.mjs [outDir]          (default qa/p1219; writes contrast.json, exits 1 on a hit)
//   SHOTS=1 also saves <page>-<view>.png for the views listed in SHOT_PAGES.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1219'
mkdirSync(OUT, { recursive: true })
const SB = 'https://mock.supabase.co'
const PORT = Number(process.env.PORT) || 5900 + Math.floor(Math.random() * 90)
const SHOTS = process.env.SHOTS === '1'

const PAGES = [
  '/template?products=none&dialer=none', '/template', '/template/leads', '/template/leads?tab=outreach',
  '/template/team?agency=active', '/template/team?agency=house&tab=recruit', '/template/team?agency=active&tab=board', '/template/billing',
  '/template/calendar', '/template/clients', '/template/submit', '/template/messages', '/template/activity',
  '/template/settings', '/template/more', '/template/welcome',
  '/template/fulfillment', '/template/fulfillment/calendar', '/template/fulfillment/pipeline', '/template/fulfillment/pay',
  '/template/fulfillment/messages', '/template/fulfillment/settings',
  '/preview/admin', '/preview/admin/agents', '/preview/admin/billing', '/preview/admin/inbounds', '/preview/admin/messages',
  '/preview/admin/settings?tab=people', '/preview/admin/numbers',
]
const ONLY = process.env.ONLY ? process.env.ONLY.split(',') : null
const VIEWS = [
  { tag: '1440', w: 1440, h: 900 },
  { tag: '390', w: 390, h: 844, phone: true },
]

process.env.VITE_SUPABASE_URL = SB
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: PORT, strictPort: true, fs: { strict: false }, hmr: false }, logLevel: 'error' })
await server.listen()
const base = `http://localhost:${PORT}`
const browser = await chromium.launch({ args: ['--hide-scrollbars'] })

// In-page: every visible text run / icon with its fg, composited bg and contrast ratio, keyed so light and dark match up.
function scan() {
  const parse = s => {
    const c = /color\(srgb ([\d.e-]+) ([\d.e-]+) ([\d.e-]+)(?: \/ ([\d.e-]+))?\)/.exec(s || '')
    if (c) return [c[1] * 255, c[2] * 255, c[3] * 255, c[4] == null ? 1 : +c[4]]
    const m = /rgba?\(([\d.]+),\s*([\d.]+),\s*([\d.]+)(?:,\s*([\d.]+))?/.exec(s || ''); return m ? [+m[1], +m[2], +m[3], m[4] == null ? 1 : +m[4]] : null
  }
  const over = (top, bot) => { const a = top[3]; return [0, 1, 2].map(i => top[i] * a + bot[i] * (1 - a)).concat(1) }
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4 }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]) }
  const ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05) }
  const dark = document.documentElement.getAttribute('data-theme') !== 'light'
  const pageBg = dark ? [13, 14, 13, 1] : [230, 232, 227, 1]
  const bgOf = el => {
    const layers = []
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const c = parse(getComputedStyle(e).backgroundColor)
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 0.99) break }
    }
    let acc = pageBg
    for (let i = layers.length - 1; i >= 0; i--) acc = over(layers[i], acc)
    return acc
  }
  const visible = el => {
    const r = el.getBoundingClientRect()
    if (r.width < 4 || r.height < 4 || r.bottom < 0 || r.top > innerHeight * 3) return false
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const s = getComputedStyle(e)
      if (s.display === 'none' || s.visibility === 'hidden' || +s.opacity < 0.2) return false
    }
    return true
  }
  const keyOf = el => {
    const parts = []
    for (let e = el, i = 0; e && e.nodeType === 1 && i < 4; e = e.parentElement, i++) {
      const cls = (typeof e.className === 'string' ? e.className : e.className?.baseVal || '').split(/\s+/).filter(c => c && !/^lucide-|^is-(on|leaving)/.test(c)).slice(0, 2).join('.')
      parts.unshift(e.tagName.toLowerCase() + (cls ? '.' + cls : ''))
    }
    return parts.join('>')
  }
  const out = []
  const seen = new Map()
  const push = (el, kind, fg, text) => {
    const bg = bgOf(el.closest('svg') ? el.closest('svg').parentElement : el)
    if (!fg || fg[3] < 0.05) return
    const f = over(fg, bg)
    const r = ratio(f, bg)
    const key = kind + '|' + keyOf(el) + '|' + (text || '').slice(0, 24)
    const n = (seen.get(key) || 0) + 1; seen.set(key, n)
    out.push({ key: key + '#' + n, kind, text: (text || '').slice(0, 40), r: Math.round(r * 100) / 100, fg: f.map(Math.round).slice(0, 3), bg: bg.map(Math.round).slice(0, 3) })
  }
  // text runs: elements with a direct non-empty text node
  for (const el of document.querySelectorAll('body *')) {
    if (el.closest('svg') || ['SCRIPT', 'STYLE', 'NOSCRIPT'].includes(el.tagName)) continue
    const t = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join('').trim()
    if (!t || !visible(el)) continue
    push(el, 'text', parse(getComputedStyle(el).color), t)
  }
  // icons: each top-level svg (lucide strokes with currentColor)
  for (const svg of document.querySelectorAll('svg')) {
    if (svg.parentElement?.closest('svg') || !visible(svg)) continue
    const shape = svg.querySelector('path,circle,line,polyline,rect,polygon') || svg
    const s = getComputedStyle(shape)
    const col = s.stroke && s.stroke !== 'none' ? s.stroke : s.fill
    const fg = parse(col) || parse(getComputedStyle(svg).color)
    if (svg.getBoundingClientRect().width > 120) continue // charts and illustrations
    push(svg, 'icon', fg, svg.getAttribute('aria-label') || svg.parentElement?.innerText?.trim()?.slice(0, 24) || '')
  }
  return out
}

async function run(view, theme, path) {
  const ctx = await browser.newContext({ viewport: { width: view.w, height: view.h }, colorScheme: theme,
    ...(view.phone ? { isMobile: true, hasTouch: true, deviceScaleFactor: 2 } : null) })
  await ctx.addInitScript(th => { localStorage.setItem('ohvara-theme', th) }, theme)
  const page = await ctx.newPage()
  await page.route(`${SB}/**`, route => route.fulfill({ status: 200, headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'content-type': 'application/json' }, body: '[]' }))
  await page.goto(base + path, { waitUntil: 'domcontentloaded' })
  await page.waitForLoadState('networkidle', { timeout: 4000 }).catch(() => {})
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await page.waitForTimeout(1200)
  const items = await page.evaluate(scan)
  if (SHOTS) await page.screenshot({ path: join(OUT, `${path.replace(/[/?=&]+/g, '_').replace(/^_/, '')}-${view.tag}-${theme}.png`) }).catch(() => {})
  await ctx.close()
  return items
}

const hits = []
let compared = 0
try {
  for (const path of PAGES) {
    if (ONLY && !ONLY.includes(path)) continue
    for (const view of VIEWS) {
      const [light, dark] = [await run(view, 'light', path), await run(view, 'dark', path)]
      const L = new Map(light.map(i => [i.key, i]))
      for (const d of dark) {
        const l = L.get(d.key)
        compared++
        const min = d.kind === 'icon' ? 2 : 3
        if (d.r < min && (!l || l.r >= 3)) hits.push({ path, view: view.tag, ...d, light: l ? l.r : null })
      }
    }
  }
} finally {
  await browser.close(); await server.close()
  writeFileSync(join(OUT, 'contrast.json'), JSON.stringify({ ran: new Date().toISOString(), compared, hits: hits.length, items: hits }, null, 1))
  console.log(JSON.stringify({ compared, hits: hits.length }))
  process.exitCode = hits.length ? 1 : 0
}
