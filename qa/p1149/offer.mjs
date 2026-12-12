import { createServer } from 'vite'
import { chromium } from 'playwright'
import { resolve } from 'node:path'
const PORT = 5980 + Math.floor(Math.random() * 9)
const server = await createServer({ server: { port: PORT, strictPort: true, fs: { allow: [resolve('.'), 'C:/Users/freem/ohvara-dashboard/node_modules'] } }, logLevel: 'error' })
await server.listen()
const b = await chromium.launch(); const out = []
for (const [q, w] of [['none', 1280], ['80', 1280], ['100', 390], ['none', 390]]) {
  const p = await b.newPage({ viewport: { width: w, height: 844 } }); const errs = []; p.on('pageerror', e => errs.push(e.message))
  await p.goto(`http://localhost:${PORT}/template/dialer?dialer=${q}`, { waitUntil: 'networkidle' }); await p.waitForTimeout(2500)
  out.push({ q, w, errs, ...(await p.evaluate(() => ({ offer: !!document.querySelector('.dl-offer'), banner: document.querySelector('[data-testid=dialer-usage]')?.textContent?.slice(0, 50) || null, hero: !!document.querySelector('.dl-hero'), ox: document.documentElement.scrollWidth > innerWidth + 1 }))) })
  await p.close()
}
console.log(JSON.stringify(out)); await b.close(); await server.close()
