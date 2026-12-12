import { chromium } from 'playwright'
import { readFileSync } from 'node:fs'
const pairs = [['desk-light-3-dialing', 'Desktop light · dialing'], ['desk-dark-4-connected', 'Desktop dark · on a call']]
const ph = [['phone-light-1-idle', 'Phone light · idle'], ['phone-dark-3-dialing', 'Phone dark · dialing'], ['phone-light-4-connected', 'Phone light · on a call']]
const img = (t, n) => `data:image/png;base64,${readFileSync(`qa/p1149/${t}/${n}.png`).toString('base64')}`
const fig = (t, n, l) => `<figure><figcaption>${t === 'before' ? 'BEFORE' : 'AFTER'} · ${l}</figcaption><img src="${img(t, n)}"></figure>`
const b = await chromium.launch()
for (const [set, cols, w, name] of [[pairs, 2, 1700, 'compare-desktop'], [ph, 6, 1700, 'compare-phone']]) {
  const html = set.map(([n, l]) => fig('before', n, l) + fig('after', n, l)).join('')
  const p = await b.newPage({ viewport: { width: w, height: 900 } })
  await p.setContent(`<style>body{margin:0;background:#222;font:600 15px sans-serif;display:grid;grid-template-columns:repeat(${cols},1fr);gap:10px;padding:10px;align-items:start}figure{margin:0}img{width:100%;display:block;border-radius:6px}figcaption{color:#fff;padding:4px 2px 6px}</style>${html}`)
  await p.waitForTimeout(300); await p.screenshot({ path: `qa/p1149/${name}.png`, fullPage: true }); await p.close()
}
await b.close()
