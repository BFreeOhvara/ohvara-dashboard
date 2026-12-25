// P1237 — the screens in a real browser, on sample data: the admin's drawer, a leader's list and person page, an agent's own calls.
// 390 and 1440 wide, light and dark.   node scripts/p1237-walk.mjs <built folder> <pictures folder>
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
const [DIST, OUT] = process.argv.slice(2), PORT = 5237, base = `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 110000)
mkdirSync(OUT, { recursive: true })
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((q, s) => { let f = join(DIST, new URL(q.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 400)) } }
const b = await chromium.launch()
async function walk(W, theme) {
  const phone = W < 768, at = `${W}-${theme}`
  const c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, permissions: ['clipboard-read', 'clipboard-write'] })
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(7000)
  await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  p.on('pageerror', e => errs.push(e.message))
  const wide = async w => ok(`${at} ${w}: nothing runs off the side`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && ![...document.querySelectorAll('.tp-sheet, [role=dialog]')].some(d => d.scrollWidth > d.clientWidth + 1)))
  const shot = async k => { await p.waitForTimeout(450); await wide(k); await p.screenshot({ path: `${OUT}/${k}-${at}.png` }) }
  const text = s => p.locator(s).first().innerText()

  // a leader
  await p.goto(`${base}/template/team?agency=house&tab=agents&eterna=on`); await p.waitForSelector('.t44', { timeout: 9000 })
  await p.click('[data-view-tab=lic]')
  ok(`${at} the line says when`, /Eterna, updated today/.test(await text('.t30-age')))
  ok(`${at} close rate has the week’s calls`, /\d+ calls? this week/.test(await text('[data-view-list=lic]')))
  await p.locator('[data-eterna-ask]').scrollIntoViewIfNeeded(); await shot('1-leader')
  await p.click('[data-eterna-ask] button >> nth=0'); await p.waitForSelector('[data-eterna-ask]', { state: 'detached' })
  await p.click('[data-person=t3]'); await p.waitForSelector('[data-eterna-calls]')
  const calls = await text('[data-eterna-calls]')
  ok(`${at} a person’s calls`, /Last 7 days/i.test(calls) && /Goal 15%/.test(calls) && /AP per call/i.test(calls) && /Hours on/i.test(calls) && /updated today/.test(calls), calls)
  await p.locator('[data-eterna-calls]').scrollIntoViewIfNeeded(); await shot('2-person')
  // without the door nothing is different
  await p.goto(`${base}/template/team?agency=house&tab=agents`); await p.waitForSelector('.t44')
  ok(`${at} off: the page is as it was`, await p.locator('[data-eterna-ask]').count() === 0 && /Eterna data as of/.test(await text('.t30-age')) && !/this week/.test(await text('.t44')))
  // an agent
  await p.goto(`${base}/template/team?teammember=house&eterna=on`); await p.waitForSelector('[data-eterna-calls]', { timeout: 15000 }).catch(() => ok(`${at} an agent’s own calls`, false))
  await shot('3-agent')
  await p.goto(`${base}/template/team?teammember=house`); await p.waitForSelector('[data-team-view=member]'); await p.waitForTimeout(400); ok(`${at} none sent yet: nothing extra`, await p.locator('[data-eterna-calls]').count() === 0)
  // the admin, from the bell
  await p.goto(`${base}/preview/admin/agents?tab=tracker&eterna=1`)
  await p.waitForSelector('[data-eterna-admin]', { timeout: 15000 }).catch(async () => ok(`${at} admin drawer opens`, false, [p.url(), (await p.locator('body').innerText()).slice(0, 200)]))
  if (await p.locator('[data-eterna-admin]').count()) {
    await p.waitForSelector('[data-eterna-run=waiting]'); await shot('4-admin')
    await p.click('[data-eterna-run=odd] [data-eterna-save]'); ok(`${at} an odd one asks twice`, /Yes, save it/.test(await text('[data-eterna-run=odd]'))); await p.click('[data-eterna-run=odd] [data-eterna-skip]')
    await p.click('[data-eterna-run=waiting] [data-eterna-save]'); await p.waitForSelector('[data-eterna-run]', { state: 'detached' })
    await p.click('[data-eterna-refresh]'); await p.waitForFunction(() => /1 left today/.test(document.body.innerText)); ok(`${at} refresh counts down`, true)
    await p.click('[data-eterna-text]'); ok(`${at} instructions copied`, /You are Eterna Watcher/.test(await p.evaluate(() => navigator.clipboard.readText())))
    await p.click('[data-eterna-newkey]'); await p.click('text=Yes, new key'); await p.waitForSelector('[data-eterna-key]'); await p.click('text=Earlier updates'); await p.locator('[data-eterna-key]').scrollIntoViewIfNeeded(); await shot('5-key')
    await p.click('[data-eterna-undo] >> nth=0'); await p.click('text=Yes, undo'); await p.waitForSelector('[data-run=undone]'); ok(`${at} undo`, true)
    await p.click('text=Not on the Agents page'); ok(`${at} the others`, /Harper Quill/.test(await text('[data-eterna-others]'))); await wide('open lists')
    await p.keyboard.press('Escape'); await p.waitForSelector('[data-eterna-admin]', { state: 'detached' }); ok(`${at} closes, and the address forgets it`, !/eterna=/.test(p.url()), p.url())
  }
  ok(`${at} no errors`, !errs.length, errs); await c.close()
}
const all = [[390, 'light'], [390, 'dark'], [1440, 'light'], [1440, 'dark']]
await Promise.all(all.map(([w, t]) => walk(w, t).catch(async e => ok(`${w}-${t}`, false, e.message))))
await b.close(); console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
