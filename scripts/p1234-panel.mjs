// P1234 — a real browser opens a person's page with the server's own answers (the "shape:" lines of the database test).
// node scripts/p1234-panel.mjs <outDir>
import { chromium } from 'playwright'
import { createServer } from 'vite'
import { mkdirSync, readFileSync } from 'node:fs'
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 85000).unref()
const OUT = process.argv[2]; mkdirSync(OUT, { recursive: true })
const sql = readFileSync('supabase/tests/p1234_my_path.sql', 'utf8')
const shape = k => JSON.parse(new RegExp(`'(\\{.*\\})'::jsonb, .*-- shape:${k}\\b`).exec(sql)[1].replaceAll("''", "'"))
process.env.VITE_SUPABASE_URL ||= 'https://db.invalid'; process.env.VITE_SUPABASE_ANON_KEY ||= 'sample' // sample pages only, nothing is reached
const s = await createServer({ server: { port: 5934, strictPort: true, hmr: false, fs: { strict: false } }, logLevel: 'error' }); await s.listen()
const b = await chromium.launch(); let bad = 0, n = 0
const ok = (what, p, i = '') => { n++; if (!p) { bad++; console.log(`BAD  ${what} ${i}`) } }
const TAB = '/template/team?agency=house&tab=tracker'
{ const p = await b.newPage(); await p.goto(`http://localhost:5934${TAB}`); await p.waitForSelector('[data-person]'); await p.waitForTimeout(4000); await p.close() } // vite reloads once after it finds the packages
for (const [w, h, t] of [[390, 844, 'light'], [1440, 900, 'dark']]) {
  const c = await b.newContext({ viewport: { width: w, height: h }, isMobile: w < 700, hasTouch: w < 700, colorScheme: t })
  await c.addInitScript(x => localStorage.setItem('ohvara-theme', x), t)
  const p = await c.newPage(); p.setDefaultTimeout(20000); const errs = []; p.on('pageerror', e => errs.push(e.message))
  await p.goto(`http://localhost:5934${TAB}`); await p.waitForSelector('[data-person="t6"]').catch(async e => { console.log(errs.join(), (await p.evaluate(() => document.body.innerText)).slice(0, 600)); throw e })
  await p.waitForTimeout(3000); await p.waitForSelector('[data-person="t6"]') // the dev page loads itself a second time on a first visit
  await p.addScriptTag({ type: 'module', content: "import * as m from '/src/template/trackerSample1223.js'; window.sampleT = m" }); await p.waitForFunction(() => window.sampleT)
  await p.evaluate(() => { window.stay = true })
  const put = x => p.evaluate(x => { const m = window.sampleT; m.putPerson('t6', { ...m.sampleTracker().people.find(q => q.id === 't6'), path_link: undefined, ...x }) }, x)
  const shut = async () => { await p.keyboard.press('Escape'); await p.waitForSelector('[data-tracker-person]', { state: 'detached' }) }
  const show = async () => { await p.click('[data-person="t6"]'); await p.waitForSelector('[data-tracker-person="t6"]') }
  const fine = async (k, failed = 0) => {
    const m = await p.evaluate(() => ({ stay: window.stay, tab: !!document.querySelector('[data-tab="tracker"] [data-person="t6"]'), failed: [...document.querySelectorAll('[data-part-failed]')].map(e => e.dataset.partFailed), crash: !!document.querySelector('.ov-crash'), own: document.querySelector('[data-their-path]')?.innerText || '', side: document.documentElement.scrollWidth - innerWidth, small: innerWidth < 700 ? [...document.querySelectorAll('.c34 button, .c34 input, [data-part-failed] button')].filter(e => e.offsetHeight && e.offsetHeight < 43).map(e => `${e.innerText} ${e.offsetHeight}`) : [] }))
    ok(`${k} ${w}: page never restarted`, m.stay && m.tab && !m.crash); ok(`${k} ${w}: failed parts`, m.failed.length === failed, m.failed.join()); ok(`${k} ${w}: fits`, m.side <= 0, m.side); ok(`${k} ${w}: tap sizes`, !m.small.length, m.small.join())
    return m
  }
  for (const k of ['sent', 'opened', 'agreed', 'expired']) { await put(shape(k)); await p.waitForTimeout(150); await show(); const m = await fine(k); ok(`${k} ${w} words`, { sent: /not opened yet/, opened: /Opened/, agreed: /Eterna invite/, expired: /ran out/ }[k].test(m.own), m.own); if (k === 'expired') { await p.locator('[data-their-path]').scrollIntoViewIfNeeded(); await p.screenshot({ path: `${OUT}/expired-${w}.png` }) } await shut() }
  await put({ ...shape('sent'), files: [null] }); await p.waitForTimeout(150); await show(); await fine('broken part', 1); ok(`rest is there ${w}`, await p.locator('#t23-notes').count() === 1 && await p.locator('#t23-needs').count() === 1)
  await p.locator('[data-part-failed]').scrollIntoViewIfNeeded(); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/broken-${w}.png` })
  await put(shape('sent')); await p.waitForSelector('[data-part-failed]', { state: 'detached' }); await fine('mended'); await shut()
  await put({ email: 'old@example.com' }); await p.waitForTimeout(150); await show(); await p.click('[data-path-send]')
  ok(`box shows the saved email ${w}`, await p.inputValue('[data-path-email]') === 'old@example.com'); ok(`nothing sent yet ${w}`, await p.locator('[data-their-path="new"]').count() === 1); await fine('email box')
  await p.locator('[data-their-path]').scrollIntoViewIfNeeded(); await p.waitForTimeout(300); await p.screenshot({ path: `${OUT}/email-${w}.png` })
  await p.fill('[data-path-email]', 'new@example.com'); await p.click('.c34-ask button[type="submit"]'); await p.waitForSelector('[data-their-path="sent"]')
  ok(`goes to the new one ${w}`, /new@example\.com/.test((await fine('just sent, live')).own)); await shut(); await show(); await fine('opened again'); ok(`errors ${w}`, !errs.length, errs.join())
  await c.close()
}
console.log(`${n - bad} of ${n} passed`); await b.close(); await s.close(); process.exit(bad ? 1 : 0)
