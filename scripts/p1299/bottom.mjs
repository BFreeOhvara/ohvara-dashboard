// P1299 — the bottom of the sheet: a long page runs off the screen and closes with round corners at its end, a short one is closed right away, one that gets longer
// while you look grows, and the menu and the bar on top never move. Then the mouse goes over the glass in the dark and nothing may stay behind.
//   node scripts/p1299/bottom.mjs [base]
import { chromium } from 'playwright'
import pngjs from 'pngjs'
const B = process.argv[2] || 'http://127.0.0.1:5299', b = await chromium.launch(), out = []
const at = () => { const q = s => document.querySelector(s)?.getBoundingClientRect(), s = q('.nw-sheet'), c = getComputedStyle(document.querySelector('.nw-sheet')), k = document.querySelector('.nw-scroll'), m = q('.nw-rail'), t = q('.nw-top'); return { top: Math.round(s.top), end: Math.round(s.bottom), port: Math.round(k.getBoundingClientRect().bottom), round: parseFloat(c.borderBottomLeftRadius), more: k.scrollHeight - k.clientHeight, fix: [m && [m.left, m.top, m.width, m.height], t && [t.left, t.top, t.width, t.height]].join() } }
const open = async (to, w, h, theme = 'light', phone) => { const c = await b.newContext({ viewport: { width: w, height: h }, reducedMotion: 'reduce', isMobile: phone, hasTouch: phone }), p = await c.newPage(); await p.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme); await p.goto(`${B}/template${to}${to.includes('?') ? '&' : '?'}look=new&agency=house`); await p.waitForSelector('.nw-sheet h1'); await p.waitForTimeout(1500); return p }
const say = (ok, name, x) => out.push(`${ok ? '✓' : '✗'} ${name}${ok ? '' : ` ${JSON.stringify(x)}`}`)
const long = async (to, w, h, phone) => { const p = await open(to, w, h, 'light', phone), a = await p.evaluate(at); await p.evaluate(() => { const k = document.querySelector('.nw-scroll'); k.scrollTop = k.scrollHeight }); await p.waitForTimeout(300); const z = await p.evaluate(at); say(a.more > 20 && a.end > a.port && (phone ? z.end === z.port : z.end < z.port && z.port - z.end <= 16 && z.round >= 18) && a.fix === z.fix, `long ${to} ${w}x${h}: runs off, then ${phone ? 'ends on the bar' : `closes ${z.port - z.end} above the bottom`}`, { a, z }); await p.close() }
const fits = async to => { const p = await open(to, 1440, 900), a = await p.evaluate(at); say(a.more <= 0, `${to} fits, nothing to scroll`, a); await p.close() }
const grows = async () => {
  const p = await open('/messages', 1870, 1300), a = await p.evaluate(at); say(a.more <= 0 && a.end < a.port && a.port - a.end <= 16 && a.round >= 18, 'short: closed right away', a)
  await p.evaluate(() => { const d = document.createElement('div'); d.id = 'more'; d.style.height = '1600px'; document.querySelector('.nw-sheet').append(d) }); await p.waitForTimeout(200); const y = await p.evaluate(at)
  await p.evaluate(() => { const k = document.querySelector('.nw-scroll'); k.scrollTop = k.scrollHeight }); await p.waitForTimeout(200); const z = await p.evaluate(at); await p.evaluate(() => document.querySelector('#more').remove()); await p.waitForTimeout(200); const q = await p.evaluate(at)
  say(y.end > y.port && z.end < z.port && q.end === a.end && [y, z, q].every(x => x.fix === a.fix), 'gets longer, then short again', { a, y, z, q }); await p.close()
}
const film = async to => {
  const p = await open(to, 1440, 900, 'dark'); await p.evaluate(() => { const t = document.querySelector('.fx-clock, .nw-clock, time'); if (t) t.style.visibility = 'hidden' }); await p.addStyleTag({ content: '*, *::before, *::after { animation: none !important; }' }); await p.mouse.move(2, 2); await p.waitForTimeout(600)
  const shot = async () => pngjs.PNG.sync.read(await p.screenshot()), a = await shot(); for (let y = 90; y < 890; y += 80) await p.mouse.move(y % 160 ? 1420 : 30, y, { steps: 24 }); await p.mouse.move(2, 2); await p.waitForTimeout(900); const z = await shot(); let n = 0, m = 0; const w = new Set()
  for (let i = 0; i < a.data.length; i += 4) { const d = Math.max(...[0, 1, 2].map(k => Math.abs(a.data[i + k] - z.data[i + k]))); if (d > 1) { n++; m = Math.max(m, d); w.add(`${Math.floor((i / 4 % 1440) / 80) * 80},${Math.floor(i / 5760 / 60) * 60}`) } } say(n === 0, `mouse over ${to} in the dark leaves nothing`, { n, m, w: [...w].slice(0, 6) }); await p.close()
}
await Promise.all([long('/clients', 1440, 900), long('/leads?tab=list', 1440, 900), long('', 1024, 768), long('/leads', 390, 844, true), grows(), fits('/activity'), film(''), film('/calendar'), film('/activity')])
await b.close(); console.log(out.join('\n')); process.exit(out.some(x => x[0] === '✗') ? 1 : 0)
