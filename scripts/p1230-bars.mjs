// P1230 — every phone tab bar, on every phone page (agent, VA, admin): nothing scrolls sideways, nothing is cut or
// squeezed, nothing pokes past the screen. node scripts/p1230-bars.mjs [width[:text%]] ...   VERBOSE=1 lists every bar.
import { chromium } from 'playwright'
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 110000).unref()
const base = process.env.BASE || 'http://localhost:5230'
const q = (p, ks) => ks.map(k => `${p}${p.includes('?') ? '&' : '?'}${k}`)
const T = '/template', H = 'agency=house', AD = '/preview/admin', V = '/template/fulfillment'
const AG = [`${T}?${H}`, ...['leads', 'calendar', 'messages', 'clients', 'billing', 'settings', 'activity', 'submit', 'help'].map(x => `${T}/${x}?${H}`),
  ...['outreach', 'hot'].map(t => `${T}/leads?${H}&tab=${t}`), ...['agents', 'tracker', 'board', 'recruit', 'pays'].map(t => `${T}/team?${H}&tab=${t}`), `${T}/team?teammember=house`,
  ...q(`${T}/leads?${H}`, ['s=search', 's=needs', 's=today', 's=import'])]
const AS = ['', '/agents', '/agents?tab=tracker', '/fulfillment', '/inbounds', '/pipeline', '/billing', '/bugs', '/messages', '/numbers', '/settings', '/setup', '/compliance', '/activity', ...['search', 'money', 'ai', 'payouts', 'plans', 'profile', 'help', 'audit', 'reports', 'unassigned', 'deedstone', 'compliance'].map(s => `/settings?s=${s}`)].map(x => AD + x)
const VA = ['', '/calendar', '/schedule', '/messages', '/settings', '/more', '/clients', '/pay', '/training', ...['search', 'help', 'profile', 'clients', 'pay', 'training'].map(s => `?s=${s}`)].map(x => V + x)
const only = process.env.ONLY ? new RegExp(process.env.ONLY) : /./
const urls = [...AG, ...AS, ...VA].filter(u => only.test(u)), sizes = (process.argv.slice(2).length ? process.argv.slice(2) : ['390']).map(s => s.split(':').map(Number))
const b = await chromium.launch(); const seen = new Map(); let bad = 0
// each page is opened once per text size and measured at every width (a different width goes first each time)
const N = 6, texts = [...new Set(sizes.map(s => s[1] || 0))]
const jobs = texts.flatMap(txt => Array.from({ length: N }, (_, k) => [sizes.filter(s => (s[1] || 0) === txt).map(s => s[0]), txt, urls.filter((_, i) => i % N === k)]))
const run = async ([ws, txt, list]) => {
  let w = ws[0]
  const c = await b.newContext({ viewport: { width: w, height: 844 }, deviceScaleFactor: 1, isMobile: true, hasTouch: true }); const p = await c.newPage(); p.setDefaultTimeout(9000)
  p.on('pageerror', e => { bad++; console.log('ERR', w, p.url(), e.message) })
  if (txt) await p.addInitScript(t => { const go = () => { document.documentElement.style.setProperty('-webkit-text-size-adjust', `${t}%`) }; document.documentElement ? go() : addEventListener('DOMContentLoaded', go) }, txt)
  let turn = 0
  for (const u of list) {
    const order = ws.map((_, i) => ws[(i + turn) % ws.length]); turn++; w = order[0]; await p.setViewportSize({ width: w, height: 844 })
    try { await p.goto(base + u, { waitUntil: 'load' }); await p.waitForSelector('.ma', { timeout: 9000 }) } catch { console.log('no phone page', u); continue }
    await p.waitForTimeout(650)
    for (w of order) {
    if (w !== order[0]) { await p.setViewportSize({ width: w, height: 844 }); await p.waitForTimeout(260) }
    const r = await p.evaluate(() => {
      const W = innerWidth, out = []
      const on = e => { for (let n = e; n; n = n.parentElement) if (n.inert || n.hidden) return false; return e.offsetWidth > 0 }
      for (const e of document.querySelectorAll('[role="tablist"],[role="radiogroup"],.pb-bar,.fx-fpills,.ma-seg,.tp-seg,.fx-ptabs,.mx-stabs')) {
        if (!on(e)) continue
        const cs = getComputedStyle(e), kids = [...e.children].filter(k => k.offsetWidth && k.matches('button,a')), rr = e.getBoundingClientRect(), why = []
        if (kids.length < 2 && !e.querySelector('[data-ft-more]')) continue
        if (/auto|scroll/.test(cs.overflowX) && e.scrollWidth > e.clientWidth + 1) why.push('scrolls sideways')
        for (const k of kids) { const x = k.getBoundingClientRect(), t = document.createRange(); t.selectNodeContents(k); const y = t.getBoundingClientRect()
          if (y.width > x.width + 1.5 || k.scrollWidth > k.clientWidth + 1) why.push(`squeezed: ${k.textContent}`); if (x.right > Math.min(W, rr.right) + 1.5 || x.left < -1) why.push(`off the edge: ${k.textContent}`); if (x.height > 0 && y.height > x.height + 1) why.push(`too tall: ${k.textContent}`) }
        out.push({ n: `${e.getAttribute('aria-label')} [${e.className.split(' ').slice(0, 3).join(' ')}]`, fit: e.classList.contains('ft-row'), tabs: kids.map(k => k.textContent.trim() + (k.classList.contains('is-on') ? '*' : '') + (k.querySelector('.ft-dot') ? '(dot)' : '')).join(' | '), font: getComputedStyle(kids[0]).fontSize, h: e.offsetHeight, why })
      }
      return { out, side: document.documentElement.scrollWidth - W }
    })
    if (r.side > 0) { bad++; console.log('PAGE SCROLLS SIDEWAYS', w, u, r.side) }
    for (const x of r.out) { if (x.why.length) { bad++; console.log('BAD', w, txt || '', u, x.n, '::', [...new Set(x.why)].slice(0, 4).join('; ')) }
      const key = `${w}${txt ? '+' + txt : ''} ${x.n}`; if (!seen.has(key)) seen.set(key, `${key} ${x.fit ? 'FIT' : '-'} h${x.h} :: ${x.tabs}  <${u}>`) }
    }
  }
  await c.close()
}
const queue = [...jobs]; await Promise.all(Array.from({ length: 6 }, async () => { while (queue.length) await run(queue.shift()) }))
if (process.env.VERBOSE) console.log([...seen.values()].sort().join('\n'))
console.log(bad ? `${bad} problems` : 'all good', '·', seen.size, 'bars'); await b.close()
