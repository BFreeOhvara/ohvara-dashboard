// P1230 — search opens ONCE. The live portal asks the server "does this person lead a team?" each time a panel opens; the sample
// answers at once, so this delays that answer like the live one. Counts what the eye sees: how many times a panel is put on
// the page and starts its way in. node scripts/p1230-search.mjs <before|after>
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 55000).unref()
const tag = process.argv[2] || 'after', base = 'http://localhost:5230', OUT = 'qa/p1230/search'; mkdirSync(OUT, { recursive: true })
const b = await chromium.launch(); let bad = 0
const ok = (n, p, i = '') => { if (!p) bad++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}  ${i}`) }
const slow = (p, ms) => p.route('**/src/template/useTeamPage.js*', async r => {
  const x = await r.fetch(); const t = (await x.text()).replace(/export function useTeamTab\(\)/, `export function useTeamTab() { const v = __tab(); const [r, s] = useState(false); useEffect(() => { const i = setTimeout(() => s(true), ${ms}); return () => clearTimeout(i) }, []); return r ? v : { ...v, show: false, member: false, visible: false, loading: true } }\nfunction __tab()`)
  await r.fulfill({ response: x, body: t })
})
const PANEL = '.fx-pal, .fx-menu, .tp-sheet, .fx-rec, [data-find-list], [role="menu"]'
const watch = PANEL => { window.__s = new Set(); const see = () => document.querySelectorAll(PANEL).forEach(e => window.__s.add(e)); new MutationObserver(see).observe(document, { childList: true, subtree: true }) }
async function page(w, h, url, ms = 180) { const p = await b.newPage({ viewport: { width: w, height: h } }); p.setDefaultTimeout(12000); await slow(p, ms); await p.addInitScript(watch, PANEL); await p.goto(base + url, { waitUntil: 'load' }); await p.waitForTimeout(1500); return p }
const gone = p => p.waitForFunction(s => !document.querySelector(s), PANEL).catch(() => {})
const count = async (p, n, act) => { await gone(p); await p.evaluate(() => window.__s.clear()); await act(); await p.waitForSelector(PANEL); await p.waitForTimeout(600); const k = await p.evaluate(() => window.__s.size); ok(`${n} opens once`, k === 1, `built ${k}x`); await p.keyboard.press('Escape') }
await Promise.all([
  (async () => { const p = await page(1440, 900, '/template/team?agency=house')
    await count(p, 'rail search', () => p.click('.fx-rail [aria-label^="Search"]'))
    await count(p, 'Ctrl+K', () => p.keyboard.press('Control+k'))
    for (const l of ['Create', 'Book a call', 'Taking live transfers', 'Get the phone app', 'Help and support']) if (await p.$(`.fx-rail [aria-label^="${l}"]`)) await count(p, `rail ${l}`, () => p.click(`.fx-rail [aria-label^="${l}"]`))
    await gone(p); await p.keyboard.press('Control+k'); await p.waitForSelector('.fx-pal'); await p.keyboard.type('bil'); await p.waitForTimeout(500)
    ok('letters typed right away are kept', await p.inputValue('.fx-pal input') === 'bil', await p.inputValue('.fx-pal input')) })(),
  (async () => { const p = await page(390, 844, '/template/leads?agency=house&s=search'); await p.waitForSelector('[data-find-list]'); await p.waitForTimeout(700); const k = await p.evaluate(() => [...window.__s].filter(e => e.matches('[data-find-list]')).length); ok('phone search list built once', k === 1, `${k}x`) })(),
])
// frames, at a fifth of the speed so every step shows (times are the real ones)
const p = await page(1000, 640, '/template/team?agency=house', 900); const c = await p.context().newCDPSession(p); await c.send('Animation.enable'); await c.send('Animation.setPlaybackRate', { playbackRate: .2 })
await p.click('.fx-rail [aria-label^="Search"]'); await p.waitForSelector('.fx-pal'); const t0 = Date.now(); const f = []
while (Date.now() - t0 < 2600) { f.push([Date.now() - t0, (await p.screenshot({ type: 'jpeg', quality: 55 })).toString('base64')]) }
const pick = Array.from({ length: 10 }, (_, i) => f[Math.round(i * (f.length - 1) / 9)])
const s = await b.newPage({ viewport: { width: 1500, height: 430 } }); await s.setContent(`<body style="margin:4px;background:#333;color:#fff;font:13px system-ui;display:grid;grid-template-columns:repeat(5,1fr);gap:4px">${pick.map(([t, d]) => `<div>${Math.round(t / 5)} ms<br><img style="width:100%" src="data:image/jpeg;base64,${d}"></div>`).join('')}</body>`)
await s.waitForTimeout(150); await s.screenshot({ path: `${OUT}/strip-${tag}.png` })
await b.close(); console.log(bad ? `${bad} failed` : 'all good')
