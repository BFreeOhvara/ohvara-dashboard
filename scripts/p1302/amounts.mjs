// P1302 — real amounts: 306 people on the team, 1 and 200 clients, nobody sold, very long names. Nothing off the screen, nothing cut in half, no error, quick.
// Changes the sample only inside this browser (the dev server's answer), so it needs the dev server.   node scripts/p1302/amounts.mjs [base]
import { chromium } from 'playwright'
const B = process.argv[2] || 'http://localhost:5302', T = 'look=new&agency=house', NAME = 'Maximiliana Alexandrovna Featherstonehaugh-Cholmondeley', b = await chromium.launch(); let bad = 0
const clients = n => s => `${s}\n;(() => { const a = seedClients, all = [...a]; a.length = 0; for (let i = 0; i < ${n}; i++) a.push(i < all.length ? { ...all[i], ...(i % 7 === 0 && { client_name: '${NAME}' }) } : { ...all[i % all.length], id: 'many-' + i, client_name: i % 5 ? 'Person ' + i : '${NAME}' }) })();`
const nobody = s => s.replace('everyone = withSellers(agents, d.senders)', 'everyone = withSellers(agents, d.senders).map(x => ({ ...x, ...Object.fromEntries(["today", "week", "month", "all"].filter(k => x[k]).map(k => [k, { ...x[k], ap: 0, sales: 0 }])) }))')
const JOBS = [
  ['306 people', null, null, [`/team?${T}&crowd=306`, `/team?tab=board&${T}&crowd=306`, `/?${T}&crowd=306`, `/team?${T}&crowd=306&show=sell`]],
  ['1 client', 'data/index.js', clients(1), [`/clients?${T}&deals=none`, `/?${T}&deals=none`, `/?look=new&teammember=house&deals=none`]],
  ['no clients', 'data/index.js', clients(0), [`/clients?${T}&deals=none`, `/?${T}&deals=none`, `/pay?${T}&deals=none`]],
  ['200 clients', 'data/index.js', clients(200), [`/clients?${T}`, `/clients?show=force&${T}`, `/?${T}`, `/clients/sample-client-1?${T}`, `/pay?${T}`]],
  ['nobody sold', 'shape/useTeamNow.js', nobody, [`/team?tab=board&${T}`, `/team?${T}`, `/?${T}`]],
]
await Promise.all(JOBS.flatMap(job => [[1864, 1000], [390, 844]].map(s => [job, s])).map(async ([[what, file, fix, at], [width, height]]) => {
  const c = await b.newContext({ viewport: { width, height }, isMobile: width < 768, hasTouch: width < 768, reducedMotion: 'reduce' }), p = await c.newPage(), errs = []; p.on('pageerror', e => errs.push(e.message.slice(0, 120)))
  if (file) await p.route(u => u.pathname.endsWith(`/template/${file}`), async r => { const a = await r.fetch(); await r.fulfill({ response: a, body: fix(await a.text()) }) })
  for (const x of at) {
    errs.length = 0; await p.goto(`${B}/template${x}`); await p.waitForSelector('.nw-sheet h1', { timeout: 40000 }); await p.waitForTimeout(1200)
    const r = await p.evaluate(() => {
      const W = innerWidth, out = [], root = document.querySelector('.nw-main'), rolls = e => { for (let q = e.parentElement; q && q !== root; q = q.parentElement) if (/auto|scroll/.test(getComputedStyle(q).overflowX) && q.scrollWidth > q.clientWidth) return true }
      for (const e of root.querySelectorAll('*')) { const q = e.getBoundingClientRect(); if (q.width > 1 && (q.right > W + 1 || q.left < -1) && getComputedStyle(e).position !== 'fixed' && !e.closest('.sr-only, .lw-sr') && !rolls(e)) out.push(`${e.tagName}.${String(e.className.baseVal ?? e.className).slice(0, 40)} ${Math.round(q.left)}-${Math.round(q.right)}`) }
      const cut = [...root.querySelectorAll('.nw-row-t b, .nw-st b, h1, h3')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).textOverflow !== 'ellipsis' && getComputedStyle(e).display !== 'inline').map(e => e.innerText.slice(0, 30))
      const t = performance.now(); root.querySelector('.nw-body, .nw-stats')?.getBoundingClientRect(); return { out: out.slice(0, 4), cut: cut.slice(0, 4), rows: root.querySelectorAll('.nw-row').length, nums: [...root.querySelectorAll('.nw-fig, .nw-st-b b')].slice(0, 4).map(e => e.innerText.trim()).join(' '), nan: /NaN|undefined|Infinity/.test(root.innerText), tall: Math.round(root.scrollHeight), t }
    })
    const ok = !r.out.length && !r.cut.length && !r.nan && !errs.length; if (!ok) bad++
    console.log(`${ok ? '✓' : '✗'} ${what} ${width} ${x.split(/[?&]look/)[0].slice(0, 34)} rows ${r.rows}, tall ${r.tall}, ${r.nums}${ok ? '' : ` :: ${JSON.stringify({ out: r.out, cut: r.cut, nan: r.nan, errs })}`}`)
  }
  await c.close()
}))
await b.close(); console.log(bad ? `${bad} wrong` : 'all right'); process.exitCode = bad ? 1 : 0
