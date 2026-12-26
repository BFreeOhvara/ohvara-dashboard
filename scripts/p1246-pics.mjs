// P1246 pictures and measures: the recruit portal on Marcus Dunn's sample days. node scripts/p1246-pics.mjs <outDir> [names]
import { chromium } from 'playwright'
import { mkdirSync, readFileSync, existsSync } from 'node:fs'
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true }); const B = 'http://localhost:5246/template', R = B + '/recruit/', A = B + '/team?agency=house&tab=agents&person=m1&marcus='
const back = async p => { await p.evaluate(() => document.querySelectorAll('[data-open-course]').forEach(a => { a.addEventListener('click', e => e.preventDefault()) })); await p.locator('[data-open-course]:visible').first().click(); await p.waitForSelector('[data-checkin="back"]') }
const V = { // name: [address, wait for, then]
  first: [R + 'first', '[data-hello]'], start: [R + 'day1', '.r46-one'], day5: [R + 'day5', '.r46-one'], back: [R + 'day5', '.r46-one', back], done: [R + 'day5', '.r46-one', async p => { await p.locator('[data-say="finished"]').click(); await p.waitForSelector('[data-one="rest"]') }], behind: [R + 'behind', '.r46-one'],
  chapters: [R + 'chapters', '.r46-one'], practice: [R + 'practice', '.r46-one'], license: [R + 'license', '.r46-one'], steps: [R + 'day5/steps', '.r46-steps'], early: [R + 'license/steps', '.r46-steps'], info: [R + 'first/info/live?as=leader', '.r46-group'], share: [R + 'first/info/share?as=leader', '.r46-group'], mine: [R + 'day5/info/reach', '.r46-group'], team: [R + 'day5/team', '.r46-board'],
  // P1276: the test booked while they study, the leader's own steps, and orientation waiting for the leader's form
  booked: [R + 'booked', '.r46-one'], bookit: [R + 'day1/steps/test', '.r46-steps'], pay: [R + 'practice/steps/license', '.r46-steps'], join: [R + 'license/steps/join', '.r46-steps'], train: [R + 'form/steps/train', '.r46-steps'], form: [R + 'form', '.r46-one'], nonpn: [R + 'nonpn', '.r46-one'],
  mineform: [A + 'form', '[data-mine]'], vtr: [A + 'licensed', '[data-need="vtr"]', async p => p.locator('[data-need="vtr"]').scrollIntoViewIfNeeded()],
  before: [R + 'moved/info/before', '[data-before]'], ask: [R + 'licensed', '.r46-one'], message: [R + 'ready', '[data-group-message]'], laststep: [R + 'ready/steps/calls', '[data-group-message]'], files: [R + 'moved/info/files', '[data-new-file]'], card: [A + 'moved', '[data-before-card]', async p => p.locator('[data-before-card]').scrollIntoViewIfNeeded()],
  lead: [R + 'day5?as=leader', '.r46-bar'], old: [R + 'old', '[data-old-link]'], panel: [A + 'day5', '[data-portal]'], quiet: [A + 'behind', '[data-quiet]'], missing: [A + 'almost', '[data-missing]'], ready: [A + 'ready', '[data-ready]'], make: [A + 'ready', '[data-ready]', async p => { await p.locator('[data-make]').click(); await p.waitForSelector('[data-make-yes]') }], youin: [B + '/?products=none&youin=1', '[data-youin]'],
}
const only = (process.argv[3] || '').split(',').filter(Boolean), sizes = (process.argv[4] || 'd,m,s').split(',')
const jobs = Object.entries(V).filter(([k]) => !only.length || only.includes(k)).flatMap(([k, v], n) => sizes.flatMap(z => (z === 's' ? ['light'] : ['light', 'dark']).map(th => ({ k, v, z, th, n }))))
const b = await chromium.launch(); let bad = 0
const run = async ({ k, v: [u, wait, then], z, th }) => { const name = `${k}-${z}-${th}`; let c; try {
  c = await b.newContext({ viewport: z === 'd' ? { width: 1440, height: 900 } : { width: z === 'm' ? 390 : 360, height: z === 'm' ? 844 : 740 }, isMobile: z !== 'd', hasTouch: z !== 'd', deviceScaleFactor: z === 'm' ? 1.5 : 1, reducedMotion: 'reduce', colorScheme: th })
  await c.addInitScript(t => localStorage.setItem('ohvara-theme', t), th)
  const p = await c.newPage(); p.setDefaultTimeout(12000); const err = []; p.on('pageerror', e => err.push(e.message)); p.on('console', m => m.type() === 'error' && !/Failed to load|net::/.test(m.text()) && err.push(m.text().slice(0, 160)))
  await p.goto(u, { timeout: 90000 }); await p.waitForSelector(wait, { timeout: 60000 }); if (then) await then(p); await p.waitForTimeout(900)
  const m = await p.evaluate(() => { const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && !e.closest('[inert]') && getComputedStyle(e).visibility !== 'hidden' }
    const roots = [...document.querySelectorAll('.r46, .r46-gate, .l46, .l46-in, .r46-sheet')], all = [...new Set(roots.flatMap(r => [...r.querySelectorAll('*')]))].filter(vis)
    const lum = s => { const a = s.match(/[\d.]+/g).map(Number); return a }
    return { x: document.documentElement.scrollWidth - innerWidth, over: [...new Set(all.filter(e => e.clientWidth && e.scrollWidth > e.clientWidth + 1 && !['inline'].includes(getComputedStyle(e).display) && getComputedStyle(e).textOverflow !== 'ellipsis' && !e.closest('.ma-track, .fx-title, .fx-tabs, .fx-top') && !e.matches('.ma-viewport')).map(e => String(e.className?.baseVal ?? e.className) || e.tagName))].slice(0, 4),
      off: all.filter(e => { const r = e.getBoundingClientRect(); return r.right > innerWidth + 1 && !e.closest('.tp-sky, .ma-page:not(.is-on)') }).length,
      small: innerWidth > 700 ? [] : [...new Set(all.filter(e => e.matches('button, a, input:not([type=file])')).filter(e => { const r = e.getBoundingClientRect(); return r.height < 43.5 || r.width < 40 }).map(e => (e.innerText || e.ariaLabel || e.className).slice(0, 24)))],
      tiny: [...new Set(all.filter(e => e.children.length === 0 && e.textContent.trim() && parseFloat(getComputedStyle(e).fontSize) < 11).map(e => e.textContent.slice(0, 12)))].slice(0, 3), load: /Loading/.test(document.body.innerText) } })
  const flag = m.x > 0 || m.over.length || m.off || m.small.length || m.tiny.length || m.load || err.length; if (flag) { bad++; console.log(name, JSON.stringify(m), err.slice(0, 2).join(' | ')) }
  await p.screenshot({ path: `${OUT}/${name}.png`, fullPage: z === 'd' && u.startsWith(R) })
} catch (e) { bad++; console.log(name, 'FAILED', e.message.split('\n')[0]) } finally { await c?.close() } }
await Promise.all(Array.from({ length: 8 }, async () => { while (jobs.length) await run(jobs.shift()) }))
console.log(bad ? `${bad} with something to look at` : 'all clean')
await b.close()
