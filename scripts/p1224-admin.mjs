// P1224 — the admin's switch, and the Remove button's colours. node scripts/p1224-admin.mjs <outDir> <base>
import { chromium } from 'playwright'
const [OUT, base] = process.argv.slice(2)
const b = await chromium.launch()
const lum = c => { const v = c.match(/[\d.]+/g).slice(0, 3).map(Number).map(x => x / 255).map(x => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2] }
for (const theme of ['light', 'dark']) {
  const p = await b.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 }); p.setDefaultTimeout(15000)
  await p.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme)
  await p.goto(`${base}/template/team?agency=house&tab=tracker&athena=1`); await p.waitForSelector('[data-ask]')
  await p.fill('.at-form textarea', 'Remove Tasha'); await p.click('.at-send'); await p.waitForSelector('[data-yes]'); await p.waitForTimeout(700)
  const s = await p.$eval('[data-yes]', e => { const c = getComputedStyle(e); return { color: c.color, bg: c.backgroundColor, h: e.getBoundingClientRect().height, text: e.textContent } })
  console.log(theme, JSON.stringify(s), 'lum', lum(s.color).toFixed(2)); await p.locator('[data-card=confirm]').screenshot({ path: `${OUT}/8-remove-${theme}.png` }); await p.close()
}
const a = await b.newPage({ viewport: { width: 1280, height: 900 } }); a.setDefaultTimeout(20000)
await a.goto(`${base}/preview/admin/agents`).catch(() => {}); await a.waitForTimeout(2500); console.log(a.url(), (await a.textContent('body')).slice(0, 80))
await a.click('[role=tab]:has-text("Tracker")'); await a.waitForTimeout(900)
const gear = a.locator('[aria-label*="ettings"]').last(); if (await gear.count()) { await gear.click(); await a.waitForTimeout(900) }
const sec = a.locator('[data-athena-admin]'); console.log('admin section', await sec.count(), await sec.count() ? (await sec.innerText()).replace(/\n/g, ' / ') : ''); if (await sec.count()) await sec.screenshot({ path: `${OUT}/9-admin.png` })
await b.close()
