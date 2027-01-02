// P1303 — Athena's owl in every place she shows, the old drawing next to the new one, and measured: her size, how far her middle is from
// the circle's, if anything is cut off, and how well she stands out. node scripts/p1303/owl.mjs <outDir> [place,place]
// Two built copies of the portal, served: NEW and OLD are their ports (a build with the old AthenaMark.jsx, and one with the new).
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
const [OUT, some] = process.argv.slice(2), at = was => `http://localhost:${was ? process.env.OLD || 5324 : process.env.NEW || 5323}/template`; mkdirSync(OUT, { recursive: true })
const A = 'teammember=house', L = 'agency=house'
const TOP = '[data-owl]:visible', FACE = '.a35-face:visible', ROW = '.a31-li .a31-ic.is-athena:visible, .a31-ic.is-athena:visible'
// place: [page, its query, what holds her, px she should be: computer, phone]
const PLACES = {
  'top-now': ['/', 'a1235=closed', TOP, 21, 28], 'top-new': ['/', 'look=new&a1235=closed', TOP, 28, 28],
  'face-now': ['/', 'a1235=day', FACE, 18, 18], 'face-new': ['/', 'look=new&a1235=day', FACE, 18, 18],
  'talk-now': ['/', 'a1235=talk', '.a35-owl:visible', 64, 64], 'talk-new': ['/', 'look=new&a1235=talk', '.a35-owl:visible', 64, 64],
  'activity-now': ['/activity', 'a1235=closed', ROW, 0, 0], 'activity-new': ['/activity', 'look=new&a1235=closed', ROW, 0, 0],
  'chat-now': ['/', 'athena1224', '.at-mark:visible', 0, 0], 'chat-new': ['/', 'look=new&athena1224', '.at-mark:visible', 0, 0],
}
const jobs = []
for (const [place, x] of Object.entries(PLACES)) if (!some || some.split(',').includes(place)) for (const ph of [0, 1]) for (const theme of ['light', 'dark']) for (const who of ['agent', 'leader']) for (const was of [1, 0]) if (who === 'leader' || (!was && !/^(chat|activity)/.test(place))) jobs.push({ place, x, ph, theme, who, was })
const b = await chromium.launch(), got = []
const run = async j => {
  const { place, x: [page, q, sel, desk, phone], ph, theme, who, was } = j, name = `${place} ${ph ? 390 : 1440} ${theme} ${who} ${was ? 'old' : 'new'}`
  const c = await b.newContext({ viewport: ph ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: !!ph, hasTouch: !!ph, deviceScaleFactor: 3, reducedMotion: 'reduce', colorScheme: theme })
  try {
    await c.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme)
    const p = await c.newPage(), err = []; p.setDefaultTimeout(12000); p.on('pageerror', e => err.push(e.message.slice(0, 120)))
    await p.goto(`${at(was)}${page === '/' ? '' : page}?${q}&${who === 'agent' ? A : L}`, { timeout: 60000 })
    if (q.includes('athena1224')) { await p.locator('[data-athena-open]:visible').first().click() }
    await p.locator(sel).first().waitFor(); await p.waitForTimeout(700)
    const all = p.locator(sel), n = await all.count(), seen = new Set()
    for (let i = 0; i < n; i++) {
      const el = all.nth(i), m = await el.evaluate(e => {
        const s = e.querySelector('svg'), a = s.getBoundingClientRect(), o = e.getBoundingClientRect(), d = s.querySelector('path').getBBox(), k = a.width / s.viewBox.baseVal.width, cs = getComputedStyle(s)
        return { px: +a.width.toFixed(1), box: +o.width.toFixed(1), dx: +(a.left + a.width / 2 - o.left - o.width / 2).toFixed(2), dy: +(a.top + a.height / 2 - o.top - o.height / 2).toFixed(2), face: [+(d.width * k).toFixed(1), +(d.height * k).toFixed(1)],
          cut: a.left < o.left - .5 || a.right > o.right + .5 || a.top < o.top - .5 || a.bottom > o.bottom + .5, fill: cs.fill, color: cs.color, back: getComputedStyle(e).backgroundColor, line: cs.strokeWidth, cls: e.className }
      })
      const k = `${m.px}/${m.box}`; if (seen.has(k)) continue; seen.add(k)
      await el.scrollIntoViewIfNeeded(); const r = await el.boundingBox(), pad = Math.max(8, r.width * .2), clip = { x: Math.max(0, r.x - pad), y: Math.max(0, r.y - pad), width: r.width + 2 * pad, height: r.height + 2 * pad }
      const pic = (await p.screenshot({ clip })).toString('base64'), want = ph ? phone : desk
      got.push({ name, place, ph, theme, who, was, k, pic, w: clip.width, ...m, bad: !was && (m.cut || Math.abs(m.dx) > .6 || Math.abs(m.dy) > .6 || (want && m.px !== want)) })
    }
    if (err.length) console.log('!', name, err.join(' | '))
  } catch (e) { got.push({ name, place, ph, theme, who, was, k: 'none', none: e.message.split('\n')[0] }) } finally { await c.close() }
}
let i = 0; await Promise.all(Array.from({ length: 3 }, async () => { while (i < jobs.length) await run(jobs[i++]) }))
got.sort((a, z) => jobs.findIndex(j => j.place === a.place) - jobs.findIndex(j => j.place === z.place) || a.name.localeCompare(z.name))
writeFileSync(`${OUT}/measured-${Object.keys(PLACES).filter(k => !some || some.split(',').includes(k))[0]}.json`, JSON.stringify(got.map(g => ({ ...g, pic: undefined })), null, 1))
const line = new Map(); for (const g of got.filter(g => !g.was)) { const k = g.none ? `${g.place} NOT FOUND ${g.ph ? 390 : 1440} ${g.theme} ${g.who} ${g.none}` : `${g.place} ${g.ph ? 390 : 1440} ${g.theme} px ${g.px} in ${g.box} off ${g.dx},${g.dy} line ${g.line} ${g.color} on ${g.back}${g.bad ? ' BAD' : ''}`; line.set(k, (line.get(k) || 0) + 1) }
for (const [k, n] of line) console.log(n, k)
// one picture per place, old next to new
for (const place of Object.keys(PLACES)) {
  const mine = got.filter(g => g.place === place && g.pic); if (!mine.length) continue
  const groups = {}; for (const g of mine) (groups[`${g.ph ? 'Phone' : 'Computer'}, ${g.theme}, ${g.who === 'leader' ? 'Team Leader' : 'agent'}, in a ${Math.round(g.box)} circle`] ||= [])[g.was ? 0 : 1] = g
  const p = await b.newPage({ viewport: { width: 1000, height: 300 } })
  await p.setContent(`<body style="margin:0;padding:16px;background:#8a9099;font:600 13px system-ui;color:#fff;display:grid;grid-template-columns:repeat(4,1fr);gap:16px">${Object.entries(groups).map(([t, two]) => `<div><p style="margin:0 0 6px;min-height:34px">${t}</p><div style="display:flex;gap:8px">${[0, 1].map(i => two[i] ? `<figure style="margin:0"><img style="width:108px;border-radius:8px;display:block" src="data:image/png;base64,${two[i].pic}"><figcaption>${i ? 'New' : 'Old'} ${two[i].px}</figcaption></figure>` : '').join('')}</div></div>`).join('')}</body>`)
  await p.screenshot({ path: `${OUT}/${place}.jpg`, type: 'jpeg', quality: 88, fullPage: true }); await p.close()
}
await b.close(); if (got.some(g => g.bad)) process.exitCode = 1
