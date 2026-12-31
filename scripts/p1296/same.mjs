// P1296 — today's sample stays exactly as it was. Takes a picture of every page of plain /template and of ?look=old, then holds a later
// version against them, pixel by pixel. The clock stands still, nothing moves, so the only thing that can differ is the code.
//   node scripts/p1296/same.mjs take <http://localhost:5296> <folder>      before the change
//   node scripts/p1296/same.mjs hold <http://localhost:5296> <folder>      after it: says which page is different, and exits 1
import { chromium } from 'playwright'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'

const [, , DO = 'hold', BASE = 'http://localhost:5296', DIR = 'same'] = process.argv
const PAGES = (process.env.ONLY || '/,/leads,/leads?tab=outreach&show=calls,/clients,/calendar,/pay,/team,/activity,/messages,/billing,/settings').split(',')
const WHO = [['agent', 'teammember=house'], ['leader', 'agency=house']], SIZE = { desk: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } }
mkdirSync(DIR, { recursive: true })
const todo = []
for (const v of (process.env.V || 'plain,old').split(',')) for (const [who, q] of WHO.filter(w => !process.env.WHO || w[0] === process.env.WHO)) for (const on of (process.env.AT || 'desk,phone').split(',')) for (const theme of (process.env.THEME || 'dark,light').split(',')) for (const p of PAGES) {
  const [path, rest] = p.split('?'), more = v === 'old' ? 'look=old' : 'pay=on&a1235=closed&eterna=on'
  todo.push({ key: [v, who, on, theme, p.replace(/[^a-z]+/gi, '_') || 'home'].join('-'), url: `${BASE}/template${path === '/' ? '' : path}?${[more, q, rest].filter(Boolean).join('&')}`, on, theme })
}
const [PART, OF] = (process.env.PART || '1/1').split('/').map(Number)   // PART=1/3, 2/3 and 3/3 next to each other: a third of the time
if (OF > 1) todo.splice(0, todo.length, ...todo.filter((_, i) => i % OF === PART - 1))
const browser = await chromium.launch(), bad = []
let n = 0
const shot = async t => {
  const c = await browser.newContext({ viewport: SIZE[t.on], reducedMotion: 'reduce', hasTouch: t.on === 'phone', isMobile: t.on === 'phone', timezoneId: 'America/Chicago' })
  await c.addInitScript(th => { try { localStorage.setItem('theme', th); localStorage.setItem('ohvara-theme', th) } catch { /* no storage */ } }, t.theme)
  const p = await c.newPage(); await p.clock.setFixedTime(new Date('2026-12-31T16:00:00Z')); await p.emulateMedia({ colorScheme: t.theme, reducedMotion: 'reduce' })
  await p.goto(t.url, { waitUntil: 'load' }); await p.evaluate(th => { document.documentElement.dataset.theme = th }, t.theme)
  await p.waitForFunction(() => (document.querySelector('#root')?.innerText || '').length > 100); await p.waitForTimeout(900)
  const b = await p.screenshot({ animations: 'disabled', caret: 'hide' }); await c.close(); return b
}
const alike = async (a, b) => { // how many pixels differ, in the browser so nothing has to be installed
  const p = await browser.newPage(), r = await p.evaluate(async ([x, y]) => {
    const px = async s => { const i = new Image(); i.src = `data:image/png;base64,${s}`; await i.decode(); const c = new OffscreenCanvas(i.width, i.height), g = c.getContext('2d'); g.drawImage(i, 0, 0); return g.getImageData(0, 0, i.width, i.height) }
    const [m, k] = await Promise.all([px(x), px(y)]); if (m.width !== k.width || m.height !== k.height) return -1
    let d = 0; for (let i = 0; i < m.data.length; i += 4) if (Math.abs(m.data[i] - k.data[i]) + Math.abs(m.data[i + 1] - k.data[i + 1]) + Math.abs(m.data[i + 2] - k.data[i + 2]) > 12) d++; return d
  }, [a.toString('base64'), b.toString('base64')]); await p.close(); return r
}
await Promise.all(Array.from({ length: Number(process.env.N || 4) }, async () => {
  let t
  while ((t = todo.shift())) {
    const file = `${DIR}/${t.key}.png`
    try {
      let b = await shot(t); n++
      if (DO === 'take') { writeFileSync(file, b); continue }
      if (!existsSync(file)) { bad.push(`${t.key}: no picture from before`); continue }
      const was = readFileSync(file), h = x => createHash('sha1').update(x).digest('hex')
      if (h(was) === h(b)) continue
      let d = await alike(was, b); if (d) { b = await shot(t); d = Math.min(d < 0 ? 1e9 : d, await alike(was, b)) } // a second look: a page still loading isn't a difference
      if (d) { bad.push(`${t.key}: ${d} pixels`); writeFileSync(`${DIR}/${t.key}.now.png`, b) }
    } catch (e) { bad.push(`${t.key}: ${e.message.split('\n')[0]}`) }
  }
}))
await browser.close()
console.log(`${DO}: ${n} pictures${bad.length ? `, ${bad.length} different:\n  ${bad.join('\n  ')}` : DO === 'hold' ? ', all the same as before' : ''}`)
process.exit(bad.length ? 1 : 0)
