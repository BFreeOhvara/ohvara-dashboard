// P1243, P1284 — every state of the Pay page on sample data, five widths, light and dark, the owner's own page and the admin's drawer: fits,
// readable, big enough to tap, no errors, words right. BASE = a site to walk instead of a built folder (the live sample pages).
// ONLY=360,390 or ONLY=1440,admin,rest does just those (MODE=on,real only those months), so the parts can run side by side.
//   node scripts/p1243-walk.mjs <built folder | https://…> [pictures]
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { fits, good } from './p1243-lib.mjs'
const [WHERE, OUT] = process.argv.slice(2), LIVE = /^https?:/.test(WHERE), ONLY = process.env.ONLY?.split(','), PORT = 5245 + (parseInt(ONLY?.[0]) || 0), base = LIVE ? WHERE : `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 110000); if (OUT) mkdirSync(OUT, { recursive: true })
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const srv = LIVE ? null : createServer((q, s) => { let f = join(WHERE, new URL(q.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(WHERE, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 600)) } }
const b = await chromium.launch(), jobs = []
const page = async (w, theme, path) => {
  const phone = w < 768, c = await b.newContext({ viewport: { width: w, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, timezoneId: 'America/Chicago' }), p = await c.newPage(); p.setDefaultTimeout(9000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message))
  await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme); await p.goto(base + path); return p
}
// Measured once nothing is sliding any more.
const still = async p => { await p.waitForTimeout(120); await p.evaluate(() => Promise.race([new Promise(r => setTimeout(r, 2500)), Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})))])); await p.waitForTimeout(60); return p.evaluate(fits) }
const shut = p => p.locator('.tp-layer [aria-label="Close"].fx-x').last().click()
// What every day of this month and the next one says, day by day, in the view that's open.
const allDays = async p => {
  let t = ''
  for (const step of [0, 1]) { if (step) { await p.click('[aria-label="Month after"]'); await p.waitForTimeout(450) } for (let k = 0; k < await p.locator('button.p43-day').count(); k++) { await p.locator('button.p43-day').nth(k).click(); await p.waitForSelector('[data-pay-day]'); t += `\n${await p.locator('[data-pay-day]').innerText()}`; await shut(p); await p.waitForSelector('[data-pay-day]', { state: 'detached' }) } }
  await p.getByText('This month', { exact: true }).click(); await p.waitForTimeout(450); return t.replace(/\s+/g, ' ')
}
const $ = async (p, s) => Number((await p.locator(s).first().innerText()).replace(/[^0-9.-]/g, '')), txt = async (p, s) => (await p.locator(s).first().innerText()).replace(/\s+/g, ' ')
// P1284: what each made-up month is there to show
const SHOWS = {
  on: async (p, at) => {
    const t = await allDays(p); ok(`${at}: a number for every carrier in the grid, one that isn’t checked says so`, /From Eterna’s comp grid, not checked yet/.test(t) && /Corebridge/.test(t) && /Transamerica/.test(t), t.slice(0, 500)); ok(`${at}: at the most Eterna pays, “Up to”`, /Up to ?\$1,800\.00/.test(t) && /Eterna pays \$2,000 at most up front on one policy/.test(t), t.slice(0, 500)); ok(`${at}: a carrier that pays them itself is in no day`, !/Ethos/.test(t))
    ok(`${at}: a carrier that fails says so, with no number`, /Eterna has paid less than its own grid on these, so we don’t guess/.test(t)); const un = Number(await p.locator('[data-pay-unchecked]').getAttribute('data-pay-unchecked')), exp = await $(p, '[data-pay-expected]'); ok(`${at}: how much isn’t checked, and it’s part of the total`, un > 0 && un < exp, [un, exp])
    await p.locator('[data-pay-fold=self] .p43-fold').click(); const e = await txt(p, '[data-pay-fold=self]'); ok(`${at}: the year for the one that pays them itself`, /About \$[\d,]+ for the year\. Ethos pays you itself, so we don’t know when\./.test(e) && !/late|by now|estimate/.test(e), e)
    const two = p.locator('[data-pay-only="2"]'); ok(`${at}: a product that fits two asks for only those`, await two.locator('.tp-btn').count() === 2); await two.locator('.tp-btn').first().click(); await two.waitFor({ state: 'detached' }); ok(`${at}: asked once`, true)
    ok(`${at}: who can see it`, /You and your Team Leaders can see this page\. They don’t see your balance or reserve\./.test(await txt(p, '.p43-foot'))); ok(`${at}: the level’s own line`, await txt(p, '[data-pay-level-line=eterna]') === 'Comp level 90, from Eterna. Change')
  },
  new: async (p, at) => ok(`${at}: asks for the level, and says who sees it`, /You and your Team Leaders can see it here/.test(await txt(p, '[data-pay-setup]'))),
  lead: async (p, at) => ok(`${at}: a leader’s own page is only theirs`, /Nobody on your team can see this page/.test(await txt(p, '.p43-foot')) && !/Team Leaders can/.test(await txt(p, '[data-pay]'))),
  ask: async (p, at, w) => { ok(`${at}: another level at Eterna is asked about`, /Eterna shows a different comp level now\. Use it\?/.test(await txt(p, '[data-pay-level-ask]'))); await p.click(`[data-pay-follow=${w < 768 ? 'yes' : 'no'}]`); await p.waitForSelector('[data-pay-level-ask]', { state: 'detached' }); const l = await txt(p, '[data-pay-level-line]'); ok(`${at}: once, and it does what they said`, l.startsWith(w < 768 ? 'Comp level 95, from Eterna.' : 'Comp level 80, picked by you.'), l) },
  few: async (p, at) => { const un = Number(await p.locator('[data-pay-unchecked]').getAttribute('data-pay-unchecked')); ok(`${at}: nothing is checked, and it says so`, Math.abs(un - await $(p, '[data-pay-expected]')) < 0.01 && await p.locator('button.p43-day.has:not(.is-grid):not(.is-soft):not(.is-late)').count() === 0, un) },
  none: async (p, at) => { ok(`${at}: an empty page says why, with the button under it`, /Your deals show up here when you submit one\. ?Submit a deal/.test(await txt(p, '[data-pay-first]'))); await p.click('[data-pay-first] [data-submit-deal]'); await p.waitForSelector('#sd-form'); await p.keyboard.press('Escape'); await p.waitForSelector('#sd-form', { state: 'detached' }) },
  real: async (p, at) => { ok(`${at}: their balance and reserve`, /Your payments come from Eterna\. ?Turn off/.test(await txt(p, '[data-pay-real-line]')) && /\$412\.50/.test(await txt(p, '.p43-real'))); await p.click('[data-pay-real-off]'); await p.waitForSelector('[data-pay-real-off-yes]'); ok(`${at}: off says what it does first`, /erases your payments, balance and reserve/.test(await txt(p, '.p43-sure'))); await p.click('[data-pay-real-off-yes]'); await p.waitForSelector('[data-pay-real-line]', { state: 'detached' }); ok(`${at}: off, and gone`, await p.locator('.p43-real').count() === 0) },
  owe: async (p, at) => ok(`${at}: a balance below zero`, /-\$236\.40/.test(await txt(p, '.p43-real')) && /You owe carriers/.test(await txt(p, '.p43-real')) && await p.locator('.p43-real .is-back').count() === 1),
  owner: async (p, at) => ok(`${at}: the owner’s page is only his`, /Only you can see this page\./.test(await txt(p, '.p43-foot')) && !/Team Leader/.test(await txt(p, '[data-pay]'))),
}
for (const [i, w] of [360, 390, 768, 1024, 1440].entries()) if (!ONLY || ONLY.includes(String(w))) for (const [j, mode] of ([390, 1440].includes(w) ? Object.keys(SHOWS) : ['on', 'lead', 'none', 'real']).entries()) if (!process.env.MODE || process.env.MODE.split(',').includes(mode)) jobs.push(async () => {
  const theme = (i + j) % 2 ? 'dark' : 'light', at = `${mode} ${w} ${theme}`, p = await page(w, theme, mode === 'owner' ? '/preview/admin/pay?pay=owner' : `/template/pay?pay=${mode}${mode === 'none' ? '&deals=on' : ''}`), check = async k => { const r = await still(p); ok(`${at} ${k}: fits, readable, big enough to tap`, good(r), r); if (OUT) await p.screenshot({ path: `${OUT}/${mode}-${k}-${w}-${theme}.png` }) }
  await p.waitForSelector('[data-pay]'); await check('page')
  const paid = await $(p, '[data-pay-paid]'), exp = await $(p, '[data-pay-expected]'), big = await $(p, '.p43-big'); ok(`${at}: the big number is paid plus expected`, Math.abs(paid + exp - big) < 0.01, [paid, exp, big])
  if (w > 767) { const r = await p.evaluate(() => { const t = document.querySelector('.fx-tabs').getBoundingClientRect(), x = document.querySelector('.fx-tr').getBoundingClientRect(); return { gap: x.top >= t.bottom || x.bottom <= t.top ? 0 : Math.round(x.left - t.right), cut: [...document.querySelectorAll('.fx-tabs .fx-tab')].filter(e => e.scrollWidth > e.clientWidth + 1).length } }); ok(`${at}: the top tabs clear the icons`, r.gap >= 0 && !r.cut, r) }
  if (mode !== 'none') for (const v of ['Submitted', 'Drafts', 'Paid']) { await p.locator('.p43-views').getByText(v, { exact: true }).click(); const tiles = await p.locator('button.p43-day').count(); ok(`${at}: ${v} has days or says it’s empty`, tiles > 0 || await p.locator('.p43-key').innerText() !== ''); await check(v.toLowerCase()) }
  if (await p.locator('button.p43-day').count()) { await p.locator('button.p43-day').first().click(); await p.waitForSelector('[data-pay-day]'); await check('day'); await shut(p); await p.waitForTimeout(300) }
  await p.click('[data-pay-how]'); await p.waitForSelector('[data-pay-howto]'); await check('how'); const t = await p.locator('[data-pay-howto]').innerText()
  ok(`${at}: overrides only for a leader, payments only where they’re open`, /Your overrides/.test(t) === (mode === 'lead') && /Bring in my payments/.test(t) === (mode !== 'new'), t.slice(0, 200)); await shut(p); await p.waitForTimeout(300)
  await p.click('[aria-label="Month after"]'); await p.click('[aria-label="Month after"]'); await p.click('[aria-label="Month before"]'); await p.waitForTimeout(500); await check('next'); await p.getByText('This month', { exact: true }).click(); await p.waitForTimeout(400)
  if (mode !== 'none') await p.locator('.p43-views button').nth(2).click(); await SHOWS[mode](p, at, w); await check('after'); ok(`${at}: no errors`, !p.errs.length, p.errs); await p.context().close()
})
// where Submit a deal is off, an empty page keeps the words it had
if (!ONLY || ONLY.includes('rest')) jobs.push(async () => { const p = await page(1440, 'light', '/template/pay?pay=none'); await p.waitForSelector('[data-pay]'); ok('no Submit a deal: no button', await p.locator('[data-pay-first]').count() === 0); await p.locator('.p43-views').getByText('Submitted', { exact: true }).click(); ok('and the old words', /Deals you submit show up here/.test(await txt(p, '.p43-key'))); await p.context().close() })
// the owner's way in, and nothing there while it's off
for (const w of !ONLY || ONLY.includes('rest') ? [390, 1440] : []) for (const on of [true, false]) jobs.push(async () => {
  const at = `owner’s menu ${w} ${on ? 'on' : 'off'}`, p = await page(w, 'light', `/preview/admin?pay=${on ? 'owner' : 'off'}`)
  if (w < 768) { await p.locator('.ma-tab[aria-label="You"]').click(); await p.waitForTimeout(700) } else { await p.locator('.fx-top .fx-me').click(); await p.waitForTimeout(500) }
  const row = p.getByText('Pay', { exact: true }).filter({ visible: true }); ok(`${at}: ${on ? 'Pay is there' : 'no Pay'}`, (await row.count() > 0) === on, await row.count()); if (on) { await row.first().click(); await p.waitForSelector('[data-pay]'); ok(`${at}: it opens`, /Only you can see this page/.test(await txt(p, '.p43-foot'))) } ok(`${at}: no errors`, !p.errs.length, p.errs); await p.context().close()
})
for (const [w, theme] of !ONLY || ONLY.includes('admin') ? [[390, 'light'], [1440, 'dark']] : []) jobs.push(async () => {
  const at = `admin ${w} ${theme}`, p = await page(w, theme, '/preview/admin/agents?tab=tracker&eterna=on&pay=on'), check = async k => { const r = await still(p); ok(`${at} ${k}: fits, readable, big enough to tap`, good(r), r); if (OUT) await p.screenshot({ path: `${OUT}/admin-${k}-${w}-${theme}.png` }) }
  await p.locator('.t65-gear').first().click(); await p.click('[data-gear="pay"]'); await p.waitForSelector('[data-pay-admin]'); await check('drawer'); let t = await p.locator('[data-pay-admin]').innerText(); ok(`${at}: no pay on this screen`, !/estimate/i.test(t) && /How close it comes/.test(t), t.slice(0, 300))
  ok(`${at}: the first payments wait for the owner’s look`, /Nobody on the team sees theirs yet/.test(await txt(p, '[data-pay-first-look]'))); await p.click('[data-pay-show]'); await p.waitForSelector('[data-pay-first-look]', { state: 'detached' }); ok(`${at}: and then they’re shown`, true)
  const sw = p.getByRole('switch', { name: 'Bring in agents’ payments' }); await sw.click(); ok(`${at}: off asks first`, /This erases every payment, balance and reserve that came in/.test(await txt(p, '[data-pay-real]'))); await p.locator('[data-pay-real] .tp-primary').click(); await p.waitForSelector('[data-pay-real=off]'); await check('off'); await sw.click(); await p.waitForSelector('[data-pay-real=on]')
  await p.locator('[data-pay-open] button[aria-label^="Who"]').click(); await p.locator('[role="option"]').first().click(); const go = p.locator('[data-pay-open] .tp-primary'); ok(`${at}: no reason, no look`, await go.isDisabled()); await p.fill('[data-pay-open] input', 'They asked about a number'); await go.click(); await p.waitForSelector('.tp-sheet [data-pay]')
  t = await p.locator('.tp-sheet').last().innerText(); ok(`${at}: somebody’s page is for looking only`, /They can see that you opened this/.test(t) && await p.locator('.tp-sheet .p43-change, .tp-sheet .p43-form, .tp-sheet [data-pay-setup], .tp-sheet [data-pay-from], .tp-sheet [data-pay-first]').count() === 0, t.slice(0, 300)); await check('look'); ok(`${at}: no errors`, !p.errs.length, p.errs); await p.context().close()
})
await Promise.all(Array.from({ length: 6 }, async () => { while (jobs.length) { const j = jobs.shift(); try { await j() } catch (e) { ok('a walk stopped', false, e.message.split('\n').slice(0, 5).join(' ')) } } }))
await b.close(); srv?.close(); console.log(`${n - bad}/${n}`); process.exit(bad ? 1 : 0)
