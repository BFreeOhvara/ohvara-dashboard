// scratch: Submit a deal with and without Pay, on the sample portal
import { chromium } from 'playwright'
import { fits } from './p1243-lib.mjs'
const OUT = process.argv[2], base = 'http://localhost:4311'; setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 100000)
const b = await chromium.launch(); let n = 0, bad = 0; const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, JSON.stringify(m)?.slice(0, 500)) } }
const open = async (w, theme, q) => { const phone = w < 768, c = await b.newContext({ viewport: { width: w, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, timezoneId: 'America/Chicago' }), p = await c.newPage(); p.setDefaultTimeout(12000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message)); await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme); await p.goto(base + q); return p }
const carrier = async (p, name) => { await p.locator('#sd-form .tp-field:has(> span:text-is("Carrier")) button').first().click(); await p.waitForTimeout(250); const s = p.locator('input[placeholder*="earch"], [role="combobox"] input, .tp-sel-pop input').last(); if (await s.count()) await s.fill(name); await p.waitForTimeout(250); await p.locator('[role="option"]').filter({ hasText: name }).first().click(); await p.waitForTimeout(500) }
const items = async p => { await p.locator('[data-deal-products] button').first().click(); await p.waitForTimeout(300); const l = await p.locator('[role="option"]').allInnerTexts(); return l.map(x => x.trim()) }
for (const [w, theme] of [[390, 'dark'], [1440, 'light']]) {
  const at = `${w} ${theme}`, p = await open(w, theme, w < 768 ? '/template/m?deals=on&pay=on' : '/template?deals=on&pay=on')
  if (!await p.locator('[data-submit-deal]').count()) await p.goto(`${base}/template?deals=on&pay=on`)
  await p.locator('[data-submit-deal]').first().click(); await p.waitForSelector('#sd-form')
  ok(`${at}: no carrier yet, no product row`, await p.locator('[data-deal-products]').count() === 0)
  await carrier(p, 'Mutual of Omaha'); await p.waitForSelector('[data-deal-products]'); let l = await items(p); ok(`${at}: only that carrier’s products`, l.length === 3 && l.some(x => /Living Plan Level/.test(x)), l)
  await p.locator('[role="option"]').filter({ hasText: 'Living Plan Level' }).first().click(); await p.waitForTimeout(250); ok(`${at}: it’s picked`, /Living Plan Level/.test(await p.locator('[data-deal-products]').innerText()))
  if (OUT) await p.screenshot({ path: `${OUT}/deal-${w}.png` }); const r = await p.evaluate(() => { const f = document.querySelector('#sd-form'); return { side: f.scrollWidth - f.clientWidth, page: document.documentElement.scrollWidth - innerWidth } }); ok(`${at}: fits`, r.side <= 1 && r.page <= 1, r)
  await carrier(p, 'Foresters'); await p.waitForTimeout(400); let t = await p.locator('[data-deal-products]').innerText(); ok(`${at}: another carrier clears a product that isn’t on its list`, !/Living Plan/.test(t) && /Pick a Foresters product/.test(t), t)
  await p.getByText('Add the policy number').click(); ok(`${at}: more is only the number now`, await p.locator('#sd-form .tp-field:has(> span:text-is("Product"))').count() === 0 && await p.locator('[data-deal="number"]').count() === 1)
  await carrier(p, 'Banner Life').catch(() => carrier(p, 'Prudential')); await p.waitForTimeout(500); ok(`${at}: a carrier outside the grid keeps the everyday list`, await p.locator('[data-deal-products]').count() === 0 && await p.locator('#sd-form .tp-field:has(> span:text-is("Product"))').count() === 1)
  ok(`${at}: no errors`, !p.errs.length, p.errs); await p.context().close()
}
const p = await open(1440, 'dark', '/template?deals=on&pay=off'); await p.locator('[data-submit-deal]').first().click(); await p.waitForSelector('#sd-form'); await carrier(p, 'Mutual of Omaha'); ok('Pay off: the form is as it was', await p.locator('[data-deal-products]').count() === 0 && await p.getByText('Add more: product, policy number').count() === 1)
await b.close(); console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
