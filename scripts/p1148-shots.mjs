// P1148 — agent Billing for 4 sample agents at 1440 and 390, on the sample portal (/template, nothing real).
//   node scripts/p1148-shots.mjs [outDir]     (default qa/p1148). Writes <agent>-<width>.png + checks.json; exits 1 on a failed check.
import process from 'node:process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createServer } from 'vite'
import { chromium } from 'playwright'

const OUT = process.argv[2] || 'qa/p1148'
mkdirSync(OUT, { recursive: true })
const AGENTS = {
  uploads: { q: 'products=reactivation&dialer=none', want: ['own'], not: ['leads', 'servicing', 'dialer'] },
  fresh: { q: 'products=leads&dialer=none', want: ['leads'], not: ['own', 'servicing', 'dialer'] },
  full: { q: 'products=leads,servicing', want: ['leads', 'servicing', 'dialer'], not: ['own'] },
  member: { q: 'products=leads,reactivation&agency=member', want: ['leads', 'own', 'dialer'], not: ['servicing'] },
}
// Nothing real: Supabase is a mock that answers empty.
process.env.VITE_SUPABASE_URL = 'https://mock.supabase.co'
process.env.VITE_SUPABASE_ANON_KEY = 'mock-anon-key'
const server = await createServer({ server: { port: 5300 + Math.floor(Math.random() * 400), strictPort: false }, logLevel: 'error' })
await server.listen()
const base = server.resolvedUrls.local[0].replace(/\/$/, '')
const browser = await chromium.launch()
const results = []
let failed = false
for (const [name, a] of Object.entries(AGENTS)) {
  for (const width of [1440, 390]) {
    const page = await browser.newPage({ viewport: { width, height: width > 500 ? 1000 : 844 }, deviceScaleFactor: 1 })
    const errors = []
    page.on('pageerror', e => errors.push(e.message))
    await page.route('https://mock.supabase.co/**', r => r.fulfill({ status: 200, contentType: 'application/json', body: r.request().url().includes('/auth/') ? '{}' : '[]' }))
    await page.goto(`${base}/template/billing?${a.q}`, { waitUntil: 'networkidle' })
    await page.waitForTimeout(1600)
    const r = await page.evaluate(() => {
      // On the phone build other screens stay mounted under Billing: read Billing's own page only.
      const subs = [...document.querySelectorAll('.ma-subpage')].filter(e => /Billing/.test(e.querySelector('h1, .ma-sub-h')?.innerText || e.innerText.slice(0, 40)))
      const text = (subs.at(-1) || document.querySelector('.b48') || document.body).innerText
      const prods = [...document.querySelectorAll('[data-product]')].map(e => e.dataset.product)
      const phone = !!document.querySelector('.ma-subpage')
      const blocks = [...document.querySelectorAll('[data-block]')].map(e => e.dataset.block)
      return {
        prods, phone, blocks,
        overflowX: document.documentElement.scrollWidth - document.documentElement.clientWidth,
        planWords: (text.match(/\b(plan|plans|Starter|Growth|Upgrade plan)\b/gi) || []).filter(w => !/^agency plan$/i.test(w)),
        thisMonth: !!(document.querySelector('[aria-label="This month"]') || blocks.includes('month')),
        times: (text.match(/\b\d{1,2} (AM|PM)\b/g) || []),
      }
    })
    const have = r.phone ? r.blocks : r.prods
    const ok = !errors.length && r.overflowX <= 0 && r.thisMonth && a.want.every(k => have.includes(k)) && a.not.every(k => !have.includes(k))
    if (!ok) failed = true
    results.push({ name, width, ok, errors, ...r })
    await page.screenshot({ path: join(OUT, `${name}-${width}.png`), fullPage: true })
    await page.close()
  }
}
writeFileSync(join(OUT, 'checks.json'), JSON.stringify(results, null, 2))
for (const r of results) console.log(`${r.ok ? 'ok  ' : 'FAIL'} ${r.name} ${r.width} prods=${(r.phone ? r.blocks : r.prods).join(',')} overflow=${r.overflowX} plan=${r.planWords.join('|') || '-'} times=${r.times.join('|') || '-'} errors=${r.errors.length}`)
await browser.close()
await server.close()
process.exit(failed ? 1 : 0)
