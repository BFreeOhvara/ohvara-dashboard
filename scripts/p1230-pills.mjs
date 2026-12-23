// P1230 — which pill rows are stretched wider than their words, on every page, desktop + phone. node scripts/p1230-pills.mjs
import { chromium } from 'playwright'
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 58000).unref()
const base = 'http://localhost:5230'
const AG = ['/template/team?teammember=house']
const AD = []
const FU = ['', '/pay', '/settings', '/servicing', '/schedule', '/pipeline'].map(x => `/template/fulfillment${x}`)
const urls = [...AG, ...AD, ...FU], out = new Map()
const b = await chromium.launch()
const jobs = [['desktop', 1440, 900], ['phone', 375, 812]].flatMap(v => [0, 1].map(k => [v, urls.filter((_, i) => i % 2 === k)]))
await Promise.all(jobs.map(async ([[v, w, h], list]) => { const p = await b.newPage({ viewport: { width: w, height: h } }); p.setDefaultTimeout(9000)
  for (const u of list) { try { await p.goto(base + u, { waitUntil: 'load' }) } catch { console.log('no load', v, u); continue } await p.waitForSelector('.tp-app,.ma,.adm,.fs', { timeout: 8000 }).catch(() => {}); await p.waitForTimeout(700)
    let r = await p.evaluate(() => [...document.querySelectorAll('[role="tablist"],[role="radiogroup"],.fx-ptabs')].filter(e => e.offsetWidth && e.children.length > 1).map(e => { const k = [...e.children].map(c => c.getBoundingClientRect()).filter(x => x.width); const c = getComputedStyle(e); return { n: e.getAttribute('aria-label'), c: e.className, w: e.offsetWidth, spare: Math.round(e.getBoundingClientRect().right - Math.max(...k.map(x => x.right)) - parseFloat(c.paddingRight)), bg: c.backgroundColor !== 'rgba(0, 0, 0, 0)' } }).filter(x => x.spare > 12 && x.bg))
    for (const x of r) { const key = `${v} | ${x.n} | ${x.c}`; if (!out.has(key)) out.set(key, `${key} | ${x.w}px, ${x.spare}px empty | ${u}`) }
    if (!(await p.$('.tp,.ma,.adm,.fs'))) console.log('empty page', v, u) } }))
console.log([...out.values()].join('\n') || 'none stretched'); await b.close()
