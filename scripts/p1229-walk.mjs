// P1229 — the screens in a real browser, on sample data: the admin's drawer, a leader's card, and the thumb in Athena's chat.
// node scripts/p1229-walk.mjs <built folder> <pictures folder>
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
const [DIST, OUT] = process.argv.slice(2), PORT = 5229, base = `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 100000)
mkdirSync(OUT, { recursive: true })
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((q, s) => { let f = join(DIST, new URL(q.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT, '127.0.0.1')
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 300)) } }
const b = await chromium.launch()
async function walk(W, theme) {
  const phone = W < 768, at = `${W}-${theme}`
  const c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(9000)
  await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  p.on('pageerror', e => errs.push(e.message))
  const shot = async k => { await p.waitForTimeout(400); ok(`${at} ${k}: nothing runs off the side`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1 && ![...document.querySelectorAll('.tp-sheet, [role=dialog]')].some(d => d.scrollWidth > d.clientWidth + 1))); await p.screenshot({ path: `${OUT}/${k}-${at}.png` }) }
  try {
    // the admin, from the bell
    await p.goto(`${base}/preview/admin/agents?tab=tracker&handbook=1`); await p.waitForSelector('[data-handbook-admin]', { timeout: 9000 })
    ok(`${at} changes, questions and parts`, await p.locator('[data-handbook-change]').count() === 2 && await p.locator('[data-handbook-questions] li').count() === 2 && /What Eterna Watcher knows/.test(await p.locator('[role=dialog]').innerText()) && await p.locator('[data-handbook-facts] > div').count() === 4 && await p.locator('[data-handbook-live] li').count() === 1 && await p.locator('.h29-body').count() === 0); await shot('1-admin')
    await p.click('[data-handbook-answer] >> nth=0'); await p.waitForSelector('[data-handbook-edit]'); ok(`${at} the question is there`, /How long does a release take/.test(await p.locator('[data-handbook-edit]').innerText())); await p.fill('textarea[aria-label="What Athena should know"]', 'Up to 90 days.'); await shot('2-answer')
    await p.click('[data-handbook-edit] button[type=submit]'); await p.waitForSelector('[data-handbook-admin]'); ok(`${at} answered: off the list`, await p.locator('[data-handbook-questions] li').count() === 1)
    await p.click('[data-handbook-notes]'); await p.fill('[data-handbook-admin] input[type=search]', 'receipt'); ok(`${at} finds a word`, await p.waitForFunction(() => document.querySelectorAll('.h29-body').length === 1, null, { timeout: 2000 }).then(() => true, () => false), await p.locator('.h29-body').count());
    await shot('2-notes'); await p.click('[data-handbook-undo]'); ok(`${at} Undo puts the old one back`, await p.waitForFunction(() => /Email the receipt/.test(document.querySelector('.h29-body')?.innerText || '') || !document.querySelector('[data-handbook-undo]'), null, { timeout: 3000 }).then(() => true, () => false))
    await p.fill('[data-handbook-admin] input[type=search]', '')
    await p.click('[data-handbook-save] >> nth=0'); await p.waitForFunction(() => document.querySelectorAll('[data-handbook-change]').length === 1)
    // a leader
    await p.goto(`${base}/template/team?agency=house&tab=agents&handbook=on`); await p.waitForSelector('[data-handbook-ask]'); await p.locator('[data-handbook-ask]').scrollIntoViewIfNeeded(); await shot('3-leader')
    await p.click('[data-handbook-ask] [data-handbook-save]'); await p.waitForSelector('[data-handbook-ask="1"]')
    await p.goto(`${base}/template/team?agency=house&tab=agents`); await p.waitForSelector('.t44'); await p.waitForTimeout(400); ok(`${at} nothing waits: nothing extra`, await p.locator('[data-handbook-ask]').count() === 0)
    // the chat
    await p.goto(`${base}/template/team?agency=house&a1235=h-talk`); await p.waitForSelector('[data-thumb]'); ok(`${at} a thumb under each answer`, await p.locator('[data-thumb]').count() === 2)
    if (phone) ok(`${at} big enough to tap`, (await p.locator('[data-thumb]').first().boundingBox()).height >= 44); await p.locator('[data-thumb]').first().click(); await p.waitForSelector('[data-thumb][aria-pressed=true]'); await shot('4-chat')
    await p.goto(`${base}/template/team?agency=house&a1235=h-ask`); await p.waitForSelector('[data-from]'); ok(`${at} the page and its date under the answer`, /State guide, updated Dec 15/.test(await p.locator('[data-from]').innerText()) && /Onboarding FAQ, read Dec 29/.test(await p.locator('[data-from]').innerText()), await p.locator('[data-from]').innerText()); await shot('5-ask')
    await p.goto(`${base}/template/team?agency=house&a1235=i-good`); await p.waitForSelector('.a35-log'); await p.waitForTimeout(300); ok(`${at} no handbook: no thumb`, await p.locator('[data-thumb]').count() === 0)
  } catch (e) { ok(`${at} ${e.message.split('\n')[0]}`, false, [p.url()]) }
  ok(`${at} no errors`, !errs.length, errs); await c.close()
}
await Promise.all([walk(390, 'light'), walk(1440, 'dark')]); await Promise.all([walk(390, 'dark'), walk(1440, 'light')])
console.log(`${n - bad} of ${n}`); process.exit(bad ? 1 : 0)
