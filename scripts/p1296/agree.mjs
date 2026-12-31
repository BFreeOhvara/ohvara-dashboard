// node scripts/p1296/agree.mjs <base> — one call has one time on every page: every time next to a name, on every page, by name. Different times for one person are printed to read.
import { chromium } from 'playwright'
const base = process.argv[2], b = await chromium.launch(), by = {}, money = {}, PAGES = ['/', '/leads', '/leads?view=list', '/leads?live=1', '/clients', '/calendar', '/pay', '/calls', '/activity', '/team', '/team?tab=recruit', '/team?tab=board', '/messages', '/billing', '/leads/sample-lead-1', '/clients/sample-client-7', '/clients/sd-1', '/settings']
const jobs = PAGES.map(p => p)
await Promise.all([0, 1, 2, 3].map(async () => { const c = await b.newContext({ viewport: { width: 1440, height: 900 } }), p = await c.newPage(); for (let u; (u = jobs.shift());) {
  await p.goto(`${base}/template${u === '/' ? '' : u.split('?')[0]}?look=new&agency=house${u.includes('?') ? `&${u.split('?')[1]}` : ''}`); await p.waitForSelector('.nw-page'); await p.waitForTimeout(900)
  const got = await p.evaluate(() => { const T = /\b\d{1,2}:\d\d ?[AP]M\b/g, M = /\$[\d,]+(?:\.\d\d)?/g, out = [], leaf = [...document.querySelectorAll('.nw-page li, .nw-page tr, .nw-page article, .nw-page a, .nw-page button, .nw-page [data-kind], .nw-page [data-lead]')].filter(e => e.getBoundingClientRect().height && e.getBoundingClientRect().height < 220)
    for (const e of leaf) { const t = `${e.getAttribute('aria-label') || ''} ${e.innerText}`.replace(/\s+/g, ' '), n = [...new Set(t.match(/\b[A-Z][a-z]+ [A-Z][a-z]{2,}\b/g) || [])].filter(x => !/^(Mon|Tue|Wed|Thu|Fri|Sat|Sun|Nov|Oct|Dec|Follow|Live|Open|Call|Mark|Harborline|Northfield|Mutual|Final|Mortgage|Text|Not|No|Review|Check|Recruiting|Round|San|Las|New|El|Fort) /.test(x)); if (n.length) out.push([n[0].replace(/^(Open|Call|Mark) /, ''), t.match(T) || [], t.match(M) || [], t.slice(0, 110)]) } return out })
  for (const [n, t, m, s] of got) { for (const x of t) ((by[n] ||= {})[x] ||= new Set()).add(`${u}: ${s}`); for (const x of m) ((money[n] ||= {})[x] ||= new Set()).add(u) }
} }))
await b.close()
for (const [n, o] of Object.entries(by)) if (Object.keys(o).length > 1) { console.log(`${n}`); for (const [t, s] of Object.entries(o)) console.log(`   ${t}  ${[...s].slice(0, 2).join('  //  ')}`) }
console.log('— money'); for (const [n, o] of Object.entries(money)) if (Object.keys(o).length > 1) console.log(`${n}: ${Object.entries(o).map(([m, u]) => `${m} (${[...u].join(' ')})`).join(', ')}`)
