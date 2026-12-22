// P1224 — Athena on the sample portal (nothing real, no AI). node scripts/p1224-shots.mjs <outDir> <base>
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const OUT = process.argv[2]
const base = process.argv[3] || 'http://localhost:5224'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch()
let bad = 0
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 100000).unref()
const ok = (n, p, i = '') => { if (!p) bad++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${i !== '' ? `  (${i})` : ''}`) }
const HOME = '/template/team?agency=house&tab=tracker'

async function open(w, h, theme, url = HOME) {
  const page = await browser.newPage({ viewport: { width: w, height: h }, deviceScaleFactor: w < 700 ? 2 : 1 })
  page.setDefaultTimeout(12000)
  page.errs = []
  page.on('pageerror', e => page.errs.push(e.message))
  page.on('console', m => m.type() === 'error' && !/127\.0\.0\.1|ERR_|Failed to load/.test(m.text()) && page.errs.push(m.text().slice(0, 300)))
  await page.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await page.goto(base + url, { waitUntil: 'load' })
  await page.waitForSelector('[data-athena-open]:visible', { timeout: 60000 })
  await page.waitForTimeout(900)
  return page
}
const fits = p => p.evaluate(() => { const b = document.querySelector('.tp-sheet-b'); return b.scrollWidth <= b.clientWidth && document.documentElement.scrollWidth <= innerWidth })
const small = p => p.evaluate(() => [...document.querySelectorAll('.tp-sheet button, .tp-sheet a')]
  .filter(e => { const r = e.getBoundingClientRect(); return r.width && r.height < 36 && !e.closest('.tp-sheet-h, .at-text, .at-q, .at-card span') }).map(e => e.textContent || e.ariaLabel))
const say = async (p, t) => {
  const before = await p.$$eval('.at-m.is-her', x => x.length)
  await p.fill('.at-form textarea', t)
  await p.click('.at-send')
  await p.waitForFunction(n => document.querySelectorAll('.at-m.is-her').length > n && !document.querySelector('.at-dots'), before)
  await p.waitForTimeout(500)
}
const lastText = p => p.$$eval('.at-m.is-her', x => x[x.length - 1].innerText)

async function look(v, w, h, theme) {
  const n = `${v}-${theme}`
  const p = await open(w, h, theme)
  await p.screenshot({ path: join(OUT, `0-button-${n}.png`) })
  await p.click('[data-athena-open]:visible')
  await p.waitForSelector('[data-ask]')
  await p.waitForTimeout(900)
  await p.evaluate(() => { document.querySelector('.tp-sheet-b').scrollTop = 0 })
  await p.waitForTimeout(200)
  await p.screenshot({ path: join(OUT, `1-checkin-${n}.png`) })
  ok(`${n} sheet fits`, await fits(p))
  ok(`${n} tap targets`, !(await small(p)).length, (await small(p)).join('|'))
  ok(`${n} at most 5 questions`, (await p.$$('[data-ask]')).length <= 5, (await p.$$('[data-ask]')).length)
  await say(p, 'What does Malik need?')
  await say(p, 'Add a recruit: Jada Cole, 512-555-0100')
  await say(p, 'Remove Tasha')
  await p.screenshot({ path: join(OUT, `2-talk-${n}.png`) })
  ok(`${n} no errors`, !p.errs.length, p.errs.join(' | '))
  await p.close()
}
await Promise.all([look('phone', 390, 844, 'light'), look('phone', 390, 844, 'dark'), look('desktop', 1440, 900, 'light'), look('desktop', 1440, 900, 'dark')])

// what it does, once
const p = await open(390, 844, 'light')
await p.click('[data-athena-open]:visible')
await p.waitForSelector('[data-ask]')
await p.waitForTimeout(700)
await p.click('[data-ask^="t6|result"] [data-answer=passed]')
await p.waitForTimeout(900)
ok('Passed: saved with Undo, fingerprints asked next', /Passed the exam/.test(await p.textContent('.at-log')) && !!(await p.$('[data-ask^="t6|after"]')))
ok('the question shows what was picked', /Passed/.test(await p.textContent('[data-ask^="t6|result"] .at-state')))
await p.click('[data-ask^="t6|after"] [data-answer=fingerprints_booked]')
await p.waitForTimeout(300)
await p.click('[data-ask^="t6|after"] .at-more button >> nth=0')
await p.waitForTimeout(500)
await p.click('[role=option] >> nth=3')
await p.waitForTimeout(400)
await p.click('[data-ask^="t6|after"] .at-more [type=submit]')
await p.click('[data-ask^="t6|after"] [data-answer=license]')
await p.waitForTimeout(200)
await p.screenshot({ path: join(OUT, '3-ticks-phone.png') })
await p.click('[data-ask^="t6|after"] [data-save]')
await p.waitForTimeout(900)
ok('several ticks save as one change', /Fingerprints[\s\S]*License bought/.test(await lastText(p)), (await lastText(p)).replace(/\n/g, ' / '))
await p.click('[data-undo] >> nth=-1')
await p.waitForTimeout(900)
ok('Undo', /Undone/.test(await lastText(p)))
await say(p, 'ethos partial counts')
ok('a rule waits for a tap, with before and after', /Before[\s\S]*After/.test(await lastText(p)))
await p.click('[data-yes] >> nth=-1')
await p.waitForTimeout(800)
ok('rule confirmed', /Done/.test(await lastText(p)))
await say(p, 'text Renee')
ok('a draft opens their own Messages', /^sms:/.test(await p.getAttribute('.is-draft a', 'href')))
await p.screenshot({ path: join(OUT, '4-rule-draft-phone.png') })
await say(p, 'remind me to call Owen tomorrow')
await p.click('.at-tools button >> nth=0')
await p.waitForTimeout(400)
await p.screenshot({ path: join(OUT, '5-todos-phone.png') })
ok('the to-do is on the list', /call Owen/i.test(await p.textContent('.at-todos')))
await p.click('.tp-sheet [aria-label=Back]')
await p.waitForTimeout(300)
await p.click('.at-tools button >> nth=1')
await p.waitForTimeout(400)
await p.screenshot({ path: join(OUT, '6-settings-phone.png') })
ok('settings fit', await fits(p))
await p.click('.tp-sheet [aria-label=Back]')
await p.waitForTimeout(300)
await say(p, 'What does Malik need?')
await p.click('.at-text .at-name >> nth=-1')
await p.waitForTimeout(1200)
ok('a name opens the person on the Tracker', /Malik Osborne/.test(await p.textContent('.tp-sheet h2')))
await p.keyboard.press('Escape')
await p.waitForTimeout(600)
ok('closing drops it from the address', !/person=/.test(p.url()))
ok('Unconfirmed on the row', /Unconfirmed/.test(await p.textContent('[data-person=t18]')))
await p.screenshot({ path: join(OUT, '7-unconfirmed-phone.png') })
ok('no errors', !p.errs.length, p.errs.join(' | '))
await p.close()

for (const u of ['/template/calendar?agency=house', '/template/leads?agency=house']) {
  const q = await open(1440, 900, 'light', u)
  ok(`the button is on ${u}`, true)
  await q.close()
}
const m = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await m.goto(`${base}/template/team?teammember=house`, { waitUntil: 'load' })
await m.waitForTimeout(2500)
ok('a regular agent has no button', !(await m.$('[data-athena-open]')))
await browser.close()
console.log(bad ? `${bad} FAILED` : 'ALL PASS')
