// P1224 — the admin's Test team screen on the sample portal (nothing real). node scripts/p1224-testteam-shots.mjs <outDir> <base>
import { mkdirSync } from 'node:fs'
import { chromium } from 'playwright'
const [OUT, base] = process.argv.slice(2)
mkdirSync(OUT, { recursive: true })
const b = await chromium.launch(); let bad = 0
const ok = (n, p, i = '') => { if (!p) bad++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${i}`) }
await Promise.all([['desktop', 1440, 900], ['phone', 390, 844]].flatMap(v => ['light', 'dark'].map(t => [...v, t])).map(async ([v, w, h, theme]) => {
  const p = await b.newPage({ viewport: { width: w, height: h } }); p.setDefaultTimeout(15000)
  const errs = []; p.on('pageerror', e => errs.push(e.message))
  await p.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme)
  const n = `${v}-${theme}`
  await p.goto(`${base}/preview/admin${v === 'desktop' ? '/settings?tab=test' : '?s=settings'}`)
  if (v === 'phone') await p.click('text=Made-up people for trying things out')
  await p.waitForSelector('[data-test-team]'); await p.waitForTimeout(900)
  const m = await p.evaluate(() => { const bs = [...document.querySelectorAll('[data-test-team] button')].map(e => { const r = e.getBoundingClientRect(); return { t: e.innerText, x: Math.round(r.x), y: Math.round(r.y), w: Math.round(r.width), h: Math.round(r.height), cut: e.scrollWidth > e.clientWidth } }); return { bs, side: document.scrollingElement.scrollWidth - innerWidth } })
  ok(`${n} no sideways scroll`, m.side <= 0); ok(`${n} two equal buttons`, m.bs.length === 2 && m.bs[0].w === m.bs[1].w && m.bs[0].y === m.bs[1].y && m.bs.every(x => !x.cut && x.h >= 32), JSON.stringify(m.bs))
  await p.click('[data-test-team] button:has-text("Answer one for them")'); await p.waitForSelector('[data-tt-said]'); ok(`${n} says who answered`, /Casey Rivers answered/.test(await p.textContent('[data-tt-said]')))
  await p.screenshot({ path: `${OUT}/${n}.png` })
  await p.click('[data-test-team] button:has-text("Reset test team")'); await p.waitForTimeout(400); ok(`${n} reset clears it`, !(await p.$('[data-tt-said]'))); ok(`${n} no errors`, !errs.length, errs.join('|'))
  await p.close()
}))
const s = await b.newPage({ viewport: { width: 1500, height: 640 } })
const { readFileSync } = await import('node:fs'); const im = f => `data:image/png;base64,${readFileSync(`${OUT}/${f}.png`).toString('base64')}`
await s.setContent(`<body style="margin:8px;display:flex;gap:8px;background:#888">${['desktop-light', 'desktop-dark', 'phone-light', 'phone-dark'].map(f => `<img src="${im(f)}" style="height:${f[0] === 'd' ? 300 : 620}px">`).join('')}</body>`)
await s.screenshot({ path: `${OUT}/sheet.png` }); await b.close(); console.log(bad ? `${bad} failed` : 'all good')
