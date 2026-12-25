// P1250 — the old policy card in a real browser, on sample data: Clients with and without Servicing, one client, and a sale from the
// call sheet. 390 and 1440 wide, light and dark.   node scripts/p1250-walk.mjs <built folder> <pictures folder>
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
const [DIST, OUT] = process.argv.slice(2), PORT = 5250, base = `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 170000)
mkdirSync(OUT, { recursive: true })
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((q, s) => { let f = join(DIST, new URL(q.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 500)) } }
const b = await chromium.launch()
async function walk(W, theme) {
  const phone = W < 768, at = `${W}-${theme}`, today = new Date().toLocaleDateString('en-CA')
  const c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(7000)
  await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  p.on('pageerror', e => errs.push(e.message))
  const text = s => p.locator(s).first().innerText()
  const shot = async (k, el) => {
    await p.waitForTimeout(400)
    const r = await p.evaluate(() => { const vis = e => e.offsetParent && e.getBoundingClientRect().height > 0, all = s => [...document.querySelectorAll(s)].filter(vis)
      const lum = v => { const [r, g, b] = v.map(x => { x /= 255; return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4 }); return 0.2126 * r + 0.7152 * g + 0.0722 * b }
      const cv = document.createElement('canvas').getContext('2d', { willReadFrequently: true }), rgb = (over, col) => { cv.clearRect(0, 0, 1, 1); for (const x of [...over, col]) { cv.fillStyle = x; cv.fillRect(0, 0, 1, 1) } return [...cv.getImageData(0, 0, 1, 1).data].slice(0, 3) }
      const behind = e => { const l = []; for (let x = e; x; x = x.parentElement) l.unshift(getComputedStyle(x).backgroundColor); return l }
      return { side: document.documentElement.scrollWidth - innerWidth, cut: all('.o50 *, .o50-box > *').filter(e => e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline').map(e => e.className), out: all('.o50 *').filter(e => { const c = e.closest('.o50').getBoundingClientRect(), q = e.getBoundingClientRect(); return q.right > c.right + 1 || q.left < c.left - 1 }).map(e => e.className || e.tagName),
        small: all('.o50 button, .o50 a, .o50 input').filter(e => e.getBoundingClientRect().height < 39.5).map(e => e.innerText || e.type), dim: all('.o50 b, .o50 small, .o50 span, .o50 p').filter(e => [...e.childNodes].some(t => t.nodeType === 3 && t.textContent.trim())).map(e => { const bg = rgb(behind(e), 'transparent'), fg = rgb(behind(e), getComputedStyle(e).color), [x, y] = [lum(bg), lum(fg)].sort((a, b) => b - a); return [e.innerText.slice(0, 20), Math.round((x + 0.05) / (y + 0.05) * 10) / 10] }).filter(x => x[1] < 4.5) } })
    ok(`${at} ${k}: fits, big enough to tap, easy to read`, r.side <= 1 && !r.cut.length && !r.out.length && !r.small.length && !r.dim.length, r)
    await (el ? p.locator(el).first() : p).screenshot({ path: `${OUT}/${k}-${at}.png` })
  }
  const card = id => `[data-old-id="${id}"]`, open = q => p.goto(`${base}/template/clients${q}`)

  // nothing for anyone without one
  await open(''); await p.waitForTimeout(1200); ok(`${at} no old policy: nothing extra`, await p.locator('[data-old-list], [data-old]').count() === 0)
  // from the bell, with Servicing
  await open('?old=1&products=servicing,leads'); await p.waitForSelector('[data-old-list]')
  let t = await text(card('o1')); ok(`${at} OK: says so, their number and hours`, /Rosa Marin/.test(t) && /OK to cancel now/.test(t) && /Call Globe Life with your client on the line/.test(t) && /Mon–Fri 7:30 AM–4:30 PM CT/.test(t) && /Servicing, our team makes this call/.test(t), t)
  ok(`${at} the call goes to the old carrier`, await p.locator(`${card('o1')} [data-old-call]`).getAttribute('href') === 'tel:+18007426787')
  t = await text(card('o3')); ok(`${at} declined: don’t cancel`, /don’t cancel\n/.test(t) && /was declined/.test(t) && /still need the old one/.test(t) && await p.locator(`${card('o3')} [data-old-done]`).count() === 0, t)
  ok(`${at} what waits is folded`, /Waiting for the new one to be paid \(2\)/.test(await text('[data-old-fold=wait]')) && await p.locator(card('o2')).count() === 0); ok(`${at} settled ones aren’t listed`, await p.locator(card('o5')).count() === 0); await shot('1-list', '[data-old-list]')
  await p.click('[data-old-fold=wait] button'); t = await text(card('o2')); ok(`${at} don’t cancel yet`, /don’t cancel yet/.test(t) && /Waiting for the new one to be paid/.test(t), t)
  await p.click(`${card('o2')} [data-old-paid]`); await p.waitForSelector('[data-old-form=paid]'); ok(`${at} the day is today unless they change it`, await p.inputValue('[data-old-cleared]') === today); await shot('2-paid', card('o2'))
  await p.click('[data-old-form=paid] [type=submit]'); await p.waitForTimeout(500); ok(`${at} paid without issued: asked for it`, await p.locator(`${card('o2')}[data-old=wait]`).count() === 1)
  await p.fill('[data-old-issued]', today); await p.click('[data-old-form=paid] [type=submit]'); await p.waitForSelector(`${card('o2')}[data-old=ok]`); ok(`${at} both: OK to cancel now`, true)
  await p.click(`${card('o2')} [data-old-done]`); await p.waitForSelector('[data-old-form=done]'); await p.click('[data-old-form=done] [type=submit]'); await p.waitForSelector(card('o2'), { state: 'detached' }); ok(`${at} cancelled: off the list`, true)
  await p.click('[data-old-fold=wait] button').catch(() => {}); if (!await p.locator(card('o6')).count()) await p.click('[data-old-fold=wait] button')
  await p.click(`${card('o6')} [data-old-more]`); await p.waitForSelector('[data-old-menu]'); await shot('3-more', card('o6')); await p.click(`${card('o6')} >> text=New one declined`); await p.waitForSelector(`${card('o6')}[data-old=bad]`); ok(`${at} a tap says it was declined`, true)
  await p.click(`${card('o6')} [data-old-more]`); await p.click(`${card('o6')} >> text=Already cancelled`); await p.waitForSelector('[data-old-form=done]'); ok(`${at} cancelled too soon: a plain warning`, /no cover right now/.test(await text('[data-old-form=done]')))
  await p.click(`${card('o6')} [data-old-more]`); await p.click(`${card('o6')} >> text=They’re keeping it`); await p.waitForSelector(card('o6'), { state: 'detached' }); ok(`${at} keeping it: off the list`, true)
  await p.click('[data-old-fold=ours] button'); t = await text(card('o4')); ok(`${at} with Servicing it’s our team’s, no call button`, /Our team makes this call/.test(t) && await p.locator(`${card('o4')} [data-old-call], ${card('o4')} [data-old-done]`).count() === 0, t)
  // on the client
  await p.goto(`${base}/template/clients/sample-client-2?old=on&products=servicing,leads`); await p.waitForSelector(card('o5')); t = await text(card('o5')); ok(`${at} on the client: done, with the date, by our team`, /Old policy cancelled \w{3} \d+/.test(t) && /Our team made the call/.test(t) && await p.locator(`${card('o5')} button`).count() === 0, t)
  await p.goto(`${base}/template/clients/sample-client-4?old=on&products=servicing,leads`); await p.waitForSelector(card('o4')); await p.locator(card('o4')).scrollIntoViewIfNeeded(); await shot('4-client'); ok(`${at} only this client’s`, await p.locator('[data-old-set] [data-old]').count() === 1)
  await p.click(`${card('o4')} [data-old-more]`); await p.click(`${card('o4')} >> text=They’re keeping it`); await p.waitForSelector(`${card('o4')}[data-old=kept]`); await p.click('[data-old-again]'); await p.waitForSelector(`${card('o4')}[data-old=ok]`); ok(`${at} changed their mind, and back`, true)
  // without Servicing
  await p.goto(`${base}/template/clients?old=1&products=leads`); await p.waitForSelector('[data-old-list]'); ok(`${at} without Servicing: the list still shows`, /OK to cancel now/.test(await text(card('o1')))); await shot('5-no-servicing')
  // a sale from the call sheet
  await p.goto(`${base}/template/leads`); await p.waitForSelector('[data-sheet-tools]'); await p.waitForTimeout(400)
  const cs = p.locator('.cs'), f = k => cs.locator(`[data-f="${k}"]`), pick = async (box, name) => { await box.locator('button').first().click(); await p.locator('.fx-sel-layer input, [role="listbox"] input, .fx-sel-find input').first().fill(name); await p.locator('[role="option"]', { hasText: name }).first().click() }
  await p.locator('[data-sheet-tools] button').first().click(); await cs.waitFor(); if (!await f('name').count()) await cs.getByText('New call').last().click()
  await f('name').locator('input').fill('Gus Reed'); await f('phone').locator('input').first().pressSequentially('4045550199', { delay: 1 }); await f('replacing').getByText('Yes', { exact: true }).click(); await pick(f('old_carrier'), 'Globe Life')
  ok(`${at} nothing said until they pick Cancel it`, await p.locator('[data-old-wait]').count() === 0); await f('old_plan').getByText('Cancel it').click(); await p.waitForSelector('[data-old-wait]'); ok(`${at} the sheet tells them not yet`, /Tell them not to cancel yet/.test(await text('[data-old-wait]')))
  await cs.locator('[data-sheet-sold]').click(); await cs.locator('[data-sold-ap]').fill('1176'); await pick(cs.locator('.tp-field', { hasText: 'Carrier' }).first(), 'Transamerica'); await cs.locator('[data-sold-draft]').fill(today); await cs.getByText('Approved', { exact: true }).click(); await cs.locator('[data-sold-save]').click()
  await cs.locator('[data-old=wait]').waitFor(); ok(`${at} sold: the card is right there`, /don’t cancel yet/.test(await cs.locator('[data-old]').innerText())); await cs.locator('[data-old]').scrollIntoViewIfNeeded(); await shot('6-sheet')
  await cs.locator('[data-old-more]').click(); await cs.getByText('Add another old policy').click(); await pick(cs.locator('[data-old-form=add] .tp-field').first(), 'Gerber Life'); await cs.locator('[data-old-number]').fill('GB-1'); await shot('7-add', '.cs [data-old]'); await cs.locator('[data-old-form=add] [type=submit]').click(); await p.waitForFunction(() => document.querySelectorAll('.cs [data-old]').length === 2); ok(`${at} two old policies, a card each`, true)
  await cs.locator('[data-old-paid]').first().click(); await cs.locator('[data-old-issued]').fill(today); await cs.locator('[data-old-form=paid] [type=submit]').click(); await p.waitForFunction(() => document.querySelectorAll('.cs [data-old=ok]').length === 2); ok(`${at} one payment, both OK`, true)
  ok(`${at} no errors`, !errs.length, errs); await c.close()
}
for (const pair of [[[390, 'light'], [1440, 'dark']], [[390, 'dark'], [1440, 'light']]]) await Promise.all(pair.map(([w, t]) => walk(w, t).catch(async e => ok(`${w}-${t}`, false, e.message.split('\n').slice(0, 3).join(' ')))))
await b.close(); console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
