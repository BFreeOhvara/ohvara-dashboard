// P1228 — Athena's phone call settings on the sample portal, leader and admin. node scripts/p1228-calls-shots.mjs <outDir> <base>
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { chromium } from 'playwright'

const OUT = process.argv[2]; const base = process.argv[3] || 'http://localhost:5228'
mkdirSync(OUT, { recursive: true })
const browser = await chromium.launch(); let bad = 0
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 100000).unref()
const ok = (n, p, i = '') => { if (!p) bad++; console.log(`${p ? 'PASS' : 'FAIL'}  ${n}${i !== '' ? `  (${i})` : ''}`) }
async function run(v, w, h, theme) {
  const n = `${v}-${theme}`; const p = await browser.newPage({ viewport: { width: w, height: h } })
  p.setDefaultTimeout(15000); const errs = []; p.on('pageerror', e => errs.push(e.message))
  await p.addInitScript(t => { try { localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
  await p.goto(`${base}/template/team?agency=house&tab=tracker`, { waitUntil: 'load' })
  await p.click('[data-athena-open]:visible', { timeout: 60000 }); await p.click('.at-tools button:has-text("Settings")')
  if (!process.argv.includes('--shown')) { await p.waitForTimeout(1200); ok(`${n} no Phone calls in Settings`, !/phone call/i.test(await p.textContent('.at-prefs')) && !(await p.$('[data-athena-calls]'))); ok(`${n} no errors`, !errs.length, errs.join(' | ')); await p.close(); return }
  const S = '[data-athena-calls]'; await p.waitForSelector(S); await p.waitForTimeout(500)
  const fits = () => p.evaluate(s => { const b = document.querySelector('.tp-sheet-b'); return b.scrollWidth <= b.clientWidth && document.documentElement.scrollWidth <= innerWidth && [...document.querySelectorAll(`${s} button, ${s} a`)].every(e => e.scrollWidth <= e.clientWidth + 1) }, S)
  const see = () => p.evaluate(s => document.querySelector(s).scrollIntoView({ block: 'start' }), S).then(() => p.waitForTimeout(250))
  ok(`${n} off until they agree, with the words on screen`, await p.getAttribute(S, 'data-athena-calls') === 'off' && /an AI, may call my cell ending 0118/.test(await p.textContent('[data-words]')))
  ok(`${n} off: fits`, await fits()); await see(); await p.screenshot({ path: join(OUT, `1-off-${n}.png`) })
  await p.click(`${S} .tp-primary`); await p.waitForSelector('[data-athena-calls=on]'); await p.waitForTimeout(400); ok(`${n} on: fits`, await fits())
  await p.click(`${S} .at-days button:has-text("Fri")`); await p.waitForTimeout(350); ok(`${n} a day comes off`, await p.getAttribute(`${S} .at-days button:has-text("Fri")`, 'aria-pressed') === 'false')
  const card = decodeURIComponent(await p.getAttribute('[data-save-contact]', 'href')); ok(`${n} the contact says Athena`, /FN:Athena/.test(card) && /TEL;TYPE=VOICE:\+1/.test(card))
  await see(); await p.screenshot({ path: join(OUT, `2-on-${n}.png`) })
  ok(`${n} buttons tall enough`, await p.$$eval(`${S} button:not([role=switch]), ${S} a`, x => x.every(e => e.getBoundingClientRect().height >= 36)))
  await p.click(`${S} [role=switch]`); await p.waitForSelector('[data-athena-calls=off]'); ok(`${n} one tap turns it off`, true)
  ok(`${n} no errors`, !errs.length, errs.join(' | ')); await p.close()
}
await Promise.all([run('phone', 390, 844, 'light'), run('phone', 390, 844, 'dark'), run('desktop', 1440, 900, 'light'), run('desktop', 1440, 900, 'dark')])
await browser.close(); console.log(bad ? `${bad} FAILED` : 'ALL PASS')
