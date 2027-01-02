// P1302 — three layers, on every page of the new look: the sheet is one flat gray and every box on it is lighter (never see-through), at most one blue box
// and one blue button, a status is a word on a soft color and nothing else is filled, no word under 14 px (the count on a round button may be 12), and every
// word is 4.5:1 on the real pixels.   node scripts/p1302/color.mjs [base] · WHO=agent,leader,new · AT=wide,desk,lap,mid,phone · THEME=light,dark · ONLY=overview,leads
import { chromium } from 'playwright'
import { read } from '../p1299/pixels.mjs'
const B = process.argv[2] || 'http://127.0.0.1:5299', env = (k, d) => (process.env[k] || d).split(',')
const PAGES = { overview: '/', leads: '/leads', hot: '/leads?tab=hot', list: '/leads?tab=list', outreach: '/outreach', clients: '/clients', client: '/clients/sample-client-3', calendar: '/calendar', month: '/calendar?view=month', training: '/calendar?show=training', pay: '/pay', carriers: '/pay?view=carriers', team: '/team', board: '/team?tab=board&period=month', starting: '/team?show=start', selling: '/team?show=sell', force: '/clients?show=force', waiting: '/clients?show=waiting', recruiting: '/team?tab=recruit', 'rec-going': '/team?tab=recruit&show=going', retention: '/team?tab=retention', pays: '/team?tab=pays', 'car-ready': '/pay?view=carriers&show=ready', payteam: '/pay?who=team', help: '/help', activity: '/activity', messages: '/messages', calls: '/calls', settings: '/settings', billing: '/billing', 'r-today': '/recruit/day5', 'r-first': '/recruit/first', 'r-behind': '/recruit/behind', 'r-steps': '/recruit/day5/steps', 'r-info': '/recruit/day5/info', 'r-team': '/recruit/day5/team', 'r-lead': '/recruit/day5?as=leader', lead: '/leads/sample-lead-1' }
const KINDS = ['activity', 'calendar', 'month']
const WHO = { agent: 'teammember=house', leader: 'agency=house', new: 'teammember=house&products=none' }, SIZE = { wide: [1920, 940], desk: [1440, 900], lap: [1280, 800], mid: [1024, 768], phone: [390, 844] }
const only = env('ONLY', Object.keys(PAGES).join()), jobs = []
for (const who of env('WHO', 'agent,leader')) for (const at of env('AT', 'desk,phone')) for (const theme of env('THEME', 'light,dark')) for (const p of only) if (PAGES[p]) jobs.push({ who, at, theme, p })
const look = () => {
  const px = s => { const m = s.match(/[\d.]+/g)?.map(Number) || []; if (/^color\(srgb/.test(s)) return [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1]; return [m[0], m[1], m[2], m[3] ?? 1] }
  const hue = ([r, g, b]) => { const M = Math.max(r, g, b), n = Math.min(r, g, b), d = M - n; if (!d) return [0, 0]; const h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, d] }
  const over = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] + b[i] * (1 - a[3])), lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]) }, ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05) }
  const isBlueOf = (c, g) => { const h = hue(over(g || c, [226, 234, 243, 1]))[0]; return h > 196 && h < 232 }
  const root = document.querySelector('.nw-scroll, .r46-gate'), out = { odd: [], blue: [], btn: [], small: [], thin: [], words: [] }, FINE = '.tp-chip, .nw-pod, .tp-av, .nw-tile, .nw-d, .nw-me, [data-fill]'
  if (!root) return { odd: ['no page'], blue: [], btn: [], small: [], thin: [], words: [] }
  const inner = root.getBoundingClientRect(), base = document.documentElement.dataset.theme === 'light' ? [226, 234, 243, 1] : [34, 46, 62, 1]
  const name = e => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').slice(0, 3).join('.')} “${(e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 24).replace(/\s+/g, ' ')}”`
  for (const e of root.querySelectorAll('*')) {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height || e.closest('svg') && e.tagName !== 'svg') continue
    const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.opacity === '0') continue
    const c = px(s.backgroundColor), grad = /gradient/.test(s.backgroundImage) && !/1px/.test(s.backgroundImage)
    if ((c[3] > .15 || grad) && r.width > 26 && r.height > 18) {
      const [h, d] = hue(over(c, base)); const isBlue = h > 196 && h < 232, pod = e.closest('.nw-pod')
      if (c[3] > .15 && d > 34 && !isBlue && !e.closest(FINE)) out.odd.push(name(e))
      const g0 = grad && !/1px|2px|transparent 0/.test(s.backgroundImage) ? (s.backgroundImage.match(/rgba?\([^)]+\)|color\([^)]+\)/g) || []).map(px).find(x => x[3] > .15 && hue(over(x, base))[1] > 34) : null, gh = g0 ? hue(over(g0, base))[0] : 0
      if (g0 && !(gh > 196 && gh < 232) && !e.closest(FINE)) out.odd.push(`gradient ${name(e)}`)
      if ((g0 && gh > 196 && gh < 232 || (c[3] === 1 && d > 60 && isBlue)) && !pod && r.width > 180 && r.height > 60) out.blue.push(name(e))
      if (e.matches('.nw-b.fx-accent, .tp-primary, .nw-b.is-blue') && !e.closest('.nw-one') && (g0 || c[3] === 1 && d > 60) && isBlueOf(c, g0)) out.btn.push(name(e))
      if (e.matches('.nw-card') && c[3] < .99 && !grad) out.thin.push(name(e))
    }
    const t = [...e.childNodes].find(n => n.nodeType === 3 && n.nodeValue.trim())
    if (t && !e.closest('.sr-only, .lw-sr, [aria-disabled], :disabled, option')) {
      let o = 1; for (let x = e; x && x !== root; x = x.parentElement) o *= Number(getComputedStyle(x).opacity)
      const g = document.createRange(); g.selectNodeContents(t); const q = g.getBoundingClientRect(), fg = px(s.color); fg[3] *= o
      const m = document.elementFromPoint(q.left + Math.min(q.width, r.width || q.width) / 2, q.top + q.height / 2), under = m && !root.contains(m) // something floats over it
      if (q.width && q.height && parseFloat(s.fontSize) < 13.9 && !e.closest('.fx-badge')) out.small.push(`${s.fontSize} ${name(e)}`)
      if (q.width && q.height && !under) out.words.push({ n: name(e), x: q.left, y: q.top, w: Math.min(q.width, r.width ? r.right - parseFloat(s.paddingRight) - q.left : q.width), h: q.height, c: fg, big: parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && s.fontWeight >= 700) })
    }
  }
  out.side = root.scrollWidth - root.clientWidth; out.w = Math.round(inner.width)
  return { ...out, odd: [...new Set(out.odd)].slice(0, 8), small: [...new Set(out.small)].slice(0, 8) }
}
const b = await chromium.launch(); let bad = 0, n = 0
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let j; (j = jobs.shift());) {
    const [width, h0] = SIZE[j.at], height = Math.max(h0, 2300), c = await b.newContext({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: j.at === 'phone', isMobile: j.at === 'phone' }), g = await c.newPage(), to = PAGES[j.p]
    await g.addInitScript(t => { for (const k of ['ohvara-theme', 'theme', 'ohvara.theme']) localStorage.setItem(k, t) }, j.theme)
    const errs = []; g.on('pageerror', e => errs.push(String(e).slice(0, 120)))
    await g.goto(`${B}/template${to}${to.includes('?') ? '&' : '?'}look=new&${WHO[j.who]}`); await g.waitForSelector(':is(.nw-scroll, .r46-gate) h1', { timeout: 25000 }).catch(() => errs.push('no page')); await g.waitForTimeout(1200)
    await g.evaluate(() => Promise.race([Promise.all(document.getAnimations().filter(a => a.effect?.getComputedTiming().iterations !== Infinity).map(a => a.finished.catch(() => 0))), new Promise(r => { setTimeout(r, 4000) })]).then(() => new Promise(r => { requestAnimationFrame(() => r(1)) }))) // done coming in
    const r = await g.evaluate(look), low = await read(g, r.words, j.theme, ':is(.nw-scroll, .r46-gate)'), wrong = [!KINDS.includes(j.p) && r.odd.length && `other colors: ${r.odd.join(' ; ')}`, r.blue.length > 1 && `${r.blue.length} blue cards: ${r.blue.join(' ; ')}`, r.btn.length > 1 && `${r.btn.length} blue buttons: ${r.btn.join(' ; ')}`, r.small.length && `small words: ${r.small.join(' ; ')}`, r.thin.length && `see-through: ${r.thin.join(' ; ')}`, low.length && `hard to read: ${low.join(' ; ')}`, r.side > 0 && `sideways ${r.side}`, ...errs].filter(Boolean)
    n++; if (wrong.length) { bad++; console.log(`✗ ${j.who} ${j.at} ${j.theme} ${j.p}\n    ${wrong.join('\n    ')}`) }
    await c.close()
  }
}))
await b.close(); console.log(`${n - bad} of ${n} right`); process.exit(bad ? 1 : 0)
