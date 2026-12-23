// P1230: measures Team, Tracker and the shared bar on the sample portal. node scripts/p1230-check.mjs [width]
import { chromium } from 'playwright'
const base = 'http://localhost:5230', W = Number(process.argv[2] || 375), phone = W < 768
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: W, height: phone ? 812 : 900 }, isMobile: phone, hasTouch: phone })
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load|net::/.test(m.text()) && errs.push(m.text().slice(0, 300)))
const over = () => p.evaluate(() => {
  const w = innerWidth, out = []
  for (const e of document.querySelectorAll('.t59 *, .t30-sheet *')) { const r = e.getBoundingClientRect(); if (r.width && r.right > w + 1 && !e.closest('[data-view-list],.ag-vh')) out.push(`${e.className?.baseVal ?? e.className}:${Math.round(r.right)}`) }
  const cut = [...document.querySelectorAll('.t30-nums dd,.t30-nums dt,.t30-line span,.t30-r span,.t30t-r span,.t30t-sw b,.t30t-sw span,.t30t-counts button')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.clientWidth).map(e => `${e.className || e.tagName}:${e.textContent.slice(0, 24)}`)
  return { side: document.documentElement.scrollWidth - w, over: out.slice(0, 6), cut: cut.slice(0, 8) }
})
for (const [n, q] of [['agents', ''], ['tracker', '&tab=tracker'], ['board', '&tab=board'], ['recruiting', '&tab=recruiting']]) {
  await p.goto(`${base}/template/team?agency=house${q}`, { waitUntil: 'load' }); await p.waitForSelector(phone ? '[data-team-line]' : '[data-team-stats]', { timeout: 12000 }); await p.waitForTimeout(900)
  console.log(n, JSON.stringify(await over()), await p.evaluate(() => { const s = document.querySelector('[data-team-line],[data-team-stats]').getBoundingClientRect(); return `stats y=${Math.round(s.top)} h=${Math.round(s.height)} rows=${document.querySelectorAll('.t30-r:not(.is-h),.t30t-r:not(.is-h)').length}` }))
  await p.screenshot({ path: `qa/p1230/new-${n}-${W}.png` })
}
console.log('errors', errs.length, [...new Set(errs)].slice(0, 5)); await b.close()
