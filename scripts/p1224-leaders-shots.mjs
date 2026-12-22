// P1224 — two Team Leaders answering the same questions, on the sample portal. node scripts/p1224-leaders-shots.mjs <outDir> <base>
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const OUT = process.argv[2]; const base = process.argv[3] || 'http://localhost:5224'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch(); let bad = 0
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 90000).unref()
const ok = (n, p, i = '') => { if (!p) bad++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${i !== '' ? `  (${i})` : ''}`) }
// the page's own copies of the sample, so the script can be the other leader
const hook = async p => { await p.addScriptTag({ type: 'module', content: "import * as a from '/src/template/athenaSample1224.js'; import * as t from '/src/template/trackerSample1223.js'; window.__at = { a, t }" }); await p.waitForFunction(() => window.__at) }
const view = (p, sel) => p.evaluate(s => { const e = [...document.querySelectorAll(s)].pop(); e.scrollIntoView({ block: 'center' }) }, sel).then(() => p.waitForTimeout(250))

async function run(v, w, h, theme) {
  const n = `${v}-${theme}`; const p = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: w < 700 ? 2 : 1 })
  p.setDefaultTimeout(12000); const errs = []; p.on('pageerror', e => errs.push(e.message))
  await p.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await p.goto(`${base}/template/team?agency=house&tab=tracker`, { waitUntil: 'load' })
  await p.click('[data-athena-open]:visible', { timeout: 60000 }); await p.waitForSelector('[data-ask]'); await p.waitForTimeout(900); await hook(p)
  ok(`${n} the other leader’s answer shows on this one’s card`, /^Marcus: Not yet/.test(await p.textContent('[data-ask^="t4|"] .at-state')), await p.textContent('[data-ask^="t4|"] .at-state'))
  ok(`${n} who is handling them`, /handling/.test(await p.textContent('.at-hand')), (await p.$$eval('.at-hand', x => x.map(e => e.textContent))).join(' | '))
  const car = '[data-ask^="t2|carriers"]'; const id = await p.getAttribute(car, 'data-ask')
  await p.click(`${car} [data-pick="TransAmerica:done"]`); await p.click(`${car} [data-pick="Americo:waiting"]`); await view(p, car)
  await p.screenshot({ path: join(OUT, `8-carriers-${n}.png`) })
  ok(`${n} fits`, await p.evaluate(() => { const b = document.querySelector('.tp-sheet-b'); return b.scrollWidth <= b.clientWidth && document.documentElement.scrollWidth <= innerWidth }))
  ok(`${n} no cut-off words on the buttons`, await p.$$eval('.at-seg button', x => x.every(e => e.scrollWidth <= e.clientWidth && e.getBoundingClientRect().height >= 36)))
  // Marcus saves a different answer a moment earlier: his stays, the new one is added, and the two are shown
  await p.evaluate(([id, sel]) => { window.__at.a.otherLeader(id, [{ id: 'TransAmerica', is: 'no' }]); document.querySelector(sel).click() }, [id, `${car} [data-save]`])
  await p.waitForSelector('[data-card=clash]'); await p.waitForTimeout(500)
  await p.screenshot({ path: join(OUT, `9-two-answers-${n}.png`) })
  const text = await p.$$eval('.at-m.is-her', x => x[x.length - 1].innerText)
  ok(`${n} both answers shown, nothing overwritten`, /Marcus already said “TransAmerica rejected”/.test(text) && /Americo: Sent to Carrier/.test(text), text.replace(/\n/g, ' / '))
  await p.click('[data-mine]'); await p.waitForTimeout(900)
  ok(`${n} the correction is saved and the choice closes`, !(await p.$('[data-card=clash]')) && /TransAmerica: Completed/.test(await p.$$eval('.at-m.is-her', x => x[x.length - 1].innerText)))
  // change another leader's answer from its card
  await p.click('[data-ask^="t4|"] [data-change]'); await p.waitForTimeout(200); ok(`${n} Change opens it again`, !!(await p.$('[data-ask^="t4|"][data-status=open]')))
  await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  await p.goto(`${base}/template/team?agency=house&tab=tracker&person=t2`, { waitUntil: 'load' }); await p.waitForSelector('.t23-cars'); await p.waitForTimeout(500)
  ok(`${n} no errors`, !errs.length, errs.join(' | ')); await p.close()
}
await Promise.all([run('phone', 390, 844, 'light'), run('phone', 390, 844, 'dark'), run('desktop', 1440, 900, 'light')])

// where each carrier fact came from, and nobody with nothing on file is skipped
const p = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 })
await p.goto(`${base}/template/team?agency=house&tab=tracker`, { waitUntil: 'load' }); await p.click('[data-athena-open]:visible', { timeout: 60000 }); await p.waitForSelector('[data-ask]'); await hook(p)
await p.evaluate(async () => {
  const { sampleTracker, putPerson } = window.__at.t; const m = sampleTracker().people.find(x => x.id === 't2')
  putPerson('t2', { ...m, carriers: m.carriers.map((c, i) => ({ ...c, on: '2026-12-19', ...(i ? { src: 'eterna' } : { src: 'leader', by: 'Dana Whitfield' }) })) })
  for (const x of sampleTracker().people) if (!['t2', 't18'].includes(x.id) && x.step !== 'contracting') putPerson(x.id, { ...x, step: 'selling', dates: {}, confirmed_at: new Date().toISOString(), check_at: null, carriers: [] })
  window.__at.a.resetAthena(); await window.__at.a.SAMPLE_ATHENA.home(); await window.__at.a.SAMPLE_ATHENA.prefs({})
})
await p.waitForTimeout(900)
const none = await p.$('[data-ask$="|nocarriers"]'); ok('someone with nothing on file is asked about', !!none)
if (none) { await view(p, '[data-ask$="|nocarriers"]'); await p.screenshot({ path: join(OUT, '10-nothing-on-file-phone.png') }) }
await p.click('.tp-sheet .at-name >> nth=0').catch(() => {}); await p.waitForTimeout(300)
await p.evaluate(() => { history.pushState({}, '', '/template/team?agency=house&tab=tracker&person=t2'); dispatchEvent(new PopStateEvent('popstate')) }); await p.waitForTimeout(900)
const from = await p.$('.t23-from'); ok('the person’s page says who said it', !!from, from ? await from.textContent() : '')
if (from) { await view(p, '.t23-cars'); await p.screenshot({ path: join(OUT, '11-source-phone.png') }) }
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS')
