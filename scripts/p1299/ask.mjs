// node scripts/p1299/ask.mjs <base+address> <w>x<h> <theme> "<js>" — what a page says when asked, for measuring instead of looking.
import { chromium } from 'playwright'
const [url, size, theme, js, click] = process.argv.slice(2), [w, h] = size.split('x').map(Number), b = await chromium.launch(), c = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: w < 768, colorScheme: theme, reducedMotion: 'reduce' }), p = await c.newPage()
await p.goto(url); await p.waitForSelector('.nw-sheet h1'); await p.waitForTimeout(900)
for (const s of (click || '').split('>>').filter(Boolean)) { await p.locator(s).first().click(); await p.waitForTimeout(500) }
console.log(JSON.stringify(await p.evaluate(js), null, 1)); await b.close()
