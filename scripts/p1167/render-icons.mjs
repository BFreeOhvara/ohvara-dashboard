// P1167: renders every icon that shows the Ohvara bird from the clean mark (src/lib/brandMark.js) with a real SVG
// renderer (Playwright Chromium), at the same size and placement as the files it replaces. Writes raw RGBA PNGs to
// the folder given (default scripts/p1167/out); scripts/p1167/place-icons.py then puts them in place (alpha for iOS,
// round masks for Android). Run: node scripts/p1167/render-icons.mjs [outDir]
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright'
const here = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(process.argv[2] || path.join(here, 'out'))
fs.mkdirSync(out, { recursive: true })
const brand = fs.readFileSync(path.resolve(here, '../../src/lib/brandMark.js'), 'utf8')
const pick = n => brand.match(new RegExp(`export const ${n} = '([^']+)'`))[1]
const FRONT = pick('MARK_FRONT'), BACK = pick('MARK_BACK')
const NAVY = '#0A1F44', TEAL = '#00BFA6', WHITE = '#FFFFFF'
// The bird's visible box in mark units.
const BX0 = 1.1, BX1 = 290.4, BY0 = 1, BY1 = 353
const DARK = { bg: NAVY, front: TEAL, back: WHITE }      // the app icon art: navy square, big piece teal, wing white
const CLEAR_DARK = { bg: null, front: TEAL, back: WHITE } // Android adaptive foreground
const LIGHT = { bg: null, front: NAVY, back: TEAL }       // the official colours (browser tab)
// [name, size (w,h), mark height share, centre x, centre y, palette] — placements measured from the old files.
const jobs = [
  ['icon-1024', 1024, 1024, 0.770, 0.490, 0.499, DARK],
  ['fg-1024', 1024, 1024, 0.652, 0.489, 0.499, CLEAR_DARK],
  ['pwa-192', 192, 192, 0.650, 0.490, 0.501, DARK],
  ['pwa-512', 512, 512, 0.650, 0.490, 0.501, DARK],
  ['pwa-maskable-512', 512, 512, 0.514, 0.489, 0.501, DARK],
  ['og-478', 478, 479, 0.731, 0.471, 0.461, DARK],
  ['fav-32', 32, 32, 0.844, 0.484, 0.516, LIGHT],
  ['fav-48', 48, 48, 0.875, 0.490, 0.500, LIGHT],
]
for (const [d, s] of [['ldpi', 36], ['mdpi', 48], ['hdpi', 72], ['xhdpi', 96], ['xxhdpi', 144], ['xxxhdpi', 192]]) {
  jobs.push([`mip-${d}`, s, s, 0.760, 0.492, 0.500, DARK])
  jobs.push([`mipfg-${d}`, s, s, 0.646, 0.490, 0.500, CLEAR_DARK])
}
const svgFor = (w, h, share, cx, cy, p) => {
  const k = share * h / (BY1 - BY0)
  const tx = cx * w - k * (BX0 + BX1) / 2, ty = cy * h - k * (BY0 + BY1) / 2
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">` +
    (p.bg ? `<rect width="${w}" height="${h}" fill="${p.bg}"/>` : '') +
    `<g transform="translate(${tx.toFixed(3)} ${ty.toFixed(3)}) scale(${k.toFixed(5)})">` +
    `<path fill="${p.back}" d="${BACK}"/><path fill="${p.front}" d="${FRONT}"/></g></svg>`
}
const browser = await chromium.launch()
const page = await browser.newPage({ deviceScaleFactor: 1 })
for (const [name, w, h, share, cx, cy, p] of jobs) {
  await page.setViewportSize({ width: w, height: h })
  await page.setContent(`<html><body style="margin:0;background:transparent">${svgFor(w, h, share, cx, cy, p)}</body></html>`)
  await page.screenshot({ path: path.join(out, name + '.png'), omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } })
}
await browser.close()
// The browser-tab icon: official colours in light, big piece teal + wing white when the browser is dark.
fs.writeFileSync(path.join(out, 'ohvara-mark-favicon.svg'),
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 291.4 354"><style>.b{fill:${TEAL}}.f{fill:${NAVY}}` +
  `@media (prefers-color-scheme:dark){.b{fill:${WHITE}}.f{fill:${TEAL}}}</style>` +
  `<path class="b" d="${BACK}"/><path class="f" d="${FRONT}"/></svg>\n`)
console.log('rendered', jobs.length, 'icons to', out)
