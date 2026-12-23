// P1244: measures the Team page on the sample portal. node scripts/p1244-check.mjs <width> [light|dark]
import { chromium } from 'playwright'
const base = 'http://localhost:5244', W = Number(process.argv[2] || 360), phone = W < 768, theme = process.argv[3] || 'light'
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: W, height: phone ? 780 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })
await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load|net::/.test(m.text()) && errs.push(m.text().slice(0, 300)))
const over = () => p.evaluate(() => {
  const w = innerWidth, out = []
  for (const e of document.querySelectorAll('.t59 *, .tp-sheet *')) { const r = e.getBoundingClientRect(); if (r.width && r.right > w + 1 && !e.closest('[data-view-list],.ag-vh')) out.push(`${e.className?.baseVal ?? e.className}:${Math.round(r.right)}`) }
  const cut = [...document.querySelectorAll('.t30-nums dd,.t30-line span,.t30t-r span,.t30t-sw b,.t30t-sw span,.t30t-counts button,.t44-nums td')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.clientWidth).map(e => `${e.className || e.tagName}:${e.textContent.slice(0, 24)}`)
  return { side: document.documentElement.scrollWidth - w, over: out.slice(0, 6), cut: cut.slice(0, 8) }
})
const open = async (q, wait = '.t44') => { await p.goto(`${base}/template/team?agency=house${q}`, { waitUntil: 'load' }); await p.waitForSelector(wait, { timeout: 15000 }); await p.waitForTimeout(700) }
const shot = n => p.screenshot({ path: `qa/p1244/${n}-${W}-${theme}.png` })
const facts = () => p.evaluate(() => {
  const y = s => Math.round(document.querySelector(s)?.getBoundingClientRect().top ?? -1)
  const ids = [...document.querySelectorAll('.t30t-r[data-person]')].map(e => e.dataset.person)
  return { order: ['.t30-top', '[data-team-line],[data-team-stats]', '.t65-tabs', '.t44'].map(y), people: document.querySelector('.t44')?.dataset.people, view: document.querySelector('.t44')?.dataset.view, rows: ids.length, dup: ids.length - new Set(ids).size, tabs: [...document.querySelectorAll('[data-view-tab]')].map(e => e.innerText.replace(/\n/g, ' ')), badge: [...document.querySelectorAll('.t65-tabs [role=tab]')].map(e => e.innerText.replace(/\n/g, ' ')).join(' | '), spark: document.querySelectorAll('polyline').length, tracker: /tracker/i.test(document.body.innerText) }
})
for (const [n, q] of [['agents', ''], ['c4', '&crowd=4'], ['c20', '&crowd=20'], ['c80', '&crowd=80'], ['board', '&tab=board'], ['recruit', '&tab=recruiting']]) {
  const list = !['board', 'recruit'].includes(n)
  await open(q, list ? '.t44' : '.t65-tabs'); const f = await facts()
  if (list) for (const v of ['new', 'lic']) { await p.click(`[data-view-tab=${v}]`); await p.waitForTimeout(250); console.log(n, v, JSON.stringify(await over()), `rows ${await p.locator('.t30t-r[data-person]').count()}`); if (n === 'agents') await shot(`agents-${v}`) }
  else { console.log(n, JSON.stringify(await over())); await shot(n) }
  console.log('  ', JSON.stringify(f))
}
console.log('errors', errs.length, [...new Set(errs)].slice(0, 5)); await b.close()
