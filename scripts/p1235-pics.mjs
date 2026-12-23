// P1235 pictures: Athena for every agent, on the sample portal. node scripts/p1235-pics.mjs <outDir>
import { chromium } from 'playwright'
import { mkdirSync, readFileSync } from 'node:fs'
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true })
const B = 'http://localhost:5235/template'
const SHOTS = {
  'owl-leads': ['/leads?a1235=closed', 1, 'light'], 'owl-lead': ['LEAD?a1235=closed', 1, 'light'], first: ['/leads?a1235=first', 1, 'light'], text: ['LEAD?a1235=text', 1, 'light'],
  book: ['/calendar?a1235=book', 1, 'dark'], campaign: ['/leads?a1235=campaign', 1, 'dark'], no: ['/?a1235=no', 1, 'dark'], talk: ['/?a1235=talk', 1, 'dark'],
  'desk-closed': ['/leads?a1235=closed', 0, 'light'], 'desk-day': ['/?a1235=day', 0, 'light'], 'desk-campaign': ['/leads?tab=outreach&show=texts&a1235=campaign', 0, 'dark'],
  states: ['/?a1235=states', 1, 'light'], todos: ['/?a1235=todos', 1, 'light'], settings: ['/?a1235=settings', 1, 'dark'], capped: ['/?a1235=capped', 1, 'light'],
}
const SHEETS = {
  '1-phone': [['owl-leads', 'The owl, always at the end of the bar'], ['owl-lead', 'On one person, she moves to the top'], ['first', 'Two Denises: she asks which'], ['text', 'She knows who’s open. You press send']],
  '2-phone': [['book', 'Booking: check it, one tap'], ['campaign', 'A campaign: who, when, cost, words'], ['no', 'What she won’t do, and where to go'], ['talk', 'Talking, hands-free']],
  '4-rest': [['states', 'After a tap'], ['todos', 'To-dos'], ['settings', 'Settings'], ['capped', 'At the monthly limit']],
  '3-computer': [['desk-closed', 'The owl sits in the top bar on every page'], ['desk-day', 'She opens beside the page, so you still see it'], ['desk-campaign', 'Starting a text campaign']],
}
const ONLY = process.argv[3]?.split(',')   // some of them: the rest are taken from the last run
const b = await chromium.launch()
const lead = await (async () => {
  const p = await b.newPage({ viewport: { width: 1440, height: 900 } }); await p.goto(`${B}/leads`, { timeout: 60000 })
  const a = p.locator('a.fx-cover[aria-label="Open Mark Daniels"]').first(); await a.waitFor({ timeout: 60000, state: 'attached' })
  const h = await a.getAttribute('href'); await p.close(); return h.replace('/template', '')
})()
await Promise.all(Object.entries(SHOTS).filter(([k]) => !ONLY || ONLY.includes(k)).map(async ([k, [u, ph, theme]]) => { try {
  const c = await b.newContext({ viewport: ph ? { width: 390, height: 844 } : { width: 1440, height: 900 }, isMobile: !!ph, hasTouch: !!ph, deviceScaleFactor: ph ? 1.5 : 1, reducedMotion: 'reduce', colorScheme: theme })
  await c.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme)
  const p = await c.newPage(); const err = []; p.on('pageerror', e => err.push(e.message))
  await p.goto(B + u.replace('LEAD', lead), { timeout: 60000 }); await p.waitForSelector(u.includes('closed') ? '[data-owl]:visible' : '.a35', { timeout: 20000 }); await p.waitForTimeout(1500)
  const m = await p.evaluate(() => {
    const s = document.querySelector('.a35'); const bad = s ? [...s.querySelectorAll('*')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline' && e.clientWidth > 0).map(e => e.className || e.tagName) : []
    const small = s ? [...s.querySelectorAll('button')].filter(e => { const r = e.getBoundingClientRect(); return r.height < 44 && r.height > 0 }).map(e => e.innerText || e.ariaLabel) : []
    const log = s?.querySelector('.a35-log'); const owl = document.querySelector('[data-owl]')?.getBoundingClientRect()
    const under = owl && !s ? [...document.querySelectorAll('.ma-page.is-on button, .ma-page.is-on a, .ma-foot button, .ma-tabbar')].filter(e => { const r = e.getBoundingClientRect(); return e.className.includes?.('ma-tabbar') && r.right > owl.left && r.left < owl.right && r.bottom > owl.top && r.top < owl.bottom }).length : 0
    return { over: bad, small, cut: log ? log.scrollHeight > log.clientHeight + 1 : false, page: document.documentElement.scrollWidth - innerWidth, owlOverBar: under, theme: document.documentElement.dataset.theme }
  })
  console.log(k, JSON.stringify(m), err.join(' | '))
  await p.screenshot({ path: `${OUT}/${k}.png` }); await c.close()
} catch (e) { console.log(k, 'FAILED', e.message.split('\n')[0]); process.exitCode = 1 } }))
for (const [name, items] of Object.entries(SHEETS)) {
  const phone = !name.includes('computer'); const w = phone ? 300 : 860
  const p = await b.newPage({ viewport: { width: items.length * (w + 24) + 24, height: 400 }, deviceScaleFactor: phone ? 1.4 : 1.2 })
  await p.setContent(`<body style="margin:0;padding:20px 24px;background:#7d8590;font:600 15px system-ui;color:#fff;display:inline-flex;gap:24px">${items.map(([k, t]) => `<div style="width:${w}px"><p style="margin:0 0 10px;min-height:${phone ? 40 : 20}px">${t}</p><img style="width:100%;border-radius:${phone ? 26 : 12}px;display:block" src="data:image/png;base64,${readFileSync(`${OUT}/${k}.png`).toString('base64')}"></div>`).join('')}</body>`)
  await p.screenshot({ path: `${OUT}/${name}.jpg`, type: 'jpeg', quality: 86, fullPage: true }); await p.close()
}
await b.close()
