// P1299 — reads words on what's really behind them. The glass is see-through: with the lightest and with the darkest spot of the gradient behind the page.
import pngjs from 'pngjs'
const lum = c => { const f = v => { v /= 255; return v <= .03928 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4 }; return .2126 * f(c[0]) + .7152 * f(c[1]) + .0722 * f(c[2]) }, ratio = (a, b) => { const x = lum(a), y = lum(b); return (Math.max(x, y) + .05) / (Math.min(x, y) + .05) }
const SPOT = { light: ['#b3cdee', '#d8dfe7'], dark: ['#27497a', '#121922'] }
// The words in a part of the page that can be seen: where they are and their color. Runs in the page.
export const wordsOf = css => {
  const px = s => { const m = s.match(/[\d.]+/g)?.map(Number) || []; return /^color\(srgb/.test(s) ? [m[0] * 255, m[1] * 255, m[2] * 255, m[3] ?? 1] : [m[0], m[1], m[2], m[3] ?? 1] }, root = document.querySelector(css), out = []
  for (const e of root.querySelectorAll('*')) {
    const r = e.getBoundingClientRect(), t = [...e.childNodes].find(n => n.nodeType === 3 && n.nodeValue.trim()); if (!t || !r.width || e.closest('.sr-only, .lw-sr, [aria-disabled], :disabled, option, svg') || !e.checkVisibility({ visibilityProperty: true })) continue
    const s = getComputedStyle(e), g = document.createRange(); g.selectNodeContents(t); const q = g.getBoundingClientRect(), c = px(s.color); for (let x = e; x && x !== root; x = x.parentElement) c[3] *= Number(getComputedStyle(x).opacity)
    const x = q.left + Math.min(q.width, r.width) / 2, y = q.top + q.height / 2, m = document.elementFromPoint(x, y); if (!q.width || !m || !(m.contains(e) || e.contains(m) || e.closest('button, a, li')?.contains(m))) continue
    out.push({ n: `${e.tagName.toLowerCase()}.${String(e.className).split(' ').slice(0, 2).join('.')} “${(e.innerText || '').trim().slice(0, 22).replace(/\s+/g, ' ')}”`, x: q.left, y: q.top, w: Math.min(q.width, r.right - parseFloat(s.paddingRight) - q.left), h: q.height, c, big: parseFloat(s.fontSize) >= 24 || (parseFloat(s.fontSize) >= 18.6 && s.fontWeight >= 700) })
  }
  return out
}
export async function read(g, words, theme, css) {
  const low = new Map(), tag = await g.addStyleTag({ content: `${css} *, ${css} *::placeholder { color: transparent !important; text-decoration-color: transparent !important; transition: none !important; } ${css} svg { visibility: hidden !important; }` })
  for (const spot of SPOT[theme]) {
    await g.evaluate(x => { document.documentElement.style.setProperty('--nl-bg', x) }, spot); await g.waitForTimeout(100)
    const { width, height, data } = pngjs.PNG.sync.read(await g.screenshot())
    for (const x of words) { let k = 99; for (const fx of [.02, .35, .65, .98]) for (const fy of [.25, .75]) { const X = Math.round(x.x + x.w * fx), Y = Math.round(x.y + x.h * fy); if (X < 0 || Y < 0 || X >= width || Y >= height) continue; const i = (Y * width + X) * 4, bg = [data[i], data[i + 1], data[i + 2]], a = x.c[3]; k = Math.min(k, ratio(x.c.slice(0, 3).map((v, q) => v * a + bg[q] * (1 - a)), bg)) } if (k < (x.big ? 3 : 4.5) - .04) low.set(x.n, Math.min(low.get(x.n) || 99, k)) }
  }
  await tag.evaluate(e => e.remove()); await g.evaluate(() => document.documentElement.style.removeProperty('--nl-bg'))
  return [...low].map(([n, k]) => `${k.toFixed(2)} ${n}`).slice(0, 10)
}
