// P1246 — the public pages on live, signed out: they open, nothing crashes, and a recruit's address asks for a sign-in. Reads only, one page at a time (P1259).
import { chromium } from 'playwright'

const HOME = 'https://portal.ohvara.com', b = await chromium.launch()
const look = async ([path, want, wide]) => {
  const p = await b.newPage({ viewport: { width: wide, height: 800 } }), errs = [], bad = []
  p.on('pageerror', e => errs.push(e.message)); p.on('response', r => { if (r.status() >= 500) bad.push(`${r.status()} ${r.url()}`) })
  await p.goto(HOME + path); await p.waitForTimeout(4000)
  const text = (await p.evaluate(() => document.body.innerText)).replace(/\s+/g, ' ')
  const over = await p.evaluate(() => document.documentElement.scrollWidth - innerWidth)
  console.log(want.test(text) && !errs.length && !bad.length && over <= 0 ? 'ok ' : 'BAD', path, wide, new URL(p.url()).pathname, '|', text.slice(0, 110), errs[0] || '', bad[0] || '', over > 0 ? `${over}px over` : '')
  await p.close()
}
for (const p of [
  ['/login', /Sign in/i, 1280], ['/login', /Sign in/i, 390], ['/recruit', /signed out/i, 390], ['/recruits/00000000-0000-4000-8000-000000000001', /Sign in/i, 1280],
  [`/path#${'0'.repeat(63)}1`, /link/i, 390], ['/agent', /Sign in/i, 1280], ['/admin', /Sign in/i, 1280],
]) await look(p)
await b.close()
