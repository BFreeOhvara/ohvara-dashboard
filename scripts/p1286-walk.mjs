// P1286 — Team on the Pay page, on sample data: everybody, one agent, back again, See pay from a person's page, the owner's own, and an agent who tries it.
// Five widths, light and dark: fits, readable, big enough to tap, the same numbers in the list and on the agent's page, nothing on it to change, and nothing a
// leader doesn't see. ONLY=390 or ONLY=1440,rest does just those (THEME=dark only that one), so the parts can run side by side.
//   node scripts/p1286-walk.mjs <built folder | https://…> [pictures]
import { createServer } from 'node:http'
import { existsSync, mkdirSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import { chromium } from 'playwright'
import { fits, good } from './p1243-lib.mjs'
const [WHERE, OUT] = process.argv.slice(2), LIVE = /^https?:/.test(WHERE), ONLY = process.env.ONLY?.split(','), PORT = 5861 + (parseInt(ONLY?.[0]) || 0) % 1000 + (process.env.THEME === 'dark' ? 1 : 0), base = LIVE ? WHERE : `http://127.0.0.1:${PORT}`
setTimeout(() => { console.log('TOO LONG'); process.exit(1) }, 100000); if (OUT) mkdirSync(OUT, { recursive: true })
const TYPE = { '.js': 'text/javascript', '.css': 'text/css', '.html': 'text/html', '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2' }
const srv = LIVE ? null : createServer((q, s) => { let f = join(WHERE, new URL(q.url, base).pathname); if (!extname(f) || !existsSync(f)) f = join(WHERE, 'index.html'); s.writeHead(200, { 'Content-Type': TYPE[extname(f)] || 'application/octet-stream' }); s.end(readFileSync(f)) }).listen(PORT)
let n = 0, bad = 0
const ok = (w, p, m) => { n++; if (!p) { bad++; console.log('BAD ', w, m === undefined ? '' : JSON.stringify(m).slice(0, 700)) } }
const b = await chromium.launch(), jobs = []
const page = async (w, theme, path) => {
  const phone = w < 768, c = await b.newContext({ viewport: { width: w, height: phone ? 844 : 900 }, isMobile: phone, hasTouch: phone, colorScheme: theme, timezoneId: 'America/Chicago' }), p = await c.newPage(); p.setDefaultTimeout(9000); p.errs = []; p.on('pageerror', e => p.errs.push(e.message))
  await p.addInitScript(t => { try { localStorage.setItem('theme', t); localStorage.setItem('ohvara-theme', t) } catch { /* */ } }, theme); await p.goto(base + path); return p
}
const still = async p => { await p.waitForTimeout(120); await p.evaluate(() => Promise.race([new Promise(r => setTimeout(r, 2500)), Promise.all(document.getAnimations().filter(a => a.effect?.getTiming().iterations !== Infinity).map(a => a.finished.catch(() => {})))])); await p.waitForTimeout(60); return p.evaluate(fits) }
const shut = p => p.locator('.tp-layer [aria-label="Close"].fx-x').last().click()
const txt = async (p, s) => (await p.locator(s).first().innerText()).replace(/\s+/g, ' '), num = s => Number(s.replace(/[^0-9.-]/g, '')), who = p => new URL(p.url()).searchParams.get('who')
// the made-up clients' first names, and what a leader's copy never has
const { default: names } = await import('node:fs').then(f => ({ default: [...new Set([...f.readFileSync(new URL('../src/template/paySample1243.js', import.meta.url), 'utf8').matchAll(/first: '([A-Z][a-z]+)'/g)].map(m => m[1]))] }))
const CLIENT = new RegExp(`\\b(${names.join('|')}) [A-Z]\\.`), PRIVATE = /they owe Eterna|You owe|went to their reserve|Policy number|policy #/i
const shot = async (p, k) => OUT && p.screenshot({ path: join(OUT, `${k}.png`) })
ok('the check knows the clients’ names', names.length > 5, names)

const walk = async (w, theme) => {
  const at = `${w} ${theme}`, p = await page(w, theme, '/template/pay?pay=lead'); await p.waitForSelector('[data-pay-who="me"]'); ok(`${at}: opens on their own page`, who(p) === null && await p.locator('[data-pay]:not([data-pay-lead])').count() === 1)
  await p.locator('[data-pay-who]').getByText('Team', { exact: true }).click(); await p.waitForSelector('[data-pay-team]'); ok(`${at}: Team is in the address, so Back works`, who(p) === 'team'); let f = await still(p); ok(`${at}: Everyone fits`, good(f), f); await shot(p, `team-${w}-${theme}`)
  const rows = await p.$$eval('.p86-list ul:not(.is-rest) [data-pay-row]', l => l.map(e => { const v = [...e.querySelectorAll('.p86-n b')].map(x => x.innerText); return { id: e.dataset.payRow, name: e.querySelector('.p86-name').innerText, sold: v[0], expected: v[1], paid: v[2] } }))
  ok(`${at}: most submitted first`, rows.length > 4 && rows.every((r, i) => !i || num(rows[i - 1].sold) >= num(r.sold)), rows); ok(`${at}: the month’s total is the rows together`, Math.abs(Number(await p.getAttribute('[data-pay-team-sold]', 'data-pay-team-sold')) - rows.reduce((t, r) => t + num(r.sold), 0)) <= rows.length, rows); ok(`${at}: what isn’t known is a dash, not $0`, rows.some(r => r.paid === '—') && rows.some(r => r.paid === '$0'))
  await p.click('[data-pay-rest]'); await p.waitForSelector('.is-rest [data-pay-row]'); f = await still(p); ok(`${at}: with everybody open it fits`, good(f), f); const all = await txt(p, '[data-pay-team]'); ok(`${at}: no leader on the list`, !/Dana Whitfield|Marcus Taylor/.test(all)); ok(`${at}: no private word on the list`, !PRIVATE.test(all) && !CLIENT.test(all) && !/balance|reserve/i.test(all))
  for (const r of w === 390 || w === 1440 ? rows.slice(0, 4) : rows.slice(0, 1)) {
    await p.locator(`[data-pay-row="${r.id}"]`).click(); await p.waitForSelector('[data-pay-lead]'); await p.waitForFunction(() => !document.querySelector('[data-pay-lead][aria-busy]')); ok(`${at} ${r.name}: in the address`, who(p) === r.id); f = await still(p); ok(`${at} ${r.name}: fits`, good(f), f)
    ok(`${at} ${r.name}: opens at the top, and the keyboard is on the way back`, await p.evaluate(() => (document.querySelector('[data-pay-who]').closest('[data-ma-scroll]') || document.scrollingElement).scrollTop < 5 && document.activeElement?.hasAttribute('data-pay-back')))
    ok(`${at} ${r.name}: expected is the row’s`, Math.abs(num(await txt(p, '[data-pay-expected]')) - num(r.expected)) <= 1, [await txt(p, '[data-pay-expected]'), r.expected]); ok(`${at} ${r.name}: says how much is left out`, /This is before anything they may owe/.test(await txt(p, '[data-pay-lead-note]')))
    let said = ''; for (const v of ['Submitted', 'Drafts', w < 768 ? 'Estimated' : 'Estimated pay', 'Paid']) {
      await p.locator('.p43-views').getByText(v, { exact: true }).click(); await p.waitForTimeout(260); const days = p.locator('button.p43-day'), k = await days.count()
      for (let i = 0; i < (r === rows[0] ? k : Math.min(k, 1)); i++) { await days.nth(i).click(); await p.waitForSelector('[data-pay-day]'); if (i === 0) { f = await still(p); ok(`${at} ${r.name} ${v}: a day fits`, good(f), f) } const t = await txt(p, '[data-pay-day]'); said += ` ${t}`; ok(`${at} ${r.name} ${v}: nothing to change on a day`, await p.locator('[data-pay-day] input, [data-pay-day] [role="combobox"], [data-pay-day] button').count() === 0, t); await shut(p); await p.waitForSelector('[data-pay-day]', { state: 'detached' }) }
      if (v === 'Submitted') ok(`${at} ${r.name}: submitted is the row’s`, Math.abs(num((await txt(p, '.p43-cal')).match(/\$[\d,.]+(?= (AP|submitted|in ))/)?.[0] || r.sold) - num(r.sold)) <= 1, (await txt(p, '.p43-cal')).slice(-200))
    }
    const t = `${said} ${await txt(p, '[data-pay-lead]')}`; ok(`${at} ${r.name}: no client, nothing private`, !CLIENT.test(t) && !PRIVATE.test(t), t.match(CLIENT) || t.match(PRIVATE)); if (r === rows[0]) ok(`${at}: the math in one line, with real numbers`, /\$[\d,]+ a year x [\d.]+% for this product x 75% up front(, \$[\d,]+ at most on one policy)?, less 10% held = \$[\d,.]+/.test(t), t.slice(0, 400))
    if (r === rows[0]) { await p.click('[data-pay-how]'); await p.waitForSelector('[data-pay-howto]'); f = await still(p); ok(`${at}: How this works fits`, good(f), f); const h = await txt(p, '[data-pay-howto]'); ok(`${at}: it says what a leader doesn’t see`, /You don’t see what they owe, their balance or reserve/.test(h), h.slice(-400)); ok(`${at}: nothing to set in it`, await p.locator('[data-pay-howto] input, [data-pay-howto] [role="switch"], [data-pay-howto] [role="combobox"]').count() === 0); await shut(p); await p.waitForSelector('[data-pay-howto]', { state: 'detached' }) }
    await p.click('[data-pay-back]'); await p.waitForSelector('[data-pay-team]'); ok(`${at}: back on the list`, who(p) === 'team')
  }
  // the browser's own Back, and the picker
  await p.locator(`[data-pay-row="${rows[2].id}"]`).click(); await p.waitForSelector('[data-pay-lead]'); await p.goBack(); await p.waitForSelector('[data-pay-team]'); ok(`${at}: Back goes to the list`, who(p) === 'team')
  await p.locator('.p86-pick button, .p86-pick [role="combobox"], button[aria-label^="Agent"]').first().click(); await p.keyboard.type('fay'); await p.waitForTimeout(150); await p.locator('[role="option"]').first().click(); await p.waitForSelector('[data-pay-lead]'); ok(`${at}: search finds somebody with nothing this month`, who(p) === 'a6'); f = await still(p); ok(`${at}: a page with no deals fits`, good(f), f)
  await p.click('[aria-label="Month before"]'); await p.waitForTimeout(500); ok(`${at}: another month stays with them`, who(p) === 'a6'); await p.getByText('Mine', { exact: true }).click(); await p.waitForSelector('[data-pay-who="me"]'); ok(`${at}: Mine is their own again`, await p.locator('[data-pay-lead]').count() === 0); ok(`${at}: no errors`, !p.errs.length, p.errs); await p.context().close()
}
const rest = async w => {
  const phone = w < 768, theme = phone ? 'dark' : 'light', q = async (path, sel) => { const p = await page(w, theme, path); await p.waitForSelector(sel); await p.waitForTimeout(300); return p }
  let p = await q('/template/pay?pay=on&who=team', '[data-pay]'); ok(`${w}: an agent has no Team, also not with the address`, await p.locator('[data-pay-who], [data-pay-team]').count() === 0); await p.context().close()
  p = await q('/template/pay?pay=lead&who=s-marcus', '[data-pay-no]'); ok(`${w}: another leader can’t be opened`, /You can’t open this one/.test(await txt(p, '[data-pay-no]')) && await p.locator('[data-pay-back]').count() === 1); await p.context().close()
  p = await q('/template/pay?pay=lead&who=a4', '[data-pay-lead]'); let t = await txt(p, '[data-pay-lead]'); ok(`${w}: no level: says so, and no number is made up`, /No comp level yet, so nothing can be worked out/.test(t) && num(await txt(p, '[data-pay-expected]')) === 0, t.slice(0, 300)); ok(`${w}: with an account: they know`, /They have this page too, and know you can see it/.test(t)); await p.context().close()
  p = await q('/template/pay?pay=lead&who=w1', '[data-pay-lead]'); ok(`${w}: without an account: that’s said`, /They don’t have an Ohvara account, so this is what Eterna shows/.test(await txt(p, '[data-pay-lead]'))); await p.context().close()
  p = await q('/template/pay?pay=early', '[data-pay-real-line]'); ok(`${w}: just signed up: their leaders see the payments, and they can turn them off`, /your Team Leaders see it/.test(await txt(p, '[data-pay-real-line]')) && await p.locator('[data-pay-real-off]').count() === 1); let f = await still(p); ok(`${w}: that page fits`, good(f), f); await p.context().close()
  p = await q('/preview/admin/pay?pay=owner', '[data-pay-who="me"]'); await p.locator('[data-pay-who]').getByText('Team', { exact: true }).click(); await p.waitForSelector('[data-pay-team]'); f = await still(p); ok(`${w}: the owner has the same Team`, good(f) && await p.locator('[data-pay-row]').count() > 7, f); ok(`${w}: owner, no errors`, !p.errs.length, p.errs); await p.context().close()
  for (const [id, name] of [['a2', 'Ben Cole'], ['et0', 'Abel Ashby']]) {
    p = await q(`/template/team?agency=house&tab=agents&eterna=on&pay=lead&person=${id}`, '[data-see-pay-open]'); await p.locator('[data-see-pay-open]').click(); await p.waitForSelector('[data-pay-lead]'); await p.waitForFunction(() => !document.querySelector('[data-pay-lead][aria-busy]')); f = await still(p); ok(`${w} ${name}: See pay opens the same page over it`, good(f), f); await shot(p, `see-${id}-${w}`); await shut(p); await p.waitForTimeout(400); ok(`${w} ${name}: closed, and still on the person`, await p.locator('[data-see-pay-open]').count() === 1); ok(`${w} ${name}: no errors`, !p.errs.length, p.errs); await p.context().close()
  }
  p = await q('/template/team?agency=house&tab=agents&eterna=on&pay=on&person=a2', '[data-tracker-person]'); await p.waitForTimeout(500); ok(`${w}: without Team there’s no See pay`, await p.locator('[data-see-pay]').count() === 0); await p.context().close()
  p = await q(`/preview/admin/agents?tab=agents&eterna=on&pay=owner&person=a2`, '[data-see-pay]'); await p.waitForTimeout(300); ok(`${w}: his page on somebody has both: what a leader sees, and the whole page behind a reason`, await p.locator('[data-see-pay-open]').count() === 1 && await p.locator('[data-see-pay] [data-person-pay-ask]').count() === 1); await p.locator('[data-person-pay-ask]').click(); f = await still(p); ok(`${w}: asking for a reason fits`, good(f), f); await shot(p, `owner-person-${w}`); await p.context().close()
}
for (const w of [360, 390, 768, 1024, 1440]) if (!ONLY || ONLY.includes(String(w))) for (const theme of ['light', 'dark']) if (!process.env.THEME || process.env.THEME === theme) jobs.push([`${w} ${theme}`, () => walk(w, theme)])
if (!ONLY || ONLY.includes('rest')) for (const w of [390, 1440]) jobs.push([`rest ${w}`, () => rest(w)])
const run = async () => { for (let j; (j = jobs.shift());) try { await j[1]() } catch (e) { ok(`${j[0]}: ran to the end`, false, e.message.slice(0, 500)) } }
await Promise.all([run(), run()]); await b.close(); srv?.close(); console.log(`${n - bad} of ${n} right`); process.exit(bad ? 1 : 0)
