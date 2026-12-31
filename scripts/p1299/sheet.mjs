// P1299 — pictures of the new look next to each other on one page. node scripts/p1299/sheet.mjs <base> <out.jpg> <wide> <cols> "<w>x<h>|<theme>|<address>|<click>" …
import { chromium } from 'playwright'
const [base, out, wide, cols, ...list] = process.argv.slice(2), b = await chromium.launch(), pics = []
for (const x of list) {
  const [size, theme, at, click] = x.split('|'), [w, h] = size.split('x').map(Number), file = at.startsWith('file:')
  const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 768, hasTouch: w < 768, colorScheme: theme, reducedMotion: 'reduce' }), p = await c.newPage(); p.on('pageerror', e => console.log('!', at, e.message.slice(0, 200)))
  if (!file) await p.addInitScript(t => { localStorage.setItem('ohvara-theme', t); localStorage.setItem('theme', t) }, theme)
  await p.goto(file ? at : base + at); await p.waitForTimeout(1500)
  if (file && theme === 'dark') await p.evaluate(() => { document.documentElement.classList.add('dark'); document.documentElement.dataset.theme = 'dark' })
  for (const s of (click || '').split('>>').filter(Boolean)) { if (s.startsWith('js:')) await p.evaluate(s.slice(3)); else await p.locator(s).first().click(); await p.waitForTimeout(600) }
  pics.push([w, h, (await p.screenshot()).toString('base64')]); await c.close()
}
const col = Math.round(wide / cols) - 8, p = await b.newPage({ viewport: { width: Number(wide), height: 600 } })
await p.setContent(`<body style="margin:0;background:#888;display:grid;grid-template-columns:repeat(${cols},1fr);gap:8px;align-items:start">${pics.map(x => `<img style="width:${col}px" src="data:image/png;base64,${x[2]}">`).join('')}</body>`); await p.waitForTimeout(300)
await p.screenshot({ path: out, fullPage: true, type: 'jpeg', quality: 82 }); await b.close()
