// P1240 — the screens in a real browser, on sample data: the agent's list, the leader's card and drawer, one person, the admin's switch.
// 390 and 1440 wide, light and dark.   node scripts/p1240-walk.mjs <built folder> <pictures folder>
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
const [DIST, OUT] = process.argv.slice(2), PORT = 5240, base = `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 170000)
mkdirSync(OUT, { recursive: true })
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
createServer((q, s) => { let f = join(DIST, new URL(q.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(DIST, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 400)) } }
const b = await chromium.launch()
async function walk(W, theme) {
  const phone = W < 768, at = `${W}-${theme}`
  const c = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, permissions: ['clipboard-read', 'clipboard-write'] })
  const p = await c.newPage(), errs = []; p.setDefaultTimeout(8000)
  await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  p.on('pageerror', e => errs.push(e.message))
  const shot = async (k, el) => {
    await p.waitForTimeout(450)
    ok(`${at} ${k}: nothing runs off the side`, await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1))
    ok(`${at} ${k}: no text or button cut off`, (await p.evaluate(() => [...document.querySelectorAll('.s40 *, .s40-team *, .s40-bar *')].filter(e => e.offsetParent && (e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline') ).map(e => e.className || e.tagName))).length === 0, await p.evaluate(() => [...document.querySelectorAll('.s40 *, .s40-team *')].filter(e => e.offsetParent && e.scrollWidth > e.clientWidth + 2 && e.clientWidth > 0 && getComputedStyle(e).display !== 'inline').map(e => `${e.tagName}.${e.className}`).slice(0, 5)))
    if (phone) ok(`${at} ${k}: buttons are big enough to tap`, (await p.evaluate(() => [...document.querySelectorAll('.s40 button, .s40 a, .s40-pick button')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 39.5).map(e => e.textContent))).length === 0, await p.evaluate(() => [...document.querySelectorAll('.s40 button, .s40 a, .s40-pick button')].filter(e => e.offsetParent && e.getBoundingClientRect().height < 39.5).map(e => `${e.textContent} ${e.getBoundingClientRect().height}`)))
    await (el ? p.locator(el).first() : p).screenshot({ path: `${OUT}/${k}-${at}.png` })
  }
  const text = s => p.locator(s).first().innerText()

  // off: Clients is as it was
  await p.goto(`${base}/template/clients`); await p.waitForTimeout(1200); ok(`${at} off: nothing extra`, await p.locator('[data-saving]').count() === 0)
  // an agent, from the bell
  await p.goto(`${base}/template/clients?saving=1`); await p.waitForSelector('[data-saving=mine]', { timeout: 6000 })
  let t = await text('[data-saving=mine]')
  ok(`${at} worst first, one line each`, /3 policies/.test(t) && /Lapsed \w+ \d+\. Call Maria and ask about getting it back on\./.test(t) && t.indexOf('Maria G.') < t.indexOf('Tom R.') && /second time/.test(t), t)
  ok(`${at} saved this month`, /4 saved this month, \$3,120 AP/.test(t)); await shot('1-agent', '[data-saving=mine]')
  await p.click('[data-saving-item=m1] >> text=Working on it'); await p.waitForFunction(() => /Working on it, today/.test(document.querySelector('[data-saving-item=m1]')?.innerText || '')); ok(`${at} working on it says so`, true)
  await p.click('[data-saving-item=m3] >> text=Fixed'); await p.waitForSelector('[data-saving-item=m3]', { state: 'detached' }); await p.click('[data-saving-fold=wait] button'); ok(`${at} fixed waits for Eterna`, /Joy H\./.test(await text('[data-saving-fold=wait]')))
  await p.click('[data-saving-item=m2] .s40-maybe >> text=Yes'); await p.waitForSelector('[data-saving-item=m2] .s40-maybe', { state: 'detached' }); ok(`${at} once matched there’s a number to call`, /Call/.test(await text('[data-saving-item=m2] .s40-acts')) && !/Eterna/.test(await text('[data-saving-item=m2] .s40-acts')))
  await p.click('[data-saving-fold=ours] button'); ok(`${at} our team’s are only told`, /Our team is calling/.test(await text('[data-saving-fold=ours]')) && await p.locator('[data-saving-fold=ours] .s40-acts').count() === 0)
  await p.click('[data-saving-fold=away] button'); ok(`${at} who has it now`, /Cara Lin has it since/.test(await text('[data-saving-fold=away]')))
  await p.click('[data-saving-offer] button:has-text("Take it")'); await p.waitForSelector('[data-saving-offer]', { state: 'detached' }); ok(`${at} took one on`, /From Ben Cole/.test(await text('[data-saving-item=o1]')))
  await p.click('[data-saving-item=m2] .s40-more'); await shot('2-agent-open', '[data-saving=mine]')
  await p.click('[data-saving-item=m2] >> text=Asked not to be called'); await p.waitForSelector('[data-saving-item=m2]', { state: 'detached' }); ok(`${at} off the list`, true)
  // home says it in one line
  await p.goto(`${base}/template?saving=on`); await p.waitForSelector('[data-saving=line]', { timeout: 6000 }); ok(`${at} home: one line`, /\d polic(y|ies) needs? saving/.test(await text('[data-saving=line]')), await text('[data-saving=line]')); ok(`${at} home: side by side`, await p.evaluate(() => document.querySelector('[data-saving=line]').getBoundingClientRect().height < 90))
  if (!phone) for (const w of [1440, 1100, 900]) {
    await p.setViewportSize({ width: w, height: 900 }); await p.waitForTimeout(250)
    const g = await p.evaluate(() => { const l = document.querySelector('[data-saving=line]').getBoundingClientRect(), all = [...document.querySelector('.fx-ovl').children].filter(e => !e.matches('[data-saving=line]') && e.offsetParent && e.getBoundingClientRect().height > 40).map(e => e.getBoundingClientRect()); return { bottom: l.bottom, next: Math.min(...all.map(r => r.top)), wide: l.width / document.querySelector('.fx-ovl').getBoundingClientRect().width, hero: Math.max(...all.map(r => r.height)) } })
    ok(`${at} home at ${w}: on top, full width`, g.bottom <= g.next + 1 && g.wide > 0.95 && g.hero < 1400, g)
  }
  if (!phone) await p.setViewportSize({ width: W, height: 900 }); await shot('0-home')
  // a leader
  await p.goto(`${base}/template/team?agency=house&tab=agents&saving=on`); await p.waitForSelector('[data-saving=team]', { timeout: 6000 })
  ok(`${at} one line for the leader`, /5 policies need saving/.test(await text('[data-saving=team]')) && /\$5,080 AP at risk/.test(await text('[data-saving=team]')) && /2 for you to pick/.test(await text('[data-saving=team]')), await text('[data-saving=team]'))
  await p.locator('[data-saving=team]').scrollIntoViewIfNeeded(); await shot('3-leader')
  await p.click('[data-saving=team]'); await p.waitForSelector('[data-saving-team]')
  t = await text('[data-saving-team]'); ok(`${at} who needs a pick, and why`, /Pick who tries next \(2\)/i.test(t) && /Gus Hale left the team/.test(t) && /Waited 3 days/i.test(t), t)
  await p.click('[data-saving-item=t1] .s40-open'); await shot('4-leader-open')
  await p.click('[data-saving-item=t1] >> text=Offer to a teammate'); await p.waitForSelector('[data-saving-who]'); ok(`${at} only people licensed there`, /Licensed in TX/.test(await text('[data-saving-who]')) && /Ana Ruiz/.test(await text('[data-saving-who]')))
  await p.click('[data-saving-who] >> text=Ana Ruiz'); await p.waitForFunction(() => /Pick who tries next \(1\)/i.test(document.querySelector('[data-saving-team]').innerText)); ok(`${at} offered`, true)
  await p.click('[data-saving-item=t2] .s40-open'); ok(`${at} nobody to keep trying when they left`, !/keeps trying/.test(await text('[data-saving-item=t2]')))
  await p.click('[data-saving-item=t2] >> text=Offer to a teammate'); await p.waitForSelector('text=Which state is Lee D.'); await shot('5-leader-state')
  await p.click('[data-saving-fold=days] button'); await p.waitForSelector('.s40-days'); await p.locator('.s40-days').scrollIntoViewIfNeeded(); await shot('6-days')
  await p.keyboard.press('Escape'); await p.waitForSelector('[data-saving-team]', { state: 'detached' }); ok(`${at} closes`, true)
  await p.click('[data-view-tab=lic]').catch(() => {}); await p.click('[data-person=a2]'); await p.waitForSelector('[data-saving-person]'); ok(`${at} on their page`, /2 policies|1 policy/.test(await text('[data-saving-person]')), await text('[data-saving-person]'))
  // the admin
  await p.goto(`${base}/preview/admin/agents?tab=tracker&eterna=1`); await p.waitForSelector('[data-eterna-saving=on]', { timeout: 6000 })
  await p.click('[data-eterna-text]'); ok(`${at} the bot’s instructions include policies`, /4\. POLICIES/.test(await p.evaluate(() => navigator.clipboard.readText())))
  await p.click('[data-eterna-saving] [role=switch]'); await p.waitForSelector('[data-eterna-saving=off]'); await p.click('[data-eterna-text]'); await p.waitForTimeout(150); ok(`${at} and leave it out when off`, !/4\. POLICIES/.test(await p.evaluate(() => navigator.clipboard.readText())))
  ok(`${at} no errors`, !errs.length, errs); await c.close()
}
for (const pair of [[[390, 'light'], [1440, 'dark']], [[390, 'dark'], [1440, 'light']]]) await Promise.all(pair.map(([w, t]) => walk(w, t).catch(async e => ok(`${w}-${t}`, false, e.message))))
await b.close(); console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
