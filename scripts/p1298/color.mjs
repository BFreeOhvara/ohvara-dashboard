// P1298 — one color: on every page of the new look at most one blue card, and nothing filled with another color. Also reads the text on it (4.5:1).
//   node scripts/p1298/color.mjs [base] · WHO=agent,leader · AT=desk,phone · THEME=light,dark · ONLY=overview,leads
import { chromium } from 'playwright'
const B = process.argv[2] || 'http://127.0.0.1:5298', env = (k, d) => (process.env[k] || d).split(',')
const PAGES = { overview: '/', leads: '/leads', hot: '/leads?tab=hot', list: '/leads?tab=list', outreach: '/outreach', clients: '/clients', client: '/clients/sample-client-3', calendar: '/calendar', month: '/calendar?view=month', training: '/calendar?show=training', pay: '/pay', carriers: '/pay?view=carriers', team: '/team', board: '/team?tab=board', recruiting: '/team?tab=recruit', activity: '/activity', messages: '/messages', calls: '/calls', settings: '/settings', billing: '/billing', 'r-today': '/recruit/day5', 'r-first': '/recruit/first', 'r-behind': '/recruit/behind', 'r-steps': '/recruit/day5/steps', 'r-info': '/recruit/day5/info', 'r-team': '/recruit/day5/team', 'r-lead': '/recruit/day5?as=leader', lead: '/leads/sample-lead-1' }
const WHO = { agent: 'teammember=house', leader: 'agency=house', new: 'teammember=house&products=none' }, SIZE = { wide: [1920, 940], desk: [1440, 900], lap: [1280, 800], mid: [1024, 768], phone: [390, 844] }
const only = env('ONLY', Object.keys(PAGES).join()), jobs = []
for (const who of env('WHO', 'agent,leader')) for (const at of env('AT', 'desk,phone')) for (const theme of env('THEME', 'light,dark')) for (const p of only) if (PAGES[p]) jobs.push({ who, at, theme, p })
const look = () => {
  const px = s => { const m = s.match(/[\d.]+/g)?.map(Number) || []; if (/^color\(srgb/.test(s)) return [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1]; return [m[0], m[1], m[2], m[3] ?? 1] }
  const hue = ([r, g, b]) => { const M = Math.max(r, g, b), n = Math.min(r, g, b), d = M - n; if (!d) return [0, 0]; const h = M === r ? ((g - b) / d) % 6 : M === g ? (b - r) / d + 2 : (r - g) / d + 4; return [(h * 60 + 360) % 360, d] }
  const over = (a, b) => a.slice(0, 3).map((v, i) => v * a[3] + b[i] * (1 - a[3])), lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]) }, ratio = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p); return (x + .05) / (y + .05) }
  const root = document.querySelector('.nw-scroll'), out = { odd: [], blue: [], low: [] }
  if (!root) return { odd: ['no page'], blue: [], low: [] }
  const inner = root.getBoundingClientRect(), base = px(getComputedStyle(document.querySelector('.nw-col')).backgroundColor)
  const bgOf = e => { const l = []; for (let x = e; x && x !== document.documentElement; x = x.parentElement) { const s = getComputedStyle(x), c = px(s.backgroundColor); if (c[3]) l.push(c); if (c[3] === 1) break } return l.reverse().reduce((b, c) => over(c, b), base.slice(0, 3)) }
  const name = e => `${e.tagName.toLowerCase()}.${String(e.className?.baseVal ?? e.className).split(' ').slice(0, 3).join('.')} “${(e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 24).replace(/\s+/g, ' ')}”`
  for (const e of root.querySelectorAll('*')) {
    const r = e.getBoundingClientRect(); if (!r.width || !r.height || e.closest('svg') && e.tagName !== 'svg') continue
    const s = getComputedStyle(e); if (s.visibility === 'hidden' || s.opacity === '0') continue
    const c = px(s.backgroundColor), grad = /gradient/.test(s.backgroundImage) && !/1px/.test(s.backgroundImage)
    if ((c[3] > .15 || grad) && r.width > 26 && r.height > 18) {
      const [h, d] = hue(over(c, base)); const isBlue = h > 196 && h < 232
      if (c[3] > .15 && d > 34 && !isBlue) out.odd.push(name(e))
      else if (grad && !e.matches('.nw-one, .nw-one *') && hue(px((s.backgroundImage.match(/rgba?\([^)]+\)|color\([^)]+\)/) || ['rgb(0,0,0)'])[0]))[1] > 34) out.odd.push(`gradient ${name(e)}`)
      if (c[3] === 1 && d > 90 && isBlue && r.width > 180 && r.height > 60) out.blue.push(name(e))
    }
    if ([...e.childNodes].some(n => n.nodeType === 3 && n.nodeValue.trim()) && !e.closest('.sr-only, .lw-sr, [aria-disabled], :disabled')) {
      let o = 1; for (let x = e; x && x !== root; x = x.parentElement) o *= Number(getComputedStyle(x).opacity)
      const bg = bgOf(e), fg = px(s.color); fg[3] *= o; const k = ratio(over(fg, bg), bg), big = parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && s.fontWeight >= 700)
      if (k < (big ? 3 : 4.5) - .02) out.low.push(`${k.toFixed(2)} ${name(e)}`)
    }
  }
  out.side = root.scrollWidth - root.clientWidth; out.w = Math.round(inner.width)
  return { ...out, odd: [...new Set(out.odd)].slice(0, 8), low: [...new Set(out.low)].slice(0, 8) }
}
const b = await chromium.launch(); let bad = 0, n = 0
await Promise.all(Array.from({ length: 6 }, async () => {
  for (let j; (j = jobs.shift());) {
    const [width, height] = SIZE[j.at], c = await b.newContext({ viewport: { width, height }, reducedMotion: 'reduce', hasTouch: j.at === 'phone', isMobile: j.at === 'phone' }), g = await c.newPage(), to = PAGES[j.p]
    await g.addInitScript(t => { for (const k of ['ohvara-theme', 'theme', 'ohvara.theme']) localStorage.setItem(k, t) }, j.theme)
    const errs = []; g.on('pageerror', e => errs.push(String(e).slice(0, 120)))
    await g.goto(`${B}/template${to}${to.includes('?') ? '&' : '?'}look=new&${WHO[j.who]}`); await g.waitForSelector('.nw-scroll h1', { timeout: 25000 }).catch(() => errs.push('no page')); await g.waitForTimeout(700)
    const r = await g.evaluate(look), wrong = [r.odd.length && `other colors: ${r.odd.join(' ; ')}`, r.blue.length > 1 && `${r.blue.length} blue cards: ${r.blue.join(' ; ')}`, r.low.length && `hard to read: ${r.low.join(' ; ')}`, r.side > 0 && `sideways ${r.side}`, ...errs].filter(Boolean)
    n++; if (wrong.length) { bad++; console.log(`✗ ${j.who} ${j.at} ${j.theme} ${j.p}\n    ${wrong.join('\n    ')}`) }
    await c.close()
  }
}))
await b.close(); console.log(`${n - bad} of ${n} right`); process.exit(bad ? 1 : 0)
