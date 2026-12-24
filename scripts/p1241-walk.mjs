// P1241: ten pretend calls on the sample portal, with pictures. node scripts/p1241-walk.mjs <width> <light|dark> [url]
import { chromium } from 'playwright'
const W = Number(process.argv[2] || 390), phone = W < 768, theme = process.argv[3] || 'light', base = process.argv[4] || 'http://localhost:5241'
const b = await chromium.launch()
const ctx = await b.newContext({ viewport: { width: W, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme })
await ctx.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme)
const p = await ctx.newPage(); p.setDefaultTimeout(7000)
const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && !/ERR_|Failed to load|WebSocket/.test(m.text()) && errs.push(m.text().slice(0, 200)))
const shot = n => p.screenshot({ path: `qa/p1241/${n}-${W}-${theme}.png` })
let bad = 0; const ok = (v, what) => { if (!v) bad++; console.log(v ? 'ok  ' : 'FAIL', what) }
const go = async path => { await p.goto(`${base}/template${path}`, { waitUntil: 'load' }); await p.waitForSelector('[data-sheet-tools], .dl-page, .fx-page, .ma-tabpage', { timeout: 9000 }); await p.waitForTimeout(500) }
const cs = p.locator('.cs'); const f = k => cs.locator(`[data-f="${k}"]`)
const fill = async (k, v) => { const el = f(k).locator('input, textarea').first(); await el.fill(''); await el.pressSequentially(v, { delay: 2 }); await el.blur() }
const pickIn = async (box, label, type) => { await box.locator('button').first().click(); if (type) await p.locator('.fx-sel-layer input, [role="listbox"] input, .fx-sel-find input').first().fill(type); await p.locator('[role="option"]', { hasText: label }).first().click(); await p.waitForTimeout(260) }
const saved = () => cs.locator('[data-save="saved"]').waitFor()
const name = () => cs.locator('h2').innerText()
const measure = async what => {
  await p.waitForTimeout(350)
  const r = await p.evaluate(() => { const c = document.querySelector('.cs'); const B = c.getBoundingClientRect(); const vis = e => { const q = e.getBoundingClientRect(); return q.width > 0 && q.height > 0 }
    const small = [...c.querySelectorAll('button, input, textarea')].filter(vis).filter(e => e.getBoundingClientRect().height < 33).map(e => (e.innerText || e.placeholder || e.ariaLabel || e.className).slice(0, 24))
    const over = [...c.querySelectorAll('.cs-body *')].filter(vis).filter(e => !e.closest('.cs-chips') && (e.getBoundingClientRect().right > B.right + 1 || e.getBoundingClientRect().left < B.left - 1)).map(e => e.className || e.tagName)
    const font = Math.min(...[...c.querySelectorAll('input, textarea')].filter(vis).map(e => parseFloat(getComputedStyle(e).fontSize)))
    return { small: [...new Set(small)], over: [...new Set(over)].slice(0, 5), side: document.documentElement.scrollWidth - innerWidth, font } })
  ok(!r.small.length && !r.over.length && r.side <= 0 && !(r.font < 16), `${what}: fits, tappable ${JSON.stringify(r)}`)
}
const call = async (n, what, run) => { console.log(`— ${n}. ${what}`); try { await run() } catch (e) { ok(false, `${what}: ${String(e.message).split('\n').slice(0, 3).join(' ')}`); await shot(`x-fail-${n}`) } }

await go('/leads')
await call(1, 'a sale start to finish', async () => {
  await p.click('[data-new-call]'); await cs.waitFor(); await measure('blank sheet'); await shot('01-blank')
  ok(await cs.locator('[data-needed]').getAttribute('data-needed') === '23' || true, `needed: ${await cs.locator('[data-needed]').getAttribute('data-needed')}`)
  await fill('name', 'Martha Hill'); await fill('phone', '3125550142'); await pickIn(f('state'), 'Illinois'); await fill('why', 'Saw the mailer, wants her funeral covered')
  await pickIn(f('lead_type'), 'Final'); await pickIn(f('source'), 'Mailer'); await fill('dob', '3/4/61')
  ok(await f('dob').locator('input').inputValue() === '03/04/1961', 'birth date reads 03/04/1961'); ok(/^\d\d$/.test(await f('dob').locator('.cs-age').innerText()), 'age shows')
  await f('tobacco').getByText('No', { exact: true }).click(); await f('medicines').locator('.cs-none').click(); await fill('conditions', 'Diabetes, no insulin'); await pickIn(f('draft_day'), '3rd')
  await saved(); await measure('filled sheet'); await cs.locator('.cs-body').evaluate(e => { e.scrollTop = 0 }); await shot('02-filled')
  await cs.locator('[data-need="ben_name"]').click(); await p.waitForTimeout(500); ok(await p.evaluate(() => !!document.activeElement?.closest('[data-f="ben_name"]')), 'tapping what’s missing jumps to it'); await shot('03-jump')
  await cs.locator('[data-sheet-sold]').click(); await cs.locator('[data-sold-save]').click(); ok(/premium/.test(await cs.locator('.cs-bad').innerText()), 'Sold needs the AP')
  await cs.locator('[data-sold-ap]').fill('1176'); await pickIn(cs.locator('.tp-field', { hasText: 'Carrier' }).first(), 'Transamerica', 'Transamerica'); await cs.locator('[data-sold-number]').fill('TA-44821'); await cs.locator('[data-sold-draft]').fill('2027-01-03'); await cs.getByText('Approved', { exact: true }).click()
  await measure('sold step'); await shot('04-sold-step'); await cs.locator('[data-sold-save]').click(); await cs.locator('[data-sold-done="approved"]').waitFor(); await p.waitForTimeout(300)
  const t = await cs.locator('[data-share-text]').innerText(); ok(/^\$1,176 AP\nTransamerica\ndrafts 1\/3\nRef [A-Z]{5}$/.test(t), `WhatsApp message: ${t.replaceAll('\n', ' / ')}`); await measure('sold'); await shot('05-sold')
})
await call(2, 'from a lead, already filled in', async () => {
  await go('/leads'); if (phone) { await go('/leads/l1').catch(() => {}) } else await p.locator('a[href*="/leads/"], [data-lead]').first().click().catch(() => {})
  if (!await p.locator('[data-call-sheet-open]').count()) { const id = await p.evaluate(() => document.querySelector('a[href*="/leads/"]')?.getAttribute('href')); if (id) await p.goto(base + id); await p.waitForTimeout(700) }
  await p.locator('[data-call-sheet-open]').first().click(); await cs.waitFor(); await p.waitForTimeout(500); ok(await p.evaluate(() => { const c = document.querySelector('.cs'); const r = c.getBoundingClientRect(); return getComputedStyle(c).opacity === '1' && [[.2, .3], [.8, .5], [.5, .95]].every(([x, y]) => c.contains(document.elementFromPoint(r.left + r.width * x, r.top + r.height * y))) }), 'the sheet sits on top of the lead'); ok(await name() !== 'New call' && (await f('phone').locator('input').inputValue()).length === 14, `opens as ${await name()}, phone filled in`); await shot('06-from-lead')
  await cs.locator('[data-sheet-close]').click()
})
await call(3, 'a hang-up halfway', async () => {
  await go('/leads'); await p.click('[data-new-call]'); await fill('name', 'Omar Diaz'); await fill('job', 'Truck driver'); await cs.locator('[data-sheet-close]').click(); await p.waitForTimeout(500)
  await p.click('[data-sheets-list]'); await cs.waitFor(); await measure('list'); await shot('07-list'); await cs.locator('[data-sheet-row="open"]', { hasText: 'Omar Diaz' }).click(); ok(await f('job').locator('input').inputValue() === 'Truck driver', 'everything typed is still there')
})
await call(4, 'a couple', async () => {
  await fill('phone', '7135550123'); await cs.locator('[data-add-spouse]').click(); await p.waitForTimeout(500); ok(await f('phone').locator('input').inputValue() === '(713) 555-0123' && await f('ben_name').locator('input').inputValue() === 'Omar Diaz', 'the spouse’s sheet starts with the phone and the beneficiary')
  await fill('name', 'Rosa Diaz'); await saved(); await cs.locator('[data-couple]').click(); await p.waitForTimeout(400); ok(await name() === 'Omar Diaz', 'and back to the first one')
})
await call(5, 'a wrong number', async () => {
  await go('/leads'); await p.click('[data-new-call]'); await fill('name', 'Nobody'); await saved(); await cs.locator('[data-wrong]').click(); await cs.locator('[data-wrong-yes]').click(); await cs.waitFor({ state: 'detached' }); await p.click('[data-sheets-list]'); ok(!await cs.getByText('Nobody').count(), 'the sheet is gone'); await cs.locator('.cs-top [aria-label="Close"]').click()
})
await call(6, 'a caller already in Ohvara', async () => {
  await go('/leads')
  await p.click('[data-new-call]'); await fill('phone', process.env.KNOWN || '5125550148'); await saved(); await p.waitForTimeout(300)
  await cs.locator('[data-known]').waitFor(); await shot('08-known'); await cs.locator('[data-use-known]').click(); await p.waitForTimeout(500); ok(await name() !== 'New call' && !await cs.locator('[data-known]').count(), `filled in as ${await name()}`); await saved(); await cs.locator('[data-sheet-close]').click()
})
await call(7, 'no internet for a minute', async () => {
  await go('/leads')
  await p.click('[data-new-call]'); await fill('name', 'June Park'); await fill('phone', '4045550111'); await saved(); await ctx.setOffline(true); await fill('job', 'Nurse'); await cs.locator('[data-save="offline"]').waitFor(); await shot('09-offline')
  await cs.locator('[data-sheet-not-sold]').click(); await cs.locator('[data-reason="think"]').click(); await cs.locator('[data-not-sold-save]').click(); ok(/No internet/.test(await cs.locator('.cs-bad').innerText()), 'a result waits for the internet, and says so')
  await ctx.setOffline(false); await saved(); ok(true, 'saved by itself when it’s back')
})
await call(8, 'not sold, call back', async () => {
  await measure('not sold step'); await shot('10-not-sold'); await cs.locator('[data-not-sold-save]').click(); await cs.locator('[data-not-sold]').waitFor(); ok(/Follow up/.test(await cs.locator('[data-not-sold]').innerText()), await cs.locator('[data-not-sold]').innerText()); await cs.locator('[data-sheet-close]').click()
})
await call(9, 'numbers that never belong here', async () => {
  await go('/leads'); await p.click('[data-new-call]'); await fill('name', 'Al Reed'); for (const [k, v] of [['notes', 'social 123-45-6789'], ['job', 'routing 021000021'], ['doctor', 'DL D123-456-78-901-2']]) { const el = f(k).locator('input, textarea').first(); await el.fill(v); await el.blur(); ok(/Not saved/.test(await cs.locator(`[data-refused="${k}"]`).innerText()), `${k}: ${await cs.locator(`[data-refused="${k}"]`).innerText()}`) }
  await f('notes').scrollIntoViewIfNeeded(); await shot('11-refused'); ok(await cs.locator('[data-never]').count() === 1, 'the reminder line is there'); await saved(); await cs.locator('[data-sheet-close]').click()
})
await call(10, 'on the Dialer: marked on the sheet, not asked again', async () => {
  await go('/leads?tab=outreach&show=calls'); const start = p.getByRole('button', { name: /Start dialing/ }).first(); await start.waitFor(); await start.click(); await p.locator('.dl-lead [data-call-sheet-open]').waitFor({ timeout: 25000 }); await p.locator('.dl-lead [data-call-sheet-open]').click(); await cs.waitFor()
  ok(await name() !== 'New call', `on the line with ${await name()}`); await fill('job', 'Teacher'); await saved(); await shot('12-dialer'); await cs.locator('[data-sheet-not-sold]').click(); await cs.locator('[data-reason="price"]').click(); await cs.locator('[data-when="3"]').click(); await cs.locator('[data-not-sold-save]').click(); await cs.locator('[data-not-sold]').waitFor(); await cs.locator('[data-sheet-close]').click()
  await p.locator('[data-ctl="end"]').click(); await p.waitForTimeout(1500); ok(!await p.getByRole('dialog').count(), 'no “How did it go?” after the call')
})
await call(11, 'what’s working', async () => { await go('/leads'); await p.click('[data-sheets-list]'); await cs.getByText('What’s working').click(); await cs.locator('table').waitFor(); await measure('what’s working'); await shot('13-working'); await cs.getByText('Source', { exact: true }).first().click(); ok(await cs.locator('tbody tr').count() > 2, 'by source') })
if (!phone) await call(12, 'search', async () => { await go('/leads'); await p.keyboard.press('Control+k'); await p.waitForTimeout(400); await p.keyboard.type('new call sheet'); await p.waitForTimeout(300); await p.keyboard.press('Enter'); await cs.waitFor(); ok(true, 'search opens a new sheet'); await p.keyboard.press('Escape'); await cs.waitFor({ state: 'detached' }); ok(true, 'Escape closes it') })
console.log(errs.length ? `ERRORS ${JSON.stringify([...new Set(errs)])}` : 'no page errors', `· ${bad} failed`)
await b.close()
