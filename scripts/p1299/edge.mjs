// P1299 — the words on the gradient (the menu on the left, the bar on top, the phone's bar): is the color right behind each one far enough from it (4.5:1)?
// The edge is a gradient, so this looks at the real pixels. It also checks the menu never scrolls.   node scripts/p1299/edge.mjs [base]
import { chromium } from 'playwright'
import pngjs from 'pngjs'
const B = process.argv[2] || 'http://127.0.0.1:5299', SIZES = [[1366, 560], [1366, 700], [1440, 940], [1920, 940], [1024, 768], [390, 844]], WHO = { agent: '/?teammember=house', leader: '/?agency=house', recruit: '/recruit/day5?x=1' }
const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]) }, ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
const b = await chromium.launch(), jobs = Object.keys(WHO).flatMap(who => SIZES.flatMap(([w, h]) => ['light', 'dark'].map(theme => ({ who, w, h, theme })))); let n = 0, bad = 0
await Promise.all(Array.from({ length: 5 }, async () => { for (let j; (j = jobs.shift());) {
  const c = await b.newContext({ viewport: { width: j.w, height: j.h }, reducedMotion: 'reduce', isMobile: j.w < 768, hasTouch: j.w < 768 }), p = await c.newPage(), at = WHO[j.who]; await p.addInitScript(t => localStorage.setItem('ohvara-theme', t), j.theme)
  await p.goto(`${B}/template${at}&look=new`); await p.waitForSelector('.nw-scroll h1'); await p.waitForTimeout(500)
  const r = await p.evaluate(() => { const l = []; for (const e of document.querySelectorAll('.nw-rail *, .nw-top *, .nw-bar *')) { const t = [...e.childNodes].filter(x => x.nodeType === 3 && x.nodeValue.trim())[0]; if (!t || !e.checkVisibility()) continue; const g = document.createRange(); g.selectNodeContents(t); const q = g.getBoundingClientRect(), m = getComputedStyle(e).color.match(/[\d.]+/g).map(Number); l.push({ t: t.nodeValue.trim(), x: q.left, y: q.top, w: q.width, h: q.height, c: m }) }
    const rail = document.querySelector('.nw-rail'); return { l, over: rail ? rail.scrollHeight - rail.clientHeight : 0, lines: rail ? [...rail.querySelectorAll('.nw-n')].filter(e => e.getBoundingClientRect().bottom <= innerHeight).length : null } })
  await p.addStyleTag({ content: '.nw-rail *, .nw-top *, .nw-bar * { color: transparent !important; }' }); await p.waitForTimeout(250); const info = pngjs.PNG.sync.read(await p.screenshot()), data = info.data
  const low = r.l.map(x => { let k = 99; for (const fx of [0, .25, .5, .75, 1]) for (const fy of [.2, .5, .8]) { const X = Math.min(info.width - 1, Math.max(0, Math.round(x.x + x.w * fx))), Y = Math.min(info.height - 1, Math.max(0, Math.round(x.y + x.h * fy))), i = (Y * info.width + X) * 4, bg = [data[i], data[i + 1], data[i + 2]], a = x.c[3] ?? 1; k = Math.min(k, ratio(x.c.slice(0, 3).map((v, q) => v * a + bg[q] * (1 - a)), bg)) } return { ...x, k } }).filter(x => x.k < 4.48)
  n++; if (low.length || r.over > 0) { bad++; console.log(`✗ ${j.who} ${j.w}x${j.h} ${j.theme}${r.over > 0 ? ` the menu scrolls ${r.over}` : ''} ${low.map(x => `${x.k.toFixed(2)} “${x.t}”`).join(' · ')}`) }
  await c.close()
} }))
await b.close(); console.log(`${n - bad} of ${n} right`); process.exitCode = bad ? 1 : 0
