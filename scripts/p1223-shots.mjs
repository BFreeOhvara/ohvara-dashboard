// P1223 — the Agent Tracker on the sample portals (nothing real). node scripts/p1223-shots.mjs <outDir> <base>
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'
const OUT = process.argv[2]; const base = process.argv[3] || 'http://localhost:5223'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
let bad = 0
const ok = (n, p, i = '') => { if (!p) bad++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${i !== '' ? `  (${i})` : ''}`) }
async function open(url, w, h, theme) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: w < 700 ? 2 : 1 })
  page.errs = []
  page.on('pageerror', e => page.errs.push(e.message))
  page.on('console', m => m.type() === 'error' && !/127\.0\.0\.1|ERR_|Failed to load/.test(m.text()) && page.errs.push(m.text().slice(0, 200)))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.goto(base + url, { waitUntil: 'load' })
  await page.waitForSelector('.t23-row', { timeout: 60000 })
  await page.waitForTimeout(1200)
  return page
}
const side = p => p.evaluate(() => document.scrollingElement.scrollWidth - innerWidth)
const small = p => p.evaluate(() => [...document.querySelectorAll('.t23 button, .t23-p button, .t23-p a')].filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height < 30 }).map(e => e.textContent || e.ariaLabel))
const URL_ = '/template/team?agency=house&tab=tracker'
const views = [['phone', 390, 844], ['desktop', 1440, 900]].flatMap(v => ['light', 'dark'].map(t => [...v, t]))
const looks = views.map(async ([v, w, h, theme]) => {
  const p = await open(URL_, w, h, theme)
  const n = `${v}-${theme}`
  await p.screenshot({ path: join(OUT, `1-list-${n}.png`) })
  ok(`${n} no sideways scroll`, await side(p) <= 0, await side(p))
  ok(`${n} avatars wear the status colour`, await p.evaluate(() => [...document.querySelectorAll('.t23-row')].filter(r => r.dataset.status !== 'none').every(r => getComputedStyle(r.querySelector('.tp-av')).backgroundColor === getComputedStyle(r.querySelector('.t23-why i')).backgroundColor)))
  ok(`${n} counts on screen without scrolling`, await p.evaluate(() => document.querySelector('.t23-counts').getBoundingClientRect().bottom < innerHeight * .75), await p.evaluate(() => Math.round(document.querySelector('.t23-counts').getBoundingClientRect().bottom)))
  await p.click('[data-person="t2"]'); await p.waitForTimeout(700)
  await p.screenshot({ path: join(OUT, `2-person-${n}.png`) })
  ok(`${n} drawer fits`, await p.evaluate(() => { const b = document.querySelector('.tp-sheet-b'); return b.scrollWidth <= b.clientWidth }))
  ok(`${n} tap targets`, !(await small(p)).length, (await small(p)).join('|'))
  ok(`${n} no errors`, !p.errs.length, p.errs.join(' | '))
  await p.close()
})
// what it does, once
const does = (async () => {
  const p = await open(URL_, 390, 844, 'light')
  const count = k => p.textContent(`[data-count=${k}] b`)
  const before = [await count('off'), await count('watch'), await count('on')].join('/')
  await p.click('[data-count=watch]'); await p.waitForTimeout(200)
  ok('tap Watch filters', (await p.$$eval('.t23-row', r => r.every(x => x.dataset.status === 'watch'))), before)
  await p.click('[data-count=watch]')
  await p.click('[data-person="t6"]'); await p.waitForTimeout(500)
  await p.screenshot({ path: join(OUT, '3-exam-result-phone.png') })
  await p.click('text="Passed" >> nth=-1'); await p.waitForTimeout(900)
  ok('Passed moves them on', /Passed/.test(await p.textContent('.tp-sheet .tp-sub')), await p.textContent('.tp-sheet .tp-sub'))
  await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  await p.click('[data-person="t1"]'); await p.waitForTimeout(500)
  await p.screenshot({ path: join(OUT, '4-studying-phone.png') })
  await p.click('[data-need=exam_booked] button'); await p.waitForTimeout(300)
  await p.click('.t23-date .sl-btn, .t23-date button >> nth=0'); await p.waitForTimeout(400)
  await p.click('[role=option] >> nth=5'); await p.waitForTimeout(400)
  await p.click('.t23-date button >> nth=1'); await p.waitForTimeout(400)
  await p.click('[role=option] >> nth=6'); await p.waitForTimeout(400)
  await p.click('.t23-date >> text=Save'); await p.waitForTimeout(900)
  ok('Booking an exam moves them to Exam booked', /Exam booked/.test(await p.textContent('.tp-sheet .tp-sub')), await p.textContent('.t23-now b'))
  await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  await p.click('[aria-label="Tracker settings"]'); await p.waitForTimeout(600)
  await p.screenshot({ path: join(OUT, '5-settings-phone.png') })
  ok('a leader has no Discord switch (admins only)', !(await p.$('[role=switch][aria-label="One daily line in leaders-chat"]')))
  await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  await p.click('[data-person="t9"]'); await p.waitForTimeout(500)
  await p.click('button[aria-label^="Next check on"], [aria-label^="Next check on"] button'); await p.waitForTimeout(400)
  await p.click('[role=option] >> nth=3'); await p.waitForTimeout(900)
  ok('a next check date saves', /^Check (?!on)/.test((await p.textContent('.t23-p section:has(#t23-hand)')).split('Nobody yet').pop()) || /Check \w{3} \w{3} \d/.test(await p.textContent('.t23-p section:has(#t23-hand)')))
  ok('the person sheet still fits', await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth))
  await p.screenshot({ path: join(OUT, '9-person-check-phone.png') })
  await p.keyboard.press('Escape'); await p.waitForTimeout(500)
  await p.click('[aria-label="Who came to training"]'); await p.waitForTimeout(600)
  await p.screenshot({ path: join(OUT, '6-training-phone.png') })
  ok('leader has no file button', !(await p.$('[aria-label="Update from a file"]')))
  ok('no errors', !p.errs.length, p.errs.join(' | '))
  await p.close()
})()
// Brayden's side: the Tracker tab in Admin, and the file preview (new / changed / asked), twice
const CSV = ['Agent Name,Agent NPN,Program Type,Commission Tier,Licensed States Detail,TransAmerica Status,TransAmerica Date,TransAmerica Writing #,Ethos Status,Ethos Date,Ethos Writing #',
  'Malik Osborne,20010002,Spark,55,"AL, AZ, CO, FL, GA, MD, MI, MS",Completed,12/20/2026,W1,Not Started,,', 'Imani Brooks,20010007,Spark,90,"AL, AZ, CO",Not Started,,,Completed,12/20/2026,W2',
  'Pete Nolan,,Spark,55,"TX",Sent to Carrier,12/19/2026,W3,Not Started,,', 'Dominic Shaw,20010099,Spark,55,"TX, GA",Sent to Producer,12/18/2026,W4,Completed,12/12/2026,W5'].join('\n')
const admin = ['phone', 'desktop'].map(async v => {
  const p = await browser.newPage({ viewport: v === 'phone' ? { width: 390, height: 844 } : { width: 1440, height: 900 }, deviceScaleFactor: v === 'phone' ? 2 : 1 })
  const errs = []; p.on('pageerror', e => errs.push(e.message))
  await p.goto(`${base}/preview/admin/agents`, { waitUntil: 'load' })
  await p.waitForSelector('[role=tab]:has-text("Tracker")', { timeout: 50000 }); await p.waitForTimeout(800)
  // a real click scrolls the phone's page pager sideways; press it in the page instead
  await p.evaluate(() => [...document.querySelectorAll('[role=tab]')].find(t => /^Tracker/.test(t.textContent)).click()); await p.waitForSelector('.t23-row'); await p.waitForTimeout(600)
  ok(`admin ${v}: the tabs fit`, await p.evaluate(() => [...document.querySelectorAll('[role=tab]')].filter(t => /^(Tracker|Our team)/.test(t.textContent)).every(t => { const r = t.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth })))
  await p.screenshot({ path: join(OUT, `7-admin-${v}.png`) })
  ok(`admin ${v}: no sideways scroll`, await side(p) <= 0, await side(p))
  const load = async () => { await p.setInputFiles('.t23-file', { name: 'contracting.csv', mimeType: 'text/csv', buffer: Buffer.from(CSV) }); await p.waitForTimeout(500) }
  await p.click('[aria-label="Update from a file"]'); await p.waitForTimeout(500); await load()
  await p.screenshot({ path: join(OUT, `8-import-${v}.png`) })
  ok(`admin ${v}: new, changed, asked`, (await p.$$eval('[data-import-group]', g => g.map(x => `${x.dataset.importGroup} ${x.querySelectorAll('li').length}`).join(', '))) === 'ask 1, New 1, Changed 2')
  ok(`admin ${v}: can't save with a question open`, await p.isDisabled('[data-import-save]'))
  await p.click('.is-ask button'); await p.waitForTimeout(400); await p.click('[role=option]:has-text("Peter Nolan")'); await p.waitForTimeout(400)
  await p.click('[data-import-save]'); await p.waitForTimeout(800)
  ok(`admin ${v}: saved`, /1 new, 3 changed/.test(await p.textContent('.t23-saved')))
  await load()
  ok(`admin ${v}: same file again has nothing to save`, /Nothing new/.test(await p.textContent('[data-import-save]')) && /4 already/.test(await p.textContent('[data-tracker-import]')))
  ok(`admin ${v}: no writing numbers or tiers on screen`, !/W[1-5]\b|Tier \d\d/.test(await p.textContent('body')))
  ok(`admin ${v}: no errors`, !errs.length, errs.join('|'))
  await p.close()
})
const agents = ['house', 'agency'].map(async who => {
  const p = await browser.newPage({ viewport: { width: 390, height: 844 } })
  await p.goto(`${base}/template/team?teammember=${who}&tab=tracker`, { waitUntil: 'load' }); await p.waitForTimeout(2500)
  ok(`a regular agent (${who}) sees no Tracker`, !(await p.$('.t23')) && !/Tracker/.test(await p.textContent('body')))
  await p.close()
})
const all = await Promise.allSettled([...looks, does, ...admin, ...agents])
all.filter(r => r.status === 'rejected').forEach(r => ok('ran to the end', false, r.reason.message.slice(0, 300)))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS')
process.exit(bad ? 1 : 0)
