import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// P1020 — the loading screen and the reversed app intro.
const src = p => readFileSync(new URL(p, import.meta.url), 'utf8')
const loader = src('../../lib/loader.js')
const html = src('../../../index.html')
const intro = src('../../../public/intro.js')

const pathOf = (s, name) => s.match(new RegExp(`export const ${name} = '([^']+)'`))?.[1]

test('the boot copy in index.html draws the same mark as Loader.jsx', () => {
  const body = pathOf(loader, 'MARK_BODY'), wing = pathOf(loader, 'MARK_WING')
  assert.ok(body && wing)
  const boot = html.match(/<div id="ol-boot"[\s\S]*?<\/svg>/)?.[0] || ''
  assert.ok(boot.includes(`class="olb" d="${body}"`), 'big piece')
  assert.ok(boot.includes(`class="olw" d="${wing}"`), 'wing')
})

test('light (desktop and phone) is navy + teal on the soft blue-to-beige; dark is teal + white on dark', () => {
  const css = html.match(/<style id="ol-css">([\s\S]*?)<\/style>/)?.[1] || ''
  assert.match(css, /:root\[data-theme="light"\] \.ol\{--ol-bg:linear-gradient\(135deg,#C9D7E8 0%,#E6E9E6 45%,#EFE3D3 100%\);--ol-body:#0A1F44;--ol-wing:#00BFA6/)
  assert.match(css, /\.ol\{--ol-bg:linear-gradient\(160deg,#2B3238[^;]*;--ol-body:#00BFA6;--ol-wing:#FFFFFF;--ol-line:#00BFA6/)
  assert.match(css, /\.ol\.ol-phone \.ol-word\{display:none\}/)
  assert.match(css, /animation:ol-wing 1\.6s/)
  assert.match(css, /prefers-reduced-motion:reduce\)\{\.ol \.olw,\.ol-word\{animation:none\}/)
})

test('it waits 300 ms before showing', () => {
  assert.match(loader, /export const WAIT_MS = 300/)
  assert.match(html, /\.ol\.ol-boot\{animation:ol-in \.2s ease \.3s forwards\}/)
})

test('every page-level loading state uses it', () => {
  assert.match(src('../../template/DataState.jsx'), /<Loader hold \/>/)
  assert.match(src('../layout/ShellSwap.jsx'), /const Spinner = \(\) => <Loader \/>/)
  assert.match(src('../layout/ProtectedRoute.jsx'), /if \(loading\) return <Loader \/>/)
  const app = src('../../App.jsx')
  assert.match(app, /if \(loading\) return <Loader \/>/)
  assert.doesNotMatch(app, /Suspense fallback=\{null\}/)
  assert.match(src('../../adminshell/AdminShell.jsx'), /<Suspense fallback=\{<Loader \/>\}><AdminApp \/>/)
  assert.match(src('../../main.jsx'), /adoptBoot\(\)\r?\n\r?\ncreateRoot/)
})

test('P1026: one full-screen loader until the page is ready, never a box inside the page', () => {
  const state = src('../../template/DataState.jsx')
  const css = html.match(/<style id="ol-css">([\s\S]*?)<\/style>/)?.[1] || ''
  // no in-page (area) loader anywhere
  for (const f of ['../Loader.jsx', '../../lib/loader.js', '../../template/DataState.jsx', '../../App.jsx']) assert.doesNotMatch(src(f.replace('../Loader.jsx', './Loader.jsx')), /Loader area|regionOf|ol-slot|ol-area/)
  assert.doesNotMatch(css, /ol-area|ol-slot/)
  // the first open holds the app behind the loader; later slow pages get a slim line, then the full screen after 2 s
  assert.match(css, /html\.ol-hold #root\{visibility:hidden\}/)
  assert.match(css, /\.ol-top\{position:fixed;top:0;left:0;right:0;height:3px/)
  assert.match(css, /\.ol-top i\{[^}]*background:#00BFA6/)
  assert.match(css, /\.ol-top\{[^}]*animation:ol-in \.2s ease \.3s forwards/)
  assert.match(loader, /export const SLOW_MS = 2000/)
  assert.match(state, /isBooted\(\) \? <PageWait \/> : <Loader hold \/>/)
  for (const f of ['../../template/TemplateFrame.jsx', '../../template/ful/FulFrame.jsx']) assert.match(src(f), /useDataBody\(status, page\.el\)/)
  for (const f of ['../../template/m/MobileFrame.jsx', '../../template/m/va/VaApp.jsx', '../../adminshell/m/AdminApp.jsx']) assert.match(src(f), /usePhoneBody\(/)
  const app = src('../../App.jsx')
  // P1153: the three old lazy agent pages (Leads, one lead, Calendar) left the router with the rest of the old portal.
  assert.equal((app.match(/Suspense fallback=\{<PageWait \/>\}/g) || []).length, 0)
})

test('the app intro is always the dark one: navy ground, big piece teal, wing white, in light and dark mode', () => {
  assert.match(intro, /fill="' \+ WHITE \+ '" d="' \+ BACK \+ '"\/>', 'oi-wing'/)
  assert.match(intro, /fill="' \+ TEAL \+ '" d="' \+ FRONT \+ '"\/>', 'oi-front'/)
  assert.match(intro, /background:' \+ NAVY/)
  assert.doesNotMatch(intro, /oi-light|LIGHT_BG/)
})

test('the theme is decided before the first paint: saved choice, else signed-out pages light, else the device', () => {
  const head = html.slice(0, html.indexOf('<style id="ol-css">'))
  assert.match(head, /saved === 'light'\) light = true/)
  assert.match(head, /saved === 'dark'\) light = false/)
  assert.match(head, /saved === 'system'\) light = sysLight/)
  assert.match(head, /else light = pub \|\| sysLight/)
  assert.match(head, /setAttribute\('data-theme', light \? 'light' : 'dark'\)/)
})

test('useTheme with nothing saved follows the device, like index.html', () => {
  const t = src('../../hooks/useTheme.js')
  assert.match(t, /localStorage\.getItem\(KEY\)\) \|\| 'system'/)
})

test('the native splash stays plain navy in light and dark (the intro is always navy)', () => {
  const cfg = JSON.parse(src('../../../capacitor.config.json'))
  assert.equal(cfg.plugins.SplashScreen.backgroundColor, '#0A1F44')
  assert.match(src('../../../android/app/src/main/res/values/splash_colors.xml'), /#0A1F44/)
})

test('P1167: one clean mark everywhere: smooth curves, wing painted first under the big piece, no line over the logo', () => {
  const brand = src('../../lib/brandMark.js')
  const front = pathOf(brand, 'MARK_FRONT'), back = pathOf(brand, 'MARK_BACK')
  assert.ok(front && back)
  for (const d of [front, back]) assert.ok((d.match(/[LC]/g) || []).length < 10, 'a few smooth curves, not a stair-stepped trace')
  assert.equal(pathOf(loader, 'MARK_BODY'), front)
  assert.equal(pathOf(loader, 'MARK_WING'), back)
  const boot = html.match(/<div id="ol-boot"[\s\S]*?<\/svg>/)?.[0] || ''
  assert.ok(boot.indexOf('class="olw"') < boot.indexOf('class="olb"'), 'boot loader paints the wing first')
  assert.ok(loader.indexOf('class="olw"') < loader.indexOf('class="olb"'), 'loader paints the wing first')
  assert.match(src('../ui/OhvaraMark.jsx'), /from '\.\.\/\.\.\/lib\/brandMark'/)
  // the intro: built from the clean mark; outlines under the shapes, the wing's outline masked off the big piece,
  // and the two shapes fade in as one layer
  assert.ok(intro.includes(front) && intro.includes(back))
  assert.ok(intro.indexOf("'oi-line'") < intro.indexOf("'<div class=\"oi-mark\">'"), 'outlines sit under the shapes')
  assert.match(intro, /<g mask="url\(#oi-mk\)"><path class="oi-ln"/)
  assert.match(intro, /an\(mark, \[\{ opacity: 0 \}, \{ opacity: 1 \}\], 600, 520/)
  // the phone sign-in page has no faint overlapping birds behind the card
  assert.doesNotMatch(src('../auth/PhoneAuth.jsx'), /pa-wm/)
  assert.doesNotMatch(src('../auth/phoneAuth.css'), /pa-wm/)
})
