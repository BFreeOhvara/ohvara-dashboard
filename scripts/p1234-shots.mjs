// P1234 — My Path and the leaders' chapter view on sample data: measures and pictures.
// node scripts/p1234-shots.mjs <outDir> <base> [name filter]
import { chromium } from 'playwright'
import { mkdirSync } from 'node:fs'
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 90000).unref()
const [OUT, B, only] = process.argv.slice(2); mkdirSync(OUT, { recursive: true })
const P = (n, who, o = {}) => ({ n, url: `/template/path/${who}`, wait: '[data-my-path]', w: 390, h: 844, t: 'light', ...o })
const VIEWS = [
  P('home', 'marcus'), P('home-dark', 'marcus', { t: 'dark' }), P('home-360', 'marcus', { w: 360, h: 740 }), P('home-full', 'marcus', { full: true }), P('home-desktop', 'marcus', { w: 1280, h: 860 }),
  P('new', 'new'), P('booked', 'booked'), P('booked-full', 'booked', { full: true }), P('result', 'result'), P('failed', 'failed'), P('passed', 'passed'), P('licensed', 'licensed'), P('gone', 'gone'), P('test-book', 'studied'), P('recordings', 'recordings'), P('signoff', 'signoff'), P('sessions', 'signoff', { act: async p => { await p.click('[data-go]'); await p.waitForSelector('.p34-why [role="radio"]') } }), P('ct', 'ct'), P('mi', 'mi'), P('mi-failed', 'mi-failed'), P('ct-failed', 'ct-failed'), P('ct-prints', 'ct-prints'), P('ga-code', 'ga-licensed'), P('co-ask', 'co-prints'),
  P('stuck', 'marcus?open=stuck'), P('board', 'marcus?open=board'), P('pick', 'marcus?open=chapters'), P('info', 'marcus?open=info', { tall: 1650 }),
  P('win', 'marcus', { act: async p => { await p.click('[data-go]'); await p.waitForSelector('[data-win]') } }),
  ...['light', 'dark'].flatMap(t => [
    { n: `leader-desktop-${t}`, url: '/template/team?agency=house&tab=tracker', wait: '[data-person]', w: 1440, h: 900, t },
    { n: `leader-phone-${t}`, url: '/template/team?agency=house&tab=tracker', wait: '[data-person]', w: 390, h: 844, t }]),
  { n: 'leader-stuck', url: '/template/team?agency=house&tab=tracker&person=t1', wait: '[data-chapters]', w: 390, h: 1300, t: 'light', act: p => p.click('[data-chapters]') },
  { n: 'leader-send', url: '/template/team?agency=house&tab=tracker&person=t6', wait: '[data-path-send]', w: 390, h: 844, t: 'light', act: async p => {
    await p.click('[data-path-send]'); await p.fill('[data-path-email]', 'curtis@example.com'); await p.click('.c34-ask button[type="submit"]'); await p.waitForSelector('[data-path-replace]')
    await p.click('[data-path-replace]'); await p.click('[data-path-replace-yes]'); await p.waitForSelector('[data-path-replace-yes]', { state: 'detached' }); await p.locator('[data-their-path]').scrollIntoViewIfNeeded() } },
  { n: 'leader-settings', url: '/template/team?agency=house&tab=tracker', wait: '[data-person]', w: 1440, h: 900, t: 'light', act: async p => {
    await p.click('[aria-label="Tracker settings"]'); await p.locator('[data-path-rules]').scrollIntoViewIfNeeded(); await p.fill('[data-path-rules] input[type="url"]', 'http://x'); await p.waitForSelector('text=The course link starts with https://')
    await p.fill('[data-path-rules] input[type="url"]', 'https://course.example.com'); await p.click('.tp-sheet-f .tp-primary'); await p.waitForSelector('[data-tracker-rules]', { state: 'detached' })
    await p.click('[aria-label="Tracker settings"]'); if (await p.inputValue('[data-path-rules] input[type="url"]') !== 'https://course.example.com') throw new Error('the course link did not stick'); await p.locator('[data-path-rules]').scrollIntoViewIfNeeded() } },
  { n: 'leader-copy', url: '/template/team?agency=house&tab=tracker&person=t9', wait: '[data-copy-info]', w: 390, h: 1700, t: 'dark', act: p => p.click('[data-copy-info]') },
  { n: 'leader-xcel', url: '/template/team?agency=house&tab=tracker', wait: '[data-person]', w: 1440, h: 900, t: 'light', act: async p => { await p.click('[aria-label="Upload XCEL report"]'); await p.waitForSelector('[data-xcel]') } },
].filter(v => !only || new RegExp(only).test(v.n))
const b = await chromium.launch(); let bad = 0
const ok = (n, p, i = '') => { if (!p) { bad++; console.log(`BAD  ${n} ${i}`) } }
const run = async v => {
  const c = await b.newContext({ viewport: { width: v.w, height: v.tall || v.h }, deviceScaleFactor: 2, isMobile: v.w < 700, hasTouch: v.w < 700, colorScheme: v.t })
  await c.addInitScript(x => localStorage.setItem('ohvara-theme', x), v.t)
  const p = await c.newPage(); p.setDefaultTimeout(12000); const errs = []; p.on('pageerror', e => errs.push(e.message))
  await p.goto(B + v.url); await p.waitForSelector(v.wait); await p.waitForTimeout(700)
  if (v.act) { await v.act(p); await p.waitForTimeout(600) }
  if (v.full) { await p.setViewportSize({ width: v.w, height: await p.evaluate(() => document.documentElement.scrollHeight) }); await p.waitForTimeout(300) }
  await p.screenshot({ path: `${OUT}/${v.n}.png` })
  const m = await p.evaluate(() => {
    const box = document.querySelector('.p34') || document.querySelector('.c34, [data-tab="tracker"]')
    const all = [...document.querySelectorAll('.p34 button, .p34 a, .p34-form button, .p34-why button, .p34-pick button, .c34 button')].filter(e => e.offsetHeight)
    return { side: document.documentElement.scrollWidth - innerWidth, small: innerWidth < 700 ? all.filter(e => e.offsetHeight < 43).map(e => `${e.innerText.slice(0, 20)} ${e.offsetHeight}`) : [],
      cut: [...box.querySelectorAll('b, small, p, h1, h2, strong')].filter(e => e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== 'inline').map(e => e.innerText.slice(0, 40)),
      tiny: [...box.querySelectorAll('*')].filter(e => e.childNodes.length && [...e.childNodes].some(x => x.nodeType === 3 && x.data.trim()) && parseFloat(getComputedStyle(e).fontSize) < 12).map(e => e.innerText.slice(0, 20)) }
  })
  ok(`${v.n} sideways`, m.side <= 0, m.side); ok(`${v.n} tap size`, !m.small.length, m.small.join(' | ')); ok(`${v.n} cut`, !m.cut.length, m.cut.join(' | ')); ok(`${v.n} text size`, !m.tiny.length, m.tiny.join(' | ')); ok(`${v.n} errors`, !errs.length, errs.join('|').slice(0, 300))
  await c.close()
}
const q = [...VIEWS]; await Promise.all(Array.from({ length: 5 }, async () => { while (q.length) { const v = q.shift(); try { await run(v) } catch (e) { ok(v.n, false, e.message.slice(0, 200)) } } }))
await b.close(); console.log(bad ? `${bad} BAD` : `all good, ${VIEWS.length} views`)
