// P1230: tab bars inside pop-ups and detail pages (admin invites, add a number, a bug; VA Add to the call). 360/390/430 + 130% text.
import { chromium } from 'playwright'
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 75000).unref()
const b = await chromium.launch(), B = 'http://localhost:5230'; let bad = 0
const P = {
  'admin invite': async p => { await p.goto(B + '/preview/admin/settings'); await p.click('text=Add someone'); await p.waitForSelector('[aria-label="Send by"]') },
  'admin add number': async p => { await p.goto(B + '/preview/admin/numbers'); await p.locator('.ma-btn.is-solid.is-tall:visible').first().click(); await p.waitForSelector('[aria-label="Used for"]') },
  'admin bug': async p => { await p.goto(B + '/preview/admin/settings?s=bugs'); await p.locator('.ma-layer-r .ma-row:visible').first().click(); await p.waitForSelector('[role=radiogroup][aria-label="Status"]') },
  'va add to call': async p => { await p.goto(B + '/template/fulfillment'); await p.waitForSelector('.ma'); await p.waitForTimeout(700); await p.locator('button:visible').filter({ hasText: /^(Call|Take|Answer|.*on hold)/ }).or(p.locator('[aria-label^="Call "]:visible')).first().click(); await p.waitForSelector('.va-addmain'); await p.waitForTimeout(300); await p.click('.va-addmain'); await p.waitForSelector('[aria-label="Who to add"]') },
}
await Promise.all([0, 130].flatMap(txt => Object.entries(P).map(async ([n, go]) => {
  const c = await b.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }), p = await c.newPage(); p.setDefaultTimeout(14000)
  if (txt) await p.addInitScript(t => addEventListener('DOMContentLoaded', () => document.documentElement.style.setProperty('-webkit-text-size-adjust', `${t}%`)), txt)
  try { await go(p); for (const w of [360, 390, 430]) { await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(500)
    const r = await p.evaluate(() => [...document.querySelectorAll('.ft-row')].filter(e => e.offsetWidth).map(e => { const q = e.getBoundingClientRect(), k = [...e.children].filter(x => x.offsetWidth); return { n: e.getAttribute('aria-label'), t: k.map(x => x.textContent.trim()).join(' | '), bad: q.right > innerWidth + 1 || e.scrollWidth > e.clientWidth + 1 || k.some(x => x.scrollWidth > x.clientWidth + 1 || x.getBoundingClientRect().right > q.right + 1) } }))
    if (!r.length || r.some(x => x.bad)) bad++; console.log(r.length && !r.some(x => x.bad) ? 'ok  ' : 'BAD ', n, w, txt || '', r.map(x => `${x.n}: ${x.t}`).join(' ; ')) } } catch (e) { bad++; console.log('BAD ', n, txt, e.message.slice(0, 160), (await p.evaluate(() => [...document.querySelectorAll('button')].filter(x => x.offsetWidth).map(x => x.getAttribute('aria-label') || x.innerText.slice(0, 25)).join(' / '))).slice(0, 600)) }
  await c.close()
})))
console.log(bad ? `${bad} problems` : 'all good'); await b.close(); process.exit(0)
