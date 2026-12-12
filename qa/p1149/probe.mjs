import { createServer } from 'vite'
import { chromium } from 'playwright'
import { resolve } from 'node:path'
const PORT = 5990 + Math.floor(Math.random() * 9)
const server = await createServer({ server: { port: PORT, strictPort: true, fs: { allow: [resolve('.'), 'C:/Users/freem/ohvara-dashboard/node_modules'] } }, logLevel: 'error' })
await server.listen()
const b = await chromium.launch(); const p = await b.newPage({ viewport: { width: 390, height: 844 } })
await p.goto(`http://localhost:${PORT}/template/dialer`, { waitUntil: 'networkidle' }); await p.waitForTimeout(3000)
console.log(JSON.stringify(await p.evaluate(() => {
  const q = s => document.querySelector(s), r = el => el && Math.round(el.getBoundingClientRect().height)
  const top = q('.dl-top'), hero = q('.dl-hero')
  const cs = getComputedStyle(top), hs = getComputedStyle(hero)
  let el = hero, chain = []
  while (el && chain.length < 8) { const c = getComputedStyle(el); chain.push([el.className.slice(0, 40), r(el), c.display, c.flexGrow, c.minHeight, c.height]); el = el.parentElement }
  return { top: r(top), rows: cs.gridTemplateRows, hero: r(hero), heroMin: hs.minHeight, heroFlex: hs.flex, start: r(q('.dl-start')), meter: r(q('.dl-meter')), chain }
})))
await b.close(); await server.close()
