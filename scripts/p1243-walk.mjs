// P1243 — every state of the Pay page on sample data, five widths, light and dark, and the admin's drawer: fits, readable, big enough to
// tap, no errors, words right. BASE = a site to walk instead of a built folder (the live sample pages).
// ONLY=360,390 or ONLY=1440,admin does just those, so the parts can run side by side.
//   node scripts/p1243-walk.mjs <built folder | https://…> [pictures]
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { fits, good } from './p1243-lib.mjs'
const [WHERE, OUT] = process.argv.slice(2), LIVE = /^https?:/.test(WHERE), ONLY = process.env.ONLY?.split(','), PORT = 5245 + (parseInt(ONLY?.[0]) || 0), base = LIVE ? WHERE : `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 110000); if (OUT) mkdirSync(OUT, { recursive: true })
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const srv = LIVE ? null : createServer((q, s) => { let f = join(WHERE, new URL(q.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(WHERE, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 600)) } }
const b = await chromium.launch(), jobs = []
const page = async (w, theme, path) => {
  const phone = w < 768, c = await b.newContext({ viewport: { width: w, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, timezoneId: 'America/Chicago' }), p = await c.newPage(); p.setDefaultTimeout(9000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message))
  await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme); await p.goto(base + path); return p
}
// Measured once nothing is sliding any more.
const still = async p => { await p.waitForTimeout(120); await p.evaluate(() => Promise.race([new Promise(r => setTimeout(r, 2500)), Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})))])); await p.waitForTimeout(60); return p.evaluate(fits) }
const shut = p => p.locator('.tp-layer [aria-label="Close"].fx-x').last().click()
for (const [i, w] of [360, 390, 768, 1024, 1440].entries()) if (!ONLY || ONLY.includes(String(w))) for (const [j, mode] of ['on', 'new', 'lead', 'real'].entries()) jobs.push(async () => {
  const theme = (i + j) % 2 ? 'dark' : 'light', at = `${mode} ${w} ${theme}`, p = await page(w, theme, `/template/pay?pay=${mode}`), check = async k => { const r = await still(p); ok(`${at} ${k}: fits, readable, big enough to tap`, good(r), r); if (OUT) await p.screenshot({ path: `${OUT}/${mode}-${k}-${w}-${theme}.png` }) }
  await p.waitForSelector('[data-pay]'); await check('page')
  const paid = Number((await p.locator('[data-pay-paid]').innerText()).replace(/[^0-9.-]/g, '')), exp = Number((await p.locator('[data-pay-expected]').innerText()).replace(/[^0-9.-]/g, '')), big = Number((await p.locator('.p43-big').innerText()).replace(/[^0-9.-]/g, '')); ok(`${at}: the total is Paid and Expected`, Math.abs(big - paid - exp) < 0.01, [big, paid, exp])
  if (mode === 'new') ok(`${at}: asks for the level`, await p.locator('[data-pay-setup]').count() === 1)
  for (const v of ['Submitted', 'Drafts', 'Paid']) { const t = p.locator('.p43-views').getByText(v, { exact: true }); if (!await t.count()) { await p.locator('.p43-views button').last().click(); await p.getByText(v, { exact: true }).last().click() } else await t.click(); const tiles = await p.locator('button.p43-day').count(); ok(`${at}: ${v} has days or says it’s empty`, tiles > 0 || await p.locator('.p43-key').innerText() !== ''); await check(v.toLowerCase()) }
  if (await p.locator('button.p43-day').count()) { await p.locator('button.p43-day').first().click(); await p.waitForSelector('[data-pay-day]'); await check('day'); await shut(p); await p.waitForTimeout(300) }
  await p.click('[data-pay-how]'); await p.waitForSelector('[data-pay-howto]'); await check('how'); const t = await p.locator('[data-pay-howto]').innerText()
  ok(`${at}: overrides only for a leader, real numbers only where they’re open`, /Your overrides/.test(t) === (mode === 'lead') && /Bring in my real pay/.test(t) === (mode === 'real'), t.slice(0, 200)); await shut(p); await p.waitForTimeout(300)
  await p.click('[aria-label="Month after"]'); await p.click('[aria-label="Month after"]'); await p.click('[aria-label="Month before"]'); await p.waitForTimeout(500); await check('next'); await p.getByText('This month', { exact: true }).click(); await p.waitForTimeout(300)
  if (w > 767) { const r = await p.evaluate(() => { const t = document.querySelector('.fx-tabs').getBoundingClientRect(), x = document.querySelector('.fx-tr').getBoundingClientRect(); return { gap: x.top >= t.bottom || x.bottom <= t.top ? 0 : Math.round(x.left - t.right), cut: [...document.querySelectorAll('.fx-tabs .fx-tab')].filter(e => e.scrollWidth > e.clientWidth + 1).length } }); ok(`${at}: the top tabs clear the icons`, r.gap >= 0 && !r.cut, r) }
  ok(`${at}: no errors`, !p.errs.length, p.errs); await p.context().close()
})
for (const [w, theme] of !ONLY || ONLY.includes('admin') ? [[390, 'light'], [1440, 'dark']] : []) jobs.push(async () => {
  const at = `admin ${w} ${theme}`, p = await page(w, theme, '/preview/admin/agents?tab=tracker&eterna=on&pay=on'), check = async k => { const r = await still(p); ok(`${at} ${k}: fits, readable, big enough to tap`, good(r), r); if (OUT) await p.screenshot({ path: `${OUT}/admin-${k}-${w}-${theme}.png` }) }
  await p.locator('.t65-gear').first().click(); await p.click('[data-gear="pay"]'); await p.waitForSelector('[data-pay-admin]'); await check('drawer'); let t = await p.locator('[data-pay-admin]').innerText(); ok(`${at}: no pay on this screen`, !/estimate/i.test(t) && /How close it comes/.test(t), t.slice(0, 300))
  await p.getByRole('switch', { name: 'Let agents bring in their real pay' }).click(); await p.click('[data-pay-newkey]'); await p.waitForSelector('[data-pay-key]'); ok(`${at}: the key shows once, with where it goes`, /OHVARA_PAY_KEY/.test(await p.locator('[data-pay-key]').innerText())); await check('key')
  await p.getByRole('switch', { name: 'Let agents bring in their real pay' }).click(); await p.click('[data-pay-real-off]'); await p.waitForSelector('[data-pay-real=off]'); ok(`${at}: off asks first`, true)
  await p.locator('[data-pay-open] button[aria-label^="Who"]').click(); await p.locator('[role="option"]').first().click(); const go = p.locator('[data-pay-open] .tp-primary'); ok(`${at}: no reason, no look`, await go.isDisabled()); await p.fill('[data-pay-open] input', 'They asked about a number'); await go.click(); await p.waitForSelector('.tp-sheet [data-pay]')
  t = await p.locator('.tp-sheet').last().innerText(); ok(`${at}: somebody’s page is for looking only`, /They can see that you opened this/.test(t) && await p.locator('.tp-sheet .p43-change, .tp-sheet .p43-form, .tp-sheet [data-pay-setup]').count() === 0, t.slice(0, 300)); await check('look'); ok(`${at}: no errors`, !p.errs.length, p.errs); await p.context().close()
})
await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) { const j = jobs.shift(); try { await j() } catch (e) { ok('a walk stopped', false, e.message.split('\n').slice(0, 5).join(' ')) } } }))
await b.close(); srv?.close(); console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
