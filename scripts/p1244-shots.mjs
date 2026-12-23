// P1244: pictures for Brayden and the flows. node scripts/p1244-shots.mjs <width> <light|dark>
import { chromium } from 'playwright'
const base = 'http://localhost:5244', W = Number(process.argv[2] || 390), phone = W < 768, theme = process.argv[3] || 'light'
const b = await chromium.launch()
const p = await b.newPage({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })
await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
const errs = []; p.on('pageerror', e => errs.push(e.message))
const go = async q => { await p.goto(`${base}/template/team?agency=house${q}`, { waitUntil: 'load' }); await p.waitForSelector('.t44', { timeout: 15000 }); await p.waitForTimeout(900) }
const shot = n => p.screenshot({ path: `qa/p1244/${n}-${W}-${theme}.png` })
await go(''); await p.click('[data-view-tab=new]'); await p.waitForTimeout(400); await shot('1-getting-licensed')
await p.click('[data-view-tab=lic]'); await p.waitForTimeout(400); await shot('2-licensed')
await p.click('[data-add-open]'); await p.waitForTimeout(500); await shot('3-add')
for (const [n, id] of [['4-person-selling', 's-ben'], ['5-person-studying', 't1'], ['6-check-this', 't18'], ['7-same-person', 'w3'], ['8-leader', 's-ana']]) { await go(`&tab=tracker&person=${id}`); await p.waitForSelector('[data-who]', { timeout: 6000 }); await p.waitForTimeout(400); await shot(n) }
console.log('theme', await p.evaluate(() => document.documentElement.dataset.theme || document.querySelector('[data-theme]')?.dataset.theme), 'errors', errs)
await b.close()
