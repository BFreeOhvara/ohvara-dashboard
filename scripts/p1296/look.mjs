// node scripts/p1296/look.mjs <base> <folder> — every page of the new look, measured: sideways scroll, words cut off, words hard to read (4.5:1),
// small things to tap on a phone, errors. Pictures go to <folder> when SHOT=1. ONLY=overview,leads · WHO=leader,recruit · AT=desk,phone · THEME=dark
import { chromium } from 'playwright'
import { mkdirSync, writeFileSync } from 'node:fs'
const [base, out] = process.argv.slice(2), env = process.env, list = (v, all) => (v ? v.split(',') : all)
export const PAGES = { overview: '', leads: 'leads', leadlist: 'leads?view=list', live: 'leads?live=1', calling: 'leads?tab=outreach&show=calls', lead: 'leads/{lead}', clients: 'clients', client: 'clients/sample-client-7', calendar: 'calendar', training: 'calendar?show=training', pay: 'pay', payteam: 'pay?view=team', agents: 'team', person: 'team?person={person}', recruit: 'team?tab=recruit', board: 'team?tab=board', keeps: 'team?tab=retention', pays: 'team?tab=pays', activity: 'activity', calls: 'calls', carriers: 'carriers', messages: 'messages', billing: 'billing', settings: 'settings', bell: '?bell=1', help: '?s=help', app: '?app=1' }
export const RECRUIT = Object.fromEntries(['first', 'day1', 'day5', 'behind', 'chapters', 'practice', 'failed', 'license', 'almost', 'ready', 'old'].map(k => [`r-${k}`, `recruit/${k}/today`]).concat([['r-steps', 'recruit/day5/steps'], ['r-info', 'recruit/day5/info'], ['r-files', 'recruit/day5/info/files'], ['r-team', 'recruit/day5/team'], ['r-lead', 'recruit/day5/today?as=leader']]))
const WHOS = { recruit: 'teammember=house', agent: 'teammember=house', leader: 'agency=house' }, SIZES = { desk: [1440, 900], mid: [1280, 800], phone: [390, 844], wide: [1920, 1000] }
export const measure = () => {
  const root = document.querySelector('.nw, .r46, .r46-gate'), bad = [], w = document.documentElement.clientWidth, rgb = c => { const m = c.match(/[\d.]+/g)?.map(Number) || [0, 0, 0, 0]; if (c.startsWith('color(')) return [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1]; return [m[0], m[1], m[2], m[3] ?? 1] }
  const L = ([r, g, b]) => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(r) + .7152 * f(g) + .0722 * f(b) }
  const over = (a, b) => [0, 1, 2].map(i => a[i] * a[3] + b[i] * (1 - a[3])).concat(1), con = (a, b) => { const x = L(a), y = L(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
  const back = el => { const st = []; for (let e = el; e; e = e.parentElement) { const s = getComputedStyle(e), g = s.backgroundImage.match(/(?:rgba?|color)\([^)]*\)/g); if (g && s.backgroundImage.includes('gradient') && rgb(g[0])[3] > .5) { st.push(g.map(rgb)); break } const c = rgb(s.backgroundColor); if (c[3] > 0) { st.push([c]); if (c[3] >= .99) break } } let bs = [[12, 13, 14, 1]]; for (const s of st.reverse()) bs = s.flatMap(c => bs.map(b => over(c, b))); return bs }
  const seen = e => { const r = e.getBoundingClientRect(), s = getComputedStyle(e); return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && s.opacity !== '0' && !e.closest('.sr-only,[inert],svg[aria-hidden="true"]') }
  if (document.documentElement.scrollWidth > w + 1) bad.push(`sideways ${document.documentElement.scrollWidth - w}`)
  const it = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT), low = new Map(), cut = []
  while (it.nextNode()) {
    const t = it.currentNode.textContent.trim(), e = it.currentNode.parentElement; if (!t || !e || !seen(e) || e.closest('.l85,script,style,option')) continue
    const s = getComputedStyle(e), dis = e.closest('[disabled],[aria-disabled=true]'); let op = 1; for (let x = e; x; x = x.parentElement) op *= Number(getComputedStyle(x).opacity)
    if (!dis && op > .9 && !e.closest('.nw-rail, .nw-top')) { /* the menu lies on a gradient: scripts/p1298/edge.mjs reads that */ const fill = e instanceof SVGElement ? s.fill : s.color, big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && s.fontWeight >= 700), c = Math.min(...back(e).map(b => con(over(rgb(fill), b), b))); if (c < (big ? 3 : 4.5) - .02) low.set(`${e.className?.baseVal ?? e.className}|${s.color}`, `${c.toFixed(2)} “${t.slice(0, 26)}” .${String(e.className?.baseVal ?? e.className).split(' ').slice(0, 2).join('.')}<${String(e.parentElement?.className).split(' ').slice(0, 2).join('.')}`) }
    if (s.overflow === 'hidden' && s.textOverflow === 'ellipsis' && e.scrollWidth > e.clientWidth + 1) cut.push(t.slice(0, 40))
    const r = e.getBoundingClientRect(); if (r.right > w + 1 && !e.closest('.nw-check,.nw-sound') && !e.closest('[style*="overflow"]')) cut.push(`off: ${t.slice(0, 30)}`)
  }
  if (low.size) bad.push(`hard to read: ${[...low.values()].slice(0, 12).join(' · ')}`); if (cut.length) bad.push(`cut: ${[...new Set(cut)].slice(0, 8).join(' · ')}`)
  if (w < 600) { const small = [...document.querySelectorAll('.nw a,.nw button,.nw input,.nw select,.r46 a,.r46 button')].filter(e => seen(e) && !e.closest('.l85')).filter(e => { const r = e.getBoundingClientRect(); return r.height < 39 && !e.closest('p,small,.tp-switch') && r.width > 2 }).map(e => `${(e.getAttribute('aria-label') || e.textContent).trim().slice(0, 24)} ${Math.round(e.getBoundingClientRect().height)}`); if (small.length) bad.push(`small: ${[...new Set(small)].slice(0, 8).join(' · ')}`) }
  if (!root) bad.push('no frame')
  return bad
}
if (process.argv[1].endsWith('look.mjs')) {
  mkdirSync(out, { recursive: true }); const b = await chromium.launch(), res = {}
  const jobs = list(env.WHO, Object.keys(WHOS)).flatMap(who => list(env.AT, ['desk', 'mid', 'phone']).flatMap(at => list(env.THEME, ['dark', 'light']).flatMap(theme => { const all = list(env.ONLY, Object.keys(who === 'recruit' ? RECRUIT : PAGES)), out = []; for (let i = 0; i < all.length; i += 7) out.push([who, at, theme, all.slice(i, i + 7)]); return out }))), total = jobs.reduce((n, j) => n + j[3].length, 0)
  const run = async ([who, at, theme, pages]) => {
    const [width, height] = SIZES[at], c = await b.newContext({ viewport: { width, height }, isMobile: at === 'phone', hasTouch: at === 'phone', reducedMotion: 'reduce' }), p = await c.newPage(), errs = []
    p.on('pageerror', e => errs.push(e.message.slice(0, 160))); p.on('console', m => m.type() === 'error' && !/favicon|net::|Failed to load/.test(m.text()) && errs.push(m.text().slice(0, 160)))
    await p.addInitScript(t => localStorage.setItem('ohvara-theme', t), theme)
    for (const k of pages) {
      errs.length = 0
      const [path, q = ''] = (PAGES[k] ?? RECRUIT[k]).replace('{lead}', 'sample-lead-1').replace('{person}', 's-ben').split('?')
      await p.goto(`${base}/template${path ? `/${path}` : ''}?look=new&${WHOS[who]}${q ? `&${q}` : ''}`, { waitUntil: 'load' }); await p.waitForSelector('.nw-page, .nw, .r46, .r46-gate', { timeout: 20000 }).catch(() => {}); await p.waitForTimeout(700)
      await p.evaluate(t => { document.documentElement.dataset.theme = t }, theme); await p.waitForTimeout(150)
      const r = [...(await p.evaluate(measure)), ...errs.map(e => `error: ${e}`)]; if (r.length) { res[`${k} ${who} ${at} ${theme}`] = r; console.log(`${k} ${who} ${at} ${theme}\n   ${r.join('\n   ')}`) }
      if (env.SHOT) await p.screenshot({ path: `${out}/${k}-${who}-${at}-${theme}.png`, fullPage: env.SHOT === 'full' })
    }
    await c.close()
  }
  await Promise.all([0, 1, 2, 3].map(async () => { while (jobs.length) await run(jobs.shift()) }))
  await b.close(); writeFileSync(`${out}/look.json`, JSON.stringify(res, null, 1)); console.log(`${total} opened, ${Object.keys(res).length} with something`)
}
