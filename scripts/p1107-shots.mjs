// P1107 — the lead drawer in each state, desktop (1440) and phone (390), on the sample portal (/template). No Supabase.
//   node scripts/p1107-shots.mjs [outDir]     (default qa/p1107)
// Prints one JSON line per shot (what result buttons show, the lock line, removed buttons absent, sideways scroll).
import process from 'node:process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1107'
mkdirSync(OUT, { recursive: true })
process.env.VITE_SUPABASE_URL ||= 'https://mock.supabase.co' // sample mode never calls it
process.env.VITE_SUPABASE_ANON_KEY ||= 'mock-anon'
const PORT = 5300 +Math.floor(Math.random() * 400)
const STATES = [
  ['booked-upcoming', 'sample-lead-1'], ['booked-past', 'sample-lead-8'], ['follow-up', 'sample-lead-6'],
  ['sold', 'sample-lead-5'], ['not-interested', 'sample-lead-14'], ['no-show', 'sample-lead-4'],
]
const server = await createServer({ server: { port: PORT, strictPort: true, fs: { strict: false } }, logLevel: 'silent' })
await server.listen()
const browser = await chromium.launch()
let bad = 0
for (const [vw, vh, tag] of [[1440, 900, 'desktop'], [390, 844, 'phone']]) {
  const ctx = await browser.newContext({ viewport: { width: vw, height: vh }, deviceScaleFactor: 1, colorScheme: 'light', isMobile: vw < 500, hasTouch: vw < 500 })
  const page = await ctx.newPage()
  const errors = []
  page.on('pageerror', e => errors.push(e.message))
  for (const [name, id] of STATES) {
    await page.goto(`http://localhost:${PORT}/template/leads/${id}`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(900)
    const m = await page.evaluate(() => {
      // the lead itself: the desktop drawer (last dialog) or the phone's lead page (the top sub-page)
      const root = [...document.querySelectorAll('[role="dialog"], .ma-sub, .ma-subpage')].filter(e => e.offsetParent || e.getClientRects().length).pop() || document.body
      const txt = root.innerText
      const results = [...root.querySelectorAll('[data-result]')].filter(b => b.offsetParent).map(b => b.textContent.trim())
      const footBtns = [...root.querySelectorAll('button, a')].filter(b => b.offsetParent).map(b => b.textContent.trim()).filter(t => /^(Sold|No show|Follow up|Not interested|How did it go\?|Can.t make it|Mark result)$/.test(t))
      return {
        results, footBtns,
        lock: [...root.querySelectorAll('[data-locked]')].map(e => e.textContent.trim()),
        removed: ['Ask our team to call', 'Send booking link', 'Talk to someone', 'Pick the result'].filter(t => txt.includes(t)),
        overflowX: document.documentElement.scrollWidth > window.innerWidth + 1,
      }
    })
    const file = join(OUT, `${tag}-${name}.png`)
    await page.screenshot({ path: file })
    if (m.removed.length || m.overflowX) bad++
    console.log(JSON.stringify({ tag, name, ...m }))
  }
  if (errors.length) { bad++; console.log('PAGE ERRORS', tag, errors.slice(0, 3)) }
  await ctx.close()
}
await browser.close()
await server.close()
process.exit(bad ? 1 : 0)
